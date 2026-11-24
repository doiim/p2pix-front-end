import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineConfig, runnerImport, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import tailwindcss from '@tailwindcss/vite';
import svgLoader from 'vite-svg-loader';

import { cspPlugin } from './vite-plugins/csp';

function sh(cmd: string): string {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return '';
  }
}

function getAppVersion(): string {
  const version = JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf-8'),
  ).version as string;
  const tag = sh('git describe --exact-match --tags HEAD');
  if (tag === version) return version;
  const shortSha = sh('git rev-parse --short HEAD');
  return shortSha ? `${version}+${shortSha}` : version;
}

function getReleases(): {
  tag: string;
  title?: string;
  releaseDate: string;
  cid?: string;
  notes?: string;
}[] {
  return sh('git tag --sort=-version:refname')
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((tag) => {
      const releaseDate = sh(`git log -1 --format=%cs ${tag}`);
      const cid = sh(`git notes --ref=ipfs show ${tag}`).trim();
      const notes = sh(`git notes show ${tag}`).trim();
      const isAnnotated = sh(`git cat-file -t refs/tags/${tag}`) === 'tag';
      const title = isAnnotated
        ? sh(`git for-each-ref --format='%(contents:subject)' refs/tags/${tag}`)
        : '';
      return {
        tag,
        ...(title ? { title } : {}),
        releaseDate,
        ...(cid ? { cid } : {}),
        ...(notes ? { notes } : {}),
      };
    });
}

// Link previewers need absolute URLs on the origin that serves this build;
// CI sets SITE_URL for PR previews, everything else points at production.
const siteUrl = process.env.SITE_URL || 'https://p2pix.co/';

const origin = siteUrl.replace(/\/$/, '');

type BlogPost = { slug: string; title: string; summary: string; image: string };
type BlogIndex = { title: string; description: string };
type PreviewPage = BlogIndex & {
  path: string;
  type: 'website' | 'article';
  image?: string;
};

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  );

// Fails the build when index.html no longer carries the tag, instead of shipping a wrong preview.
const swap = (html: string, pattern: RegExp, value: string) => {
  if (!pattern.test(html))
    throw new Error(`[blog] ${pattern} not found in index.html`);
  return html.replace(pattern, () => value);
};

const setMeta = (html: string, key: string, value: string) =>
  swap(
    html,
    new RegExp(`<meta\\s+(?:name|property)="${key}"\\s+content="[^"]*"\\s*>`),
    `<meta ${key.startsWith('og:') ? 'property' : 'name'}="${key}" content="${escapeHtml(value)}">`,
  );

/**
 * Link previewers read tags and run no script, so each blog path is the built
 * shell with its own head. The body stays the app: one renderer, one stylesheet.
 */
function blogPreviews(): Plugin {
  let outDir = 'dist';
  return {
    name: 'blog-previews',
    apply: 'build',
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const { posts, blogIndex } = await runnerImport<{
        posts: BlogPost[];
        blogIndex: BlogIndex;
      }>('./src/blog/posts.ts', {
        configFile: false,
        logLevel: 'error',
        resolve: {
          alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
        },
      }).then(({ module }) => module);
      const pages: PreviewPage[] = [
        { ...blogIndex, path: 'blog', type: 'website' },
        ...posts.map((post) => ({
          path: `blog/${post.slug}`,
          type: 'article' as const,
          title: post.title,
          description: post.summary,
          image: post.image,
        })),
      ];
      const shell = readFileSync(resolve(outDir, 'index.html'), 'utf8');
      for (const page of pages) {
        const url = `${origin}/${page.path}/`;
        let html = shell;
        html = swap(html, /<html lang="[^"]*"/, '<html lang="en"');
        html = swap(
          html,
          /<title>[^<]*<\/title>/,
          `<title>${escapeHtml(page.title)}</title>`,
        );
        html = setMeta(html, 'description', page.description);
        html = setMeta(html, 'og:type', page.type);
        html = setMeta(html, 'og:locale', 'en_US');
        html = setMeta(html, 'og:url', url);
        html = setMeta(html, 'og:title', page.title);
        html = setMeta(html, 'og:description', page.description);
        html = swap(
          html,
          /<link rel="canonical" href="[^"]*"/,
          `<link rel="canonical" href="${url}"`,
        );
        if (page.image) {
          const card = `./public/${page.image}`;
          if (!existsSync(new URL(card, import.meta.url)))
            throw new Error(`[blog] no preview card at ${card}`);
          html = setMeta(html, 'og:image', `${origin}/${page.image}`);
          html = setMeta(html, 'twitter:image', `${origin}/${page.image}`);
          // A card's dimensions and alt belong to the file, not to a number restated here.
          html = html.replace(
            /\s*<meta\s+property="og:image:(?:width|height|alt)"\s+content="[^"]*"\s*>/g,
            '',
          );
        }
        mkdirSync(resolve(outDir, page.path), { recursive: true });
        writeFileSync(resolve(outDir, page.path, 'index.html'), html);
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  // Prerendered blog documents sit in subdirectories: their asset URLs are root-absolute.
  base: '/',
  build: {
    target: 'esnext',
  },
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(getAppVersion()),
    'import.meta.env.APP_RELEASES': JSON.stringify(getReleases()),
  },
  optimizeDeps: {
    esbuildOptions: {
      target: 'esnext',
      define: {
        global: 'globalThis',
      },
      supported: {
        bigint: true,
      },
    },
    entries: ['index.html', 'src/**/*.{vue,ts,tsx,js,jsx}'],
  },
  plugins: [
    vue(),
    vueJsx(),
    tailwindcss(),
    svgLoader(),
    // Link previewers need an absolute image URL on the origin that serves this build;
    // CI sets SITE_URL for PR previews, everything else points at production.
    {
      name: 'site-url',
      transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl),
    },
    // Each blog path is a document for link previewers, generated from
    // src/blog/posts.ts after the bundle is written; nothing to keep in sync.
    blogPreviews(),
    cspPlugin(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'viem/errors': fileURLToPath(
        new URL('./node_modules/viem/errors', import.meta.url),
      ),
    },
  },
});

import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { defineConfig, runnerImport } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueJsx from '@vitejs/plugin-vue-jsx';
import tailwindcss from '@tailwindcss/vite';
import svgLoader from 'vite-svg-loader';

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

type BlogPost = Record<
  'slug' | 'tag' | 'title' | 'authors' | 'date' | 'summary' | 'markdown',
  string
> & { minutes: number; image?: { path: string; alt: string } };

type BlogPage = {
  type: 'website' | 'article';
  title: string;
  description: string;
  image?: BlogPost['image'];
  nav?: string;
  body: string;
};

let blogPosts: Promise<(BlogPost & { render: () => string })[]> | undefined;

// The same module as the in-app blog, loaded through Vite for its `?raw` and `import.meta.glob` imports.
function loadPosts() {
  blogPosts ??= runnerImport<{
    posts: BlogPost[];
    parsePost: (markdown: string) => string;
  }>('./src/blog/posts.ts', {
    configFile: false,
    logLevel: 'error',
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  }).then(({ module }) =>
    module.posts.map((post) => ({
      ...post,
      render: () => module.parsePost(post.markdown),
    })),
  );
  return blogPosts;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  );

// Relative links only, so the page works from any path, IPFS gateways included.
function renderPage(fileName: string, css: string, page: BlogPage) {
  const root = '../'.repeat(fileName.split('/').length - 1);
  const meta = (key: string, value: string) =>
    `<meta ${key.startsWith('twitter:') ? 'name' : 'property'}="${key}" content="${escapeHtml(value)}">`;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="referrer" content="no-referrer">
    <!-- No script runs here: the post HTML is unsanitized, and this policy is what makes that safe. -->
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}">
    ${[
      meta('og:type', page.type),
      meta('og:site_name', 'p2pix'),
      meta('og:locale', 'en_US'),
      meta('og:url', `${siteUrl}${fileName.replace(/index\.html$/, '')}`),
      meta('og:title', page.title),
      meta('og:description', page.description),
      ...(page.image
        ? [
            meta('og:image', `${siteUrl}${page.image.path}`),
            meta('og:image:alt', page.image.alt),
            meta('twitter:card', 'summary_large_image'),
            meta('twitter:image', `${siteUrl}${page.image.path}`),
          ]
        : []),
    ].join('\n    ')}
    <link rel="icon" href="${root}p2pix.svg" type="image/svg+xml">
    <link rel="stylesheet" href="${root}${css}">
  </head>
  <body>
    <main>
      <nav><a href="${root}#/">p2pix</a>${page.nav ?? ''}</nav>
      <article>
${page.body}
      </article>
    </main>
  </body>
</html>
`;
}

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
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
    // Each post is also a plain HTML page under blog/: link previewers get its own card,
    // and it reads without JavaScript. Generated from src/blog/posts.ts; nothing to keep in sync.
    {
      name: 'blog-static',
      apply: 'build',
      async generateBundle() {
        const posts = await loadPosts();
        const css = this.getFileName(
          this.emitFile({
            type: 'asset',
            name: 'blog.css',
            source: readFileSync(
              new URL('./src/blog/static.css', import.meta.url),
            ),
          }),
        );
        const emitPage = (fileName: string, page: BlogPage) =>
          this.emitFile({
            type: 'asset',
            fileName,
            source: renderPage(fileName, css, page),
          });
        emitPage('blog/index.html', {
          type: 'website',
          title: 'p2pix blog',
          description:
            'How p2pix works, what it trusts and what comes next, written down in the open.',
          body: `<h1>Blog</h1>
${posts
  .map(
    (post) => `<section class="card">
  <p class="meta"><span class="tag">${escapeHtml(post.tag)}</span> ${escapeHtml(post.date)}</p>
  <h2><a href="${post.slug}/">${escapeHtml(post.title)}</a></h2>
  <p>${escapeHtml(post.summary)}</p>
  <p class="meta">${escapeHtml(post.authors)} · ${post.minutes} min read</p>
</section>`,
  )
  .join('\n')}`,
        });
        posts.forEach((post) =>
          emitPage(`blog/${post.slug}/index.html`, {
            type: 'article',
            title: post.title,
            description: post.summary,
            image: post.image,
            nav: '<a href="../">← All posts</a>',
            body: `<p class="meta"><span class="tag">${escapeHtml(post.tag)}</span> ${post.minutes} min read</p>
<h1>${escapeHtml(post.title)}</h1>
<p class="meta">${escapeHtml(post.authors)} · ${escapeHtml(post.date)}</p>
<div class="prose">${post.render()}</div>`,
          }),
        );
      },
    },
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

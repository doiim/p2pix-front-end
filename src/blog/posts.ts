import { Marked, Renderer, type Tokens } from 'marked';
import { renderMarkdown } from '@/utils/markdown';
import whitePaper from './white-paper.md?raw';

// Figures are SVG files beside the .md, inlined so their text takes the page font.
const figures = import.meta.glob<string>('./**/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const parser = new Marked({
  gfm: true,
  renderer: {
    // Post links cite outside sources: new tab and no Referer, like the app's other external links.
    link(token: Tokens.Link) {
      return Renderer.prototype.link
        .call(this, token)
        .replace('<a ', '<a target="_blank" rel="noreferrer" ');
    },
    image(token: Tokens.Image) {
      const svg = figures[`./${token.href}`];
      if (!svg) throw new Error(`[blog] no figure at ${token.href}`);
      return `<span class="figure">${svg}</span>`;
    },
  },
});

export const posts = [
  {
    slug: 'white-paper',
    tag: 'White paper',
    title:
      'p2pix: Decentralized and Trustless Peer-to-Peer Bridge Between Crypto and Fiat',
    authors: 'zkTLS · Futarchy · doiim · p2pix.co',
    date: 'Oct 26, 2026',
    summary:
      'A peer-to-peer exchange of reais and crypto: using Brazil’s fiat currency on its payment system called Pix, a buyer pays a seller using their bank accounts and receives tokens from an escrow smart contract without a centralized exchange, a custodian or any kind of platform or middleman that can freeze or seize funds from either side. p2pix removes counterparty risk and the need for trust between the peers trading.',
    image: {
      path: 'blog/white-paper.png',
      alt: 'p2pix white paper: every existing route has a party that can freeze or lie about the fiat leg',
    },
    markdown: whitePaper,
  },
].map((post) => ({
  ...post,
  minutes: Math.max(1, Math.round(post.markdown.split(/\s+/).length / 240)),
}));

/** A post's raw HTML, unsanitized: for the build's static pages, whose CSP runs no script. Throws on a missing figure. */
export const parsePost = (markdown: string): string =>
  parser.parse(markdown, { async: false });

/** A post's HTML for `v-html`, rendered only when the post opens. Throws on a missing figure. */
export const renderPost = (markdown: string): string =>
  // DOMPurify drops `target` by default; the link renderer always pairs it with rel="noreferrer".
  renderMarkdown(markdown, parser, { ADD_ATTR: ['target'] });

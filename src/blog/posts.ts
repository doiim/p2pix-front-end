import { marked } from 'marked';
import whitePaper from './white-paper.md?raw';

// Markdown images name files beside the .md; Vite turns each into its built URL.
const images = import.meta.glob<string>('./**/*.png', {
  eager: true,
  import: 'default',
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
    markdown: whitePaper,
  },
].map((post) => ({
  ...post,
  minutes: Math.round(post.markdown.split(/\s+/).length / 240),
  html: marked
    .parse(post.markdown, {
      async: false,
      walkTokens: (token) => {
        if (token.type === 'image') token.href = images[`./${token.href}`];
      },
    })
    // Post links cite outside sources: new tab and no Referer, like the app's other external links.
    .replaceAll('<a href=', '<a target="_blank" rel="noreferrer" href='),
}));

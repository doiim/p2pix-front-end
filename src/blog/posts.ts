import { Marked, Renderer, type Tokens } from 'marked';
import { renderMarkdown } from '@/utils/markdown';
import whitePaper from './white-paper.md?raw';

// Figures are SVG files beside the .md, inlined so their text takes the page font.
// The link preview cards in ./cards/ are drawn at build and stay out of the bundle.
const figures = import.meta.glob<string>(['./**/*.svg', '!./cards/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
});

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const parser = new Marked({
  gfm: true,
  renderer: {
    // Section headings carry the ids the post's section list points to, and their number apart.
    heading(token: Tokens.Heading) {
      const html = Renderer.prototype.heading.call(this, token);
      return token.depth === 2
        ? html
            .replace('<h2>', `<h2 id="${slug(token.text)}">`)
            .replace(/">(\d+)\. /, '"><span class="num">$1</span> ')
        : html;
    },
    // A figure's caption is the paragraph under it: "***Figure N.* …**".
    paragraph(token: Tokens.Paragraph) {
      const html = Renderer.prototype.paragraph.call(this, token);
      return /^\*{3}Figure \d+\.\*/.test(token.raw)
        ? html.replace('<p>', '<p class="caption">')
        : html;
    },
    // A table sits in a wrapper, the card that scrolls if it must; number columns align right, and
    // each cell carries its column's heading, which a phone shows when it stacks the rows of a wide
    // table (three or more columns, a cell over 30 characters).
    table(token: Tokens.Table) {
      const numeric = token.header.map((_, column) =>
        token.rows.every((row) => /^[\d\s,.%+]*$/.test(row[column].text)),
      );
      const wide =
        token.header.length > 2 &&
        token.rows.flat().some((cell) => cell.text.length > 30);
      const row = (cells: Tokens.TableCell[], tag: 'th' | 'td') =>
        `<tr>${cells
          .map((cell, column) => {
            const align = numeric[column] ? ' class="num"' : '';
            const label =
              tag === 'td'
                ? ` data-label="${token.header[column].text.replace(/"/g, '&quot;')}"`
                : '';
            return `<${tag}${align}${label}>${this.parser.parseInline(cell.tokens)}</${tag}>`;
          })
          .join('')}</tr>`;
      return `<div class="table${wide ? ' wide' : ''}"><table><thead>${row(token.header, 'th')}</thead><tbody>${token.rows.map((cells) => row(cells, 'td')).join('')}</tbody></table></div>`;
    },
    // Post links cite outside sources: new tab and no Referer, like the app's other external links.
    link(token: Tokens.Link) {
      return Renderer.prototype.link
        .call(this, token)
        .replace('<a ', '<a target="_blank" rel="noreferrer" ');
    },
    image(token: Tokens.Image) {
      const svg = figures[`./${token.href}`];
      if (!svg) throw new Error(`[blog] no figure at ${token.href}`);
      // A drawing's first line is its headline: lifted out as page text, which keeps its size on
      // a phone, and the drawing starts just below where that line was.
      const head = svg.match(
        /<text [^>]*?y="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/,
      );
      if (!head) throw new Error(`[blog] no headline in ${token.href}`);
      const top = [...head[2].matchAll(/dy="([\d.]+)"/g)].reduce(
        (y, dy) => y + Number(dy[1]),
        Number(head[1]) + 8,
      );
      const drawing = svg
        .replace(head[0], '')
        .replace(
          /viewBox="0 0 (\d+) (\d+)"/,
          (_, width, height) =>
            `viewBox="0 ${top} ${width} ${Number(height) - top}"`,
        );
      const headline = head[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      return `<span class="figure"><span class="figure-title">${headline.trim()}</span>${drawing}</span>`;
    },
  },
});

/** The blog index's preview and intro; the view and the build read the same copy. */
export const blogIndex = {
  title: 'p2pix blog',
  description:
    'How p2pix works, what it trusts and what comes next, written down in the open.',
};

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
    pdf: 'blog/p2pix-white-paper.pdf',
    // The link preview, src/blog/cards/post.svg: the build draws it as blog/<slug>.png.
    card: {
      headline: 'White paper',
      claim: ['How p2pix works, what it trusts', 'and what comes next.'],
      alt: 'p2pix white paper title card: the p2pix logo, “White paper — How p2pix works, what it trusts and what comes next”, and the orange p2pix bridge mark',
    },
    markdown: whitePaper,
  },
].map((post) => ({
  ...post,
  minutes: Math.max(1, Math.round(post.markdown.split(/\s+/).length / 240)),
}));

/** A post's HTML for `v-html`, rendered only when the post opens. Throws on a missing figure. */
export const renderPost = (markdown: string): string =>
  // DOMPurify drops `target` by default; the link renderer always pairs it with rel="noreferrer".
  renderMarkdown(markdown, parser, { ADD_ATTR: ['target'] });

/** A post's section list: its `##` headings, each with its number apart from its title. */
export const sections = (markdown: string) =>
  parser
    .lexer(markdown)
    .filter(
      (token): token is Tokens.Heading =>
        token.type === 'heading' && token.depth === 2,
    )
    .map((token) => ({
      id: slug(token.text),
      number: token.text.match(/^(\d+)\. /)?.[1],
      title: token.text.replace(/^\d+\. /, ''),
    }));

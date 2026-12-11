import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Link preview cards are SVG templates beside this file, drawn to PNG when the build writes dist/.
 * Build-only: vite.config.ts is the one caller, and nothing here reaches the app's bundle.
 */

type CardText = Record<string, string | readonly string[]>;

/** The home's card (site.svg), in the site's language. */
export const siteCard = {
  headline: ['Adquira cripto com', 'apenas um Pix'],
  buy: 'Comprar',
  sell: 'Vender',
  amount: '20',
  token: 'USDT',
  quote: '~ R$ 123,26',
  button: 'Conectar carteira',
  subtitle: [
    'Digite um valor, confira a oferta, conecte sua carteira e receba',
    'os tokens após realizar o Pix',
  ],
} satisfies CardText;

// Only the committed fonts, never a system font: the text does not depend on the machine that builds.
const fontFiles = [
  'Inter-Regular',
  'Inter-Medium',
  'Inter-SemiBold',
  'Inter-ExtraBold',
  'InterDisplay-ExtraBold',
].map((name) => fileURLToPath(new URL(`./fonts/${name}.ttf`, import.meta.url)));

/** Fills a template's `{{key}}` (`{{key.0}}` for a list's first line) and draws it 1200 px wide. */
export const drawCard = async (template: 'site' | 'post', text: CardText) => {
  const lines = new Map(
    Object.entries(text).flatMap(([key, value]): [string, string][] =>
      typeof value === 'string'
        ? [[key, value]]
        : value.map((line, n) => [`${key}.${n}`, line]),
    ),
  );
  const svg = readFileSync(
    new URL(`./${template}.svg`, import.meta.url),
    'utf8',
  ).replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => {
    const line = lines.get(key);
    if (line === undefined)
      throw new Error(
        `[cards] ${template}.svg has {{${key}}}, the card does not`,
      );
    return line.replace(
      /[&<>]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c,
    );
  });
  // Native code, loaded only when a card is drawn: the dev server and tests never need it.
  const { Resvg } = await import('@resvg/resvg-js');
  const image = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false },
    fitTo: { mode: 'width', value: 1200 },
  }).render();
  return { png: image.asPng(), width: image.width, height: image.height };
};

import type { Plugin } from 'vite';

/**
 * Content-Security-Policy as the first `<meta>` of the built `index.html`, so
 * it applies on any static host, IPFS gateways that drop response headers
 * included. `script-src 'self'` is the load-bearing directive: no inline,
 * injected or third-party script runs. Frames are limited to the two
 * providers that render one: Magic (login) and WalletConnect Verify.
 * `connect-src` stays open to any https/wss origin for now.
 *
 * A `<meta>` policy cannot carry `frame-ancestors` or reporting directives;
 * those belong in the gateway's response headers. Build-only: the dev server
 * injects inline HMR code.
 */
const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  'frame-src https://auth.magic.link https://verify.walletconnect.org https://verify.walletconnect.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const cspPlugin = (): Plugin => ({
  name: 'p2pix-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => {
      // A meta policy covers only what is parsed after it: right after the
      // charset, before any <script> or <link>.
      const charset = /<meta charset="[^"]*">/i.exec(html)?.[0];
      if (!charset) throw new Error('[csp] index.html has no <meta charset>');
      return html.replace(
        charset,
        `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
      );
    },
  },
});

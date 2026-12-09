import type { Plugin } from 'vite';

/**
 * Content-Security-Policy as the first `<meta>` of the built `index.html`, so
 * it applies on any static host, IPFS gateways that drop response headers
 * included. `script-src 'self'` is the load-bearing directive: no inline or
 * foreign-origin script runs. On a shared IPFS gateway `'self'` is the
 * gateway's origin, so anything else it serves is same-origin too. Frames are
 * limited to the two providers that render one: Magic (login) and
 * WalletConnect Verify. `connect-src` stays open to any https/wss origin for now.
 *
 * A `<meta>` policy cannot carry `frame-ancestors` or reporting directives;
 * those belong in the gateway's response headers. Build-only: the dev server
 * injects inline HMR code. CI checks the built HTML against `POLICY`.
 */
export const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // Blocks static style attributes, v-html markup included; Vue's :style
  // bindings write through CSSOM, which the policy does not cover.
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  'frame-src https://auth.magic.link https://verify.walletconnect.org https://verify.walletconnect.com',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export const cspPlugin = (): Plugin => ({
  name: 'p2pix-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => {
      // A meta policy covers only what is parsed after it: right after the
      // charset, before any other tag (CI checks nothing else precedes it).
      const charset = /<meta\s+charset[^>]*>/i.exec(html)?.[0];
      if (!charset) throw new Error('[csp] index.html has no <meta charset>');
      return html.replace(
        charset,
        `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
      );
    },
  },
});

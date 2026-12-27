import { createHash } from 'node:crypto';

import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/** Only the pictures of the cards come from another server, and the browser makes sure of it. */
function contentPolicy(html: string): string {
  // The page has one short script of its own, which chooses the theme before anything is drawn.
  const ownScripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)]
    .map(([, script]) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`);
  return [
    "default-src 'self'",
    // The second word is for WebAssembly.
    ["script-src 'self' 'wasm-unsafe-eval'", ...ownScripts].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://art.hearthstonejson.com",
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');
}

/** Only for the finished site: the development server puts scripts into the page itself. */
function addContentPolicy(): Plugin {
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: {
      // After all other changes of the page.
      order: 'post',
      handler: (html) => [{
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy(html) },
        injectTo: 'head-prepend',
      }],
    },
  };
}

export default defineConfig({
  base: '/tavern-ledger/',
  plugins: [preact(), addContentPolicy()],
  worker: { format: 'es' },
  build: {
    // Vite writes small files into the program as `data:` addresses, and the policy does not let the page read these.
    assetsInlineLimit: (path) => (path.endsWith('.json') ? false : undefined),
  },
});

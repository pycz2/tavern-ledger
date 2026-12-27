import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/** The site takes nothing from other servers, and the browser makes sure of it. */
const CONTENT_POLICY = [
  "default-src 'self'",
  // The second word is for WebAssembly.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

/** Only for the finished site: the development server puts scripts into the page itself. */
function contentPolicy(): Plugin {
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_POLICY },
      injectTo: 'head-prepend',
    }],
  };
}

export default defineConfig({
  base: '/tavern-ledger/',
  plugins: [preact(), contentPolicy()],
  worker: { format: 'es' },
  build: {
    // Vite writes small files into the program as `data:` addresses, and the policy does not let the page read these.
    assetsInlineLimit: (path) => (path.endsWith('.json') ? false : undefined),
  },
});

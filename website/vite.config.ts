import { cloudflare } from '@cloudflare/vite-plugin';
import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

import { appSources } from './appSources.ts';

export default defineConfig({
  plugins: [appSources(), cloudflare({ viteEnvironment: { name: 'ssr' } }), reactRouter()],
  // A small font would become a `data:` address, which the pages' policy does not let in.
  build: { assetsInlineLimit: 0 },
  // The dev server hands out files of this folder alone unless told of the app's.
  server: { fs: { allow: ['.', '../src'] } },
  // The Worker reads its whole code at each start.
  environments: { ssr: { build: { minify: true } } },
});

import { defineConfig } from 'vitest/config';

import { appSources } from './appSources.ts';

export default defineConfig({
  plugins: [appSources()],
  test: {
    globalSetup: './test/server.ts',
    include: ['app/**/*.test.ts', 'test/**/*.test.ts', 'scripts/**/*.test.ts', '*.test.ts'],
  },
});

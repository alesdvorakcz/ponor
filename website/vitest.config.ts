import { defineConfig } from 'vitest/config';

import { appSources } from './appSources.ts';

export default defineConfig({
  plugins: [appSources()],
  test: { include: ['app/**/*.test.ts', 'test/**/*.test.ts', '*.test.ts'] },
});

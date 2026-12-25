import { fileURLToPath } from 'node:url';

import { createBuilder } from 'vite';
import type { TestProject } from 'vitest/node';
import { unstable_startWorker } from 'wrangler';

import { FAKE_KEY, fakeCatalogue } from './fakeCatalogue';

declare module 'vitest' {
  export interface ProvidedContext {
    website: string;
    catalogue: string;
  }
}

const root = fileURLToPath(new URL('../', import.meta.url));

/**
 * Builds the website as it is deployed and runs the built Worker in Cloudflare's own runtime, with a
 * fake Supabase behind it, both on free ports. Once for the whole run, stopped at its end.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  // Vitest says `test`, and React would come in its developers' build, which is not what is deployed.
  process.env.NODE_ENV = 'production';
  const builder = await createBuilder({ root, configFile: `${root}vite.config.ts`, logLevel: 'error', mode: 'production' });
  await builder.buildApp();
  process.env.NODE_ENV = 'test';

  const catalogue = await fakeCatalogue();
  const worker = await unstable_startWorker({
    config: `${root}build/server/wrangler.json`,
    bindings: {
      SUPABASE_URL: { type: 'plain_text', value: catalogue.url },
      SUPABASE_ANON_KEY: { type: 'plain_text', value: FAKE_KEY },
    },
    dev: { server: { port: 0 }, inspector: false, watch: false, logLevel: 'error' },
  });
  await worker.ready;

  project.provide('website', (await worker.url).origin);
  project.provide('catalogue', catalogue.url);
  return async () => {
    await worker.dispose();
    await catalogue.stop();
  };
}

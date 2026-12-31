import { fileURLToPath } from 'node:url';

import { createBuilder } from 'vite';
import type { TestProject } from 'vitest/node';
import { unstable_startWorker } from 'wrangler';

import { FAKE_KEY, fakeCatalogue } from './fakeCatalogue';

declare module 'vitest' {
  export interface ProvidedContext {
    website: string;
    /** The same Worker as a pull request's preview is put up (`.github/workflows/website.yml`). */
    preview: string;
    /** The same Worker with a catalogue that answers nothing but errors. */
    asleep: string;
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
  const start = (more: Record<string, string>) =>
    unstable_startWorker({
      config: `${root}build/server/wrangler.json`,
      bindings: Object.fromEntries(
        Object.entries({ SUPABASE_URL: catalogue.url, SUPABASE_ANON_KEY: FAKE_KEY, ...more }).map(([name, value]) => [name, { type: 'plain_text' as const, value }]),
      ),
      // Nothing is written to a folder, which both would write into at once.
      dev: { server: { port: 0 }, inspector: false, watch: false, logLevel: 'error', persist: false },
    });
  const website = await start({});
  await website.ready;
  const preview = await start({ PREVIEW: '1' });
  await preview.ready;
  const asleep = await start({ SUPABASE_URL: `${catalogue.url}/asleep` });
  await asleep.ready;

  project.provide('website', (await website.url).origin);
  project.provide('preview', (await preview.url).origin);
  project.provide('asleep', (await asleep.url).origin);
  project.provide('catalogue', catalogue.url);
  return async () => {
    await asleep.dispose();
    await preview.dispose();
    await website.dispose();
    await catalogue.stop();
  };
}

// The integration tests' database: a throwaway Postgres with files 1–9 applied, named by
// PONOR_TEST_DATABASE_URL. Without it those tests are skipped (CI has none). They share it, so run
// them one file at a time: `node --test --test-concurrency=1 'scripts/catalogue/*.test.mjs'`.
import pg from 'pg';

import { connectionConfig } from './db.mjs';

export const DB = process.env.PONOR_TEST_DATABASE_URL;

/** node:test options for a test that needs the database. */
export const integration = { skip: DB ? false : 'PONOR_TEST_DATABASE_URL is not set' };

/** A connected client on an emptied catalogue, with no test marker. Never point it at a real project. */
export const freshCatalogue = async () => {
  const config = connectionConfig({ PONOR_DATABASE_URL: DB });
  if (!['localhost', '127.0.0.1', '::1'].includes(config.host)) {
    throw new Error('PONOR_TEST_DATABASE_URL must name a local throwaway database: these tests empty it');
  }
  const client = new pg.Client(config);
  await client.connect();
  await client.query(`truncate public.dive_sites, public.dive_centers, public.dive_regions, public.catalogue_provenance,
    public.dive_site_details, public.dive_site_facts, public.dive_site_review_notes, public.site_edits,
    public.site_duplicate_suspicions, public.center_edits, public.contributors, public.dives cascade`);
  await client.query('drop table if exists public.ponor_test_project');
  return client;
};

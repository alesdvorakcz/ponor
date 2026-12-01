// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { describeError, formatList, formatSummary } from './summary.mjs';

const emptyPlan = () => ({
  inserts: [],
  updates: [],
  provenance: [],
  layers: [],
  listed: {
    keptCorrections: [],
    bothChanged: [],
    osmUnderResearch: [],
    vanished: [],
    kindChanged: [],
    missingPlace: [],
    skippedNo: [],
    skippedWreck: [],
    hiddenByResearch: [],
  },
  counts: { dive_sites: { inserted: 2, updated: 1, unchanged: 3 }, dive_centers: { inserted: 0, updated: 0, unchanged: 4 } },
});

const built = { desired: [], skipped: { unnamed: 1, noPosition: 0 }, researchWithoutSite: [], noCountry: 2 };
const regionPlan = { upserts: [], retire: [], stillReferenced: [] };

test('a dry run says nothing was written; a write does not', () => {
  const dry = formatSummary({ plan: emptyPlan(), regionPlan, built, researchFiles: 5, osmAsOf: '2026-12-01T00:00:00Z', write: false });
  assert.match(dry, /Dry run — nothing written\. Run again with --write to apply\./);
  assert.match(dry, /dive_sites: 2 new, 1 updated, 3 unchanged/);
  assert.match(dry, /Research results read: 5/);
  assert.match(dry, /without a country: 2/);
  const written = formatSummary({ plan: emptyPlan(), regionPlan, built, researchFiles: 5, osmAsOf: null, write: true });
  assert.doesNotMatch(written, /Dry run/);
});

test('a long list shows twenty and says how many more', () => {
  const items = Array.from({ length: 25 }, (_, i) => ({ id: `id-${i}`, sourceId: `node/${i}`, field: 'max_depth_m' }));
  const text = formatList('kept corrections', items);
  assert.match(text, /kept corrections \(25\)/);
  assert.match(text, /id-19 node\/19 max_depth_m/);
  assert.doesNotMatch(text, /id-20 /);
  assert.match(text, /… and 5 more/);
  assert.equal(formatList('nothing', []), '');
});

test('a connection error names its code and nothing it was told', () => {
  const error = Object.assign(new Error('password authentication failed for user "postgres.someref"'), { code: '28P01' });
  const text = describeError(error, { connected: false });
  assert.match(text, /28P01/);
  assert.doesNotMatch(text, /someref/);
  const dns = Object.assign(new Error('getaddrinfo ENOTFOUND db.someref.supabase.co'), { code: 'ENOTFOUND' });
  assert.doesNotMatch(describeError(dns, { connected: false }), /someref/);
  const sql = Object.assign(new Error('column "fact_key" of relation "dive_site_facts" does not exist'), { code: '42703' });
  assert.match(describeError(sql, { connected: true }), /fact_key/);
  const auth = Object.assign(new Error('role "postgres.someref" is not permitted'), { code: '28000' });
  assert.doesNotMatch(describeError(auth, { connected: true }), /someref/);
});

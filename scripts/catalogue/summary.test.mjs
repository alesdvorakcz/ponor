// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { describeError, formatList, formatSummary } from './summary.mjs';

const emptyPlan = () => ({
  inserts: [],
  updates: [],
  provenance: [],
  layers: [],
  suggestions: [],
  marks: [],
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
  counts: { noRegion: 7, divers: { filled: 0, unchanged: 0, inReview: 0 }, dive_sites: { inserted: 2, updated: 1, unchanged: 3 }, dive_centers: { inserted: 0, updated: 0, unchanged: 4 } },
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

test('the report counts sites without a region and lists those research put in another one', () => {
  const plan = emptyPlan();
  plan.listed.regionByResearch = [{ id: 'id-7', sourceId: 'node/7' }];
  const text = formatSummary({ plan, regionPlan, built, researchFiles: 5, osmAsOf: null, write: false });
  assert.match(text, /without a region: 7/);
  assert.match(text, /region from research[^\n]*\(1\):\n {4}id-7 node\/7/);
});

test('the report names the places research renamed, with the old and the new name', () => {
  const plan = emptyPlan();
  plan.listed.renamedByResearch = [{ id: 'id-7', sourceId: 'node/7', from: 'Cannon Ref', to: 'Cannon\u001b[31m Reef' }];
  const text = formatSummary({ plan, regionPlan, built, researchFiles: 5, osmAsOf: null, write: false });
  assert.match(text, /name corrected by research[^\n]*\(1\):\n {4}id-7 node\/7 "Cannon Ref" → "Cannon\\u001b\[31m Reef"/);
});

test('the report counts the other sources’ sites, and lists what waits, was joined or is to be merged', () => {
  const plan = emptyPlan();
  Object.assign(plan.listed, {
    joined: Array.from({ length: 25 }, (_, i) => ({ id: `id-1${i}`, sourceId: 'node/1', newSourceId: 'wikidata_Q1', from: 'Kelpstone', to: 'Kelpstone Wreck' })),
    banAside: [{ id: 'id-1', sourceId: 'node/1', newSourceId: 'wikidata_Q1' }],
    idTaken: [{ id: 'id-7', sourceId: 'wikidata_Q7' }],
    waitingSamePlace: Array.from({ length: 25 }, (_, i) => ({ id: `id-2${i}`, sourceId: 'wikidata_Q2', newSourceId: 'node/2', from: 'Kelp', to: 'Kelp', why: 'near, 1100 m' })),
    samePlaceTwice: [{ id: 'id-3', sourceId: 'wikidata_Q3', newSourceId: 'node/3' }],
    waitingUnclear: ['wikidata_Q4'],
    leftTheList: [{ id: 'id-5', sourceId: 'wikidata_Q5' }],
    answersUnused: [{ id: 'id-6', sourceId: 'node/6', why: 'same_place: yes' }],
  });
  const text = formatSummary({ plan, regionPlan, built: { ...built, others: [{}, {}] }, researchFiles: 5, osmAsOf: null, write: false });
  assert.match(text, /^Other sources: 2 sites$/m);
  // Every one: once written, no run takes a join back, so the owner has to see it before.
  assert.match(text, /one place from two sources[^\n]*\(25\):\n {4}id-10 node\/1 → wikidata_Q1 "Kelpstone" → "Kelpstone Wreck"/);
  assert.match(text, /id-124 node\/1/);
  assert.match(text, /diving is prohibited[^\n]*\(1\):\n {4}id-1 node\/1 → wikidata_Q1/);
  assert.match(text, /id is taken[^\n]*\(1\):\n {4}id-7 wikidata_Q7/);
  assert.match(text, /the same place or two\?[^\n]*\(25\):\n {4}id-20 wikidata_Q2 → node\/2 "Kelp" → "Kelp" — near, 1100 m/);
  assert.match(text, /id-224 wikidata_Q2/);
  assert.match(text, /merge them \(1\):\n {4}id-3 wikidata_Q3 → node\/3/);
  assert.match(text, /places of other sources not imported[^\n]*\(1\):\n {4}wikidata_Q4/);
  assert.match(text, /gone from the list[^\n]*\(1\):\n {4}id-5 wikidata_Q5/);
  assert.match(text, /answers that changed nothing[^\n]*\(1\):\n {4}id-6 node\/6 — same_place: yes/);
  assert.doesNotMatch(formatSummary({ plan: emptyPlan(), regionPlan, built, researchFiles: 5, osmAsOf: null, write: false }), /Other sources/);
});

test('every place the run would merge is in the report, before it is written', () => {
  const plan = emptyPlan();
  plan.merges = Array.from({ length: 25 }, (_, i) => ({ id: `id-1${i}`, into: 'id-2' }));
  plan.listed.mergedByOwner = plan.merges.map(({ id }) => ({ id, sourceId: 'node/1', newSourceId: 'way/2', from: 'Kelpstone', to: 'Kelpstone Reef' }));
  plan.listed.twinLeftOut = [{ sourceId: 'node/3', newSourceId: 'way/2' }];
  const text = formatSummary({ plan, regionPlan, built, researchFiles: 5, osmAsOf: null, write: false });
  assert.match(text, /^Places to merge on the owner’s word: 25$/m);
  assert.match(text, /the first is merged into the second[^\n]*\(25\):\n {4}id-10 node\/1 → way\/2 "Kelpstone" → "Kelpstone Reef"/);
  assert.match(text, /id-124 node\/1/);
  assert.match(text, /not imported — one with another place[^\n]*\(1\):\n {4}node\/3 → way\/2/);
  assert.doesNotMatch(formatSummary({ plan: emptyPlan(), regionPlan, built, researchFiles: 5, osmAsOf: null, write: false }), /to merge/);
});

test('the report counts suggestions and the list titles say filed', () => {
  const plan = emptyPlan();
  plan.suggestions = [
    { table: 'dive_sites', placeId: 'id-1', sourceKey: 'node/1', fields: { max_depth_m: 35 } },
    { table: 'dive_sites', placeId: 'id-3', sourceKey: 'node/3', fields: { name: 'Cannon Bay' } },
  ];
  plan.listed.bothChanged = [
    { id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' },
    { id: 'id-2', sourceId: 'node/2', field: 'region_id', held: true },
  ];
  plan.listed.osmUnderResearch = [{ id: 'id-3', sourceId: 'node/3', field: 'name' }];
  const text = formatSummary({ plan, regionPlan, built, researchFiles: 5, osmAsOf: null, write: false });
  assert.match(text, /^Suggestions to file in the review queue: 2$/m);
  assert.match(text, /both changed — ours kept; the source’s value filed as a suggestion \(2\):\n {4}id-1 node\/1 max_depth_m\n {4}id-2 node\/2 region_id — held/);
  assert.match(text, /OSM changed under a value research set — kept; OSM’s value filed as a suggestion \(1\):\n {4}id-3 node\/3 name\n/);
  assert.doesNotMatch(text, /#54/);
  assert.match(formatSummary({ plan: emptyPlan(), regionPlan, built, researchFiles: 5, osmAsOf: null, write: false }), /review queue: 0/);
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
  // pg's DatabaseError carries the server's severity; that is what marks an error as the database's.
  const sql = Object.assign(new Error('column "fact_key" of relation "dive_site_facts" does not exist'), { code: '42703', severity: 'ERROR' });
  assert.match(describeError(sql, { connected: true }), /fact_key/);
  const auth = Object.assign(new Error('role "postgres.someref" is not permitted'), { code: '28000' });
  assert.doesNotMatch(describeError(auth, { connected: true }), /someref/);
});

test('the run’s own refusals are not blamed on the database', () => {
  const ours = new Error('the catalogue changed since this run read it (an edit, or another import), so nothing was written: run it again');
  assert.equal(describeError(ours, { connected: true }), `The run stopped: ${ours.message}`);
});

test('a database error says so, with its code and message', () => {
  const sql = Object.assign(new Error('column "fact_key" of relation "dive_site_facts" does not exist'), { code: '42703', severity: 'ERROR' });
  assert.equal(describeError(sql, { connected: true }), 'The database stopped the run (42703): column "fact_key" of relation "dive_site_facts" does not exist');
});

test('a connection lost during the run names only its code', () => {
  const lost = Object.assign(new Error('read ECONNRESET 10.1.2.3:5432 pooler.someref.example'), { code: 'ECONNRESET' });
  const text = describeError(lost, { connected: true });
  assert.match(text, /ECONNRESET/);
  assert.doesNotMatch(text, /someref|10\.1\.2\.3/);
});

test('a re-key pair reads old place, old key, new key', () => {
  assert.match(formatList('pairs', [{ id: 'id-1', sourceId: 'node/1', newSourceId: 'way/9' }]), /id-1 node\/1 → way\/9/);
});

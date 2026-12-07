// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The import's decisions, run twice and three
// times against an in-memory catalogue (testing.mjs `stateAfter`): no Postgres here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CENTRE_SUGGESTIBLE, SITE_SUGGESTIBLE } from './fields.mjs';
import { planImport } from './plan.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';
import { osmValues, researchValues } from './values.mjs';

const element = (id, tags = {}, kind = 'site') => ({
  type: 'node',
  id,
  lat: 35.9026619,
  lon: 14.5155983,
  tags: { name: `Place ${id}`, ...(kind === 'centre' ? { amenity: 'dive_centre' } : { sport: 'scuba_diving' }), ...tags },
});

/** One desired entry, as buildDesired (import.mjs) makes it. */
const want = (el, kind = 'site', res = null) => {
  const { table, sourceId, values, ownName } = osmValues(el, kind);
  return { table, sourceId, kind, osm: values, research: res ? researchValues(res, new Set(), values, ownName).values : null, result: res };
};

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

const A = '019ad000-0000-7000-8000-0000000000a1';
const B = '019ad000-0000-7000-8000-0000000000b2';

/** Two places the tests move a site between: Malta, where `element` puts it, and Bali. */
const BALI = { latitude: -8.2739, longitude: 115.5926 };
const lookUp = {
  countryAt: ({ latitude }) => (latitude < 0 ? 'ID' : 'MT'),
  regionAt: ({ latitude }, country) => (latitude < 0 && country === 'ID' ? B : A),
};

const run = (desired, state = emptyState()) => planImport(desired, state, ids(), lookUp);

const nothingPlanned = (plan) => {
  assert.deepEqual(plan.inserts, []);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.provenance, []);
  assert.deepEqual(plan.layers, []);
  assert.deepEqual(plan.suggestions, []);
};

const depthSite = (depth, extra = {}) => element(1, { 'scuba_diving:maxdepth': String(depth), ...extra });

test('first run: a place with research is inserted, with both provenance rows and its layers', () => {
  const plan = run([want(element(1), 'site', result())]);
  assert.equal(plan.inserts.length, 1);
  const [insert] = plan.inserts;
  assert.equal(insert.id, 'id-1');
  assert.equal(insert.table, 'dive_sites');
  assert.equal(insert.values.max_depth_m, 16);
  assert.equal(insert.values.research, 'verified');
  assert.deepEqual(
    plan.provenance.map((row) => [row.source, row.source_id, row.place_table, row.place_id]),
    [
      ['osm', 'node/1', 'dive_sites', 'id-1'],
      ['research', 'node/1', 'dive_sites', 'id-1'],
    ],
  );
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.layers[0].siteId, 'id-1');
  assert.ok(plan.layers[0].details && plan.layers[0].facts.length === 1 && plan.layers[0].notes.length === 1);
  assert.deepEqual(plan.counts.dive_sites, { inserted: 1, updated: 0, unchanged: 0 });
});

test('a second run with the same inputs plans nothing, over a re-read point and a cut list', () => {
  const twelve = Array.from({ length: 12 }, (_, i) => `Other ${i}`).join(';');
  const desired = [want(element(1, { alt_name: twelve }), 'site', result()), want(element(2, {}, 'centre'), 'centre')];
  const first = run(desired);
  assert.equal(first.inserts[0].values.alt_names.length, 10);
  const state = stateAfter(first);
  state.places.get('id-1').values.location.latitude += 1e-12; // PostGIS hands back a double
  const second = run(desired, state);
  nothingPlanned(second);
  assert.deepEqual(second.counts.dive_sites, { inserted: 0, updated: 0, unchanged: 1 });
  assert.deepEqual(second.counts.dive_centers, { inserted: 0, updated: 0, unchanged: 1 });
});

test('an untouched field takes the source’s new value, and its last value advances', () => {
  const state = stateAfter(run([want(depthSite(30))]));
  const plan = run([want(depthSite(35))], state);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].values.max_depth_m, 35);
  assert.equal(plan.provenance[0].last_values.max_depth_m, 35);
  assert.deepEqual(plan.listed.keptCorrections, []);
});

test('a corrected field is kept and listed while the source is unchanged', () => {
  const state = stateAfter(run([want(depthSite(30))]));
  state.places.get('id-1').values.max_depth_m = 32;
  const plan = run([want(depthSite(30))], state);
  nothingPlanned(plan);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
});

/** The one suggestion a run files on place `placeId`, as plan.suggestions holds it. */
const filed = (fields, { table = 'dive_sites', placeId = 'id-1', sourceKey = 'node/1' } = {}) => ({ table, placeId, sourceKey, fields });

test('a both-changed field is filed as a suggestion with the sources’ value', () => {
  const state = stateAfter(run([want(depthSite(30, { description: 'old' }))]));
  state.places.get('id-1').values.max_depth_m = 32;
  const plan = run([want(depthSite(35, { description: 'new' }))], state);
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  assert.deepEqual(plan.suggestions, [filed({ max_depth_m: 35 })]);
  assert.equal(plan.updates[0].values.max_depth_m, 32);
  assert.equal(plan.updates[0].values.description, 'new');

  // The sources' value is the one the run would have written: research's, where research decides it.
  const researched = stateAfter(run([want(depthSite(30), 'site', result())]));
  researched.places.get('id-1').values.max_depth_m = 18;
  const newer = result({ compact: { ...result().compact, max_depth_m: 20 }, researched_at: '2026-12-03T00:00:00.000Z' });
  assert.deepEqual(run([want(depthSite(30), 'site', newer)], researched).suggestions, [filed({ max_depth_m: 20 })]);

  // A centre's goes the same way, to its own queue.
  const centre = (website) => want(element(2, { website }, 'centre'), 'centre');
  const centres = stateAfter(run([centre('https://a.example')]));
  centres.places.get('id-1').values.website = 'https://ours.example';
  assert.deepEqual(run([centre('https://b.example')], centres).suggestions, [
    filed({ website: 'https://b.example' }, { table: 'dive_centers', sourceKey: 'node/2' }),
  ]);
});

test('when the source comes round to our correction, nothing is listed and the last value advances', () => {
  const state = stateAfter(run([want(depthSite(30))]));
  state.places.get('id-1').values.max_depth_m = 32;
  const plan = run([want(depthSite(32))], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.keptCorrections, []);
  assert.deepEqual(plan.listed.bothChanged, []);
  assert.equal(plan.provenance[0].last_values.max_depth_m, 32);
});

test('an OSM change under a research value is filed with OSM’s value', () => {
  const state = stateAfter(run([want(depthSite(30), 'site', result())]));
  assert.equal(state.places.get('id-1').values.max_depth_m, 16);
  const plan = run([want(depthSite(35), 'site', result())], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.osmUnderResearch, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  assert.deepEqual(plan.suggestions, [filed({ max_depth_m: 35 })]);

  // A corrected name OSM changed since: OSM's new name, at the first import and on a place imported before.
  const renamed = [want(siteNamed('Cannon Bay'), 'site', corrected('Cannon Reef'))];
  assert.deepEqual(run(renamed).suggestions, [filed({ name: 'Cannon Bay' })]);
  const imported = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))]));
  assert.deepEqual(run(renamed, imported).suggestions, [filed({ name: 'Cannon Bay' })]);
});

test('a mapper dropping the dive-links source under research’s verdict lists nothing', () => {
  const state = stateAfter(run([want(element(1, { source: 'dive-links.com' }), 'site', result())]));
  assert.equal(state.places.get('id-1').values.research, 'verified');
  const plan = run([want(element(1), 'site', result())], state);
  assert.deepEqual(plan.listed.osmUnderResearch, []);
  nothingPlanned({ ...plan, provenance: plan.provenance.filter((row) => row.source !== 'osm') });
  assert.equal(plan.provenance.length, 1); // OSM's last value advances: research, not dive-links, now says what it is
});

const inRegion = (id, res = null, researched = null) => {
  const entry = want(element(1), 'site', res);
  return {
    ...entry,
    osm: { ...entry.osm, region_id: id },
    research: entry.research === null ? null : { ...entry.research, region_id: researched },
  };
};

test('the first region list reaches places imported before it, and a redrawn one moves them', () => {
  const state = stateAfter(run([inRegion(null)]));
  const listed = run([inRegion(A)], state);
  assert.equal(listed.updates[0].values.region_id, A);
  const redrawn = run([inRegion(B)], stateAfter(listed, state));
  assert.equal(redrawn.updates[0].values.region_id, B);
});

test('a region the admin changed stays when the list is redrawn', () => {
  const state = stateAfter(run([inRegion(A)]));
  state.places.get('id-1').values.region_id = B;
  const plan = run([inRegion(null)], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'region_id', held: true }]);
});

test('a site the admin moved takes the country and region of where it is now', () => {
  const first = run([inRegion(A)]);
  const state = stateAfter(first);
  state.places.get('id-1').values.location = BALI;
  const plan = run([inRegion(A)], state);
  assert.deepEqual(plan.updates[0].values.location, BALI);
  assert.equal(plan.updates[0].values.country, 'ID');
  assert.equal(plan.updates[0].values.region_id, B);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'location' }]);
  // … and once that is written, nothing more is.
  nothingPlanned(run([inRegion(A)], stateAfter(plan, state)));
});

test('a moved site keeps the region and the country the admin gave it', () => {
  const C = '019ad000-0000-7000-8000-0000000000c3';
  const state = stateAfter(run([inRegion(A)]));
  Object.assign(state.places.get('id-1').values, { location: BALI, country: 'TL', region_id: C });
  const plan = run([inRegion(A)], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.bothChanged.map((item) => item.field), ['country']);
  assert.deepEqual(plan.listed.keptCorrections.map((item) => item.field), ['location', 'region_id']);
});

test('a moved site whose country the admin corrected is looked up in that country', () => {
  const state = stateAfter(run([inRegion(A)]));
  Object.assign(state.places.get('id-1').values, { location: BALI, country: 'ID' });
  const plan = run([inRegion(A)], state);
  assert.equal(plan.updates[0].values.region_id, B);
  assert.deepEqual(plan.listed.keptCorrections.map((item) => item.field), ['location']);
});

test('a site that was not moved keeps its region whatever its country is corrected to', () => {
  // Off OSM's country the list would give none, or another region, for a place still inside this one.
  const strict = { ...lookUp, regionAt: () => B };
  const again = (state) => planImport([inRegion(A)], state, ids(), strict);
  for (const country of ['CZ', null, 'mt']) {
    const state = stateAfter(run([inRegion(A)]));
    state.places.get('id-1').values.country = country;
    const plan = again(state);
    assert.deepEqual(plan.updates, [], String(country));
    assert.deepEqual(plan.listed.keptCorrections.map((item) => item.field), ['country'], String(country));
    assert.equal(plan.counts.noRegion, 0, String(country));
  }
});

test('a moved site keeps the region research gave it, and is listed', () => {
  const C = '019ad000-0000-7000-8000-0000000000c3';
  const state = stateAfter(run([inRegion(A, result(), C)]));
  state.places.get('id-1').values.location = BALI;
  const plan = run([inRegion(A, result(), C)], state);
  assert.equal(plan.updates[0].values.region_id, C);
  assert.equal(plan.updates[0].values.country, 'ID', 'the country is the position’s, as research never sets one');
  assert.deepEqual(plan.listed.regionByResearch, [{ id: 'id-1', sourceId: 'node/1' }]);
  nothingPlanned(run([inRegion(A, result(), C)], stateAfter(plan, state)));
});

test('a moved site whose country is cleared or not a code is looked up in the country of its position', () => {
  for (const country of [null, 'id', 'Indonesia']) {
    const state = stateAfter(run([inRegion(A)]));
    Object.assign(state.places.get('id-1').values, { location: BALI, country });
    const plan = run([inRegion(A)], state);
    assert.equal(plan.updates[0].values.region_id, B, String(country));
    assert.equal(plan.updates[0].values.country, country, String(country));
  }
});

test('a site the reset puts back where OSM has it gets that place’s region at the next import', () => {
  const first = run([inRegion(A)]);
  let state = stateAfter(first);
  state.places.get('id-1').values.location = BALI;
  state = stateAfter(run([inRegion(A)], state), state);
  assert.equal(state.places.get('id-1').values.region_id, B);
  // reset.mjs writes the sources' last values, position included
  const back = state.provenance.get('osm:node/1').last_values;
  Object.assign(state.places.get('id-1').values, structuredClone(back));
  const plan = run([inRegion(A)], state);
  assert.equal(plan.updates[0].values.region_id, A);
  assert.equal(plan.updates[0].values.country, 'MT');
});

test('a moved centre takes the country of where it is now, and no region', () => {
  const centre = want(element(1, {}, 'centre'), 'centre');
  const state = stateAfter(run([centre]));
  state.places.get('id-1').values.location = BALI;
  const plan = run([centre], state);
  assert.equal(plan.updates[0].values.country, 'ID');
  assert.equal('region_id' in plan.updates[0].values, false);
});

test('sites without a region are counted among the imported ones only', () => {
  const unimported = { ...want(element(2, { historic: 'wreck' }), 'wreck_candidate'), sourceId: 'node/2' };
  const plan = run([inRegion(null), unimported]);
  assert.equal(plan.counts.noRegion, 1);
  const state = stateAfter(plan);
  assert.equal(run([inRegion(null), unimported], state).counts.noRegion, 1);
  state.places.get('id-1').values.region_id = A; // the admin gave it one
  assert.equal(run([inRegion(null), unimported], state).counts.noRegion, 0);
});

test('a region from research is listed for imported sites, its result deleted or not', () => {
  const first = run([inRegion(A, result(), B)]);
  assert.deepEqual(first.listed.regionByResearch, [{ id: 'id-1', sourceId: 'node/1' }]);
  const state = stateAfter(first);
  assert.deepEqual(run([inRegion(A, result(), B)], state).listed.regionByResearch, [{ id: 'id-1', sourceId: 'node/1' }]);
  const gone = { ...inRegion(A), research: null, result: null }; // deleted so the site is researched again
  assert.deepEqual(run([gone], state).listed.regionByResearch, [{ id: 'id-1', sourceId: 'node/1' }]);
  const leftOut = { ...inRegion(A, result({ verdict: 'unclear' }), B), kind: 'wreck_candidate', sourceId: 'node/9' };
  assert.deepEqual(run([leftOut]).listed.regionByResearch, []);
});

test('research agreeing with the position lists nothing', () => {
  assert.deepEqual(run([inRegion(A, result(), A)]).listed.regionByResearch, []);
});

test('research’s region wins over the position, and a redrawn list under it is nothing to list', () => {
  const state = stateAfter(run([inRegion(A, result(), B)]));
  assert.equal(state.places.get('id-1').values.region_id, B);
  const plan = run([inRegion(null, result(), B)], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.osmUnderResearch, []);
  assert.deepEqual(plan.listed.bothChanged, []);
});

test('verdict no: a new place is skipped; an imported one is hidden', () => {
  const no = result({ verdict: 'no' });
  const fresh = run([want(element(1), 'site', no)]);
  nothingPlanned(fresh);
  assert.deepEqual(fresh.listed.skippedNo, ['node/1']);

  const state = stateAfter(run([want(element(1), 'site', result())]));
  const plan = run([want(element(1), 'site', no)], state);
  assert.equal(plan.updates[0].values.status, 'hidden');
  assert.deepEqual(plan.listed.hiddenByResearch, [{ id: 'id-1', sourceId: 'node/1' }]);
});

test('a verdict that flips from no back to verified unhides the place', () => {
  let state = stateAfter(run([want(element(1), 'site', result())]));
  state = stateAfter(run([want(element(1), 'site', result({ verdict: 'no', researched_at: '2026-12-02T00:00:00.000Z' }))], state), state);
  assert.equal(state.places.get('id-1').values.status, 'hidden');
  const plan = run([want(element(1), 'site', result({ researched_at: '2026-12-03T00:00:00.000Z' }))], state);
  assert.equal(plan.updates[0].values.status, 'active');
});

const diveLinks = (tags = {}) => element(1, { source: 'www.dive-links.com', ...tags });

test('a dive-links place research found banned goes in with no research word, and an OSM change under it lists nothing', () => {
  const banned = result({ verdict: 'no', notice: 'prohibited' });
  const first = run([want(diveLinks(), 'site', banned)]);
  assert.equal(first.inserts[0].values.research, null);
  assert.equal(first.inserts[0].values.notice, 'prohibited');
  assert.equal(first.inserts[0].values.status, 'active');
  const state = stateAfter(first);
  nothingPlanned(run([want(diveLinks(), 'site', banned)], state));

  // A mapper drops the dive-links source, or adds another: research's null still decides.
  for (const el of [element(1), diveLinks({ name: 'Place 1' })]) {
    const plan = run([want(el, 'site', banned)], state);
    assert.deepEqual(plan.updates, []);
    assert.deepEqual([plan.listed.keptCorrections, plan.listed.bothChanged, plan.listed.osmUnderResearch], [[], [], []]);
  }
});

test('a dive-links place an import from before #93 hid under research’s no, still marked unclear, loses the mark without a listing', () => {
  // What an import from before #93 wrote: research's null kept OSM's `unclear`, the `no` hid the place,
  // and no last values held `source` (*Applying #93* then backfilled the place's).
  const state = stateAfter(run([want(diveLinks(), 'site', result({ verdict: 'no', notice: 'prohibited' }))]));
  Object.assign(state.places.get('id-1').values, { research: 'unclear', status: 'hidden', source: 'osm' });
  state.provenance.get('research:node/1').last_values.status = 'hidden';
  delete state.provenance.get('osm:node/1').last_values.source;
  const plan = run([want(diveLinks(), 'site', result({ verdict: 'no', notice: 'prohibited' }))], state);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].values.research, null);
  assert.equal(plan.updates[0].values.status, 'active');
  assert.deepEqual([plan.listed.keptCorrections, plan.listed.bothChanged, plan.listed.osmUnderResearch], [[], [], []]);
  assert.equal(plan.provenance.find((row) => row.source === 'osm').last_values.source, 'osm');
  nothingPlanned(run([want(diveLinks(), 'site', result({ verdict: 'no', notice: 'prohibited' }))], stateAfter(plan, state)));
});

test('the admin’s unclear over research’s no on a dive-links place imported since #93 is a kept correction', () => {
  const banned = result({ verdict: 'no', notice: 'prohibited' });
  const state = stateAfter(run([want(diveLinks(), 'site', banned)]));
  assert.equal(state.places.get('id-1').values.research, null);
  state.places.get('id-1').values.research = 'unclear';
  const plan = run([want(diveLinks(), 'site', banned)], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'research' }]);
});

test('the admin’s unclear over research’s verified is still a kept correction', () => {
  const state = stateAfter(run([want(diveLinks(), 'site', result())]));
  assert.equal(state.places.get('id-1').values.research, 'verified');
  state.places.get('id-1').values.research = 'unclear';
  const plan = run([want(diveLinks(), 'site', result())], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'research' }]);
});

test('a place research calls no dive site because diving is banned there goes in, and one hidden before comes back', () => {
  const banned = result({ verdict: 'no', notice: 'prohibited', researched_at: '2026-12-02T00:00:00.000Z' });
  const fresh = run([want(element(1), 'site', banned)]);
  assert.deepEqual(fresh.listed.skippedNo, []);
  assert.equal(fresh.inserts[0].values.status, 'active');
  assert.equal(fresh.inserts[0].values.notice, 'prohibited');
  assert.equal(fresh.inserts[0].values.research, null);

  // What an import from before #93 wrote for the same result: it hid every `no`, the notice set.
  const state = stateAfter(run([want(element(1), 'site', result())]));
  const hidden = stateAfter(run([want(element(1), 'site', result({ verdict: 'no', researched_at: '2026-12-02T00:00:00.000Z' }))], state), state);
  assert.equal(hidden.places.get('id-1').values.status, 'hidden');
  hidden.places.get('id-1').values.notice = 'prohibited';
  hidden.provenance.get('research:node/1').last_values.notice = 'prohibited';
  const plan = run([want(element(1), 'site', banned)], hidden);
  assert.equal(plan.updates[0].values.status, 'active');
  assert.equal(plan.updates[0].values.notice, 'prohibited');
  assert.deepEqual([plan.listed.keptCorrections, plan.listed.bothChanged, plan.listed.osmUnderResearch], [[], [], []]);
});

/** A catalogue imported before #93: its places and their OSM last values say nothing about `source`. */
const beforeSource = (backfilled) => {
  const state = stateAfter(run([want(element(1), 'site', result()), want(element(2, {}, 'centre'), 'centre')]));
  for (const row of state.provenance.values()) delete row.last_values.source;
  // *Applying #93* backfills the column from provenance; without it the column is null.
  for (const place of state.places.values()) place.values.source = backfilled ? 'osm' : null;
  return state;
};

test('a place whose last values predate `source` is no suggestion: backfilled, only its last values learn the word', () => {
  const desired = [want(element(1), 'site', result()), want(element(2, {}, 'centre'), 'centre')];
  const plan = run(desired, beforeSource(true));
  assert.deepEqual([plan.listed.keptCorrections, plan.listed.bothChanged, plan.listed.osmUnderResearch], [[], [], []]);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(
    plan.provenance.map((row) => [row.source, row.place_table, row.last_values.source]),
    [
      ['osm', 'dive_sites', 'osm'],
      ['osm', 'dive_centers', 'osm'],
    ],
  );
  nothingPlanned(run(desired, stateAfter(plan, beforeSource(true))));
});

test('a place whose last values predate `source` is no suggestion: not backfilled, it takes the word', () => {
  const desired = [want(element(1), 'site', result()), want(element(2, {}, 'centre'), 'centre')];
  const plan = run(desired, beforeSource(false));
  assert.deepEqual([plan.listed.keptCorrections, plan.listed.bothChanged, plan.listed.osmUnderResearch], [[], [], []]);
  assert.deepEqual(
    plan.updates.map((row) => [row.table, row.values.source]),
    [
      ['dive_sites', 'osm'],
      ['dive_centers', 'osm'],
    ],
  );
});

test('the admin’s word for where a place came from is kept, and listed as a correction', () => {
  const state = stateAfter(run([want(element(1))]));
  state.places.get('id-1').values.source = 'survey';
  const plan = run([want(element(1))], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'source' }]);
});

test('a place the admin merged is left as it is, its sources changing or not, and the import lists it', () => {
  const state = stateAfter(run([want(depthSite(30))]));
  const place = state.places.get('id-1');
  place.values.status = 'merged';
  place.merged_into = 'id-9';
  const plan = run([want(depthSite(35))], state);
  nothingPlanned(plan);
  assert.deepEqual(plan.listed.merged, [{ id: 'id-1', sourceId: 'node/1' }]);
  assert.deepEqual(plan.listed.keptCorrections, []);
});

test('vanished and changed-kind places are listed and nothing is written for them', () => {
  const state = stateAfter(run([want(element(1)), want(element(99))]));
  const plan = run([want(element(1, {}, 'centre'), 'centre')], state);
  nothingPlanned(plan);
  assert.deepEqual(plan.listed.kindChanged, [{ id: 'id-1', sourceId: 'node/1' }]);
  assert.deepEqual(plan.listed.vanished, [{ id: 'id-2', sourceId: 'node/99' }]);
});

test('a charted wreck goes in only when research verified it', () => {
  const wreck = element(5, { sport: undefined, name: 'SS Wreck', historic: 'wreck', depth: '20' });
  delete wreck.tags.sport;
  assert.deepEqual(run([want(wreck, 'wreck_candidate')]).listed.skippedWreck, ['node/5']);
  assert.deepEqual(run([want(wreck, 'wreck_candidate', result({ verdict: 'unclear' }))]).listed.skippedWreck, ['node/5']);
  assert.equal(run([want(wreck, 'wreck_candidate', result())]).inserts.length, 1);
});

test('layers: the same research leaves facts and notes alone; none stored reloads them', () => {
  const desired = [want(element(1), 'site', result())];
  const state = stateAfter(run(desired));
  nothingPlanned(run(desired, state));
  state.layersMeta.delete('id-1'); // the reset cleared the facts and notes
  const plan = run(desired, state);
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.layers[0].details, null);
  assert.equal(plan.layers[0].facts.length, 1);
  assert.equal(plan.layers[0].notes.length, 1);
});

test('a result with no facts and no notes reloads nothing on a second run', () => {
  const bare = result({ facts: [], review_notes: [] });
  const state = stateAfter(run([want(element(1), 'site', bare)]));
  nothingPlanned(run([want(element(1), 'site', bare)], state));
});

test('a result that is gone (being researched again) keeps research’s values in effect', () => {
  const state = stateAfter(run([want(depthSite(30), 'site', result())]));
  const plan = run([want(depthSite(30))], state);
  nothingPlanned(plan);
  assert.deepEqual(plan.listed.keptCorrections, []);
});

test('a desired entry without OSM values is a bug, not an empty place', () => {
  const { table, sourceId, values } = osmValues(element(1), 'site');
  assert.throws(() => run([{ table, sourceId, kind: 'site', values, research: null, result: null }]), /node\/1: no OSM values/);
});

test('a newer result with no facts and no notes, over an older pass whose only note the admin closed, reloads nothing', () => {
  const state = stateAfter(run([want(element(1), 'site', result())]));
  // What the database holds now: the old pass's note, closed — nothing a reload could clear.
  state.layersMeta.set('id-1', { researched_at: '2026-12-01T12:00:00.000Z', research_version: 1, clearable: false });
  const bare = result({ facts: [], review_notes: [], researched_at: '2026-12-05T00:00:00.000Z' });
  const plan = run([want(element(1), 'site', bare)], state);
  assert.deepEqual(plan.layers.filter((layer) => layer.facts !== null), []);
});

const at = (id, name, lat, lon, kind = 'site') => ({
  ...element(id, { name }, kind),
  lat,
  lon,
});

test('an OSM element re-keyed under the same name a few metres away is listed with its old place, to merge', () => {
  const state = stateAfter(run([want(at(1, 'Blue Hole', 28.5720, 34.5370)), want(at(2, 'Bells', 28.6000, 34.5600))]));
  const moved = { ...at(9, 'Blue  hole', 28.5724, 34.5372), type: 'way' };
  const plan = run([want(moved), want(at(2, 'Bells', 28.6000, 34.5600))], state);
  assert.equal(plan.inserts.length, 1);
  assert.deepEqual(plan.listed.likelyRekeyed, [{ id: 'id-1', sourceId: 'node/1', newSourceId: 'way/9' }]);
});

test('a new place with the same name far away is not taken for a re-key', () => {
  const state = stateAfter(run([want(at(1, 'Blue Hole', 28.5720, 34.5370))]));
  const plan = run([want(at(9, 'Blue Hole', 17.3150, -87.5350))], state);
  assert.deepEqual(plan.listed.likelyRekeyed, []);
});

test('a place somebody deleted since is listed, and stays as it is when its sources change', () => {
  const state = stateAfter(run([want(depthSite(30), 'site', result())]));
  state.places.get('id-1').deleted_at = new Date();
  const plan = run([want(depthSite(35), 'site', result({ researched_at: '2026-12-09T00:00:00.000Z' }))], state);
  assert.deepEqual(plan.listed.tombstoned, [{ id: 'id-1', sourceId: 'node/1' }]);
  nothingPlanned(plan);
});

test('an update carries the moment its row was read', () => {
  const state = stateAfter(run([want(depthSite(30))]));
  state.places.get('id-1').readAt = '2026-12-02 10:00:00.123456+00';
  const plan = run([want(depthSite(35))], state);
  assert.equal(plan.updates[0].readAt, '2026-12-02 10:00:00.123456+00');
});

// ---- #118: a name research corrected ------------------------------------------------------------

/** A result that corrects the name OSM had when the site was researched, `seen`. */
const corrected = (name, { seen = 'Cannon Ref', ...compact } = {}) =>
  result({ osm: { ...result().osm, name: seen }, compact: { ...result().compact, name, ...compact } });
const NAME = [{ id: 'id-1', sourceId: 'node/1', field: 'name' }];
const siteNamed = (name, tags = {}) => element(1, { name, ...tags });

test('a corrected name goes in and every later import keeps it', () => {
  const desired = [want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))];
  const first = run(desired);
  assert.equal(first.inserts[0].values.name, 'Cannon Reef');
  assert.deepEqual(first.inserts[0].values.alt_names, ['Cannon Ref']);
  const state = stateAfter(first);
  nothingPlanned(run(desired, state));
  // The result is gone while the site is researched again: the corrected name stays.
  nothingPlanned(run([want(siteNamed('Cannon Ref'))], state));
});

test('a place imported under OSM’s name takes the name a newer result corrects', () => {
  const state = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', result())]));
  assert.equal(state.places.get('id-1').values.name, 'Cannon Ref');
  const plan = run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))], state);
  assert.equal(plan.updates[0].values.name, 'Cannon Reef');
  assert.deepEqual(plan.updates[0].values.alt_names, ['Cannon Ref']);
});

test('a corrected name never takes the place of one the admin gave', () => {
  const state = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', result())]));
  state.places.get('id-1').values.name = 'The Cannons';
  const plan = run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))], state);
  assert.ok(plan.updates.every((update) => update.values.name === 'The Cannons'));
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'name' }]);
});

test('OSM renaming a place under a corrected name is filed once, and the corrected name stays', () => {
  const state = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))]));
  const plan = run([want(siteNamed('Cannon Bay'), 'site', corrected('Cannon Reef'))], state);
  assert.deepEqual(plan.listed.osmUnderResearch, NAME);
  assert.deepEqual(plan.suggestions, [filed({ name: 'Cannon Bay' })]);
  assert.equal(plan.updates[0].values.name, 'Cannon Reef');
  assert.deepEqual(plan.updates[0].values.alt_names, ['Cannon Bay']);
  assert.equal(plan.provenance.find((row) => row.source === 'osm').last_values.name, 'Cannon Bay');
  const again = run([want(siteNamed('Cannon Bay'), 'site', corrected('Cannon Reef'))], stateAfter(plan, state));
  nothingPlanned(again);
  assert.deepEqual([again.listed.osmUnderResearch, again.suggestions], [[], []]);
  // Researched again, under the new name: nothing to say either.
  const settled = run([want(siteNamed('Cannon Bay'), 'site', corrected('Cannon Reef', { seen: 'Cannon Bay' }))], stateAfter(plan, state));
  assert.deepEqual([settled.listed.osmUnderResearch, settled.suggestions], [[], []]);
  // OSM renames it once more: that is filed in its turn.
  const point = run([want(siteNamed('Cannon Point'), 'site', corrected('Cannon Reef'))], stateAfter(plan, state));
  assert.deepEqual(point.suggestions, [filed({ name: 'Cannon Point' })]);
});

test('a correction of a name OSM has changed since the research is filed once', () => {
  const desired = [want(siteNamed('Cannon Point'), 'site', corrected('Cannon Reef'))];
  const imported = stateAfter(run([want(siteNamed('Cannon Ref'))]));
  for (const before of [emptyState(), imported, stateAfter(run([want(siteNamed('Cannon Point'))]))]) {
    const plan = run(desired, before);
    assert.deepEqual(plan.listed.osmUnderResearch, NAME);
    assert.deepEqual(plan.suggestions, [filed({ name: 'Cannon Point' })]);
    assert.equal((plan.inserts[0] ?? plan.updates[0]).values.name, 'Cannon Reef');
    const again = run(desired, stateAfter(plan, before));
    nothingPlanned(again);
    assert.deepEqual([again.listed.osmUnderResearch, again.suggestions], [[], []]);
  }
  // What research saw, spelled with spaces around it, is the same name.
  assert.deepEqual(run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef', { seen: ' Cannon Ref ' }))]).listed.osmUnderResearch, []);
});

test('OSM taking over a value research set is nothing to list, and its last value advances', () => {
  const state = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))]));
  const plan = run([want(siteNamed('Cannon Reef'), 'site', corrected('Cannon Reef'))], state);
  assert.deepEqual(plan.listed.osmUnderResearch, []);
  assert.equal(plan.provenance.find((row) => row.source === 'osm').last_values.name, 'Cannon Reef');
  const depth = stateAfter(run([want(depthSite(30), 'site', result())]));
  const came = run([want(depthSite(16), 'site', result())], depth);
  assert.deepEqual(came.listed.osmUnderResearch, []);
  assert.equal(came.provenance.find((row) => row.source === 'osm').last_values.max_depth_m, 16);
});

test('OSM taking over what the admin gave instead of research’s value is nothing to list', () => {
  const state = stateAfter(run([want(depthSite(30), 'site', result())]));
  state.places.get('id-1').values.max_depth_m = 20;
  const plan = run([want(depthSite(20), 'site', result())], state);
  assert.deepEqual(plan.listed.osmUnderResearch, []);
});

test('what a corrected name builds from OSM’s own values is not listed against them', () => {
  const named = (tags, name = 'Cannon Ref') => want(siteNamed(name, tags), 'site', corrected('Cannon Reef'));
  const state = stateAfter(run([named({ historic: 'wreck' })]));
  const other = run([named({ historic: 'wreck', alt_name: 'Kanonen' })], state);
  assert.deepEqual(other.updates[0].values.alt_names, ['Cannon Ref', 'Kanonen']);
  assert.deepEqual(other.listed.osmUnderResearch, []);
  assert.deepEqual(run([named({ historic: 'wreck' }, 'Cannon Bay')], state).listed.osmUnderResearch, NAME);
  // Other names research found itself are its own value, as any field's is.
  const own = corrected('Cannon Reef', { alt_names: ['The Cannons'] });
  const ownState = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', own)]));
  const under = run([want(siteNamed('Cannon Ref', { alt_name: 'Kanonen' }), 'site', own)], ownState);
  assert.deepEqual(under.listed.osmUnderResearch, [{ id: 'id-1', sourceId: 'node/1', field: 'alt_names' }]);
});

test('names the run takes from research are listed with the old one', () => {
  const desired = [want(siteNamed('Cannon Ref'), 'site', corrected('Cannon Reef'))];
  const renamed = [{ id: 'id-1', sourceId: 'node/1', from: 'Cannon Ref', to: 'Cannon Reef' }];
  const first = run(desired);
  assert.deepEqual(first.listed.renamedByResearch, renamed);
  assert.deepEqual(run(desired, stateAfter(first)).listed.renamedByResearch, []);
  const imported = stateAfter(run([want(siteNamed('Cannon Ref'))]));
  assert.deepEqual(run(desired, imported).listed.renamedByResearch, renamed);
  // OSM's own rename is not research's.
  assert.deepEqual(run([want(siteNamed('Cannon Bay'))], imported).listed.renamedByResearch, []);
  assert.deepEqual(run([want(siteNamed('Cannon Ref'), 'site', result())]).listed.renamedByResearch, []);
  // OSM has the corrected name already.
  assert.deepEqual(run([want(siteNamed('Cannon Reef'), 'site', corrected('Cannon Reef'))]).listed.renamedByResearch, []);
});

// ---- #120: a name in another script gives way to its English one -----------------------------------

const JACKSON = { name: 'شعب جاكسون', 'name:en': 'Jackson Reef' };
/** A result from before #120, of a place OSM names in another script: it saw the tags, not the English name. */
const researchedBefore120 = (tags, compact) =>
  result({ osm: { ...result().osm, name: tags.name, tags }, compact: { ...result().compact, ...compact } });
/** What an import before #120 wanted: OSM's own name, its English one among the others. */
const before120 = (desired, osm, research = {}) => ({
  ...desired,
  osm: { ...desired.osm, ...osm },
  research: desired.research === null ? null : { ...desired.research, ...research },
});

test('a catalogue loaded before #120 takes the English name, with OSM’s own as another name', () => {
  const now = want(element(1, JACKSON));
  const state = stateAfter(run([before120(now, { name: 'شعب جاكسون', alt_names: ['Jackson Reef'] })]));
  const plan = run([now], state);
  assert.equal(plan.updates[0].values.name, 'Jackson Reef');
  assert.deepEqual(plan.updates[0].values.alt_names, ['شعب جاكسون']);
  for (const list of ['keptCorrections', 'bothChanged', 'osmUnderResearch', 'renamedByResearch']) assert.deepEqual(plan.listed[list], [], list);
  nothingPlanned(run([now], stateAfter(plan, state)));
});

test('a place researched before #120 takes the English name too, whatever research gave', () => {
  const others = researchedBefore120(JACKSON, { alt_names: ['Jackson Reef'] });
  const now = want(element(1, JACKSON), 'site', others);
  const state = stateAfter(run([before120(now, { name: 'شعب جاكسون', alt_names: ['Jackson Reef'] }, { alt_names: ['Jackson Reef'] })]));
  const plan = run([now], state);
  assert.equal(plan.updates[0].values.name, 'Jackson Reef');
  assert.deepEqual(plan.updates[0].values.alt_names, ['شعب جاكسون']);
  for (const list of ['keptCorrections', 'bothChanged', 'osmUnderResearch', 'renamedByResearch']) assert.deepEqual(plan.listed[list], [], list);
  nothingPlanned(run([now], stateAfter(plan, state)));

  // Research gave the English name as a correction: the place keeps it, and nothing is listed.
  const islands = { name: 'الجزر', 'name:en': 'The Islands' };
  const gave = researchedBefore120(islands, { name: 'The Islands', alt_names: ['Islands'] });
  const nowIslands = want(element(1, islands), 'site', gave);
  const loaded = stateAfter(run([before120(nowIslands, { name: 'الجزر', alt_names: ['The Islands'] }, { name: 'The Islands' })]));
  assert.equal(loaded.places.get('id-1').values.name, 'The Islands');
  const kept = run([nowIslands], loaded);
  assert.deepEqual(kept.updates, []);
  for (const list of ['keptCorrections', 'bothChanged', 'osmUnderResearch', 'renamedByResearch']) assert.deepEqual(kept.listed[list], [], list);
  nothingPlanned(run([nowIslands], stateAfter(kept, loaded)));
});

test('a place with a corrected name is still paired with its re-keyed element, which has OSM’s name', () => {
  const old = (res) => want({ ...siteNamed('Cannon Ref'), lat: 28.572, lon: 34.537 }, 'site', res);
  const rekeyed = { ...at(9, 'Cannon Ref', 28.5724, 34.5372), type: 'way' };
  const state = stateAfter(run([old(corrected('Cannon Reef'))]));
  const pair = [{ id: 'id-1', sourceId: 'node/1', newSourceId: 'way/9' }];
  assert.deepEqual(run([want(rekeyed)], state).listed.likelyRekeyed, pair);
  // The new element was researched before the import that inserts it.
  const researched = { ...corrected('Cannon Reef'), key: 'osm:way/9' };
  assert.deepEqual(run([want(rekeyed, 'site', researched)], stateAfter(run([old(null)]))).listed.likelyRekeyed, pair);
});

test('a corrected place OSM renamed before it was redrawn is paired by the name OSM had last', () => {
  const near = (id, name, over = {}) => ({ ...at(id, name, 28.572, 34.537), ...over });
  let state = stateAfter(run([want(near(1, 'Cannon Ref'), 'site', corrected('Cannon Reef'))]));
  state = stateAfter(run([want(near(1, 'Cannon Bay'), 'site', corrected('Cannon Reef'))], state), state);
  const plan = run([want(near(9, 'Cannon Bay', { type: 'way' }))], state);
  assert.deepEqual(plan.listed.likelyRekeyed, [{ id: 'id-1', sourceId: 'node/1', newSourceId: 'way/9' }]);
});

// ---- #93: a field's sources only under research's value -----------------------------------------

/** A result whose published facts speak to `fields`, the n-th from source n; `compact` replaces parts. */
const sourced = (fields, { compact = {}, ...over } = {}) =>
  result({
    compact: { ...result().compact, alt_names: ['The Old Wreck'], ...compact },
    facts: fields.map((field, i) => ({ ...result().facts[0], id: `f${i + 1}`, field, source: { ...result().facts[0].source, n: i + 1 } })),
    ...over,
  });
const COMPACT_KEYS = ['max_depth_m', 'min_depth_m', 'site_types', 'entry', 'water_body', 'wreck_sunk_year', 'alt_name'];
const ALL_FIELDS = [...COMPACT_KEYS, 'current', 'visibility_min_m', 'difficulty_wording'];
const sourcesOf = (plan) => plan.layers[0].details.field_sources;
const keysOf = (plan) => Object.keys(sourcesOf(plan)).sort();
const EVERY_KEY = ['description', 'suitable_for', ...ALL_FIELDS].sort();

test('a place that holds research’s values gets every field’s sources, inserted or written before #93', () => {
  const desired = [want(element(1), 'site', sourced(ALL_FIELDS))];
  const first = run(desired);
  assert.deepEqual(keysOf(first), EVERY_KEY);
  const state = stateAfter(first);
  nothingPlanned(run(desired, state));
  // A detail row an import from before #93 wrote holds none: the next run writes them all, once.
  delete state.details.get('id-1').field_sources;
  const plan = run(desired, state);
  assert.deepEqual(keysOf(plan), EVERY_KEY);
  assert.equal(plan.layers[0].facts, null);
  nothingPlanned(run(desired, stateAfter(plan, state)));
});

test('a depth the admin corrected keeps no max-depth sources; the min depth’s stay, and come back with research’s value', () => {
  const desired = [want(element(1), 'site', sourced(ALL_FIELDS))];
  const state = stateAfter(run(desired));
  state.places.get('id-1').values.max_depth_m = 18;
  const plan = run(desired, state);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  assert.deepEqual(plan.updates, []);
  assert.equal(plan.layers.length, 1);
  assert.equal(plan.layers[0].facts, null, 'the same pass: only the detail row is written');
  assert.equal('max_depth_m' in sourcesOf(plan), false);
  assert.deepEqual(sourcesOf(plan).min_depth_m, [2]);
  assert.deepEqual(keysOf(plan), EVERY_KEY.filter((key) => key !== 'max_depth_m'));
  const after = stateAfter(plan, state);
  const again = run(desired, after);
  nothingPlanned(again);
  assert.deepEqual(again.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  // The admin puts research's value back: its sources come back with it.
  after.places.get('id-1').values.max_depth_m = 16;
  assert.deepEqual(keysOf(run(desired, after)), EVERY_KEY);
});

test('a description the admin corrected keeps no description sources', () => {
  const desired = [want(element(1), 'site', sourced(ALL_FIELDS))];
  const state = stateAfter(run(desired));
  state.places.get('id-1').values.description = 'A wreck on sand, upright.';
  const plan = run(desired, state);
  assert.deepEqual(plan.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'description' }]);
  assert.deepEqual(keysOf(plan), EVERY_KEY.filter((key) => key !== 'description'));
  nothingPlanned(run(desired, stateAfter(plan, state)));
});

test('a field both the admin and a newer research changed keeps no sources, then or once it is filed', () => {
  const state = stateAfter(run([want(element(1), 'site', sourced(ALL_FIELDS))]));
  state.places.get('id-1').values.max_depth_m = 18;
  const newer = [
    want(element(1), 'site', sourced(ALL_FIELDS, { compact: { max_depth_m: 20 }, researched_at: '2026-12-03T00:00:00.000Z' })),
  ];
  const plan = run(newer, state);
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  assert.equal('max_depth_m' in sourcesOf(plan), false);
  assert.deepEqual(keysOf(plan), EVERY_KEY.filter((key) => key !== 'max_depth_m'));
  // Filed, research's last value advanced: the admin's value is a kept correction from then on.
  const again = run(newer, stateAfter(plan, state));
  assert.deepEqual(again.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  nothingPlanned(again);
});

test('a field research gave no value for shows OSM’s, under none of research’s sources', () => {
  const none = sourced(ALL_FIELDS, { compact: { max_depth_m: null } });
  const first = run([want(depthSite(30), 'site', none)]);
  assert.equal(first.inserts[0].values.max_depth_m, 30);
  assert.equal('max_depth_m' in sourcesOf(first), false);
  nothingPlanned(run([want(depthSite(30), 'site', none)], stateAfter(first)));
});

test('other names the import merges with OSM’s keep research’s sources', () => {
  // Under a corrected name the place's other names are OSM's name and research's: never research's alone.
  const res = sourced(ALL_FIELDS, { osm: { ...result().osm, name: 'Cannon Ref' }, compact: { name: 'Cannon Reef' } });
  const desired = [want(siteNamed('Cannon Ref'), 'site', res)];
  const first = run(desired);
  assert.deepEqual(first.inserts[0].values.alt_names, ['Cannon Ref', 'The Old Wreck']);
  assert.deepEqual(sourcesOf(first).alt_name, [7]);
  const state = stateAfter(first);
  nothingPlanned(run(desired, state));
  // OSM renames the place: the merged list follows it, and the stored sources stand (no rewrite).
  const plan = run([want(siteNamed('Cannon Bay'), 'site', res)], state);
  assert.deepEqual(plan.updates[0].values.alt_names, ['Cannon Bay', 'The Old Wreck']);
  assert.deepEqual(plan.layers, []);
  assert.deepEqual(state.details.get('id-1').field_sources.alt_name, [7]);
});

// ---- #54: disagreements are filed as suggestions --------------------------------------------------

const RPCS = readFileSync(new URL('../../supabase/migrations/20260902090500_catalogue_rpcs.sql', import.meta.url), 'utf8');

/** What file 6's `suggestible_fields(kind)` lets a suggestion propose, in the import's names. */
const allowList = (kind) => {
  const body = RPCS.slice(RPCS.indexOf('function public.suggestible_fields('));
  const branch = body.slice(body.indexOf(`p_kind = '${kind}'`));
  const keys = [...branch.slice(branch.indexOf('array['), branch.indexOf('];')).matchAll(/'(\w+)'/g)].map(([, key]) => key);
  return [...new Set(keys.map((key) => (key === 'latitude' || key === 'longitude' ? 'location' : key)))].sort();
};

test('the fields the import may file are file 6’s suggestible_fields, a position as one', () => {
  assert.ok(allowList('site').includes('max_depth_m') && allowList('centre').includes('website'));
  assert.deepEqual([...SITE_SUGGESTIBLE].sort(), allowList('site'));
  assert.deepEqual([...CENTRE_SUGGESTIBLE].sort(), allowList('centre'));
});

test('one suggestion per place holds all its fields', () => {
  // On the first place OSM's elevation changed under the admin's (both changed) and its depth under
  // research's; on the second, its depth under the admin's.
  const state = stateAfter(run([want(depthSite(30), 'site', result()), want(element(2, { 'scuba_diving:maxdepth': '10' }))]));
  state.places.get('id-1').values.altitude_m = 5;
  state.places.get('id-2').values.max_depth_m = 12;
  const plan = run([want(depthSite(35, { ele: '7' }), 'site', result()), want(element(2, { 'scuba_diving:maxdepth': '14' }))], state);
  assert.deepEqual(plan.listed.bothChanged.map((item) => [item.id, item.field]), [['id-1', 'altitude_m'], ['id-2', 'max_depth_m']]);
  assert.deepEqual(plan.listed.osmUnderResearch.map((item) => [item.id, item.field]), [['id-1', 'max_depth_m']]);
  assert.deepEqual(plan.suggestions, [
    filed({ altitude_m: 7, max_depth_m: 35 }),
    filed({ max_depth_m: 14 }, { placeId: 'id-2', sourceKey: 'node/2' }),
  ]);
});

test('a filed field’s last value advances, so the next run files nothing', () => {
  // Both changed: from the next run on, the admin's value is a kept correction.
  const state = stateAfter(run([want(depthSite(30))]));
  state.places.get('id-1').values.max_depth_m = 32;
  const plan = run([want(depthSite(35))], state);
  assert.equal(plan.provenance.find((row) => row.source === 'osm').last_values.max_depth_m, 35);
  const next = run([want(depthSite(35))], stateAfter(plan, state));
  nothingPlanned(next);
  assert.deepEqual([next.suggestions, next.listed.bothChanged], [[], []]);
  assert.deepEqual(next.listed.keptCorrections, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  // … until the source changes it again.
  assert.deepEqual(run([want(depthSite(40))], stateAfter(plan, state)).suggestions, [filed({ max_depth_m: 40 })]);

  // OSM under research: the next run lists nothing.
  const researched = stateAfter(run([want(depthSite(30), 'site', result())]));
  const under = run([want(depthSite(35), 'site', result())], researched);
  assert.equal(under.provenance.find((row) => row.source === 'osm').last_values.max_depth_m, 35);
  const after = run([want(depthSite(35), 'site', result())], stateAfter(under, researched));
  nothingPlanned(after);
  assert.deepEqual([after.suggestions, after.listed.osmUnderResearch], [[], []]);
});

test('a field outside the allow-list is listed and held as before', () => {
  // The admin's region over a redrawn list: `region_id` is the region list's to say, not a suggestion's.
  const state = stateAfter(run([inRegion(A)]));
  state.places.get('id-1').values.region_id = B;
  const plan = run([inRegion(null)], state);
  const region = [{ id: 'id-1', sourceId: 'node/1', field: 'region_id', held: true }];
  assert.deepEqual(plan.listed.bothChanged, region);
  assert.deepEqual(plan.suggestions, []);
  nothingPlanned(plan); // OSM's last region is held, so its provenance row stays as it is
  assert.deepEqual(run([inRegion(null)], stateAfter(plan, state)).listed.bothChanged, region);

  // Research's minimum depth, the admin's over a newer result's.
  const researched = stateAfter(run([want(element(1), 'site', result())]));
  researched.places.get('id-1').values.min_depth_m = 10;
  const newer = [want(element(1), 'site', result({ compact: { ...result().compact, min_depth_m: 14 }, researched_at: '2026-12-03T00:00:00.000Z' }))];
  const held = run(newer, researched);
  const depth = [{ id: 'id-1', sourceId: 'node/1', field: 'min_depth_m', held: true }];
  assert.deepEqual(held.listed.bothChanged, depth);
  assert.deepEqual(held.suggestions, []);
  const after = stateAfter(held, researched);
  assert.equal(after.provenance.get('research:node/1').last_values.min_depth_m, 12);
  assert.deepEqual(run(newer, after).listed.bothChanged, depth);
});

test('OSM’s change to a field the run files as both changed is held, and filed by the next run', () => {
  // The admin's depth over research's and OSM's new ones: one value per field per suggestion.
  const state = stateAfter(run([want(depthSite(30), 'site', result())]));
  state.places.get('id-1').values.max_depth_m = 18;
  const newer = [want(depthSite(35), 'site', result({ compact: { ...result().compact, max_depth_m: 20 }, researched_at: '2026-12-03T00:00:00.000Z' }))];
  const plan = run(newer, state);
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m' }]);
  assert.deepEqual(plan.listed.osmUnderResearch, [{ id: 'id-1', sourceId: 'node/1', field: 'max_depth_m', held: true }]);
  assert.deepEqual(plan.suggestions, [filed({ max_depth_m: 20 })]);
  const after = stateAfter(plan, state);
  const next = run(newer, after);
  assert.deepEqual(next.suggestions, [filed({ max_depth_m: 35 })]);
  assert.deepEqual(run(newer, stateAfter(next, after)).suggestions, []);
});

test('OSM renaming a place whose corrected name the run files as both changed is held, and filed by the next run', () => {
  // Imported under a result that corrected nothing; the admin renames it; then, in one run, a newer
  // result corrects the name OSM had, and OSM renames the place.
  const state = stateAfter(run([want(siteNamed('Cannon Ref'), 'site', result())]));
  state.places.get('id-1').values.name = 'The Cannons';
  const desired = [want(siteNamed('Cannon Bay'), 'site', corrected('Cannon Reef'))];
  const plan = run(desired, state);
  assert.deepEqual(plan.listed.bothChanged, NAME);
  assert.deepEqual(plan.listed.osmUnderResearch, [{ ...NAME[0], held: true }]);
  assert.deepEqual(plan.suggestions, [filed({ name: 'Cannon Reef' })]);
  const after = stateAfter(plan, state);
  assert.equal(after.provenance.get('osm:node/1').last_values.name, 'Cannon Ref');
  const next = run(desired, after);
  assert.deepEqual(next.listed.keptCorrections.filter((item) => item.field === 'name'), NAME);
  assert.deepEqual(next.suggestions, [filed({ name: 'Cannon Bay' })]);
  const settled = run(desired, stateAfter(next, after));
  nothingPlanned(settled);
  assert.deepEqual(settled.listed.osmUnderResearch, []);
});

test('a position goes as latitude and longitude', () => {
  // The admin moved the site; OSM moved its node too.
  const state = stateAfter(run([inRegion(A)]));
  state.places.get('id-1').values.location = BALI;
  const nudged = inRegion(A);
  nudged.osm = { ...nudged.osm, location: { latitude: 35.91, longitude: 14.52 } };
  const plan = run([nudged], state);
  assert.deepEqual(plan.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'location' }]);
  assert.deepEqual(plan.suggestions, [filed({ latitude: 35.91, longitude: 14.52 })]);
  assert.deepEqual(plan.updates[0].values.location, BALI);

  // A suggestion never removes a position: one the sources no longer give is held, as before.
  const lost = inRegion(A);
  lost.osm = { ...lost.osm, location: null };
  const none = run([lost], state);
  assert.deepEqual(none.listed.bothChanged, [{ id: 'id-1', sourceId: 'node/1', field: 'location', held: true }]);
  assert.deepEqual(none.suggestions, []);
});

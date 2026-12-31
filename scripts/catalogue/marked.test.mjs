// Run with `node --test 'scripts/catalogue/*.test.mjs'`. What the import does with the research of sites
// marked *Research first* (#148): a place a diver added, whose result goes by our own id, and one
// OpenStreetMap no longer has. The last tests need the throwaway database (testing-db.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { uuidv7 } from 'uuidv7';

import { applyImport, readState } from './db.mjs';
import { SITE_FIELDS } from './fields.mjs';
import { buildDesired, withState } from './import.mjs';
import { planImport } from './plan.mjs';
import { regionRefsAfter } from './regions.mjs';
import { formatSummary } from './summary.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';
import { freshCatalogue, integration } from './testing-db.mjs';

const SITE = '019ad000-0000-7000-8000-000000000001';
const R1 = '019ad000-0000-7000-8000-0000000000a1';
const R2 = '019ad000-0000-7000-8000-0000000000a2';
const NOTE = '019ad000-0000-7000-8000-0000000000f1';
const REGIONS = [
  { id: R1, name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 36, 15], countries: ['MT'] }] },
  { id: R2, name: 'Elsewhere', countries: ['IT'], areas: [] },
];
const HERE = { latitude: 35.9026619, longitude: 14.5155983 };
const lookUp = { countryAt: () => 'MT', regionAt: () => R1 };
const noRegions = { upserts: [], retire: [], stillReferenced: [] };

/** A research result for the diver's place, under our own id. */
const found = (over = {}) =>
  result({ key: `site:${SITE}`, osm: { id: null, name: 'Cove', lat: HERE.latitude, lon: HERE.longitude, tags: {} }, ...over });
const compact = (over) => ({ compact: { ...result().compact, ...over } });
const LATER = '2026-12-20T00:00:00.000Z';

/** A place a diver added, as `readState` hands it over: public unless told otherwise. */
const place = (values = {}, over = {}) => ({
  table: 'dive_sites',
  values: {
    ...Object.fromEntries(SITE_FIELDS.map((f) => [f, null])),
    name: 'Cove',
    location: HERE,
    country: 'MT',
    alt_names: [],
    entry: [],
    site_types: [],
    status: 'active',
    ...values,
  },
  merged_into: null,
  deleted_at: null,
  approved: true,
  readAt: '2026-12-01 10:00:00+00',
  ...over,
});
const inReview = () => place({ status: 'pending' }, { approved: false });

const holding = (held, { marked = true } = {}) => ({
  ...emptyState(),
  places: new Map(held === undefined ? [] : [[SITE, held]]),
  marks: new Map(marked ? [[SITE, [NOTE]]] : []),
});

const planOf = (results, state, elements = []) => {
  const { desired, own } = withState(buildDesired(elements, results, REGIONS), results, REGIONS, state);
  const next = (id, n = 2) => (state.places.has(id) ? next(`new-${n}`, n + 1) : id);
  return planImport(desired, state, () => next('new'), lookUp, own);
};

const nothingPlanned = (plan) =>
  assert.deepEqual([plan.inserts, plan.updates, plan.provenance, plan.layers, plan.suggestions, plan.marks], [[], [], [], [], [], []]);

test('a result under our own id is no OpenStreetMap place gone missing', () => {
  const built = buildDesired([], [found()], REGIONS);
  assert.deepEqual(built.researchWithoutSite, []);
  assert.deepEqual(built.desired, []);
});

test('a public place a diver added takes what research found where it holds nothing', () => {
  const plan = planOf([found()], holding(place()));
  assert.deepEqual(plan.inserts, []);
  assert.equal(plan.updates.length, 1);
  const [{ table, id, values, readAt }] = plan.updates;
  assert.deepEqual([table, id, readAt], ['dive_sites', SITE, '2026-12-01 10:00:00+00']);
  assert.deepEqual(
    [values.description, values.min_depth_m, values.max_depth_m, values.entry, values.suitable_for, values.water_body, values.wreck_sunk_year],
    ['A wreck on sand.', 12, 16, ['shore'], 'open_water', 'ocean', 1942],
  );
  assert.deepEqual(values.site_types, ['wreck']);
  assert.equal(values.research, 'verified');
  assert.equal(values.region_id, R1, 'research names no region, so its position gives one');
  // What the place is and where it came from is the diver's and the admin's.
  assert.deepEqual([values.name, values.location, values.country, values.status, values.source, values.wreck_name], ['Cove', HERE, 'MT', 'active', null, null]);
  assert.deepEqual(
    plan.provenance.map((row) => [row.source, row.source_id, row.place_table, row.place_id]),
    [['research', SITE, 'dive_sites', SITE]],
  );
  assert.equal(plan.layers.length, 1);
  assert.ok(plan.layers[0].details && plan.layers[0].facts.length === 1 && plan.layers[0].notes.length === 1);
  assert.deepEqual(plan.marks, [NOTE]);
  assert.deepEqual(plan.suggestions, []);
  assert.deepEqual(plan.counts.divers, { filled: 1, unchanged: 0, inReview: 0 });
});

test('what the place holds stays, is listed, and is never credited to research’s sources', () => {
  const plan = planOf([found()], holding(place({ max_depth_m: 20, description: 'Mine.' })));
  const [{ values }] = plan.updates;
  assert.deepEqual([values.max_depth_m, values.description, values.min_depth_m], [20, 'Mine.', 12]);
  assert.deepEqual(plan.listed.diverDiffers, [
    { id: SITE, field: 'description' },
    { id: SITE, field: 'max_depth_m' },
  ]);
  assert.deepEqual(plan.suggestions, []);
  assert.deepEqual(plan.layers[0].details.field_sources, { suitable_for: [1] });
  // Research with nothing to say on a field says nothing else.
  const silent = planOf([found(compact({ water_body: null, entry: [] }))], holding(place({ water_body: 'lake', entry: ['boat'] })));
  assert.deepEqual(silent.listed.diverDiffers, []);
  assert.deepEqual([silent.updates[0].values.water_body, silent.updates[0].values.entry], ['lake', ['boat']]);
});

test('what the place said before research said the same is still its own at the next pass', () => {
  const before = holding(place({ entry: ['shore'], water_body: 'ocean', max_depth_m: 16 }));
  const first = planOf([found()], before);
  assert.deepEqual(first.listed.diverDiffers, []);
  const state = stateAfter(first, before);
  nothingPlanned(planOf([found()], state));
  const later = found({ researched_at: LATER, ...compact({ entry: ['boat'], water_body: 'lake', max_depth_m: null, min_depth_m: null }) });
  const plan = planOf([later], state);
  assert.deepEqual([plan.updates[0].values.entry, plan.updates[0].values.water_body, plan.updates[0].values.max_depth_m], [['shore'], 'ocean', 16]);
  assert.equal(plan.updates[0].values.min_depth_m, null, 'the shallowest was research’s, and goes with it');
  assert.deepEqual(plan.listed.diverDiffers.map((item) => item.field), ['entry', 'water_body']);
  nothingPlanned(planOf([later], stateAfter(plan, state)));
});

test('a second run with the same result writes nothing, and lists what differs again', () => {
  const before = holding(place({ max_depth_m: 20 }));
  const state = stateAfter(planOf([found()], before), before);
  assert.equal(state.marks.size, 0);
  const again = planOf([found()], state);
  nothingPlanned(again);
  assert.deepEqual(again.listed.diverDiffers, [{ id: SITE, field: 'max_depth_m' }]);
  assert.deepEqual(again.counts.divers, { filled: 0, unchanged: 1, inReview: 0 });
});

test('a later pass moves only what research wrote and nobody changed', () => {
  const before = holding(place({ max_depth_m: 20 }));
  const state = stateAfter(planOf([found()], before), before);
  state.places.get(SITE).values.water_body = 'lake'; // the admin's correction
  const later = found({ researched_at: LATER, ...compact({ description: { text: 'Better.', sources: [1] }, water_body: 'quarry', max_depth_m: 18, wreck_sunk_year: null }) });
  const plan = planOf([later], state);
  const [{ values }] = plan.updates;
  assert.deepEqual([values.description, values.water_body, values.max_depth_m], ['Better.', 'lake', 20]);
  assert.equal(values.wreck_sunk_year, null, 'what research no longer says goes with it');
  assert.deepEqual(plan.listed.diverDiffers.map((item) => item.field), ['max_depth_m', 'water_body']);
  // One the admin put to research's by hand is the place's own as well.
  state.places.get(SITE).values.max_depth_m = 16;
  const taken = planOf([later], stateAfter(planOf([found()], state), state));
  assert.equal(taken.updates[0].values.max_depth_m, 16);
  assert.deepEqual(taken.listed.diverDiffers.map((item) => item.field), ['max_depth_m', 'water_body']);
  // And one the admin corrected after research filled it in, when research comes round to it.
  const round = found({ researched_at: LATER, ...compact({ water_body: 'lake' }) });
  const agreed = stateAfter(planOf([round], state), state);
  const after = planOf([found({ researched_at: '2026-12-22T00:00:00.000Z', ...compact({ water_body: 'quarry' }) })], agreed);
  assert.deepEqual(after.listed.diverDiffers.map((item) => item.field), ['water_body']);
  assert.ok(after.updates.every((row) => row.values.water_body === 'lake'));
  // Nor when the admin then goes back to what research once wrote: it is the admin's now.
  const back = stateAfter(after, agreed);
  back.places.get(SITE).values.water_body = 'ocean';
  const last = planOf([found({ researched_at: '2026-12-23T00:00:00.000Z', ...compact({ water_body: 'quarry' }) })], back);
  assert.deepEqual(last.listed.diverDiffers.map((item) => item.field), ['water_body']);
  assert.ok(last.updates.every((row) => row.values.water_body === 'ocean'));
});

test('a value the admin removed is not put back', () => {
  const before = holding(place());
  const state = stateAfter(planOf([found()], before), before);
  state.places.get(SITE).values.wreck_sunk_year = null;
  const plan = planOf([found()], state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.diverDiffers, [{ id: SITE, field: 'wreck_sunk_year' }]);
});

test('research’s shallowest depth does not go in under a shallower deepest one', () => {
  const before = holding(place({ max_depth_m: 10 }));
  const plan = planOf([found()], before);
  assert.deepEqual([plan.updates[0].values.min_depth_m, plan.updates[0].values.max_depth_m], [null, 10]);
  assert.deepEqual(plan.listed.diverDiffers.map((item) => item.field), ['max_depth_m', 'min_depth_m']);
  // Once the deepest is put right, it does.
  const state = stateAfter(plan, before);
  state.places.get(SITE).values.max_depth_m = 16;
  assert.equal(planOf([found()], state).updates[0].values.min_depth_m, 12);
});

test('another name research gives is listed; its other names leave out the one the place goes by', () => {
  const plan = planOf([found(compact({ name: 'Blue Cove', alt_names: ['cove', 'Old Cove'] }))], holding(place()));
  assert.deepEqual(plan.updates[0].values.alt_names, ['Old Cove']);
  assert.equal(plan.updates[0].values.name, 'Cove');
  assert.deepEqual(plan.listed.diverDiffers, [{ id: SITE, field: 'name' }]);
  // Renamed since, it goes by the name research gives.
  const renamed = planOf([found(compact({ name: 'Blue Cove' }))], holding(place({ name: 'Blue Cove' })));
  assert.deepEqual(renamed.listed.diverDiffers, []);
});

test('a region research names wins over the position’s; one the admin set stays', () => {
  const named = found({ region: { id: R2, proposal: null } });
  assert.equal(planOf([named], holding(place())).updates[0].values.region_id, R2);
  const plan = planOf([named], holding(place({ region_id: R1 })));
  assert.equal(plan.updates[0].values.region_id, R1);
  assert.deepEqual(plan.listed.diverDiffers, [{ id: SITE, field: 'region_id' }]);
});

test('a place with no country takes the region its position lies in', () => {
  // As a phone with no signal, or the browser, adds it.
  const plan = planOf([found()], holding(place({ country: null })));
  assert.equal(plan.updates[0].values.region_id, R1);
  assert.equal(plan.updates[0].values.country, null, 'which stays the admin’s to give');
  // The one it has is asked first: this area is Malta's.
  assert.equal(planOf([found()], holding(place({ country: 'IT' }))).updates[0].values.region_id, null);
});

test('a hidden place takes the research and stays hidden', () => {
  const plan = planOf([found()], holding(place({ status: 'hidden' })));
  assert.deepEqual([plan.updates[0].values.status, plan.updates[0].values.description], ['hidden', 'A wreck on sand.']);
  assert.deepEqual(plan.marks, [NOTE]);
});

test('a place in review gets the research but its row stays the diver’s, until it is public', () => {
  const before = holding(inReview());
  const plan = planOf([found()], before);
  assert.deepEqual([plan.updates, plan.provenance], [[], []]);
  assert.equal(plan.layers.length, 1);
  assert.deepEqual(plan.layers[0].details.field_sources, {}, 'the place holds none of research’s values yet');
  assert.deepEqual(plan.marks, [NOTE]);
  assert.deepEqual(plan.counts.divers, { filled: 0, unchanged: 0, inReview: 1 });

  const state = stateAfter(plan, before);
  nothingPlanned(planOf([found()], state));
  Object.assign(state.places.get(SITE), { approved: true });
  state.places.get(SITE).values.status = 'active';
  const approved = planOf([found()], state);
  assert.equal(approved.updates[0].values.description, 'A wreck on sand.');
  assert.deepEqual(approved.layers[0].details.field_sources, { description: [1], max_depth_m: [1], suitable_for: [1] });
  assert.equal(approved.layers[0].facts, null);
});

test('research finding no dive site neither hides a diver’s place nor marks it: the admin decides', () => {
  const no = found({ verdict: 'no' });
  const plan = planOf([no], holding(place()));
  assert.deepEqual([plan.updates[0].values.status, plan.updates[0].values.research], ['active', null]);
  assert.deepEqual(plan.listed.diverNo, [{ id: SITE }]);
  assert.deepEqual(plan.listed.hiddenByResearch, []);
  assert.deepEqual(planOf([no], holding(inReview())).listed.diverNo, [{ id: SITE }]);
  assert.deepEqual(planOf([no], holding(place({ status: 'hidden' }))).listed.diverNo, [], 'the admin has decided');
  // A ban is shown, not doubted.
  const banned = planOf([found({ verdict: 'no', notice: 'prohibited' })], holding(place()));
  assert.equal(banned.updates[0].values.notice, 'prohibited');
  assert.deepEqual(banned.listed.diverNo, []);
});

test('a place that is gone, merged, private or not added is left alone and listed', () => {
  const cases = [
    [undefined, 'not in the catalogue'],
    [place({}, { deleted_at: '2026-12-02' }), 'deleted'],
    [place({ status: 'merged' }), 'merged into another place'],
    [place({ status: 'private' }, { approved: false }), 'private'],
  ];
  for (const [held, why] of cases) {
    const plan = planOf([found()], holding(held));
    nothingPlanned(plan);
    assert.deepEqual(plan.listed.diverSkipped, [{ id: SITE, why }]);
    assert.deepEqual(plan.counts.divers, { filled: 0, unchanged: 0, inReview: 0 });
  }
});

test('a mark set after the stored pass waits for the next one', () => {
  const before = holding(place());
  const state = stateAfter(planOf([found()], before), before);
  state.marks.set(SITE, ['note-2']);
  nothingPlanned(planOf([found()], state));
  assert.deepEqual(planOf([found({ researched_at: LATER })], state).marks, ['note-2']);
});

// ---- places from OpenStreetMap ------------------------------------------------------------------

const element = (id) => ({ type: 'node', id, lat: HERE.latitude, lon: HERE.longitude, tags: { name: `Place ${id}`, sport: 'scuba_diving' } });

/** The catalogue after a run over `elements`, as `new` ids: one place only. */
const imported = (results = []) => stateAfter(planOf(results, emptyState(), [element(1)]));

test('an OpenStreetMap site’s mark closes with the pass that answers it', () => {
  const state = imported([result()]);
  state.marks.set('new', ['note-1']);
  nothingPlanned(planOf([result()], state, [element(1)]));
  assert.deepEqual(planOf([result({ researched_at: LATER })], state, [element(1)]).marks, ['note-1']);
  // Not researched before: any result answers it.
  const first = imported();
  first.marks.set('new', ['note-1']);
  assert.deepEqual(planOf([result()], first, [element(1)]).marks, ['note-1']);
});

test('a marked site OpenStreetMap no longer has still gets its result, from the last values', () => {
  const state = imported();
  const without = planOf([result()], state, [element(2)]);
  assert.deepEqual(without.updates, [], 'unmarked, it is left as it is');
  state.marks.set('new', ['note-1']);
  const plan = planOf([result()], state, [element(2)]);
  assert.equal(plan.updates.length, 1);
  assert.deepEqual([plan.updates[0].id, plan.updates[0].values.name, plan.updates[0].values.description], ['new', 'Place 1', 'A wreck on sand.']);
  assert.equal(plan.updates[0].values.region_id, R1);
  assert.deepEqual(plan.marks, ['note-1']);
  assert.deepEqual(plan.listed.vanished, [{ id: 'new', sourceId: 'node/1' }], 'it is still gone from OpenStreetMap');
  nothingPlanned(planOf([result()], stateAfter(plan, state), [element(2)]));
  // Its region is the one its position lies in now, as for every other site.
  state.places.get('new').values.region_id = null;
  state.provenance.get('osm:node/1').last_values.region_id = null;
  assert.equal(planOf([result()], state, [element(2)]).updates[0].values.region_id, R1);
});

test('a marked site retagged as a centre gets its result, and is listed as a centre', () => {
  const state = imported();
  const centre = { ...element(1), tags: { name: 'Place 1', amenity: 'dive_centre' } };
  nothingPlanned(planOf([result()], state, [centre]));
  state.marks.set('new', ['note-1']);
  const plan = planOf([result()], state, [centre]);
  assert.deepEqual(plan.updates.map((row) => [row.table, row.id, row.values.name, row.values.description]), [['dive_sites', 'new', 'Place 1', 'A wreck on sand.']]);
  assert.deepEqual([plan.inserts, plan.marks], [[], ['note-1']]);
  assert.deepEqual(plan.listed.kindChanged, [{ id: 'new', sourceId: 'node/1' }]);
  assert.deepEqual(plan.listed.vanished, []);
  nothingPlanned(planOf([result()], stateAfter(plan, state), [centre]));
});

/**
 * The catalogue after research corrected Place 1 to Right, and the admin marked it again; and the next
 * result as the marked list gives it, when the queue does not hold the element: by the name the place
 * goes by here, with no tags.
 */
const corrected = (elementNow = element(1)) => {
  const state = stateAfter(planOf([result({ osm: { ...result().osm, name: 'Place 1' }, ...compact({ name: 'Right' }) })], emptyState(), [elementNow]));
  assert.equal(state.places.get('new').values.name, 'Right');
  state.marks.set('new', ['note-1']);
  return state;
};
const byOurName = (name, over = {}) =>
  result({ osm: { ...result().osm, name, tags: {} }, researched_at: LATER, ...compact({ name: null, ...over }) });

test('a name research corrected before stays when the site was researched by it', () => {
  // The element is gone, or is newer than the queue.
  for (const elements of [[element(2)], [element(1)]]) {
    const state = corrected();
    const plan = planOf([byOurName('Right')], state, elements);
    assert.deepEqual(plan.updates, []);
    assert.deepEqual(plan.suggestions, []);
    assert.deepEqual(plan.listed.keptCorrections, []);
    assert.deepEqual(plan.marks, ['note-1']);
    assert.deepEqual([state.places.get('new').values.name, state.places.get('new').values.alt_names], ['Right', ['Place 1']]);

    const better = planOf([byOurName('Right', { name: 'Better' })], state, elements);
    assert.deepEqual([better.updates[0].values.name, better.updates[0].values.alt_names], ['Better', ['Place 1']]);
    assert.deepEqual(better.suggestions, [], 'OpenStreetMap said nothing new');
    nothingPlanned(planOf([byOurName('Right', { name: 'Better' })], stateAfter(better, state), elements));
  }
});

test('what the admin took out of a public place stays out, also after a pass that says nothing of it', () => {
  const pass = (day, water_body) => found({ researched_at: `2026-12-${day}T00:00:00.000Z`, ...compact({ water_body }) });
  const start = holding(place());
  let state = stateAfter(planOf([pass(21, 'ocean')], start), start);
  assert.equal(state.places.get(SITE).values.water_body, 'ocean');
  state.places.get(SITE).values.water_body = null;
  for (const [day, says, listed] of [[22, 'lake', ['water_body']], [23, null, []], [24, 'quarry', ['water_body']]]) {
    const plan = planOf([pass(day, says)], state);
    assert.deepEqual(plan.listed.diverDiffers.map((item) => item.field), listed);
    state = stateAfter(plan, state);
    assert.equal(state.places.get(SITE).values.water_body, null);
  }
});

test('what research takes back it may fill in again', () => {
  let state = holding(place());
  for (const [day, says] of [[21, 'ocean'], [22, null], [23, 'quarry']]) {
    const plan = planOf([found({ researched_at: `2026-12-${day}T00:00:00.000Z`, ...compact({ water_body: says }) })], state);
    assert.deepEqual(plan.listed.diverDiffers, []);
    state = stateAfter(plan, state);
    assert.equal(state.places.get(SITE).values.water_body, says);
  }
});

test('OpenStreetMap’s new name waits a run where research’s is filed first, and is filed by the next', () => {
  const state = corrected();
  state.places.get('new').values.name = 'Mine';
  const elements = [{ ...element(1), tags: { ...element(1).tags, name: 'Place One' } }];
  const res = byOurName('Mine', { name: 'Better' });
  const first = planOf([res], state, elements);
  assert.deepEqual(first.suggestions.map((row) => row.fields), [{ name: 'Better' }]);
  const after = stateAfter(first, state);
  assert.equal(after.provenance.get('osm:node/1').last_values.name, 'Place 1');
  const second = planOf([res], after, elements);
  assert.deepEqual(second.suggestions.map((row) => row.fields), [{ name: 'Place One' }]);
  nothingPlanned(planOf([res], stateAfter(second, after), elements));
});

test('a result with OpenStreetMap’s tags that says nothing of the name takes a correction back, as before', () => {
  const plan = planOf([result({ researched_at: '2026-12-22T00:00:00.000Z' })], corrected(), [element(1)]);
  assert.equal(plan.updates[0].values.name, 'Place 1');
});

test('a result by our name goes into a catalogue that does not have the site as any other does', () => {
  const plan = planOf([byOurName('Place 1', { name: 'Right' })], emptyState(), [element(1)]);
  assert.equal(plan.inserts[0].values.name, 'Right');
  assert.deepEqual([plan.suggestions, plan.listed.osmUnderResearch], [[], []]);
});

const kept = [{ id: 'new', sourceId: 'node/1', field: 'name' }];

test('a name the admin gave stays the admin’s, whatever research that says nothing of it saw', () => {
  for (const before of [corrected(), imported()]) {
    before.places.get('new').values.name = 'Mine';
    for (const elements of [[element(2)], [element(1)]]) {
      before.marks.set('new', ['note-1']);
      const plan = planOf([byOurName('Mine')], before, elements);
      assert.deepEqual([plan.updates.map((row) => row.values.name).filter((name) => name !== 'Mine'), plan.suggestions, plan.listed.keptCorrections], [[], [], kept]);
    }
  }
  // Researched again from the queue, by OpenStreetMap's name, it is still a correction.
  const state = imported();
  state.places.get('new').values.name = 'Mine';
  const loaded = stateAfter(planOf([byOurName('Mine')], state, [element(1)]), state);
  const again = result({ osm: { ...result().osm, name: 'Place 1' }, researched_at: '2026-12-22T00:00:00.000Z' });
  const plan = planOf([again], loaded, [element(1)]);
  assert.deepEqual([plan.updates, plan.listed.keptCorrections], [[], kept]);
});

test('a name research never gave follows OpenStreetMap, and stays there at the next import', () => {
  const named = (name, more = {}) => ({ ...element(1), tags: { ...element(1).tags, name, ...more } });
  const arabic = named('شعاب');
  const cases = [
    ['renamed after the result was loaded', element(1), true, named('Place One'), 'Place 1', 'Place One'],
    ['renamed before', element(1), false, named('Place One'), 'Place 1', 'Place One'],
    ['given an English name', arabic, true, named('شعاب', { 'name:en': 'Reef' }), 'شعاب', 'Reef'],
  ];
  for (const [what, first, load, then, seen, expected] of cases) {
    let state = stateAfter(planOf([], emptyState(), [first]));
    const res = byOurName(seen);
    if (load) state = stateAfter(planOf([res], state, [first]), state);
    const plan = planOf([res], state, [then]);
    assert.equal(plan.updates[0].values.name, expected, what);
    assert.deepEqual(plan.listed.renamedByResearch, [], what);
    nothingPlanned(planOf([res], stateAfter(plan, state), [then]));
  }
});

test('OpenStreetMap’s changes under a name research gave are weighed as for any other site', () => {
  const now = (name) => [{ ...element(1), tags: { ...element(1).tags, name } }];
  // It comes round to the name, and away from it again.
  let state = corrected();
  const silent = byOurName('Right');
  const round = planOf([silent], state, now('Right'));
  assert.equal(round.suggestions.length, 0);
  state = stateAfter(round, state);
  assert.equal(state.places.get('new').values.name, 'Right');
  nothingPlanned(planOf([silent], state, now('Right')));
  const away = planOf([silent], state, now('Wrong'));
  assert.deepEqual(away.suggestions.map((row) => row.fields), [{ name: 'Wrong' }]);
  state = stateAfter(away, state);
  assert.equal(state.places.get('new').values.name, 'Right');
  nothingPlanned(planOf([silent], state, now('Wrong')));
  // Renamed between the research that first corrects the name and the import that loads it.
  const plain = imported();
  const first = planOf([byOurName('Place 1', { name: 'Right' })], plain, now('Place One'));
  assert.equal(first.updates[0].values.name, 'Right');
  assert.deepEqual(first.suggestions.map((row) => row.fields), [{ name: 'Place One' }]);
  nothingPlanned(planOf([byOurName('Place 1', { name: 'Right' })], stateAfter(first, plain), now('Place One')));
});

test('a site the queue does not hold keeps its name in its own script, and no other of OpenStreetMap’s', () => {
  const cases = [
    [{ name: 'شعاب', 'name:en': 'Reef' }, ['شعاب'], ['شعاب', 'Old Reef']],
    [{ name: 'Reef', alt_name: 'The Reef' }, ['The Reef'], ['Old Reef']],
  ];
  for (const [tags, before, after] of cases) {
    const reef = { ...element(1), tags: { ...element(1).tags, ...tags } };
    const state = stateAfter(planOf([], emptyState(), [reef]));
    assert.deepEqual([state.places.get('new').values.name, state.places.get('new').values.alt_names], ['Reef', before]);
    state.marks.set('new', ['note-1']);
    for (const elements of [[element(2)], [reef]]) {
      const plan = planOf([byOurName('Reef', { alt_names: ['Old Reef'] })], state, elements);
      assert.deepEqual([plan.updates[0].values.name, plan.updates[0].values.alt_names], ['Reef', after]);
    }
  }
});

test('research with nowhere to go is listed, a marked place’s is not', () => {
  const state = imported();
  state.marks.set('new', ['note-1']);
  const results = [result(), result({ key: 'osm:node/9' }), found()];
  const built = buildDesired([element(2)], results, REGIONS);
  assert.deepEqual(built.researchWithoutSite, ['node/1', 'node/9']);
  assert.deepEqual(withState(built, results, REGIONS, state).researchWithoutSite, ['node/9']);
});

// ---- the report ---------------------------------------------------------------------------------

test('the report counts the divers’ places and the marks, and says nothing when there are none', () => {
  const text = (results, state) => {
    const built = buildDesired([element(2)], results, REGIONS);
    const { desired, own, researchWithoutSite } = withState(built, results, REGIONS, state);
    const plan = planImport(desired, state, () => 'new', lookUp, own);
    return formatSummary({ plan, regionPlan: noRegions, built: { ...built, researchWithoutSite }, researchFiles: results.length, osmAsOf: null, write: false });
  };
  const some = text([found({ verdict: 'no' })], holding(place({ max_depth_m: 20 })));
  assert.match(some, /Researched places divers added: 1 filled in, 0 unchanged, 0 in review/);
  assert.match(some, /Research first marks answered: 1/);
  assert.match(some, new RegExp(`research says something else of a place a diver added — the place’s value kept \\(1\\):\\n {4}${SITE} max_depth_m`));
  assert.match(some, new RegExp(`research found no dive site where a diver added one — left as it is, for the admin \\(1\\):\\n {4}${SITE}`));
  assert.match(text([found()], holding(undefined)), new RegExp(`${SITE} — not in the catalogue`));
  assert.doesNotMatch(text([], emptyState()), /divers added|Research first/);
});

// ---- against a real Postgres --------------------------------------------------------------------

const DIVER = '019ad000-0000-7000-8000-0000000000d1';

const addPlace = (client, id, over = {}) => {
  const row = { name: 'Cove', status: 'active', approved: true, max_depth_m: null, ...over };
  return client.query(
    `insert into public.dive_sites (id, name, country, location, max_depth_m, status, approved_at, approved_via, created_by)
     values ($1, $2, 'MT', extensions.st_setsrid(extensions.st_makepoint(14.5155983, 35.9026619), 4326)::extensions.geography, $3, $4,
             case when $5 then now() end, case when $5 then 'admin' end, null)`,
    [id, row.name, row.max_depth_m, row.status, row.approved],
  );
};
const mark = async (client, id, kind = 'research') =>
  (await client.query("insert into public.dive_site_review_notes (site_id, kind, note) values ($1, $2, 'Research first') returning id", [id, kind])).rows[0].id;

const importOnce = async (client, results, elements = []) => {
  const built = buildDesired(elements, results, REGIONS);
  const state = await readState(client, built.ownIds);
  const { desired, own } = withState(built, results, REGIONS, state);
  const plan = planImport(desired, state, uuidv7, lookUp, own);
  return { plan, state, written: await applyImport(client, plan, noRegions) };
};

test('a diver’s place is filled in, its mark closed and nobody else’s touched', integration, async () => {
  const client = await freshCatalogue();
  try {
    await client.query('insert into public.dive_regions (id, name, countries) values ($1, $2, $3)', [R1, 'South', '["MT"]']);
    await addPlace(client, SITE, { max_depth_m: 20 });
    await addPlace(client, DIVER, { name: 'Another' });
    const answered = await mark(client, SITE);
    const waiting = await mark(client, DIVER);
    const other = await mark(client, SITE, 'position');
    const before = (await client.query('select updated_at from public.dive_sites where id = $1', [DIVER])).rows[0].updated_at;

    const { written } = await importOnce(client, [found()]);
    assert.deepEqual([written.inserted, written.updated, written.layers, written.marks], [0, 1, 1, 1]);
    const { rows } = await client.query(
      'select name, max_depth_m, min_depth_m, research, region_id, status, source, approved_via, extensions.st_y(location::extensions.geometry) as lat from public.dive_sites where id = $1',
      [SITE],
    );
    assert.deepEqual(rows, [
      { name: 'Cove', max_depth_m: 20, min_depth_m: 12, research: 'verified', region_id: R1, status: 'active', source: null, approved_via: 'admin', lat: 35.9026619 },
    ]);
    const notes = new Map((await client.query("select id, status from public.dive_site_review_notes where research_version is null")).rows.map((row) => [row.id, row.status]));
    assert.deepEqual([notes.get(answered), notes.get(waiting), notes.get(other)], ['resolved', 'open', 'open'], 'another note on the place is no mark');
    assert.deepEqual((await client.query('select updated_at from public.dive_sites where id = $1', [DIVER])).rows[0].updated_at, before);

    const { plan, state } = await importOnce(client, [found()]);
    nothingPlanned(plan);
    assert.equal(state.places.has(DIVER), false, 'a place with no result is not read');
    assert.deepEqual([...regionRefsAfter(plan, state)], [R1]);
  } finally {
    await client.end();
  }
});

test('a place in review keeps its row, and a private one is not touched at all', integration, async () => {
  const client = await freshCatalogue();
  try {
    await addPlace(client, SITE, { status: 'pending', approved: false });
    await mark(client, SITE);
    const row = async () => (await client.query('select to_jsonb(s) as row from public.dive_sites s where id = $1', [SITE])).rows[0].row;
    const before = await row();
    const { written } = await importOnce(client, [found()]);
    assert.deepEqual([written.updated, written.layers, written.marks], [0, 1, 1]);
    assert.deepEqual(await row(), before);
    assert.equal((await client.query('select count(*)::int as n from public.dive_site_facts where site_id = $1', [SITE])).rows[0].n, 1);

    await client.query("update public.dive_sites set status = 'private', rejected_at = now() where id = $1", [SITE]);
    const { plan } = await importOnce(client, [found({ researched_at: LATER })]);
    nothingPlanned(plan);
    assert.deepEqual(plan.listed.diverSkipped, [{ id: SITE, why: 'private' }]);
  } finally {
    await client.end();
  }
});

test('a mark set while the run was deciding stays open', integration, async () => {
  const client = await freshCatalogue();
  try {
    await addPlace(client, SITE);
    const first = await mark(client, SITE);
    const built = buildDesired([], [found()], REGIONS);
    const state = await readState(client, built.ownIds);
    const { own } = withState(built, [found()], REGIONS, state);
    const plan = planImport([], state, uuidv7, { countryAt: () => 'MT', regionAt: () => null }, own);
    plan.updates[0].values.region_id = null;
    await client.query("update public.dive_site_review_notes set status = 'resolved' where id = $1", [first]);
    const second = await mark(client, SITE);
    await applyImport(client, plan, noRegions);
    assert.equal((await client.query('select status from public.dive_site_review_notes where id = $1', [second])).rows[0].status, 'open');
  } finally {
    await client.end();
  }
});

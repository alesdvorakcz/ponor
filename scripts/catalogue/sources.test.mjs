// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Places of other sources than OpenStreetMap (#236),
// from what the sources say to what a run plans, and over an in-memory catalogue what the next run plans.
// Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decide } from './import.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';

const ID = '01a2c65d-0000-7000-8000-00000000000a';
const MALTA = { lat: 35.9, lon: 14.5 };
const BALI = { lat: -8.2739, lon: 115.5926 };
const SOUTH = '019ad000-0000-7000-8000-0000000000a1';
const EAST = '019ad000-0000-7000-8000-0000000000b2';
const REGIONS = [
  { id: SOUTH, name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 36.5, 15] }] },
  { id: EAST, name: 'East', countries: ['ID'], areas: [{ box: [-9, 115, -8, 116] }] },
];
/** `metres` north of `at`. */
const north = ({ lat, lon }, metres) => ({ lat: lat + metres / 111_195, lon });

const other = (over = {}) => ({
  id: ID,
  source: 'wikidata',
  source_id: 'wikidata_Q1',
  name: 'Kelpstone',
  ...MALTA,
  page: 'https://data.example/Q1',
  read_at: '2026-12-30',
  ...over,
});
/** Research of a place OpenStreetMap does not have: no tags, and the name the list gives it. */
const found = (over = {}) =>
  result({ key: `site:${ID}`, osm: { id: null, name: 'Kelpstone', ...MALTA, tags: {} }, researched_at: '2026-12-30T12:00:00.000Z', ...over });
const element = (id, at, tags = {}) => ({ type: 'node', id, ...at, tags: { name: 'Kelpstone', sport: 'scuba_diving', ...tags } });
const answers = (...rows) => ({
  samePlace: new Map(rows.map((row) => [`${ID} ${row.key ?? 'osm:node/1'}`, { id: ID, key: 'osm:node/1', ...row }])),
  position: new Map(),
  leaveOut: new Map(),
  website: new Map(),
});

const ids = () => {
  let n = 0;
  return () => `new-${++n}`;
};
const run = (inputs, state = emptyState()) =>
  decide({ elements: [], results: [], regions: REGIONS, others: [], answers: answers(), ...inputs }, state, ids()).plan;
const rowsOf = (plan) => plan.provenance.map((row) => [row.source, row.source_id, row.place_id]);
const quiet = (plan) => {
  for (const part of ['inserts', 'updates', 'provenance', 'layers', 'suggestions']) assert.deepEqual(plan[part], [], part);
};
/** Runs the inputs again over what the plan wrote, and expects nothing. */
const settles = (inputs, plan, before) => {
  const state = stateAfter(plan, before);
  quiet(run(inputs, state));
  return state;
};

test('a verified place of another source goes in under its own id, with its source’s word', () => {
  const inputs = { others: [other()], results: [found()] };
  const plan = run(inputs);
  assert.equal(plan.inserts.length, 1);
  const [{ id, table, values }] = plan.inserts;
  assert.deepEqual([id, table], [ID, 'dive_sites']);
  assert.deepEqual([values.name, values.source, values.status, values.research, values.country, values.region_id], ['Kelpstone', 'wikidata', 'active', 'verified', 'MT', SOUTH]);
  assert.deepEqual(values.location, { latitude: MALTA.lat, longitude: MALTA.lon });
  assert.equal(values.max_depth_m, 16);
  assert.equal(values.wreck_name, 'Kelpstone', 'research calls it a wreck, so it has a wreck’s name as OpenStreetMap’s wrecks do');
  assert.deepEqual(rowsOf(plan), [
    ['wikidata', 'wikidata_Q1', ID],
    ['research', ID, ID],
  ]);
  assert.equal(plan.layers[0].siteId, ID);
  assert.equal(plan.layers[0].facts.length, 1);
  settles(inputs, plan);
});

test('one that is unclear, or that nobody researched yet, waits and is listed', () => {
  for (const results of [[found({ verdict: 'unclear' })], []]) {
    const plan = run({ others: [other()], results });
    quiet(plan);
    assert.deepEqual(plan.listed.waitingUnclear, ['wikidata_Q1']);
  }
});

test('one that is no dive site is left out', () => {
  const plan = run({ others: [other()], results: [found({ verdict: 'no' })] });
  quiet(plan);
  assert.deepEqual(plan.listed.skippedNo, ['wikidata_Q1']);
});

test('a documented ban puts a place in with its notice, whatever the verdict', () => {
  for (const verdict of ['unclear', 'no']) {
    const inputs = { others: [other()], results: [found({ verdict, notice: 'prohibited' })] };
    const plan = run(inputs);
    assert.deepEqual([plan.inserts[0]?.values.notice, plan.inserts[0]?.values.status], ['prohibited', 'active']);
    settles(inputs, plan);
  }
});

test('a place loaded before that research now calls no dive site is hidden', () => {
  const state = stateAfter(run({ others: [other()], results: [found()] }));
  const plan = run({ others: [other()], results: [found({ verdict: 'no', researched_at: '2027-02-01T12:00:00.000Z' })] }, state);
  assert.equal(plan.updates[0].values.status, 'hidden');
  assert.deepEqual(plan.listed.hiddenByResearch.map(({ id }) => id), [ID]);
});

test('a corrected name of such a place is a correction, and the list’s stays as another name', () => {
  const inputs = { others: [other()], results: [found({ compact: { ...result().compact, name: 'Kelp Stone' } })] };
  const plan = run(inputs);
  assert.deepEqual([plan.inserts[0].values.name, plan.inserts[0].values.alt_names], ['Kelp Stone', ['Kelpstone']]);
  settles(inputs, plan);
});

test('a position a page prints: the page is among the sources the place’s page lists', () => {
  const page = other({ source: 'page', source_id: ID, page: 'https://club.example/kelpstone' });
  const inputs = { others: [page], results: [found()] };
  const plan = run(inputs);
  const { sources } = plan.layers[0].details;
  assert.deepEqual(sources.map(({ n, url }) => [n, url]), [
    [1, 'https://example.org/a'],
    [2, 'https://club.example/kelpstone'],
  ]);
  assert.deepEqual(sources[1], { n: 2, kind: 'other', url: 'https://club.example/kelpstone', title: 'club.example', publisher: 'club.example', read_at: '2026-12-30' });
  settles(inputs, plan);
  // One research read is named once.
  const named = run({ others: [other({ source: 'page', source_id: ID, page: 'https://example.org/a' })], results: [found()] });
  assert.equal(named.layers[0].details.sources.length, 1);
});

test('research of a place that is in no list is of a place a diver added, as before', () => {
  const plan = run({ results: [found()] });
  quiet(plan);
  assert.deepEqual(plan.listed.diverSkipped, [{ id: ID, why: 'not in the catalogue' }]);
});

// ---- one place from two sources ------------------------------------------------------------

const near = (metres, tags) => [element(1, north(MALTA, metres), tags)];

test('both new and next door: one place under our id, with OpenStreetMap’s name, pin and word', () => {
  const inputs = { elements: near(150, { name: 'KELPSTONE', 'scuba_diving:maxdepth': '20' }), others: [other()], results: [found()] };
  const plan = run(inputs);
  assert.equal(plan.inserts.length, 1);
  const [{ id, values }] = plan.inserts;
  assert.deepEqual([id, values.name, values.source, values.research, values.max_depth_m], [ID, 'KELPSTONE', 'osm', 'verified', 16]);
  assert.equal(values.location.latitude, north(MALTA, 150).lat);
  assert.deepEqual(rowsOf(plan), [
    ['osm', 'node/1', ID],
    ['wikidata', 'wikidata_Q1', ID],
    ['research', ID, ID],
  ]);
  assert.deepEqual(plan.listed.joined, [{ id: ID, sourceId: 'node/1', newSourceId: 'wikidata_Q1' }]);
  const again = run(inputs, settles(inputs, plan));
  assert.deepEqual(again.listed.joined, [], 'a join is news once');
});

test('OpenStreetMap’s is in the catalogue already: the place keeps its id, and only learns the source', () => {
  const osmOnly = { elements: near(150), results: [result()] };
  const state = stateAfter(run(osmOnly));
  assert.ok(state.places.has('new-1'));
  const inputs = { ...osmOnly, others: [other()] };
  const plan = run(inputs, state);
  assert.deepEqual([plan.inserts, plan.updates], [[], []]);
  assert.deepEqual(rowsOf(plan), [['wikidata', 'wikidata_Q1', 'new-1']]);
  settles(inputs, plan, state);
});

test('ours is in the catalogue already: it keeps its id and follows OpenStreetMap from now on', () => {
  const before = { others: [other()], results: [found()] };
  const state = stateAfter(run(before));
  const inputs = { ...before, elements: near(150, { name: 'Kelpstone Wreck', alt_name: 'Kelpstone', 'scuba_diving:maxdepth': '20' }) };
  const plan = run(inputs, state);
  assert.deepEqual(plan.inserts, []);
  assert.deepEqual(plan.suggestions, [], 'OpenStreetMap’s first word on a depth research has is no change of its mind');
  assert.deepEqual([plan.updates[0].id, plan.updates[0].values.name, plan.updates[0].values.source], [ID, 'Kelpstone Wreck', 'osm']);
  assert.equal(plan.updates[0].values.location.latitude, north(MALTA, 150).lat);
  assert.deepEqual(rowsOf(plan), [['osm', 'node/1', ID]]);
  settles(inputs, plan, state);
});

test('…but a name somebody corrected stays, and OpenStreetMap’s is filed', () => {
  const before = { others: [other()], results: [found()] };
  const state = stateAfter(run(before));
  state.places.get(ID).values.name = 'The Kelpstone';
  const inputs = { ...before, elements: near(150, { name: 'Kelpstone Wreck', alt_name: 'Kelpstone' }) };
  const plan = run(inputs, state);
  assert.equal(plan.updates[0].values.name, 'The Kelpstone');
  assert.deepEqual(plan.suggestions, [{ table: 'dive_sites', placeId: ID, sourceKey: 'node/1', fields: { name: 'Kelpstone Wreck' } }]);
  settles(inputs, plan, state);
});

test('a join once written holds, whatever OpenStreetMap calls the place later', () => {
  const inputs = { elements: near(150), others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  const renamed = { ...inputs, elements: near(150, { name: 'Stone Gate' }) };
  const plan = run(renamed, state);
  assert.deepEqual([plan.inserts, plan.updates[0].values.name], [[], 'Stone Gate']);
  settles(renamed, plan, state);
});

test('a second place of the list beside one joined earlier asks, and takes nothing from it', () => {
  const inputs = { elements: near(150), others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 60) });
  const twoResults = [found(), found({ key: `site:${SECOND}` })];
  const yes = { samePlace: new Map([[`${SECOND} osm:node/1`, { id: SECOND, key: 'osm:node/1', answer: 'yes', pin: 'osm' }]]) };
  for (const said of [answers(), { ...answers(), ...yes }]) {
    const plan = run({ ...inputs, others: [other(), second], results: twoResults, answers: said }, state);
    quiet(plan);
    assert.deepEqual(plan.listed.waitingSamePlace.map(({ id, why }) => [id, why.split(',')[0]]), [[SECOND, 'several']]);
  }
});

test('a joined place OpenStreetMap no longer has is left as it is, and listed as gone', () => {
  const inputs = { elements: near(150), others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  const plan = run({ ...inputs, elements: [] }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.vanished, [{ id: ID, sourceId: 'node/1' }]);
  assert.deepEqual(plan.listed.keptCorrections, []);
});

test('two sources of one name farther apart: OpenStreetMap’s goes in, ours waits for the owner', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result(), found()] };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ id }) => id), ['new-1']);
  assert.deepEqual(plan.listed.waitingSamePlace, [{ id: ID, sourceId: 'wikidata_Q1', newSourceId: 'node/1', why: 'near, 1100 m' }]);
  settles(inputs, plan);
});

test('ours in the catalogue and a new one of its name appears: the new one waits', () => {
  const before = { others: [other()], results: [found()] };
  const state = stateAfter(run(before));
  const plan = run({ ...before, elements: near(1100) }, state);
  quiet(plan);
  assert.equal(plan.listed.waitingSamePlace.length, 1);
});

test('a no lets both in', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result(), found()], answers: answers({ answer: 'no' }) };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ id }) => id).sort(), [ID, 'new-1']);
  assert.deepEqual(plan.listed.waitingSamePlace, []);
  settles(inputs, plan);
});

test('a yes with our pin: one place, OpenStreetMap’s name, our pin, and the country and region that go with it', () => {
  const inputs = {
    elements: [element(1, MALTA, { name: 'Kelpstone Wreck' })],
    others: [other(BALI)],
    results: [found()],
    answers: answers({ answer: 'yes', pin: 'ours' }),
  };
  const plan = run(inputs);
  const [{ id, values }] = plan.inserts;
  assert.deepEqual([id, values.name, values.country, values.region_id], [ID, 'Kelpstone Wreck', 'ID', EAST]);
  assert.deepEqual(values.location, { latitude: BALI.lat, longitude: BALI.lon });
  assert.deepEqual(rowsOf(plan).map(([source]) => source), ['osm', 'wikidata', 'research', 'owner']);
  assert.deepEqual(plan.suggestions, []);
  settles(inputs, plan);
});

test('a yes with our pin moves a place that is in the catalogue; one with OpenStreetMap’s moves none', () => {
  const osmOnly = { elements: near(1100), results: [result()] };
  const state = stateAfter(run(osmOnly));
  const ours = { ...osmOnly, others: [other()], answers: answers({ answer: 'yes', pin: 'ours' }) };
  const plan = run(ours, state);
  assert.deepEqual(plan.updates.map(({ id, values }) => [id, values.location.latitude]), [['new-1', MALTA.lat]]);
  const after = settles(ours, plan, state);

  const theirs = { ...ours, answers: answers({ answer: 'yes', pin: 'osm' }) };
  assert.deepEqual(run(theirs, state).updates, []);
  // The owner thinks again: the pin goes back to where its source has it.
  const back = run(theirs, after);
  assert.equal(back.updates[0].values.location.latitude, north(MALTA, 1100).lat);
  settles(theirs, back, after);
});

test('OpenStreetMap moving its pin under one the owner confirmed is filed, once, and moves nothing', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result()], answers: answers({ answer: 'yes', pin: 'ours' }) };
  const state = stateAfter(run(inputs));
  const moved = { ...inputs, elements: near(1500) };
  const plan = run(moved, state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.suggestions[0].fields, { latitude: north(MALTA, 1500).lat, longitude: MALTA.lon });
  assert.deepEqual(plan.listed.osmUnderResearch.map(({ field }) => field), ['location']);
  settles(moved, plan, state);
});

test('a pin an admin moved stays under the owner’s confirmed one too', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result()], answers: answers({ answer: 'yes', pin: 'ours' }) };
  const state = stateAfter(run(inputs));
  state.places.get(ID).values.location = { latitude: 35.91, longitude: 14.51 };
  const plan = run(inputs, state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.keptCorrections.map(({ field }) => field), ['location']);
});

test('both in the catalogue as two places: listed for the admin to merge, and each left to its own source', () => {
  const apart = { elements: near(1100), others: [other()], results: [result(), found()], answers: answers({ answer: 'no' }) };
  const state = stateAfter(run(apart));
  const one = { ...apart, answers: answers({ answer: 'yes', pin: 'osm' }) };
  const plan = run(one, state);
  quiet(plan);
  assert.deepEqual(plan.listed.samePlaceTwice, [{ id: ID, sourceId: 'wikidata_Q1', newSourceId: 'node/1' }]);
  // Merged by the admin since, it is settled.
  Object.assign(state.places.get(ID), { merged_into: 'new-1' });
  state.places.get(ID).values.status = 'merged';
  const settled = run(one, state);
  quiet(settled);
  assert.deepEqual(settled.listed.samePlaceTwice, []);
});

test('research read both: a verified result counts before a newer one that doubts, else the newer', () => {
  const both = (osmResult, ourResult) => run({ elements: near(150), others: [other()], results: [osmResult, ourResult] });
  const older = result({ researched_at: '2026-12-09T12:00:00.000Z', compact: { ...result().compact, max_depth_m: 30 } });
  assert.equal(both(older, found({ verdict: 'unclear' })).inserts[0].values.max_depth_m, 30);
  assert.equal(both(older, found()).inserts[0].values.max_depth_m, 16);
  const inputs = { elements: near(150), others: [other()], results: [older, found({ verdict: 'unclear' })] };
  settles(inputs, run(inputs));
});

test('when the result that counts changes, the place takes the other one’s values and keeps one research row', () => {
  const older = result({ researched_at: '2026-12-09T12:00:00.000Z', compact: { ...result().compact, max_depth_m: 30 } });
  const first = { elements: near(150), others: [other()], results: [older] };
  const state = stateAfter(run(first));
  const inputs = { ...first, results: [older, found()] };
  const plan = run(inputs, state);
  assert.equal(plan.updates[0].values.max_depth_m, 16);
  const after = settles(inputs, plan, state);
  assert.equal([...after.provenance.values()].filter(({ source }) => source === 'research').length, 1);
});

test('a ban only the result left aside knows of is said', () => {
  const plan = run({ elements: near(150), others: [other()], results: [result(), found({ verdict: 'unclear', notice: 'prohibited' })] });
  assert.deepEqual(plan.listed.joined, [{ id: ID, sourceId: 'node/1', newSourceId: 'wikidata_Q1', why: 'the other result says diving is prohibited' }]);
});

// ---- the list changes ------------------------------------------------------------------------

test('the list moving a pin moves the place; one somebody moved stays, listed and never filed', () => {
  const inputs = { others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  const moved = { ...inputs, others: [other(BALI)] };
  const plan = run(moved, state);
  assert.deepEqual([plan.updates[0].values.location.latitude, plan.updates[0].values.country, plan.updates[0].values.region_id], [BALI.lat, 'ID', EAST]);
  settles(moved, plan, state);

  state.places.get(ID).values.location = { latitude: 35.91, longitude: 14.51 };
  const kept = run(moved, state);
  assert.deepEqual([kept.updates, kept.suggestions], [[], []]);
  assert.deepEqual(kept.listed.bothChanged, [{ id: ID, sourceId: 'wikidata_Q1', field: 'location', held: true }]);
});

test('a place that left the list is listed, and left as it is', () => {
  const state = stateAfter(run({ others: [other()], results: [found()] }));
  const plan = run({ results: [found()] }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.leftTheList, [{ id: ID, sourceId: 'wikidata_Q1' }]);
  assert.deepEqual(plan.listed.vanished, []);
});

test('an answer about a place nobody has any more is listed, and the rest of the run goes on', () => {
  const plan = run({ others: [other()], results: [found()], answers: answers({ key: 'osm:node/9', answer: 'yes', pin: 'osm' }) });
  assert.equal(plan.inserts.length, 1);
  assert.deepEqual(plan.listed.answersUnused, [{ id: ID, sourceId: 'node/9', why: 'same_place: yes' }]);
});

test('a mark on such a place is answered by its next research', () => {
  const inputs = { others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  state.marks.set(ID, ['mark-1']);
  assert.deepEqual(run(inputs, state).marks, [], 'the pass the catalogue holds does not answer a later mark');
  const anew = run({ ...inputs, results: [found({ researched_at: '2027-02-01T12:00:00.000Z' })] }, state);
  assert.deepEqual(anew.marks, ['mark-1']);
});

// ---- wrecks ----------------------------------------------------------------------------------

const wreck = (depth) => ({ type: 'node', id: 1, ...MALTA, tags: { name: 'Kelpstone', historic: 'wreck', ...(depth ? { depth } : {}) } });

test('a named wreck with no charted depth, or a deep one, goes in once research has verified it', () => {
  for (const depth of [undefined, '60']) {
    const inputs = { elements: [wreck(depth)], results: [result()] };
    const plan = run(inputs);
    assert.equal(plan.inserts.length, 1, `depth ${depth}`);
    settles(inputs, plan);
    assert.deepEqual(run({ elements: [wreck(depth)], results: [result({ verdict: 'unclear' })] }).listed.skippedWreck, ['node/1']);
    const unread = run({ elements: [wreck(depth)] });
    quiet(unread);
    assert.deepEqual(unread.listed.skippedWreck, [], 'nobody researched it: one of thousands, and not worth a line');
  }
});

test('a wreck under a ban goes in with the notice, though research verified nothing', () => {
  for (const verdict of ['no', 'unclear']) {
    for (const depth of ['20', undefined]) {
      const plan = run({ elements: [wreck(depth)], results: [result({ verdict, notice: 'prohibited' })] });
      assert.deepEqual([plan.inserts[0]?.values.status, plan.inserts[0]?.values.notice], ['active', 'prohibited'], `${verdict}, ${depth}`);
    }
  }
});

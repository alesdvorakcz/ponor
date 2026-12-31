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
  for (const part of ['inserts', 'updates', 'provenance', 'layers', 'suggestions', 'forgets']) assert.deepEqual(plan[part], [], part);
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
  assert.deepEqual(plan.listed.joined, [{ id: ID, sourceId: 'node/1', newSourceId: 'wikidata_Q1', from: 'Kelpstone', to: 'KELPSTONE' }]);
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
  // The list's row is written again: it remembers how far the research of the place was read.
  assert.deepEqual(rowsOf(plan), [
    ['osm', 'node/1', ID],
    ['wikidata', 'wikidata_Q1', ID],
  ]);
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
  assert.deepEqual(plan.listed.waitingSamePlace, [{ id: ID, sourceId: 'wikidata_Q1', newSourceId: 'node/1', from: 'Kelpstone', to: 'Kelpstone', why: 'near, 1100 m' }]);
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
  assert.deepEqual(plan.listed.joined.map(({ id }) => id), [ID]);
  assert.deepEqual(plan.listed.banAside, [{ id: ID, sourceId: 'node/1', newSourceId: 'wikidata_Q1' }]);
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

// ---- later runs, over inputs somebody changed (found in the review of the pull request) -------------

const LATER = '2027-02-01T12:00:00.000Z';
const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
const joinedInputs = (over = {}) => ({ elements: near(150), others: [other()], results: [found()], ...over });
const pinned = { elements: near(1100), others: [other()], results: [result(), found()], answers: answers({ answer: 'yes', pin: 'ours' }) };

test('a confirmed pin stays when its line leaves the list, and when the answers are not there', () => {
  const state = stateAfter(run(pinned));
  assert.equal(state.places.get(ID).values.location.latitude, MALTA.lat);
  for (const change of [{ others: [] }, { answers: answers() }]) {
    const plan = run({ ...pinned, ...change }, state);
    assert.deepEqual(plan.updates, []);
    assert.deepEqual(plan.provenance.filter(({ source }) => source === 'owner'), []);
    settles({ ...pinned, ...change }, plan, state);
  }
});

test('…and when OpenStreetMap lost the element and a new pass comes in for the marked place', () => {
  const state = stateAfter(run(pinned));
  state.marks.set(ID, ['mark-1']);
  const plan = run({ ...pinned, elements: [], results: [result({ researched_at: LATER }), found()] }, state);
  assert.deepEqual(plan.updates.map(({ values }) => values.location.latitude).filter((lat) => lat !== MALTA.lat), []);
  assert.deepEqual(plan.marks, ['mark-1']);
  assert.equal(stateAfter(plan, state).places.get(ID).values.location.latitude, MALTA.lat);
});

test('a no that comes after the join takes nothing apart, and is said', () => {
  const state = stateAfter(run(pinned));
  const plan = run({ ...pinned, answers: answers({ answer: 'no' }) }, state);
  assert.deepEqual(plan.updates, []);
  assert.deepEqual(plan.listed.answersUnused, [{ id: ID, sourceId: 'node/1', why: 'same_place: no, but it is one with node/1 since an earlier run' }]);
});

test('a place that left the list is left as it is, whatever its research says, alone or joined', () => {
  const corrected = found({ compact: { ...result().compact, name: 'Kelp Stone' }, researched_at: LATER });
  const alone = stateAfter(run({ others: [other()], results: [found()] }));
  const plan = run({ results: [corrected] }, alone);
  quiet(plan);
  assert.deepEqual(plan.listed.diverDiffers, []);

  // Joined: the depth of our result counted, OpenStreetMap's has another. No run after may go back and forth.
  const inputs = joinedInputs({ results: [result({ researched_at: '2026-12-09T12:00:00.000Z', compact: { ...result().compact, max_depth_m: 30 } }), found()] });
  let state = stateAfter(run(inputs));
  const left = { ...inputs, others: [] };
  for (let i = 0; i < 3; i += 1) {
    const next = run(left, state);
    if (i > 0) quiet(next);
    assert.deepEqual(next.listed.leftTheList, [{ id: ID, sourceId: 'wikidata_Q1' }]);
    state = stateAfter(next, state);
  }
});

test('a line whose source or source’s id was put right is the same place, with its old row forgotten', () => {
  const state = stateAfter(run({ others: [other()], results: [found()] }));
  const inputs = { others: [other({ source: 'submersion', source_id: 'research_xa_kelpstone' })], results: [found()] };
  const plan = run(inputs, state);
  assert.deepEqual(plan.inserts, []);
  assert.deepEqual(plan.updates.map(({ id, values }) => [id, values.source]), [[ID, 'submersion']]);
  assert.deepEqual([rowsOf(plan), plan.forgets], [[['submersion', 'research_xa_kelpstone', ID]], ['wikidata:wikidata_Q1']]);
  assert.deepEqual(plan.listed.leftTheList, []);
  settles(inputs, plan, state);
});

test('a line whose id somebody else’s place has goes nowhere, and is listed', () => {
  const state = emptyState();
  state.places.set(ID, { table: 'dive_sites', values: { name: 'My quarry', status: 'active', alt_names: [] }, merged_into: null, deleted_at: null, approved: true });
  const plan = run({ others: [other()], results: [found()] }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.idTaken, [{ id: ID, sourceId: 'wikidata_Q1' }]);
});

test('research of a place nobody has stops nothing, also with a corrected name', () => {
  const plan = run({ results: [found({ compact: { ...result().compact, name: 'Kelp Stone' } })] });
  assert.deepEqual(plan.listed.diverSkipped, [{ id: ID, why: 'not in the catalogue' }]);
});

test('a place waiting beside a joined one waits on the next run too', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 1250) });
  const inputs = {
    elements: near(150, { name: 'Stone Gate' }),
    others: [other(), second],
    // OpenStreetMap's name is unlike; only its research knows the other one.
    results: [result({ researched_at: '2026-12-09T12:00:00.000Z', compact: { ...result().compact, alt_names: ['Kelpstone'] } }), found(), found({ key: `site:${SECOND}` })],
  };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ id }) => id), [ID]);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ id }) => id), [SECOND]);
  const again = run(inputs, settles(inputs, plan));
  assert.deepEqual(again.listed.waitingSamePlace.map(({ id }) => id), [SECOND]);
});

test('a pass made after the join counts, whatever it says, and answers the mark', () => {
  const inputs = joinedInputs();
  const state = stateAfter(run(inputs));
  state.marks.set(ID, ['mark-1']);
  const anew = { ...inputs, results: [result({ verdict: 'unclear', researched_at: LATER }), found()] };
  const plan = run(anew, state);
  assert.deepEqual([plan.updates[0].values.research, plan.marks], ['unclear', ['mark-1']]);
  settles(anew, plan, state);
});

test('a pass taken out to be made again leaves the last word in effect, joined or listed', () => {
  const older = result({ researched_at: '2026-12-09T12:00:00.000Z', compact: { ...result().compact, max_depth_m: 30 } });
  const joined = joinedInputs({ results: [older, found()] });
  quiet(run({ ...joined, results: [older] }, stateAfter(run(joined))));
  const listed = { others: [other()], results: [found()] };
  quiet(run({ ...listed, results: [] }, stateAfter(run(listed))));
  const deep = { elements: [wreck(undefined)], results: [result()] };
  const unread = run({ ...deep, results: [] }, stateAfter(run(deep)));
  quiet(unread);
  assert.deepEqual(unread.listed.vanished, [], 'OpenStreetMap still has the wreck');
});

test('research of a listed place by the name an admin gave it does not take that name for the list’s', () => {
  const listed = { others: [other()], results: [found()] };
  let state = stateAfter(run(listed));
  state.places.get(ID).values.name = 'Right Stone';
  const named = { key: `site:${ID}`, osm: { id: null, name: 'Right Stone', ...MALTA, tags: {} }, researched_at: LATER };
  const inputs = { ...listed, results: [result({ ...named, compact: { ...result().compact, name: 'Righter Stone' } })] };
  for (let i = 0; i < 3; i += 1) {
    const plan = run(inputs, state);
    state = stateAfter(plan, state);
    assert.equal(state.places.get(ID).values.name, 'Right Stone', `run ${i + 1}`);
    if (i > 0) assert.deepEqual([plan.updates, plan.provenance], [[], []]);
  }
});

test('a correction research made stays when the next pass, by that name, says nothing of it', () => {
  const inputs = { others: [other()], results: [found({ compact: { ...result().compact, name: 'Kelp Stone' } })] };
  const state = stateAfter(run(inputs));
  const next = { ...inputs, results: [found({ osm: { id: null, name: 'Kelp Stone', ...MALTA, tags: {} }, researched_at: LATER })] };
  const plan = run(next, state);
  assert.equal(stateAfter(plan, state).places.get(ID).values.name, 'Kelp Stone');
});

test('a ban only the other result knows of is said on every run, not once', () => {
  const inputs = joinedInputs({ results: [result(), found({ verdict: 'unclear', notice: 'prohibited' })] });
  const plan = run(inputs);
  const said = [{ id: ID, sourceId: 'node/1', newSourceId: 'wikidata_Q1' }];
  assert.deepEqual(plan.listed.banAside, said);
  assert.deepEqual(run(inputs, settles(inputs, plan)).listed.banAside, said);
  const both = joinedInputs({ results: [result({ notice: 'prohibited' }), found({ verdict: 'unclear', notice: 'prohibited' })] });
  assert.deepEqual(run(both).listed.banAside, [], 'the one that counts says it');
});

test('the pin of a yes reaches the place that stays, once the admin has merged the two', () => {
  const apart = { ...pinned, answers: answers({ answer: 'no' }) };
  const twoPlaces = () => stateAfter(run(apart));
  const merge = (state, from, into) => {
    Object.assign(state.places.get(from), { merged_into: into });
    state.places.get(from).values.status = 'merged';
    return state;
  };
  const intoOsm = merge(twoPlaces(), ID, 'new-1');
  const plan = run(pinned, intoOsm);
  assert.deepEqual(plan.updates.map(({ id, values }) => [id, values.location.latitude]), [['new-1', MALTA.lat]]);
  settles(pinned, plan, intoOsm);

  const osmPin = { ...pinned, answers: answers({ answer: 'yes', pin: 'osm' }) };
  const intoOurs = merge(twoPlaces(), 'new-1', ID);
  const other_ = run(osmPin, intoOurs);
  assert.deepEqual(other_.updates.map(({ id, values }) => [id, values.location.latitude]), [[ID, north(MALTA, 1100).lat]]);
  settles(osmPin, other_, intoOurs);
});

test('with our pin, the page it is from is among the place’s sources', () => {
  const [layer] = run(pinned).layers;
  assert.deepEqual(layer.details.sources.map(({ url }) => url), ['https://example.org/a', 'https://data.example/Q1']);
  const [theirs] = run({ ...pinned, answers: answers({ answer: 'yes', pin: 'osm' }) }).layers;
  assert.deepEqual(theirs.details.sources.map(({ url }) => url), ['https://example.org/a']);
});

test('a pin the owner confirms after an admin moved the place is listed, never filed as OpenStreetMap’s', () => {
  const before = { ...pinned, answers: answers({ answer: 'yes', pin: 'osm' }) };
  const state = stateAfter(run(before));
  state.places.get(ID).values.location = { latitude: 35.91, longitude: 14.51 };
  const plan = run(pinned, state);
  assert.deepEqual([plan.updates, plan.suggestions], [[], []]);
  assert.deepEqual(plan.listed.bothChanged, [{ id: ID, sourceId: 'node/1', field: 'location' }]);
  // From then on the admin's is a correction of the owner's word, as of any source's.
  const after = settles(pinned, plan, state);
  assert.deepEqual(run(pinned, after).listed.keptCorrections.map(({ field }) => field), ['location']);
});

test('OpenStreetMap moving its pin in the very run that brings the owner’s word files nothing', () => {
  const before = { ...pinned, answers: answers({ answer: 'yes', pin: 'osm' }) };
  const state = stateAfter(run(before));
  const inputs = { ...pinned, elements: near(1500) };
  const plan = run(inputs, state);
  assert.deepEqual([plan.suggestions, plan.updates[0].values.location.latitude], [[], MALTA.lat]);
  settles(inputs, plan, state);
});

test('a second line of one name asks beside a place that is ours by a yes alone, now and later', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 60) });
  const inputs = {
    elements: near(0, { name: 'Stone Gate' }),
    others: [other(), second],
    results: [found(), found({ key: `site:${SECOND}` })],
    answers: answers({ answer: 'yes', pin: 'osm' }),
  };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ id }) => id), [ID]);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ id }) => id), [SECOND]);
  assert.deepEqual(run(inputs, settles(inputs, plan)).listed.waitingSamePlace.map(({ id }) => id), [SECOND]);
});

test('two lines that swapped their sources’ ids go nowhere, and stop nothing', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', name: 'Stone Gate', ...north(MALTA, 9000) });
  const results = [found(), found({ key: `site:${SECOND}`, osm: { id: null, name: 'Stone Gate', ...MALTA, tags: {} } })];
  const state = stateAfter(run({ others: [other(), second], results }));
  const plan = run({ others: [other({ source_id: 'wikidata_Q2' }), { ...second, source_id: 'wikidata_Q1' }], results }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.idTaken.map(({ id }) => id), [ID, SECOND]);
});

test('an answer about a place that is on no list is listed', () => {
  const plan = run({ elements: near(0), results: [result()], answers: answers({ answer: 'yes', pin: 'osm' }) });
  assert.deepEqual(plan.listed.answersUnused, [{ id: ID, sourceId: 'node/1', why: 'same_place: yes' }]);
});

test('a name research gave a joined place stays when its element is gone and the next pass says nothing of it', () => {
  const inputs = joinedInputs({ results: [found({ compact: { ...result().compact, name: 'Kelp Stone' } })] });
  const state = stateAfter(run(inputs));
  assert.equal(state.places.get(ID).values.name, 'Kelp Stone');
  state.marks.set(ID, ['mark-1']);
  const anew = result({ osm: { id: null, name: 'Kelp Stone', ...MALTA, tags: {} }, researched_at: LATER });
  const plan = run({ ...inputs, elements: [], results: [anew] }, state);
  assert.deepEqual([stateAfter(plan, state).places.get(ID).values.name, plan.marks], ['Kelp Stone', ['mark-1']]);
});

test('an element that waits takes the place joined to it along, and says so; one joined to a known place does not wait', () => {
  // A is in the catalogue, 1.1 km from the new element; B stands right beside the element.
  const a = other();
  const b = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 1150) });
  const results = [found(), found({ key: `site:${SECOND}` })];
  const state = stateAfter(run({ others: [a], results }));
  const plan = run({ elements: near(1100), others: [a, b], results }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ id, why }) => [id, why]), [
    [ID, 'near, 1100 m'],
    [SECOND, 'one with it, and it waits'],
  ]);

  const bKnown = { others: [a, b], results, answers: answers() };
  const twoIn = stateAfter(run({ ...bKnown, others: [b] }), state);
  const joins = run({ ...bKnown, elements: near(1100) }, twoIn);
  assert.deepEqual(rowsOf(joins).filter(([source]) => source === 'osm'), [['osm', 'node/1', SECOND]]);
});

test('ours does not wait for a wreck that is not going in itself', () => {
  const inputs = { elements: [{ ...wreck('20'), ...north(MALTA, 1100) }], others: [other()], results: [found()] };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ id }) => id), [ID]);
  assert.equal(plan.listed.waitingSamePlace.length, 1, 'the question stands all the same');
  settles(inputs, plan);
});

test('what a name was before OpenStreetMap changed it keeps nothing waiting; a name a person gave does', () => {
  const inputs = { elements: near(1100, { name: 'Stone Gate' }), others: [other()], results: [result(), found()] };
  const state = stateAfter(run({ elements: near(1100), results: [result()] }));
  const plan = run(inputs, state);
  assert.deepEqual(plan.listed.waitingSamePlace, []);
  settles(inputs, plan, state);

  const corrected = stateAfter(run({ elements: near(1100, { name: 'Stone Gate' }), results: [result()] }));
  corrected.places.get('new-1').values.name = 'Kelpstone';
  assert.equal(run(inputs, corrected).listed.waitingSamePlace.length, 1);
});

test('an element that was a centre here keeps no listed place out', () => {
  const centre = { type: 'node', id: 1, ...north(MALTA, 50), tags: { name: 'Kelpstone', amenity: 'dive_centre' } };
  const state = stateAfter(run({ elements: [centre] }));
  const plan = run({ elements: near(50), others: [other()], results: [found()] }, state);
  assert.deepEqual(plan.inserts.map(({ id }) => id), [ID]);
  assert.equal(plan.listed.kindChanged.length, 1);
});

test('a place somebody deleted, or merged away, takes no other one with it', () => {
  const inputs = { elements: near(150), results: [result()] };
  const state = stateAfter(run(inputs));
  Object.assign(state.places.get('new-1'), { deleted_at: new Date(LATER) });
  const plan = run({ ...inputs, others: [other()], results: [result(), found()] }, state);
  assert.deepEqual(plan.inserts.map(({ id }) => id), [ID]);
});

test('a line that changes under a joined place is remembered, and moves nothing', () => {
  const inputs = joinedInputs();
  const state = stateAfter(run(inputs));
  const changed = { ...inputs, others: [other({ name: 'The Kelpstone' })] };
  const plan = run(changed, state);
  assert.deepEqual([plan.updates, rowsOf(plan)], [[], [['wikidata', 'wikidata_Q1', ID]]]);
  settles(changed, plan, state);
});

test('a name research corrected before the join is kept by it', () => {
  const corrected = found({ compact: { ...result().compact, name: 'Kelp Stone' } });
  const listed = { others: [other()], results: [corrected] };
  const state = stateAfter(run(listed));
  const inputs = { ...listed, elements: near(150) };
  const plan = run(inputs, state);
  const after = settles(inputs, plan, state);
  assert.equal(after.places.get(ID).values.name, 'Kelp Stone');
});

// ---- what the second review found: the import remembers instead of guessing ---------------------------

/** OpenStreetMap's place is in the catalogue first and ours is joined to it: its id is not ours. */
const osmFirst = (over = {}, isRead = true) => {
  const inputs = joinedInputs({ results: [result(), found()], ...over });
  const known = stateAfter(run({ elements: inputs.elements, results: inputs.results.filter(({ key }) => isRead && key.startsWith('osm:')) }));
  const state = stateAfter(run(inputs, known), known);
  assert.ok(state.places.has('new-1') && !state.places.has(ID));
  return { inputs, state };
};
const deeper = (over) => result({ compact: { ...result().compact, max_depth_m: 30 }, ...over });

test('a line stays out beside the place it may be, though OpenStreetMap lost that one’s element', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result(), found()] };
  const state = stateAfter(run(inputs));
  const gone = { ...inputs, elements: [] };
  const plan = run(gone, state);
  quiet(plan);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ id, newSourceId }) => [id, newSourceId]), [[ID, 'node/1']]);
  assert.deepEqual(plan.listed.vanished.map(({ sourceId }) => sourceId), ['node/1']);

  // The owner's yes joins it to the place all the same, with the pin it names.
  const yes = { ...gone, answers: answers({ answer: 'yes', pin: 'ours' }) };
  const joins = run(yes, state);
  assert.deepEqual([joins.inserts, joins.updates.map(({ id, values }) => [id, values.location.latitude])], [[], [['new-1', MALTA.lat]]]);
  assert.deepEqual(rowsOf(joins).map(([source, , id]) => [source, id]), [['wikidata', 'new-1'], ['owner', 'new-1']]);
  settles(yes, joins, state);
  // Next door it is the same place without a question, as beside a living element.
  assert.deepEqual(run({ ...gone, others: [other(north(MALTA, 1000))] }, state).inserts, []);
});

test('putting a joined line right changes no verdict, whichever source came first', () => {
  for (const first of ['ours', 'osm']) {
    const { inputs, state } = first === 'osm' ? osmFirst() : { inputs: joinedInputs(), state: stateAfter(run(joinedInputs())) };
    const said = { ...inputs, results: [result({ verdict: 'no', researched_at: LATER }), found()] };
    const hidden = stateAfter(run(said, state), state);
    const place = first === 'osm' ? 'new-1' : ID;
    assert.equal(hidden.places.get(place).values.status, 'hidden');
    const corrected = { ...said, others: [other({ source: 'submersion', source_id: 'research_xa_kelpstone' })] };
    const plan = run(corrected, hidden);
    assert.deepEqual([plan.inserts, plan.updates, plan.forgets], [[], [], ['wikidata:wikidata_Q1']], first);
    assert.deepEqual([plan.listed.joined, plan.listed.leftTheList], [[], []], first);
    settles(corrected, plan, hidden);
  }
});

test('a corrected line is known by our id though OpenStreetMap has renamed the place meanwhile', () => {
  const { inputs, state } = osmFirst({ results: [found()] });
  const renamed = { ...inputs, elements: near(150, { name: 'Stone Gate' }) };
  const after = stateAfter(run(renamed, state), state);
  const plan = run({ ...renamed, others: [other({ source_id: 'wikidata_Q9' })] }, after);
  assert.deepEqual([plan.inserts, rowsOf(plan)], [[], [['wikidata', 'wikidata_Q9', 'new-1']]]);
});

test('taking a joined line off the list changes nothing in the place, at once', () => {
  for (const verdict of ['verified', 'unclear', 'no']) {
    const { inputs, state } = osmFirst({ results: [deeper({ verdict, researched_at: '2026-12-09T12:00:00.000Z' }), found()] }, false);
    const plan = run({ ...inputs, others: [] }, state);
    quiet(plan);
    assert.deepEqual(plan.listed.leftTheList.map(({ id }) => id), ['new-1'], verdict);
    assert.deepEqual(plan.listed.diverSkipped, [], 'its research is not of a diver’s place');
    // A pass made since then counts, as for any place.
    const anew = run({ ...inputs, others: [], results: [deeper({ researched_at: LATER }), found()] }, state);
    assert.equal(anew.updates[0].values.max_depth_m, 30, verdict);
  }
});

test('the page our pin is from stays a source as long as the pin stays', () => {
  const pages = (state, id) => state.details.get(id).sources.map(({ url }) => url);
  const state = stateAfter(run(pinned));
  for (const change of [{ others: [] }, { answers: answers() }, { elements: [] }]) {
    const plan = run({ ...pinned, ...change }, state);
    assert.deepEqual(plan.layers, []);
    assert.deepEqual(pages(stateAfter(plan, state), ID), ['https://example.org/a', 'https://data.example/Q1']);
  }
  // …and goes with it.
  const theirs = { ...pinned, answers: answers({ answer: 'yes', pin: 'osm' }) };
  assert.deepEqual(pages(stateAfter(run(theirs, state), state), ID), ['https://example.org/a']);
});

test('after a merge the pin brings its page along, either way', () => {
  const apart = { ...pinned, answers: answers({ answer: 'no' }) };
  const merged = (from, into) => {
    const state = stateAfter(run(apart));
    state.places.get(from).merged_into = into;
    state.places.get(from).values.status = 'merged';
    return state;
  };
  const ours = run(pinned, merged(ID, 'new-1'));
  assert.deepEqual(ours.layers.map(({ siteId, details }) => [siteId, details.sources.at(-1).url]), [['new-1', 'https://data.example/Q1']]);
  const theirs = run({ ...pinned, answers: answers({ at: '2027-01-05T10:00:00.000Z', answer: 'yes', pin: 'osm' }) }, merged('new-1', ID));
  assert.deepEqual(theirs.layers.map(({ siteId, details }) => [siteId, details.sources.at(-1).url]), [[ID, 'https://www.openstreetmap.org/node/1']]);
});

test('no pass older than the one the catalogue holds answers *Research first*, or takes over', () => {
  const older = result({ verdict: 'no', researched_at: '2026-12-09T12:00:00.000Z' });
  const inputs = joinedInputs({ results: [older, found()] });
  const state = stateAfter(run(inputs));
  state.marks.set(ID, ['mark-1']);
  for (const change of [{ elements: [] }, { others: [] }, { elements: [{ ...near(150)[0], tags: { name: 'Kelpstone', amenity: 'dive_centre' } }] }]) {
    const plan = run({ ...inputs, ...change }, state);
    assert.deepEqual([plan.updates.filter(({ table }) => table === 'dive_sites'), plan.marks], [[], []]);
  }
  // A join that brings a verified pass older than the stored one takes its values, and leaves the mark.
  const doubted = { elements: near(150), results: [result({ verdict: 'unclear', researched_at: '2026-12-31T12:00:00.000Z' })] };
  const known = stateAfter(run(doubted));
  known.marks.set('new-1', ['mark-2']);
  const joins = run({ ...doubted, others: [other()], results: [...doubted.results, found()] }, known);
  assert.deepEqual([joins.updates[0].values.research, joins.marks], ['verified', []]);
});

test('an element redrawn is the place’s new one by the owner’s yes, whose pin and id it keeps', () => {
  const { inputs, state } = osmFirst();
  const way = (metres) => [{ type: 'way', id: 9, center: north(MALTA, metres), tags: { name: 'Kelpstone', sport: 'scuba_diving' } }];
  const redrawn = { ...inputs, elements: way(1200), answers: answers({ key: 'osm:way/9', answer: 'yes', pin: 'ours' }) };
  const plan = run(redrawn, state);
  assert.deepEqual([plan.inserts, plan.forgets], [[], ['osm:node/1']]);
  assert.deepEqual(plan.updates.map(({ id, values }) => [id, values.location.latitude]), [['new-1', MALTA.lat]]);
  assert.deepEqual([plan.listed.vanished, plan.listed.answersUnused], [[], []]);
  const after = settles(redrawn, plan, state);
  assert.equal(after.provenance.get('osm:way/9').place_id, 'new-1');
});

test('a yes about another element than the one a line is joined to is listed, not dropped', () => {
  const { inputs, state } = osmFirst();
  const two = { ...inputs, elements: [...inputs.elements, element(2, north(MALTA, 3000))], answers: answers({ answer: 'no' }, { key: 'osm:node/2', answer: 'yes', pin: 'osm' }) };
  const plan = run(two, state);
  assert.deepEqual(plan.listed.answersUnused.map(({ sourceId, why }) => [sourceId, why]), [
    ['node/1', 'same_place: no, but it is one with node/1 since an earlier run'],
    ['node/2', 'same_place: yes, but it is one with node/1 since an earlier run'],
  ]);
});

test('a verified pass taken out to be made again is not replaced by the one that lost to it', () => {
  const { inputs, state } = osmFirst({ results: [result({ researched_at: '2026-12-09T12:00:00.000Z' }), found({ verdict: 'unclear' })] });
  assert.equal(state.places.get('new-1').values.research, 'verified');
  const without = { ...inputs, results: [found({ verdict: 'unclear' })] };
  quiet(run(without, state));
  // The new pass, when it comes, counts whatever it says.
  const back = { ...without, results: [...without.results, result({ verdict: 'unclear', researched_at: LATER })] };
  assert.equal(run(back, state).updates[0].values.research, 'unclear');
});

test('a second line merged into a joined place leaves the first one’s pin alone', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 9000) });
  const results = [found(), found({ key: `site:${SECOND}` })];
  const both = { elements: near(1100), others: [other(), second], results, answers: answers({ answer: 'yes', pin: 'ours' }) };
  const state = stateAfter(run(both));
  state.places.get(SECOND).merged_into = ID;
  state.places.get(SECOND).values.status = 'merged';
  quiet(run(both, state));
  const theirs = { ...both, answers: answers({ answer: 'yes', pin: 'osm' }) };
  assert.equal(run(theirs, state).updates[0].values.location.latitude, north(MALTA, 1100).lat);
});

test('a yes about an element whose place was merged away means the place it went into', () => {
  const inputs = { elements: [element(1, north(MALTA, 1100)), element(2, north(MALTA, 1400), { name: 'Stone Gate' })], results: [] };
  const state = stateAfter(run(inputs));
  state.places.get('new-1').merged_into = 'new-2';
  state.places.get('new-1').values.status = 'merged';
  const yes = { ...inputs, others: [other()], results: [found()], answers: answers({ answer: 'yes', pin: 'osm' }) };
  const plan = run(yes, state);
  assert.deepEqual([plan.inserts, rowsOf(plan).filter(([source]) => source === 'wikidata')], [[], [['wikidata', 'wikidata_Q1', 'new-2']]]);
  settles(yes, plan, state);
});

test('OpenStreetMap’s name in another script, a name only research knows, and one 4 km away all ask', () => {
  const asks = (inputs) => run({ others: [other({ name: 'Κελπ' })], results: [found({ osm: { id: null, name: 'Κελπ', ...MALTA, tags: {} } })], ...inputs }).listed.waitingSamePlace.length;
  assert.equal(asks({ elements: near(1100, { name: 'Κελπ', 'name:en': 'Stone Gate' }) }), 1);
  assert.equal(asks({ elements: near(1100, { name: 'Stone Gate' }), results: [result({ compact: { ...result().compact, alt_names: ['Κελπ'] } }), found()] }), 1);
  assert.equal(asks({ elements: near(4000, { name: 'Κελπ' }) }), 1);
});

test('a yes about a place somebody deleted, theirs or ours, is listed', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result(), found()], answers: answers({ answer: 'no' }) };
  const yes = { ...inputs, answers: answers({ answer: 'yes', pin: 'osm' }) };
  for (const [id, whose] of [['new-1', 'its'], [ID, 'our']]) {
    const state = stateAfter(run(inputs));
    state.places.get(id).deleted_at = new Date(LATER);
    const plan = run(yes, state);
    quiet(plan);
    assert.deepEqual(plan.listed.answersUnused, [{ id: ID, sourceId: 'node/1', why: `same_place: yes, but ${whose} place was deleted` }]);
  }
});

test('a name research gave a place is still its name once the element is gone', () => {
  const named = (over) => ({ compact: { ...result().compact, name: 'Kelp Stone' }, ...over });
  const inputs = { elements: near(1100, { name: 'Stone Gate' }), others: [other()], results: [result(named()), found(named())] };
  const state = stateAfter(run(inputs));
  assert.deepEqual(run({ ...inputs, elements: [] }, state).inserts, []);
});

test('a place is held against the others by the pin the owner confirmed', () => {
  // OpenStreetMap has it 1.1 km off; the owner said it is where our first line has it, beside the second one.
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, -4500) });
  const inputs = { ...pinned, others: [other(), second], results: [result(), found(), found({ key: `site:${SECOND}` })] };
  const plan = run(inputs);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ id, why }) => [id, why]), [[SECOND, 'near, 4500 m']]);
  assert.deepEqual(run(inputs, settles(inputs, plan)).listed.waitingSamePlace.length, 1);
});

const mergedInto = (state, from, into) => {
  state.places.get(from).merged_into = into;
  state.places.get(from).values.status = 'merged';
  return state;
};
const way = (id, metres) => ({ type: 'way', id, center: north(MALTA, metres), tags: { name: 'Kelpstone', sport: 'scuba_diving' } });

test('an element redrawn, by a yes, does not wait for another line that asks about it', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', ...north(MALTA, 60) });
  const lines = { others: [other(), second], results: [found(), found({ key: `site:${SECOND}` })] };
  const said = [{ answer: 'yes', pin: 'osm' }, { id: SECOND, answer: 'no' }];
  const before = { ...lines, elements: near(100), answers: answers() };
  for (const row of said) before.answers.samePlace.set(`${row.id ?? ID} osm:node/1`, { id: ID, key: 'osm:node/1', ...row });
  const state = stateAfter(run(before));
  before.answers.samePlace.set(`${ID} osm:way/9`, { id: ID, key: 'osm:way/9', answer: 'yes', pin: 'osm' });
  const inputs = { ...before, elements: [way(9, 100)] };
  const plan = run(inputs, state);
  assert.deepEqual([plan.inserts, plan.forgets], [[], ['osm:node/1']]);
  assert.deepEqual(rowsOf(plan).filter(([source]) => source === 'osm'), [['osm', 'way/9', ID]]);
  settles(inputs, plan, state);
});

test('a yes about our place once it was merged into another than the element’s is listed', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', name: 'Stone Gate', ...north(MALTA, 9000) });
  const results = [result(), found(), found({ key: `site:${SECOND}`, osm: { id: null, name: 'Stone Gate', ...MALTA, tags: {} } })];
  const inputs = { elements: near(1100), others: [other(), second], results, answers: answers({ answer: 'no' }) };
  const state = mergedInto(stateAfter(run(inputs)), ID, SECOND);
  const plan = run({ ...inputs, answers: answers({ answer: 'yes', pin: 'ours' }) }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.answersUnused, [{ id: ID, sourceId: 'node/1', why: 'same_place: yes, but our place was merged into another' }]);
});

test('ours joining a place whose own pass is being made again leaves its last word in effect', () => {
  const inputs = { elements: near(150), results: [result()] };
  const state = stateAfter(run(inputs));
  const plan = run({ ...inputs, others: [other()], results: [found({ verdict: 'unclear' })] }, state);
  assert.deepEqual([plan.updates, plan.layers, plan.listed.joined.length], [[], [], 1]);
});

test('a place whose element is gone is listed as gone, and for nothing else', () => {
  const inputs = { elements: near(150), results: [result()] };
  const state = stateAfter(run(inputs));
  state.places.get('new-1').values.name = 'The Right Stone';
  const plan = run({ ...inputs, elements: [] }, state);
  quiet(plan);
  assert.deepEqual(Object.entries(plan.listed).filter(([, items]) => items.length > 0).map(([list]) => list), ['vanished']);
});

test('the pin of a yes reaches the place ours was merged into though its element is gone', () => {
  const apart = { ...pinned, answers: answers({ answer: 'no' }) };
  const state = mergedInto(stateAfter(run(apart)), ID, 'new-1');
  const inputs = { ...pinned, elements: [] };
  const plan = run(inputs, state);
  assert.deepEqual(plan.updates.map(({ id, values }) => [id, values.location.latitude]), [['new-1', MALTA.lat]]);
  settles(inputs, plan, state);
});

test('a second line merged into a joined place, with a yes of its own, takes the first one’s pin from nobody', () => {
  const second = other({ id: SECOND, source_id: 'wikidata_Q2', name: 'Stone Gate', ...north(MALTA, 9000) });
  const results = [found(), found({ key: `site:${SECOND}`, osm: { id: null, name: 'Stone Gate', ...MALTA, tags: {} } })];
  const inputs = { elements: near(1100), others: [other(), second], results, answers: answers({ answer: 'yes', pin: 'ours' }) };
  const state = mergedInto(stateAfter(run(inputs)), SECOND, ID);
  inputs.answers.samePlace.set(`${SECOND} osm:node/1`, { id: SECOND, key: 'osm:node/1', answer: 'yes', pin: 'ours' });
  quiet(run(inputs, state));
});

test('a place an admin moved is held against a line where it is now, once its element is gone', () => {
  const inputs = { elements: near(9000), results: [result()] };
  const state = stateAfter(run(inputs));
  state.places.get('new-1').values.location = { latitude: north(MALTA, 1000).lat, longitude: MALTA.lon };
  const plan = run({ elements: [], others: [other()], results: [found()] }, state);
  quiet(plan);
  assert.deepEqual(plan.listed.waitingSamePlace.map(({ why }) => why), ['near, 1000 m']);
});

test('a pin confirmed while the place has no pass to read brings its page all the same', () => {
  const inputs = { elements: near(1100), others: [other()], results: [result(), found()] };
  const state = stateAfter(run(inputs));
  const yes = { ...inputs, elements: [], answers: answers({ answer: 'yes', pin: 'ours' }) };
  const plan = run(yes, state);
  assert.deepEqual(plan.layers.map(({ siteId, facts }) => [siteId, facts]), [['new-1', null]]);
  const after = settles(yes, plan, state);
  assert.deepEqual(after.details.get('new-1').sources.map(({ url }) => url), ['https://example.org/a', 'https://data.example/Q1']);
  assert.equal(after.details.get('new-1').researched_at, state.details.get('new-1').researched_at);
});

// Run with `node --test 'scripts/catalogue/*.test.mjs'`. What the owner's answers to *where is it* do (#236):
// a place whose pin research doubts is confirmed where a page puts it, or where its source has it.
// Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planReset } from './reset.mjs';
import { result, stateAfter } from './testing.mjs';
import { BALI, EAST, ID, MALTA, answers, element, found, north, other, quiet, rowsOf, run, settles } from './testing-sources.mjs';

const ASKED = '2027-01-05T10:00:00.000Z';
const LATER = '2027-02-01T12:00:00.000Z';
const PAGE = 'https://wrecks.example/kelpstone';
const doubt = { verdict: 'unclear', review_notes: [{ kind: 'position', note: 'A page puts it elsewhere.' }] };
/** `answers()` with answers about positions, by key. */
const placed = (positions, ...samePlace) => ({
  ...answers(...samePlace),
  position: new Map(Object.entries(positions).map(([key, row]) => [key, { at: ASKED, key, ...row }])),
});
const here = ({ lat, lon }, over = {}) => ({ answer: 'here', lat, lon, url: PAGE, ...over });
const keep = (over = {}) => ({ answer: 'keep', ...over });
const at = (values) => [values.location.latitude, values.location.longitude];

const doubted = (over = {}) => ({ elements: [element(1, MALTA)], results: [result(doubt)], ...over });
const OSM = 'osm:node/1';

test('here: the pin goes there, its country and region follow, and the place counts as verified', () => {
  const state = stateAfter(run(doubted()));
  assert.equal(state.places.get('new-1').values.research, 'unclear');
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  const plan = run(inputs, state);
  assert.equal(plan.updates.length, 1);
  const [{ values }] = plan.updates;
  assert.deepEqual([at(values), values.country, values.region_id, values.research], [[BALI.lat, BALI.lon], 'ID', EAST, 'verified']);
  assert.deepEqual(plan.suggestions, []);
  assert.deepEqual(plan.layers.map(({ details }) => details.sources.at(-1).url), [PAGE], 'the page is among the sources');
  assert.deepEqual(plan.layers[0].details.sources.at(-1).read_at, '2027-01-05');
  settles(inputs, plan, state);
  // The same into an empty catalogue.
  const fresh = run(inputs);
  assert.deepEqual([at(fresh.inserts[0].values), fresh.inserts[0].values.research, fresh.inserts[0].values.country], [[BALI.lat, BALI.lon], 'verified', 'ID']);
  settles(inputs, fresh);
});

test('keep: the pin goes on following its source, and the place counts as verified', () => {
  const inputs = doubted({ answers: placed({ [OSM]: keep() }) });
  const plan = run(inputs);
  assert.deepEqual([at(plan.inserts[0].values), plan.inserts[0].values.research], [[MALTA.lat, MALTA.lon], 'verified']);
  assert.deepEqual(plan.layers[0].details.sources.map(({ url }) => url), ['https://example.org/a']);
  const state = settles(inputs, plan);
  const moved = { ...inputs, elements: [element(1, north(MALTA, 300))] };
  const next = run(moved, state);
  assert.deepEqual([next.updates[0].values.location.latitude, next.suggestions], [north(MALTA, 300).lat, []]);
});

test('a doubted wreck and a doubted place of another source go in once the owner said where they are', () => {
  const wreck = { elements: [{ type: 'node', id: 1, ...MALTA, tags: { name: 'Kelpstone', historic: 'wreck' } }], results: [result(doubt)] };
  const listed = { others: [other()], results: [found(doubt)] };
  for (const [inputs, key] of [[wreck, OSM], [listed, `site:${ID}`]]) {
    assert.deepEqual(run(inputs).inserts, []);
    assert.deepEqual(run({ ...inputs, answers: placed({ [key]: { answer: 'unknown' } }) }).inserts, []);
    for (const said of [here(BALI), keep()]) {
      const told = { ...inputs, answers: placed({ [key]: said }) };
      const plan = run(told);
      assert.deepEqual([plan.inserts.length, plan.inserts[0]?.values.research], [1, 'verified'], `${key} ${said.answer}`);
      settles(told, plan);
    }
  }
});

test('nobody can tell: the place goes in as it is, and nothing is remembered of the owner', () => {
  const plan = run(doubted({ answers: placed({ [OSM]: { answer: 'unknown' } }) }));
  assert.deepEqual([at(plan.inserts[0].values), plan.inserts[0].values.research], [[MALTA.lat, MALTA.lon], 'unclear']);
  assert.deepEqual(rowsOf(plan).map(([source]) => source), ['osm', 'research']);
});

test('research that calls the place no dive site stands, and the answer is listed', () => {
  const plan = run(doubted({ results: [result({ verdict: 'no' })], answers: placed({ [OSM]: here(BALI) }) }));
  quiet(plan);
  assert.deepEqual(plan.listed.skippedNo, ['node/1']);
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/1', why: 'position: here, but research found no dive site' }]);
});

test('a banned place takes the pin and no word it has not earned', () => {
  const inputs = doubted({ results: [result({ verdict: 'no', notice: 'prohibited' })], answers: placed({ [OSM]: here(BALI) }) });
  const plan = run(inputs);
  assert.deepEqual([at(plan.inserts[0].values), plan.inserts[0].values.research, plan.inserts[0].values.notice], [[BALI.lat, BALI.lon], null, 'prohibited']);
  settles(inputs, plan);
});

test('OpenStreetMap moving its pin under a confirmed one is filed once and moves nothing', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  const state = stateAfter(run(inputs));
  const moved = { ...inputs, elements: [element(1, north(MALTA, 500))] };
  const plan = run(moved, state);
  assert.deepEqual([plan.updates, plan.suggestions[0].fields.latitude], [[], north(MALTA, 500).lat]);
  settles(moved, plan, state);
});

test('a later unknown takes the pin and the word back; so an admin’s own pin stays through both', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  const state = stateAfter(run(inputs));
  const taken = { ...inputs, answers: placed({ [OSM]: { answer: 'unknown' } }) };
  const plan = run(taken, state);
  assert.deepEqual([at(plan.updates[0].values), plan.updates[0].values.research, plan.updates[0].values.country], [[MALTA.lat, MALTA.lon], 'unclear', 'MT']);
  settles(taken, plan, state);

  state.places.get('new-1').values.location = { latitude: 35.95, longitude: 14.51 };
  for (const told of [inputs, taken]) assert.deepEqual(at(stateAfter(run(told, state), state).places.get('new-1').values), [35.95, 14.51]);
});

test('a pass made after the answer counts: the pin stays, the word is research’s', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  const state = stateAfter(run(inputs));
  const anew = { ...inputs, results: [result({ verdict: 'unclear', researched_at: LATER })] };
  const plan = run(anew, state);
  assert.deepEqual([at(plan.updates[0].values), plan.updates[0].values.research], [[BALI.lat, BALI.lon], 'unclear']);
  settles(anew, plan, state);
  // …and one taken out to be made again changes nothing meanwhile.
  quiet(run({ ...inputs, results: [] }, state));
});

test('a place whose element is gone is put right all the same', () => {
  const state = stateAfter(run(doubted()));
  const inputs = doubted({ elements: [], answers: placed({ [OSM]: here(BALI) }) });
  const plan = run(inputs, state);
  assert.deepEqual([at(plan.updates[0].values), plan.updates[0].values.research], [[BALI.lat, BALI.lon], 'verified']);
  settles(inputs, plan, state);
});

const both = { elements: [element(1, north(MALTA, 1100))], others: [other()], results: [result(doubt), found(doubt)] };
const day = (n) => `2027-01-0${n}T10:00:00.000Z`;
const yes = (n, over = {}) => ({ answer: 'yes', pin: 'ours', at: day(n), ...over });

test('of several answers about one place’s pin the last one given counts', () => {
  const pinAfter = (positions, n) => at(run({ ...both, answers: placed(positions, yes(n)) }).inserts[0].values)[0];
  const [ours, theirs] = [MALTA.lat, north(MALTA, 1100).lat];
  assert.equal(pinAfter({}, 3), ours);
  assert.equal(pinAfter({ [OSM]: keep({ at: day(5) }) }, 3), theirs);
  assert.equal(pinAfter({ [OSM]: keep({ at: day(5) }) }, 7), ours);
  assert.equal(pinAfter({ [`site:${ID}`]: keep({ at: day(5) }) }, 3), ours);
  assert.equal(pinAfter({ [OSM]: here(BALI, { at: day(5) }) }, 3), BALI.lat);
  assert.equal(pinAfter({ [OSM]: here(BALI, { at: day(5) }), [`site:${ID}`]: here(north(MALTA, 50), { at: day(6) }) }, 3), north(MALTA, 50).lat);
  // An *unknown* says nothing of the pin a yes named.
  assert.equal(pinAfter({ [OSM]: { answer: 'unknown', at: day(5) } }, 3), ours);
});

test('a yes that overruled an older position still does once its line has left the list', () => {
  for (const [pin, lat] of [['ours', MALTA.lat], ['osm', north(MALTA, 1100).lat]]) {
    const told = placed({ [OSM]: here(BALI, { at: day(5) }) }, yes(7, { pin }));
    const inputs = { ...both, answers: told };
    const plan = run(inputs);
    assert.equal(at(plan.inserts[0].values)[0], lat);
    const state = settles(inputs, plan);
    const left = { ...inputs, others: [], results: [result(doubt)] };
    assert.deepEqual(run(left, state).updates, [], `the ${pin} pin stays`);
    // What is said after it counts all the same.
    const later = { ...left, answers: placed({ [OSM]: here(BALI, { at: day(8) }) }, yes(7, { pin })) };
    const next = run(later, state);
    assert.equal(at(next.updates[0].values)[0], BALI.lat);
    settles(later, next, state);
  }
});

test('a pin kept where our list has it stays there once the line has left', () => {
  const inputs = { ...both, answers: placed({ [`site:${ID}`]: keep({ at: day(5) }) }, yes(3, { pin: 'osm' })) };
  const plan = run(inputs);
  assert.equal(at(plan.inserts[0].values)[0], MALTA.lat);
  const state = settles(inputs, plan);
  quiet(run({ ...inputs, others: [], results: [result(doubt)] }, state));
});

test('a confirmed place whose element was redrawn is still a dive site', () => {
  const inputs = { ...both, answers: placed({ [OSM]: keep({ at: day(5) }) }, yes(3, { pin: 'osm' })) };
  const state = stateAfter(run(inputs));
  const [id] = state.places.keys();
  assert.equal(state.places.get(id).values.research, 'verified');
  const samePlace = new Map([...inputs.answers.samePlace, [`${ID} osm:node/2`, { id: ID, key: 'osm:node/2', ...yes(8, { pin: 'osm' }) }]]);
  const redrawn = { ...inputs, elements: [element(2, north(MALTA, 1200))], answers: { ...inputs.answers, samePlace } };
  const plan = run(redrawn, state);
  assert.deepEqual([at(plan.updates[0].values)[0], plan.updates[0].values.research], [north(MALTA, 1200).lat, 'verified']);
  settles(redrawn, plan, state);
});

test('a place is held against the others where the owner put it', () => {
  const inputs = {
    elements: [element(1, MALTA)],
    others: [other(north(MALTA, 60_000))],
    results: [result(), found(doubt)],
    answers: placed({ [`site:${ID}`]: here(north(MALTA, 100)) }),
  };
  const plan = run(inputs);
  assert.deepEqual([plan.inserts.length, rowsOf(plan).map(([source]) => source)], [1, ['osm', 'wikidata', 'research', 'owner']]);
  assert.equal(at(plan.inserts[0].values)[0], north(MALTA, 100).lat, 'and its pin is the owner’s');
  settles(inputs, plan);
});

test('the reset puts a confirmed pin and word back', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  const state = stateAfter(run(inputs));
  Object.assign(state.places.get('new-1').values, { location: null, research: null });
  const [restored] = planReset(state).restores;
  assert.deepEqual([at(restored.values), restored.values.research], [[BALI.lat, BALI.lon], 'verified']);
});

test('an answer about a place that still waits to be told from another is listed as such', () => {
  const inputs = { elements: [element(1, north(MALTA, 1100))], others: [other()], results: [result(), found(doubt)], answers: placed({ [`site:${ID}`]: keep() }) };
  const plan = run(inputs);
  assert.deepEqual([plan.inserts.length, plan.listed.waitingSamePlace.length], [1, 1]);
  assert.deepEqual(plan.listed.answersUnused, [{ id: ID, why: 'position: keep, but the place waits for a same_place answer first' }]);
});

test('an answer about a place nobody has is listed', () => {
  const plan = run(doubted({ answers: placed({ 'osm:node/77': keep(), [`site:${ID}`]: here(BALI) }) }));
  assert.deepEqual(plan.listed.answersUnused, [
    { sourceId: 'node/77', why: 'position: keep' },
    { id: ID, why: 'position: here' },
  ]);
});

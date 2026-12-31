// Run with `node --test 'scripts/catalogue/*.test.mjs'`. What the owner's answers to *where is it* do (#236):
// a place whose pin research doubts is confirmed where a page puts it, or where its source has it.
// Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planReset } from './reset.mjs';
import { result, stateAfter } from './testing.mjs';
import { BALI, EAST, ID, MALTA, SOUTH, answers, element, found, north, other, quiet, rowsOf, run, settles } from './testing-sources.mjs';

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

// ---- what a later run makes of an answer ----
const merge = (state, from, into) => {
  Object.assign(state.places.get(from), { merged_into: into });
  state.places.get(from).values.status = 'merged';
};
const placeWith = (state, key) => state.provenance.get(key).place_id;
const pinOf = (state, id) => at(state.places.get(id).values)[0];
const SITE = `site:${ID}`;

test('the run that joins our place to a new element knows what the owner said of it', () => {
  for (const said of [keep(), here(north(MALTA, 60))]) {
    const inputs = { others: [other()], results: [found(doubt)], answers: placed({ [SITE]: said }) };
    const state = stateAfter(run(inputs));
    // Its pass is taken out to be made again, and meanwhile a mapper draws the place.
    const drawn = { ...inputs, results: [], elements: [element(1, north(MALTA, 50))] };
    const plan = run(drawn, state);
    assert.equal(plan.listed.joined.length, 1);
    const after = settles(drawn, plan, state);
    assert.equal(after.places.get(ID).values.research, 'verified', said.answer);
  }
});

test('an answer overruled by a yes about a merged place stays so when another element joins', () => {
  const inputs = {
    elements: [element(2, north(MALTA, 1100))],
    others: [other()],
    results: [result({ key: 'osm:node/2' }), found()],
    answers: placed({ [SITE]: here(north(MALTA, 2000), { at: day(3) }) }, { key: 'osm:node/2', answer: 'no', at: day(1) }),
  };
  let state = stateAfter(run(inputs));
  merge(state, placeWith(state, 'osm:node/2'), ID);
  const samePlace = new Map([[`${ID} osm:node/2`, { id: ID, key: 'osm:node/2', answer: 'yes', pin: 'osm', at: day(5) }]]);
  const said = { ...inputs, answers: { ...inputs.answers, samePlace } };
  state = settles(said, run(said, state), state);
  assert.equal(pinOf(state, ID), north(MALTA, 1100).lat);
  const drawn = { ...said, elements: [...said.elements, element(1, north(MALTA, 1110))] };
  state = settles(drawn, run(drawn, state), state);
  assert.equal(pinOf(state, ID), north(MALTA, 1100).lat);
});

test('an element redrawn where the source had it is listed, wherever the owner put the place', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(north(MALTA, 3000)) }) });
  const state = stateAfter(run(inputs));
  const plan = run({ ...inputs, elements: [element(2, MALTA)] }, state);
  assert.deepEqual(plan.listed.likelyRekeyed, [{ id: 'new-1', sourceId: 'node/1', newSourceId: 'node/2' }]);
});

test('a source’s id that comes back to another place stops nothing', () => {
  // An element redrawn, the place following the new one, and then the old one restored.
  const yesTo = (n, on) => [`${ID} osm:node/${n}`, { id: ID, key: `osm:node/${n}`, answer: 'yes', pin: 'osm', at: day(on) }];
  const inputs = { ...both, answers: { ...placed({ [OSM]: keep({ at: day(5) }) }), samePlace: new Map([yesTo(1, 3)]) } };
  let state = stateAfter(run(inputs));
  const redrawn = { ...inputs, elements: [element(2, north(MALTA, 1150))], answers: { ...inputs.answers, samePlace: new Map([yesTo(1, 3), yesTo(2, 8)]) } };
  state = settles(redrawn, run(redrawn, state), state);
  const restored = { ...redrawn, elements: [...redrawn.elements, element(1, north(MALTA, 9000), { name: 'Old Stone' })] };
  const plan = run(restored, state);
  assert.equal(plan.inserts.length, 1);
  state = settles(restored, plan, state);
  assert.equal(state.places.get(placeWith(state, 'osm:node/2')).values.research, 'verified');

  // Two lines, the first put right, and the second rightly holding the id the first had.
  const second = '01a2c65d-0000-7000-8000-00000000000b';
  const line = other({ id: second, name: 'Gate', ...north(MALTA, 9000) });
  const lines = { others: [other()], results: [found(doubt)], answers: placed({ [SITE]: keep(), [`site:${second}`]: keep() }) };
  state = stateAfter(run(lines));
  const right = {
    ...lines,
    others: [other({ source_id: 'wikidata_Q2' }), line],
    results: [found(doubt), result({ ...doubt, key: `site:${second}`, osm: { id: null, name: 'Gate', ...north(MALTA, 9000), tags: {} } })],
  };
  // The id is still on the first line's row in the run that renames it, so the second goes in with the next.
  state = stateAfter(run(right, state), state);
  state = settles(right, run(right, state), state);
  assert.deepEqual([ID, second].map((id) => state.places.get(id)?.values.research), ['verified', 'verified']);
});

test('what was said of a place goes along when the admin merges it into another', () => {
  const far = north(MALTA, 3000);
  const apart = { ...both, answers: placed({}, { answer: 'no', at: day(1) }) };
  for (const [key, into] of [[SITE, 'osm'], [OSM, 'ours'], [SITE, 'ours'], [OSM, 'osm']]) {
    for (const said of [here(far), keep()]) {
      const inputs = { ...apart, others: [other()], results: [result(doubt), found(doubt)], answers: placed({ [key]: said, [SITE === key ? OSM : SITE]: keep({ at: day(1) }) }, { answer: 'no', at: day(1) }) };
      let state = stateAfter(run(inputs));
      const theirs = placeWith(state, 'osm:node/1');
      const [from, stays] = into === 'osm' ? [ID, theirs] : [theirs, ID];
      merge(state, from, stays);
      state = settles(inputs, run(inputs, state), state);
      const source = key === SITE ? MALTA.lat : north(MALTA, 1100).lat;
      assert.deepEqual([pinOf(state, stays), state.places.get(stays).values.research], [said.answer === 'here' ? far.lat : source, 'verified'], `${key} ${said.answer}, ${into} stays`);
    }
  }
});

test('a yes taken back by a no takes its pin along, and an older answer counts again', () => {
  const inputs = { ...both, answers: placed({}, yes(3)) };
  let state = stateAfter(run(inputs));
  const [id] = state.places.keys();
  assert.equal(pinOf(state, id), MALTA.lat);
  const no = { ...both, answers: placed({}, { answer: 'no', at: day(7) }) };
  state = settles(no, run(no, state), state);
  assert.equal(pinOf(state, id), north(MALTA, 1100).lat);

  const older = (...rows) => ({ ...both, answers: placed({ [OSM]: here(BALI, { at: day(2) }) }, ...rows) });
  state = stateAfter(run(older(yes(3))));
  const back = older({ answer: 'no', at: day(7) });
  state = settles(back, run(back, state), state);
  assert.equal(pinOf(state, [...state.places.keys()][0]), BALI.lat);
});

test('a place two lines of the list were made one with hears of both', () => {
  const second = '01a2c65d-0000-7000-8000-00000000000b';
  const line = other({ id: second, source: 'fknms', source_id: 'fknms_1' });
  const near = { elements: [element(1, MALTA)], results: [result(doubt)], answers: placed({}) };
  let state = stateAfter(run({ ...near, others: [other()] }));
  state = stateAfter(run({ ...near, others: [line] }, state), state);
  const said = { ...near, others: [line], answers: placed({ [`site:${second}`]: here(BALI) }) };
  state = settles(said, run(said, state), state);
  for (const others of [[other(), line], [line, other()], [other()], []]) {
    const inputs = { ...said, others };
    state = settles(inputs, run(inputs, state), state);
    const { values } = state.places.get(placeWith(state, 'osm:node/1'));
    assert.deepEqual([at(values)[0], values.research], [BALI.lat, 'verified'], others.map(({ id }) => id).join());
  }
});

test('of two yeses about one place’s pin, by two lines, the later counts in either order of the list', () => {
  const second = '01a2c65d-0000-7000-8000-00000000000b';
  const line = other({ id: second, source: 'fknms', source_id: 'fknms_1', ...north(MALTA, 60) });
  const near = { elements: [element(1, north(MALTA, 30))], results: [] };
  const state0 = stateAfter(run({ ...near, others: [other()] }));
  const state = stateAfter(run({ ...near, others: [line] }, state0), state0);
  const yeses = new Map([[ID, 'osm', 3], [second, 'ours', 5]].map(([id, pin, on]) => [`${id} ${OSM}`, { id, key: OSM, ...yes(on, { pin }) }]));
  for (const others of [[other(), line], [line, other()]]) {
    const inputs = { ...near, others, answers: { ...answers(), samePlace: yeses } };
    const after = settles(inputs, run(inputs, state), state);
    assert.equal(pinOf(after, placeWith(after, OSM)), north(MALTA, 60).lat);
  }
});

test('an answer taken back while the element is gone takes the country back too', () => {
  const inputs = doubted({ answers: placed({ [OSM]: here(BALI) }) });
  let state = stateAfter(run(inputs));
  const gone = { ...inputs, elements: [], answers: placed({ [OSM]: { answer: 'unknown', at: day(9) } }) };
  state = settles(gone, run(gone, state), state);
  const { values } = state.places.get('new-1');
  assert.deepEqual([at(values)[0], values.country, values.region_id], [MALTA.lat, 'MT', SOUTH]);
});

test('a verified pass of ours counts at the join though the element’s own is being made again', () => {
  const inputs = { elements: [element(1, MALTA)], results: [result({ verdict: 'unclear' })] };
  let state = stateAfter(run(inputs));
  const joined = { ...inputs, others: [other()], results: [found()] };
  state = settles(joined, run(joined, state), state);
  assert.equal(state.places.get('new-1').values.research, 'verified');
  // …and one that is no better leaves the word that stands.
  state = stateAfter(run({ ...inputs, results: [result()] }));
  const doubting = { ...joined, results: [found({ verdict: 'unclear' })] };
  state = settles(doubting, run(doubting, state), state);
  assert.equal(state.places.get('new-1').values.research, 'verified');
});

test('an answer about a dive centre’s position moves nothing, and is listed', () => {
  const inputs = { elements: [{ type: 'node', id: 5, ...MALTA, tags: { name: 'Kelp Divers', amenity: 'dive_centre' } }], answers: placed({ 'osm:node/5': here(BALI) }) };
  const plan = run(inputs);
  assert.deepEqual([plan.inserts[0].table, at(plan.inserts[0].values)], ['dive_centers', [MALTA.lat, MALTA.lon]]);
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/5', why: 'position: here, but it is a dive centre' }]);
});

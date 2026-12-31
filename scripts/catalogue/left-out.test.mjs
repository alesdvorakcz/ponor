// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The owner's word that a site is none (#236,
// `leave_out`): a club, a shop or a building a mapper tagged with the sport. And a pin put right where nobody was
// found to dive (`position … moved`). Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planReset } from './reset.mjs';
import { result, stateAfter } from './testing.mjs';
import { BALI, EAST, ID, MALTA, SOUTH, answers, element, found, other, quiet, run, settles } from './testing-sources.mjs';

const day = (n) => `2027-01-0${n}T10:00:00.000Z`;
const OSM = 'osm:node/1';
const told = (map, rows) => new Map(Object.entries(rows).map(([key, row]) => [key, { key, at: day(5), ...row }]));
const site = (leaveOut, over = {}) => ({ elements: [element(1, MALTA)], results: [result({ verdict: 'unclear' })], answers: { ...answers(), leaveOut: told('leaveOut', leaveOut) }, ...over });
const status = (state) => state.places.get('new-1').values.status;

test('a site that is none does not go in, and one that is in is hidden', () => {
  const out = site({ [OSM]: { answer: 'yes' } });
  const never = run(out);
  quiet(never);
  assert.deepEqual([never.listed.leftOut, never.listed.answersUnused], [[{ sourceId: 'node/1' }], []]);

  const state = stateAfter(run(site({})));
  const plan = run(out, state);
  assert.deepEqual([plan.updates.length, plan.listed.leftOut, plan.listed.hiddenByResearch, plan.listed.answersUnused], [1, [{ id: 'new-1', sourceId: 'node/1' }], [], []]);
  const hidden = settles(out, plan, state);
  assert.equal(status(hidden), 'hidden');
  hidden.regions.set(SOUTH, { deleted_at: null });
  assert.deepEqual(planReset(hidden).restores, [], 'the reset keeps it so');
  // It stands while the answer is not in the file, and with a new pass; a no takes it back.
  for (const inputs of [site({}), site({}, { results: [result({ researched_at: '2027-02-01T12:00:00.000Z' })] }), site({}, { elements: [] })]) {
    assert.equal(status(stateAfter(run(inputs, hidden), hidden)), 'hidden');
  }
  const back = site({ [OSM]: { answer: 'no' } });
  assert.equal(status(settles(back, run(back, hidden), hidden)), 'active');
});

test('it is left out whatever else is known of it: a ban, a pin, an element that is gone', () => {
  const position = told('position', { [OSM]: { answer: 'here', ...BALI, url: 'https://example.org/a', at: day(6) } });
  const both = { ...answers(), leaveOut: told('leaveOut', { [OSM]: { answer: 'yes' } }), position };
  for (const inputs of [site({}, { answers: both }), site({ [OSM]: { answer: 'yes' } }, { results: [result({ notice: 'prohibited' })] })]) {
    quiet(run(inputs));
    const state = stateAfter(run({ ...inputs, answers: answers() }));
    assert.equal(status(settles(inputs, run(inputs, state), state)), 'hidden');
  }
  const state = stateAfter(run(site({})));
  const gone = site({ [OSM]: { answer: 'yes' } }, { elements: [] });
  const hidden = settles(gone, run(gone, state), state);
  assert.equal(status(hidden), 'hidden');
  assert.deepEqual(run(gone, hidden).listed.answersUnused, [], 'heard is heard, on every run');
});

test('a place of the list of other sources can be left out as well', () => {
  const inputs = { others: [other()], results: [found()] };
  const state = stateAfter(run(inputs));
  const out = { ...inputs, answers: { ...answers(), leaveOut: told('leaveOut', { [`site:${ID}`]: { answer: 'yes' } }) } };
  assert.equal(settles(out, run(out, state), state).places.get(ID).values.status, 'hidden');
  quiet(run(out));
});

test('the word about one of two joined or merged places is not about the other', () => {
  const inputs = { elements: [element(1, MALTA)], others: [other()], results: [result(), found()] };
  const state = stateAfter(run(inputs));
  const out = { ...inputs, answers: { ...answers(), leaveOut: told('leaveOut', { [OSM]: { answer: 'yes' } }) } };
  assert.equal([...settles(out, run(out, state), state).places.values()][0].values.status, 'hidden', 'one place, by either of its keys');

  const two = { elements: [element(1, MALTA), element(2, BALI)], results: [result(), result({ key: 'osm:node/2' })] };
  const apart = stateAfter(run(two));
  Object.assign(apart.places.get('new-2'), { merged_into: 'new-1' }).values.status = 'merged';
  const word = { ...answers(), leaveOut: told('leaveOut', { 'osm:node/2': { answer: 'yes' } }) };
  const plan = run({ ...two, answers: word }, apart);
  quiet(plan);
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/2', why: 'leave_out: yes, but the place was merged into another, or deleted' }]);
});

test('a word about a place nobody has is listed once', () => {
  const plan = run(site({ 'osm:node/9': { answer: 'yes' } }));
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/9', why: 'leave_out: yes' }]);
});

// ---- a pin put right where nobody was found to dive ----

const pin = (answer, n = 5) => ({ ...answers(), position: told('position', { [OSM]: { answer, ...BALI, url: 'https://wrecks.example/', at: day(n) } }) });

test('moved: the pin goes there, and the place stays what research called it', () => {
  const state = stateAfter(run(site({})));
  const moved = site({}, { answers: pin('moved') });
  const plan = run(moved, state);
  const { location, research, region_id: region } = plan.updates[0].values;
  assert.deepEqual([location.latitude, research, region], [BALI.lat, 'unclear', EAST]);
  const after = settles(moved, plan, state);
  // A word it had from an earlier answer goes, and one a later answer gives comes.
  const here = site({}, { answers: pin('here', 7) });
  const verified = settles(here, run(here, after), after);
  assert.equal(verified.places.get('new-1').values.research, 'verified');
  const again = site({}, { answers: pin('moved', 8) });
  assert.equal(settles(again, run(again, verified), verified).places.get('new-1').values.research, 'unclear');
});

test('moved brings in no wreck research could not confirm', () => {
  const wreck = { elements: [{ type: 'node', id: 1, ...MALTA, tags: { name: 'Kelpstone', historic: 'wreck' } }], results: [result({ verdict: 'unclear' })] };
  quiet(run({ ...wreck, answers: pin('moved') }));
  assert.equal(run({ ...wreck, answers: pin('here') }).inserts.length, 1);
});

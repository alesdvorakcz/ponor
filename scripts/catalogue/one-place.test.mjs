// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Two sites the owner says are one (#236): a mapper's
// point and outline, a wreck and its mooring buoys. Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { centreFact, centreResult, centreSite, result, stateAfter } from './testing.mjs';
import { BALI, ID, MALTA, answers, element, found, north, other, quiet, run, settles } from './testing-sources.mjs';

const day = (n) => `2027-01-0${n}T10:00:00.000Z`;
/** The owner's answers that `key` and `into` are one, `[key, into, answer, day]`. */
const one = (...rows) => ({
  ...answers(),
  onePlace: new Map(rows.map(([key, into, answer = 'yes', n = 5]) => [[key, into].sort().join(' '), { key, into, answer, at: day(n) }])),
});
const [A, B, C] = ['osm:node/1', 'osm:node/2', 'osm:node/3'];
const of = (n, over = {}) => result({ key: `osm:node/${n}`, ...over });
const two = (over = {}) => ({ elements: [element(1, MALTA), element(2, north(MALTA, 80), { name: 'Kelpstone Reef' })], results: [of(1), of(2)], ...over });
const mergesOf = (plan) => plan.merges.map(({ id, into }) => ({ id, into }));
const alive = (state) => [...state.places].filter(([, { values, deleted_at: at }]) => values.status === 'active' && at === null).map(([id]) => id);

test('two places of the catalogue become the one the owner said', () => {
  const state = stateAfter(run(two()));
  assert.deepEqual(alive(state), ['new-1', 'new-2']);
  const inputs = two({ answers: one([A, B]) });
  const plan = run(inputs, state);
  assert.deepEqual(mergesOf(plan), [{ id: 'new-1', into: 'new-2' }]);
  assert.deepEqual([plan.inserts, plan.updates], [[], []]);
  assert.deepEqual(plan.listed.mergedByOwner, [{ id: 'new-1', sourceId: 'node/1', newSourceId: 'node/2', from: 'Kelpstone', to: 'Kelpstone Reef' }]);
  const after = settles(inputs, plan, state);
  assert.deepEqual(alive(after), ['new-2']);
  // Nor does the run after an answer nobody has any more: there is no un-merge.
  quiet(run(two(), after));
});

test('of two the catalogue does not hold yet only the one that stays goes in', () => {
  const inputs = two({ answers: one([A, B]) });
  const plan = run(inputs);
  assert.deepEqual([plan.inserts.map(({ sourceId }) => sourceId), mergesOf(plan)], [['node/2'], []]);
  assert.deepEqual(plan.listed.twinLeftOut, [{ sourceId: 'node/1', newSourceId: 'node/2' }]);
  settles(inputs, plan);
  // One research has not verified, or calls no dive site, stays nobody's: the other is the place.
  for (const over of [{ verdict: 'no' }, { verdict: 'unclear' }]) {
    const wreck = { ...element(2, MALTA), tags: { name: 'Kelpstone Reef', historic: 'wreck' } };
    const only = { elements: [element(1, MALTA), wreck], results: [of(1), of(2, over)], answers: one([A, B]) };
    const alone = run(only);
    assert.deepEqual(alone.inserts.map(({ sourceId }) => sourceId), ['node/1'], over.verdict);
    settles(only, alone);
  }
});

test('one that stays and is new takes the place of the one the catalogue holds', () => {
  const state = stateAfter(run({ elements: [element(1, MALTA)], results: [of(1)] }));
  const inputs = two({ answers: one([A, B]) });
  const plan = run(inputs, state);
  assert.deepEqual(plan.inserts.map(({ id, sourceId }) => [id, sourceId]), [[plan.merges[0].into, 'node/2']]);
  assert.equal(plan.merges[0].id, 'new-1');
  assert.deepEqual(alive(settles(inputs, plan, state)), [plan.merges[0].into]);
  // …and a new one that is to go adds nothing.
  const other = stateAfter(run({ elements: [element(2, MALTA)], results: [of(2)] }));
  quiet(run({ ...two({ answers: one([A, B]) }), elements: [element(1, MALTA), element(2, MALTA)] }, other));
});

test('a place this run hides does not take the other one with it', () => {
  const state = stateAfter(run(two()));
  const later = { researched_at: '2027-02-01T12:00:00.000Z' };
  const none = two({ results: [of(1), of(2, { ...later, verdict: 'no' })], answers: one([A, B]) });
  const out = two({ answers: { ...one([A, B]), leaveOut: new Map([[B, { key: B, answer: 'yes', at: day(6) }]]) } });
  for (const inputs of [none, out]) {
    const plan = run(inputs, state);
    assert.deepEqual(mergesOf(plan), []);
    assert.deepEqual(alive(settles(inputs, plan, state)), ['new-1']);
  }
});

test('a place that comes back in this run can be the one that stays', () => {
  const shown = stateAfter(run(two()));
  shown.places.get('new-2').values.status = 'hidden';
  shown.provenance.get('research:node/2').last_values.status = 'hidden';
  const inputs = two({ answers: one([A, B]) });
  const plan = run(inputs, shown);
  assert.deepEqual([mergesOf(plan), plan.updates.map(({ id, values }) => [id, values.status])], [[{ id: 'new-1', into: 'new-2' }], [['new-2', 'active']]]);
  settles(inputs, plan, shown);
  // One the admin hid stays hidden, and so it is the other one.
  const byHand = stateAfter(run(two()));
  byHand.places.get('new-2').values.status = 'hidden';
  assert.deepEqual([mergesOf(run(inputs, byHand)), alive(settles(inputs, run(inputs, byHand), byHand))], [[], ['new-1']]);
});

test('two that would both be gone stay as they are, and the run goes on', () => {
  // Once the two are one, nothing keeps the line of the other source apart from it any more, and its newer
  // research finds no dive site there. Then it is the merge that hides the place.
  const inputs = {
    elements: [element(1, north(MALTA, 150)), element(2, MALTA, { name: 'Stone Gate' })],
    others: [other()],
    results: [of(1, { verdict: 'unclear' }), of(2, { compact: { ...result().compact, name: 'Kelpstone' } }), found({ verdict: 'no', researched_at: '2027-01-03T12:00:00.000Z' })],
  };
  const state = stateAfter(run(inputs));
  assert.deepEqual(alive(state), ['new-1', 'new-2']);
  const told = { ...inputs, answers: one([B, A]) };
  const plan = run(told, state);
  assert.deepEqual([mergesOf(plan), plan.listed.mergedByOwner], [[], []]);
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/2', newSourceId: 'node/1', why: 'one_place: yes, but the one that stays would not be shown' }]);
  assert.deepEqual(alive(settles(told, plan, state)), ['new-1', 'new-2']);
});

test('several in one become one, in a row and in a star, whichever answer came first', () => {
  const three = (told) => ({ elements: [1, 2, 3].map((n) => element(n, north(MALTA, 40 * n), { name: `Kelpstone ${n}` })), results: [of(1), of(2), of(3)], answers: told });
  const state = stateAfter(run(three(answers())));
  for (const told of [one([A, B], [B, C]), one([B, C], [A, B]), one([A, C], [B, C])]) {
    const plan = run(three(told), state);
    assert.deepEqual(mergesOf(plan).map(({ id, into }) => `${id} ${into}`).sort(), ['new-1 new-3', 'new-2 new-3']);
    settles(three(told), plan, state);
    assert.deepEqual(run(three(told)).inserts.map(({ sourceId }) => sourceId), ['node/3']);
  }
  // Round in a ring, or into two of them, the last answer decides.
  for (const told of [one([A, B, 'yes', 3], [B, C, 'yes', 4], [C, A, 'yes', 5]), one([B, C, 'yes', 3], [B, A, 'yes', 4])]) {
    assert.deepEqual(alive(settles(three(told), run(three(told), state), state)), ['new-1']);
  }
});

test('a no keeps two apart, and comes too late for two that are one', () => {
  const state = stateAfter(run(two()));
  quiet(run(two({ answers: one([A, B, 'no']) }), state));
  const after = stateAfter(run(two({ answers: one([A, B]) }), state), state);
  const plan = run(two({ answers: one([A, B, 'no']) }), after);
  quiet(plan);
  assert.deepEqual(plan.listed.answersUnused, [{ sourceId: 'node/1', newSourceId: 'node/2', why: 'one_place: no, but they are one since an earlier run' }]);
});

test('a no takes back what a place was given of the one left out for it', () => {
  const position = new Map([[A, { key: A, answer: 'here', ...BALI, url: 'https://wrecks.example/', at: day(6) }]]);
  const told = (answer) => two({ results: [of(1), of(2, { verdict: 'unclear' })], answers: { ...one([A, B, answer]), position } });
  const state = stateAfter(run(told('yes')));
  assert.deepEqual([...state.places.values()].map(({ values }) => [values.location.latitude, values.research]), [[BALI.lat, 'verified']]);
  const apart = settles(told('no'), run(told('no'), state), state);
  assert.deepEqual([...apart.places.values()].map(({ values }) => [values.name, values.location.latitude, values.research]), [
    ['Kelpstone Reef', north(MALTA, 80).lat, 'unclear'],
    ['Kelpstone', BALI.lat, 'verified'],
  ]);
});

test('an answer that can do nothing is listed with the reason', () => {
  const why = (inputs, state) => {
    const plan = run(inputs, state);
    quiet(plan);
    return plan.listed.answersUnused.map((item) => item.why);
  };
  const state = stateAfter(run(two()));
  assert.deepEqual(why(two({ answers: one([C, B]) }), state), ['one_place: yes, but no source has osm:node/3']);
  const gone = structuredClone(state);
  gone.places.get('new-2').deleted_at = new Date(day(1));
  assert.deepEqual(why(two({ answers: one([A, B]) }), gone), ['one_place: yes, but the place of osm:node/2 was deleted']);
  const elsewhere = stateAfter(run({ elements: [...two().elements, element(3, BALI)], results: [of(1), of(2), of(3)] }));
  Object.assign(elsewhere.places.get('new-1'), { merged_into: 'new-3' }).values.status = 'merged';
  const three = { elements: [...two().elements, element(3, BALI)], results: [of(1), of(2), of(3)] };
  assert.deepEqual(why({ ...three, answers: one([A, B]) }, elsewhere), ['one_place: yes, but the place of osm:node/1 was merged into another']);
  const centre = { elements: [element(1, MALTA), { type: 'node', id: 5, ...MALTA, tags: { name: 'Kelp Divers', amenity: 'dive_centre' } }], results: [of(1)] };
  assert.deepEqual(why({ ...centre, answers: one([A, 'osm:node/5']) }, stateAfter(run(centre))), ['one_place: yes, but osm:node/5 is a dive centre']);
});

test('what the admin did before stands: merged the other way round is one all the same', () => {
  const state = stateAfter(run(two()));
  Object.assign(state.places.get('new-2'), { merged_into: 'new-1' }).values.status = 'merged';
  const plan = run(two({ answers: one([A, B]) }), state);
  quiet(plan);
  assert.deepEqual(plan.listed.answersUnused, []);
  // One merged into the place that goes now is one with the one that stays.
  const three = { elements: [...two().elements, element(3, BALI)], results: [of(1), of(2), of(3)] };
  const before = stateAfter(run(three));
  Object.assign(before.places.get('new-3'), { merged_into: 'new-1' }).values.status = 'merged';
  const after = settles({ ...three, answers: one([A, B]) }, run({ ...three, answers: one([A, B]) }, before), before);
  assert.equal(after.places.get('new-3').merged_into, 'new-2');
});

test('what the owner said of the pin of the one that goes counts for the one that stays, in the same run', () => {
  const position = new Map([[A, { key: A, answer: 'here', ...BALI, url: 'https://wrecks.example/', at: day(6) }]]);
  const inputs = two({ answers: { ...one([A, B]), position } });
  for (const state of [stateAfter(run(two())), stateAfter(run({ elements: [element(1, MALTA)], results: [of(1)] })), undefined]) {
    const plan = run(inputs, state);
    const after = settles(inputs, plan, state);
    assert.deepEqual(alive(after).map((id) => after.places.get(id).values.location.latitude), [BALI.lat]);
  }
});

test('what the owner said of a line and the one that goes is said of the one that stays', () => {
  const inputs = { ...two(), others: [other({ name: 'Stone Gate', ...north(MALTA, 900) })], results: [of(1), of(2), found()] };
  const told = { ...inputs, answers: { ...answers({ answer: 'yes', pin: 'ours' }), onePlace: one([A, B]).onePlace } };
  for (const state of [undefined, stateAfter(run(inputs)), stateAfter(run({ ...inputs, others: [] }))]) {
    const after = settles(told, run(told, state), state);
    const shown = alive(after);
    // The catalogue may hold the line as a place of its own by then: two of its places are the admin's to merge.
    const isApart = state?.places.has(ID) === true;
    assert.equal(shown.length, isApart ? 2 : 1);
    if (!isApart) assert.equal(after.places.get(shown[0]).values.location.latitude, north(MALTA, 900).lat);
  }
});

test('a place of the list the one that goes only looks like is left alone', () => {
  const inputs = { elements: [element(2, north(MALTA, 900), { name: 'Stone Gate' })], others: [other()], results: [of(2), found()] };
  const state = stateAfter(run(inputs));
  assert.deepEqual(alive(state).sort(), [ID, 'new-1'].sort());
  // The new element has the line's name and lies next to it, and the owner says it is the other place.
  const told = { ...inputs, elements: [...inputs.elements, element(1, MALTA)], results: [...inputs.results, of(1)], answers: one([A, B]) };
  const plan = run(told, state);
  assert.deepEqual([mergesOf(plan), plan.inserts], [[], []]);
  assert.deepEqual(alive(settles(told, plan, state)).sort(), [ID, 'new-1'].sort());
});

test('the one that stays and a line it is not one with after all are two new places, not one id', () => {
  // By its name the line would join the first element. The owner said that it is not the second, and that the two
  // elements are one: so it is neither.
  const inputs = {
    elements: [element(1, MALTA), element(2, north(MALTA, 1100), { name: 'Stone Gate' })],
    others: [other(north(MALTA, 40))],
    results: [of(2), found()],
    answers: { ...answers({ key: B, answer: 'no' }), onePlace: one([B, A]).onePlace },
  };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ sourceId }) => sourceId), ['node/1', 'wikidata_Q1']);
  assert.equal(new Set(plan.inserts.map(({ id }) => id)).size, 2);
  settles(inputs, plan);
});

test('a ban only the research of the one that goes knows of is listed, on every run', () => {
  const inputs = two({ results: [of(1, { notice: 'prohibited' }), of(2)], answers: one([A, B]) });
  const plan = run(inputs);
  assert.deepEqual(plan.listed.banAside.map(({ sourceId, newSourceId }) => [sourceId, newSourceId]), [['node/2', 'node/1']]);
  assert.equal(run(inputs, stateAfter(plan)).listed.banAside.length, 1);
});

test('a dive centre that goes to the one goes to the other', () => {
  const site = centreSite('Kelpstone');
  const centre = centreResult({ facts: [centreFact('website', 'https://kelp.example/')], sites: [site] });
  const places = [{ id: 'p1', name: 'Kelpstone', status: 'linked', link: { key: A }, named_by: [{ centre: centre.key, name: 'Kelpstone' }] }];
  const elements = [...two().elements, { type: 'node', id: 5, ...MALTA, tags: { name: 'Kelp Divers', amenity: 'dive_centre' } }];
  const inputs = two({ elements, centres: [centre], places });
  const told = { ...inputs, answers: one([A, B]) };
  const state = stateAfter(run(inputs));
  const linked = (one) => one.links.map(({ site_id: id }) => one.places.get(id)).map(({ values }) => [values.name, values.status]);
  assert.deepEqual(linked(state), [['Kelpstone', 'active']]);
  assert.deepEqual(linked(settles(told, run(told, state), state)), [['Kelpstone Reef', 'active']]);
  assert.deepEqual(linked(settles(told, run(told))), [['Kelpstone Reef', 'active']]);
});

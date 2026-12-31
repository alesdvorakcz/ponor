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

test('a place that is there stays before one that is not, so nothing is moved', () => {
  for (const [first, told] of [[1, one([A, B])], [2, one([A, B])]]) {
    const state = stateAfter(run({ elements: [element(first, MALTA)], results: [of(first)] }));
    const inputs = two({ answers: told });
    const plan = run(inputs, state);
    assert.deepEqual([mergesOf(plan), plan.inserts, plan.listed.twinLeftOut.length], [[], [], 1]);
    settles(inputs, plan, state);
  }
});

test('a place this run hides does not take the other one with it', () => {
  const state = stateAfter(run(two()));
  const later = { researched_at: '2027-02-01T12:00:00.000Z' };
  const none = two({ results: [of(1), of(2, { ...later, verdict: 'no' })], answers: one([A, B]) });
  const out = two({ answers: { ...one([A, B]), leaveOut: new Map([[B, { key: B, answer: 'yes', at: day(6) }]]) } });
  for (const inputs of [none, out]) {
    const plan = run(inputs, state);
    assert.deepEqual(mergesOf(plan), [{ id: 'new-2', into: 'new-1' }]);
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

test('where the one named would be gone by the merge itself, the other one stays', () => {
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
  assert.equal(alive(settles(told, plan, state)).length, 1);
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

test('an answer about the pin of a site left out is listed, and a yes about its line is one about the place that stays', () => {
  const position = new Map([[A, { key: A, answer: 'here', ...BALI, url: 'https://wrecks.example/', at: day(6) }]]);
  const pin = run(two({ answers: { ...one([A, B]), position } }));
  assert.deepEqual(whys(pin), ['position: here, but the site is left out for being one with another: answer about that one']);
  assert.equal(pin.inserts[0].values.location.latitude, north(MALTA, 80).lat);

  const inputs = { ...two(), others: [line('Stone Gate', 900)], results: [of(1), of(2), found()], answers: withLine(one([A, B]), [A, 'yes', 'ours']) };
  const plan = run(inputs);
  assert.deepEqual(plan.inserts.map(({ sourceId, values }) => [sourceId, values.location.latitude]), [['node/2', north(MALTA, 900).lat]]);
  settles(inputs, plan);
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
  assert.deepEqual(mergesOf(run({ ...three, answers: one([A, B]) }, elsewhere)), [{ id: 'new-3', into: 'new-2' }], 'one the admin merged is the place it went into');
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

test('what the owner said of the pin of a place that is merged counts for the one that stays, in the same run', () => {
  const position = new Map([[A, { key: A, answer: 'here', ...BALI, url: 'https://wrecks.example/', at: day(6) }]]);
  const inputs = two({ answers: { ...one([A, B]), position } });
  const state = stateAfter(run(two()));
  const after = settles(inputs, run(inputs, state), state);
  assert.deepEqual(alive(after).map((id) => after.places.get(id).values.location.latitude), [BALI.lat]);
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

// ---- what the independent review of #236's last part found ----

const many = (n) => ({
  elements: Array.from({ length: n }, (_, i) => element(i + 1, north(MALTA, 60 * i), { name: `Kelpstone ${i + 1}` })),
  results: Array.from({ length: n }, (_, i) => of(i + 1)),
});
const merge = (state, id, into) => Object.assign(state.places.get(id), { merged_into: into }).values.status = 'merged';
const whys = (plan) => plan.listed.answersUnused.map(({ why }) => why);
const line = (name, metres) => other({ name, ...north(MALTA, metres) });
/** `one` with answers about the line and an element, `[key, answer, pin, day]`. */
const withLine = (told, ...rows) => ({ ...told, samePlace: new Map(rows.map(([key, answer, pin, n = 4]) => [`${ID} ${key}`, { id: ID, key, answer, pin, at: day(n) }])) });

test('answers that meet in a place the admin merged are of one group, and no merge goes into one that goes itself', () => {
  const D = 'osm:node/4';
  const state = stateAfter(run(many(4)));
  merge(state, 'new-2', 'new-3');
  const inputs = { ...many(4), answers: one([A, B], [C, D]) };
  const plan = run(inputs, state);
  assert.deepEqual(mergesOf(plan).sort((a, b) => a.id.localeCompare(b.id)), [{ id: 'new-1', into: 'new-4' }, { id: 'new-3', into: 'new-4' }]);
  settles(inputs, plan, state);

  const mirror = stateAfter(run(many(4)));
  merge(mirror, 'new-3', 'new-1');
  const told = { ...many(4), answers: one([D, C], [A, B]) };
  assert.deepEqual(alive(settles(told, run(told, mirror), mirror)), ['new-2']);
});

test('a no between any two of a group leaves them all as they are, and is listed', () => {
  const inputs = { ...many(3), answers: one([A, B], [B, C], [A, C, 'no', 6]) };
  for (const state of [undefined, stateAfter(run(many(3)))]) {
    const plan = run(inputs, state);
    assert.deepEqual(mergesOf(plan), []);
    assert.equal(alive(settles(inputs, plan, state)).length, 3);
    assert.deepEqual(whys(plan), Array(2).fill('one_place: yes, but osm:node/1 and osm:node/3 are two by another answer'));
  }
});

test('the owner’s no about a line goes along with the place, now and later', () => {
  // The line lies next door to both, under the name of the one that stays.
  const base = { elements: [element(1, MALTA, { name: 'Stone Gate' }), element(2, north(MALTA, 100))], others: [line('Kelpstone', 60)], results: [of(1), of(2), found()] };
  const told = { ...base, answers: withLine(one([A, B]), [A, 'no']) };
  const before = stateAfter(run({ ...base, others: [] }));
  const apart = settles(told, run(told, before), before);
  assert.equal(alive(apart).length, 2, 'the line is a place of its own');
  assert.ok(apart.places.has(ID));
  const fresh = settles(told, run(told));
  assert.equal(alive(fresh).length, 2);
  // …also once the mapper has deleted the one that was left out.
  const later = { ...told, elements: [base.elements[1]] };
  assert.equal(alive(settles(later, run(later, fresh), fresh)).length, 2);

  // Nor is a new element taken for the line's place, and the other merged into it.
  const held = { elements: [element(1, MALTA, { name: 'Stone Gate' })], others: [line('Kelpstone', 150)], results: [of(1), found()], answers: withLine(answers(), [A, 'no']) };
  const state = stateAfter(run(held));
  const next = { ...held, elements: [...held.elements, element(2, north(MALTA, 160))], results: [...held.results, of(2)], answers: withLine(one([A, B]), [A, 'no']) };
  const after = settles(next, run(next, state), state);
  assert.equal(after.places.get(ID).values.status, 'active');
  assert.notEqual(after.places.get('new-1').merged_into, ID);
});

test('a place is not merged into the one a line is, when the owner said that the line is not that place', () => {
  const base = { elements: [element(1, MALTA), element(2, north(MALTA, 900), { name: 'Stone Gate' })], others: [line('Kelpstone', 20)], results: [of(1), of(2), found()] };
  const state = stateAfter(run(base));
  assert.equal(alive(state).length, 2, 'the line is one with the first by its name');
  const told = { ...base, answers: withLine(one([B, A]), [B, 'no']) };
  const plan = run(told, state);
  assert.deepEqual([mergesOf(plan), whys(plan)], [[], [`one_place: yes, but site:${ID} and osm:node/2 are two by another answer`]]);
});

test('one the admin showed again is shown, whatever research says', () => {
  const inputs = { ...two(), results: [of(1), of(2, { verdict: 'no', notice: null })] };
  const state = stateAfter(run(two()));
  const hidden = stateAfter(run({ ...inputs, results: [of(1), of(2, { verdict: 'no', researched_at: '2027-01-02T12:00:00.000Z' })] }, state), state);
  assert.equal(hidden.places.get('new-2').values.status, 'hidden');
  hidden.places.get('new-2').values.status = 'active';
  const told = { ...two(), results: [of(1), of(2, { verdict: 'no', researched_at: '2027-01-02T12:00:00.000Z' })], answers: one([A, B]) };
  const plan = run(told, hidden);
  assert.deepEqual(mergesOf(plan), [{ id: 'new-1', into: 'new-2' }]);
  settles(told, plan, hidden);
});

test('a ban of the place that goes is listed on every run, also when its research or its element is out', () => {
  const banned = two({ results: [of(1, { notice: 'prohibited' }), of(2)] });
  const state = stateAfter(run(banned));
  for (const now of [{ results: [of(2)] }, { elements: [two().elements[1]] }]) {
    const told = two({ ...now, answers: one([A, B]) });
    const plan = run(told, state);
    assert.deepEqual(plan.listed.banAside, [{ id: 'new-2', sourceId: 'node/2', newSourceId: 'node/1' }]);
    assert.equal(run(told, settles(told, plan, state)).listed.banAside.length, 1);
  }
  assert.deepEqual(run({ ...banned, answers: one([A, B]) }).listed.banAside.map(({ sourceId, newSourceId }) => [sourceId, newSourceId]), [['node/2', 'node/1']]);
});

test('a yes about a line and a place that is merged leads the line to the one that stays', () => {
  const base = { ...two(), others: [line('Stone Gate', 900)], results: [of(1), of(2), found()] };
  const told = { ...base, answers: withLine(one([A, B]), [A, 'yes', 'ours']) };
  const lat = (state) => alive(state).map((id) => state.places.get(id).values.location.latitude);
  const state = stateAfter(run({ ...base, others: [] }));
  assert.deepEqual(lat(settles(told, run(told, state), state)), [north(MALTA, 900).lat]);
  // One that was joined before goes along; whose pin is right is then to be said about the one that stays.
  const joined = stateAfter(run({ ...base, answers: withLine(answers(), [A, 'yes', 'ours']) }));
  const plan = run(told, joined);
  assert.equal(alive(settles(told, plan, joined)).length, 1);
  assert.deepEqual(whys(plan), ['same_place: yes, but our place was merged into another']);
});

test('a place the catalogue has lost stops nothing', () => {
  const state = stateAfter(run(two()));
  state.places.delete('new-1');
  const plan = run(two({ answers: one([A, B]) }), state);
  assert.deepEqual([mergesOf(plan), whys(plan)], [[], ['one_place: yes, but the catalogue has lost the place of osm:node/1']]);
});

test('two are not one through a third that is no site any more', () => {
  const state = stateAfter(run(many(3)));
  state.places.get('new-2').deleted_at = new Date(day(1));
  const plan = run({ ...many(3), answers: one([A, B], [C, B]) }, state);
  assert.deepEqual([mergesOf(plan), whys(plan)], [[], Array(2).fill('one_place: yes, but the place of osm:node/2 was deleted')]);
});

test('an answer about a hidden place is listed', () => {
  const state = stateAfter(run(two()));
  state.places.get('new-1').values.status = 'hidden';
  const plan = run(two({ answers: one([A, B]) }), state);
  assert.deepEqual([mergesOf(plan), whys(plan)], [[], ['one_place: yes, but one of the two is hidden']]);
  const none = two({ results: [of(1, { verdict: 'no' }), of(2, { verdict: 'no' })], answers: one([A, B]) });
  assert.deepEqual(whys(run(none)), ['one_place: yes, but as one neither would be shown']);
  // Of two that are one already there is nothing left to tell.
  const done = stateAfter(run(two()));
  merge(done, 'new-1', 'new-2');
  done.places.get('new-2').values.status = 'hidden';
  assert.deepEqual(whys(run(two({ answers: one([A, B]) }), done)), []);
});

// ---- and what its second pass found in the mending ----

test('nothing is merged into a line’s place the run only took the new one for, and then did not', () => {
  // By its name the new element would be the held line's place. With the name of the one left out as well it could
  // be the second line's too, so it waits for an answer, and is nobody's place in this run.
  const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
  const second = { ...line('Kelpstone', 170), id: SECOND, source_id: 'wikidata_Q2' };
  const rock = element(1, MALTA, { name: 'Rock' });
  const base = { elements: [rock], others: [line('Stone Gate', 150)], results: [of(1), found({ osm: { ...found().osm, name: 'Stone Gate' } })] };
  const state = stateAfter(run(base));
  const told = {
    elements: [rock, element(2, north(MALTA, 165)), element(3, north(MALTA, 160), { name: 'Stone Gate' })],
    others: [...base.others, second],
    results: [of(1), of(2), of(3), base.results[1], found({ key: `site:${SECOND}` })],
    answers: one([A, C], [B, C]),
  };
  const plan = run(told, state);
  assert.deepEqual([mergesOf(plan), plan.listed.twinLeftOut.length], [[], 2], 'the one that is there stays');
});

test('without an answer of the owner’s a merge by the admin changes nothing in what a line may join', () => {
  const base = { elements: [element(1, MALTA), element(2, north(MALTA, 80), { name: 'Stone Gate' })], results: [of(1), of(2, { verdict: 'unclear' })] };
  const state = stateAfter(run(base));
  merge(state, 'new-1', 'new-2');
  const plan = run({ ...base, others: [line('Kelpstone', 60)], results: [...base.results, found({ verdict: 'no' })], answers: withLine(answers(), [A, 'no']) }, state);
  assert.deepEqual([plan.listed.joined, plan.updates], [[], []]);
});

test('a ban is measured against the place that is shown, by whatever key an answer names it', () => {
  const banned = (n) => of(n, { notice: 'prohibited' });
  const inputs = { ...many(3), results: [banned(1), of(2), of(3)] };
  const state = stateAfter(run(inputs));
  const first = { ...inputs, answers: one([A, B]) };
  const after = settles(first, run(first, state), state);
  const next = { ...inputs, answers: one([A, B], [C, A]) };
  const plan = run(next, after);
  assert.deepEqual(plan.listed.banAside.map(({ newSourceId }) => newSourceId), ['node/1']);
  assert.equal(run(next, settles(next, plan, after)).listed.banAside.length, 1);
  const both = run({ ...next, results: [banned(1), of(2), banned(3)] }, state);
  assert.deepEqual(both.listed.banAside.map(({ newSourceId }) => newSourceId).sort(), ['node/1', 'node/3']);
  // One the admin put there by hand is a ban as well.
  const byHand = stateAfter(run(two()));
  byHand.places.get('new-1').values.notice = 'prohibited';
  assert.equal(run(two({ answers: one([A, B]) }), byHand).listed.banAside.length, 1);
});

test('two hang together through a third no source has any more', () => {
  const X = 'osm:node/9';
  const state = stateAfter(run(many(2)));
  assert.deepEqual(mergesOf(run({ ...many(2), answers: one([A, X], [X, B]) }, state)), [{ id: 'new-1', into: 'new-2' }]);
  // One left out stays left out when the site it was named with is gone, or waits to be read again.
  const wreck = { ...element(3, MALTA), tags: { name: 'Kelpstone 3', historic: 'wreck' } };
  const told = one([A, C], [B, C]);
  const inputs = { elements: [...many(2).elements, wreck], results: [of(1), of(2), of(3, { verdict: 'unclear' })], answers: told };
  const after = settles(inputs, run(inputs));
  assert.equal(alive(after).length, 1);
  for (const now of [{ elements: many(2).elements }, { results: [of(1), of(2)] }]) quiet(run({ ...inputs, ...now }, after));
});

test('a no about a line counts for the place its element was merged into by the admin', () => {
  const base = { elements: [element(1, MALTA, { name: 'Stone Gate' }), element(2, north(MALTA, 900)), element(3, north(MALTA, 160), { name: 'Rock' })], others: [line('Kelpstone', 900)], results: [of(1), of(2), of(3), found()] };
  const state = stateAfter(run(base));
  const [x, a] = ['node/3', 'node/1'].map((key) => state.provenance.get(`osm:${key}`).place_id);
  merge(state, x, a);
  const plan = run({ ...base, answers: withLine(one([A, B]), [C, 'no']) }, state);
  assert.deepEqual([mergesOf(plan), whys(plan)], [[], [`one_place: yes, but site:${ID} and osm:node/3 are two by another answer`]]);
});

test('the report names a place by its own element', () => {
  const state = stateAfter(run(many(3)));
  merge(state, 'new-2', 'new-3');
  const { mergedByOwner } = run({ ...many(3), answers: one([A, B]) }, state).listed;
  assert.deepEqual(mergedByOwner.map(({ id, sourceId, newSourceId, to }) => [id, sourceId, newSourceId, to]), [['new-1', 'node/1', 'node/3', 'Kelpstone 3']]);
});

// ---- and what the third one found: nothing rests on a guess, and what is let be is said ----

test('a line is not taken for the site its place is said not to be', () => {
  // The admin merged the first element into the line's place; the second lies next to the line under its name.
  const base = { elements: [element(1, MALTA, { name: 'Rock' })], others: [line('Kelpstone', 60)], results: [of(1), found()] };
  const state = stateAfter(run(base));
  merge(state, 'new-1', ID);
  const next = { ...base, elements: [...base.elements, element(2, north(MALTA, 80))], results: [...base.results, of(2)] };
  assert.equal(run(next, state).listed.joined.length, 1);
  const told = { ...next, answers: one([A, B, 'no']) };
  const plan = run(told, state);
  assert.deepEqual([plan.listed.joined, plan.listed.waitingSamePlace], [[], []]);
  assert.equal(alive(settles(told, plan, state)).length, 2);
  // Nor before the catalogue has the line, when the owner said which of the two it is.
  const gone = { ...next, elements: [next.elements[1]], answers: withLine(one([A, B, 'no']), [A, 'yes', 'osm']) };
  assert.deepEqual(run(gone).listed.joined, []);
});

test('a yes about a site that was merged does not lead a line to the one it is said not to be', () => {
  const base = { elements: [element(1, MALTA), element(2, north(MALTA, 900), { name: 'Reef' })], results: [of(1), of(2)] };
  const state = stateAfter(run(base));
  merge(state, 'new-1', 'new-2');
  const lines = { others: [line('Stone Gate', 60)], results: [...base.results, found()] };
  assert.equal(run({ ...base, ...lines, answers: withLine(answers(), [A, 'yes', 'osm']) }, state).listed.joined.length, 1);
  const inputs = { ...base, ...lines, answers: withLine(answers(), [A, 'yes', 'osm'], [B, 'no', undefined, 5]) };
  const plan = run(inputs, state);
  assert.deepEqual([plan.listed.joined, whys(plan)], [[], ['same_place: yes, but its place was merged into another']]);
  settles(inputs, plan, state);
});

test('of two yeses about a line the one about the place that stays says whose pin is right, in the same run', () => {
  const inputs = { ...many(2), others: [line('Stone Gate', 300)], results: [of(1), of(2), found()], answers: withLine(one([A, B]), [A, 'yes', 'osm', 2], [B, 'yes', 'ours', 3]) };
  const state = stateAfter(run(many(2)));
  const after = settles(inputs, run(inputs, state), state);
  assert.deepEqual(alive(after).map((id) => after.places.get(id).values.location.latitude), [north(MALTA, 300).lat]);
});

test('two that are shown both after all are listed', () => {
  // The line is the first one by the owner's word, and no dive site by its research. So the second cannot stay for
  // them both, and the first goes in; now both are in the catalogue, and the next run merges them.
  const reef = { elements: [element(2, MALTA, { name: 'Reef' })] };
  const state = stateAfter(run(reef));
  const inputs = {
    elements: [...reef.elements, element(1, north(MALTA, 150))],
    others: [line('Kelpstone', 60)],
    results: [of(1, { verdict: 'unclear' }), found({ verdict: 'no', researched_at: '2026-11-30T12:00:00.000Z' })],
    answers: withLine(one([A, B]), [A, 'yes', 'ours', 2]),
  };
  const plan = run(inputs, state);
  const after = stateAfter(plan, state);
  assert.equal(alive(after).length, 2);
  assert.deepEqual(whys(plan), ['one_place: yes, but both are in the catalogue only from this run on: the next one merges them']);
  assert.equal(alive(settles(inputs, run(inputs, after), after)).length, 1);
});

test('one this run hides is listed when the other goes in for them both', () => {
  const state = stateAfter(run({ elements: [element(1, MALTA)] }));
  const inputs = { ...many(2), others: [line('Kelpstone', 60)], results: [of(2), found({ verdict: 'no' })], answers: withLine(one([B, A]), [A, 'yes', 'osm']) };
  const plan = run(inputs, state);
  assert.deepEqual([plan.inserts.map(({ sourceId }) => sourceId), whys(plan)], [['node/2'], ['one_place: yes, but one of the two is hidden']]);
  settles(inputs, plan, state);
});

test('an answer about a site no source has is listed also by the run that merges the others', () => {
  const state = stateAfter(run(many(2)));
  const inputs = { ...many(2), answers: one([A, B], [C, B]) };
  const plan = run(inputs, state);
  assert.deepEqual([mergesOf(plan).length, whys(plan)], [1, ['one_place: yes, but no source has osm:node/3']]);
  assert.deepEqual(whys(run(inputs, settles(inputs, plan, state))), whys(plan));
});

// ---- and what the review of the simpler form found: what was said stays said ----

const away = (n) => 1000 * n;
/** Three sites far apart, of three names. */
const three = () => ({
  elements: ['Rock', 'Reef', 'Wall'].map((name, i) => element(i + 1, north(MALTA, away(i)), { name })),
  results: [of(1), of(2), of(3)],
});
const LATER = { researched_at: '2027-02-01T12:00:00.000Z' };
const asides = (plan) => plan.listed.banAside.map(({ sourceId, newSourceId }) => [sourceId, newSourceId]);

test('a no that came after the merge stops the next one', () => {
  const state = stateAfter(run(three()));
  const first = { ...three(), answers: one([A, B]) };
  const after = settles(first, run(first, state), state);
  // It was the third one they meant. The second is shown, and it is not the first by their word.
  const inputs = { ...three(), answers: one([A, B, 'no', 6], [A, C, 'yes', 7]) };
  const plan = run(inputs, after);
  assert.deepEqual(mergesOf(plan), []);
  assert.deepEqual(whys(plan), ['one_place: no, but they are one since an earlier run', 'one_place: yes, but osm:node/1 and osm:node/2 are two by another answer']);
  assert.deepEqual(alive(settles(inputs, plan, after)), ['new-2', 'new-3']);
});

test('a merge that was refused is not made by the next run', () => {
  const state = stateAfter(run(three()));
  merge(state, 'new-3', 'new-2');
  const inputs = { ...three(), others: [line('Gate', 1500)], results: [...three().results, found()], answers: withLine(one([B, A]), [C, 'no', undefined, 2], [B, 'yes', 'osm', 3]) };
  const plan = run(inputs, state);
  assert.deepEqual(mergesOf(plan), []);
  assert.equal(alive(settles(inputs, plan, state)).length, 2);
});

test('a contradiction stands when one of the three is no site any more', () => {
  const inputs = { ...three(), answers: one([A, C, 'yes', 4], [C, B, 'yes', 5], [A, B, 'no', 6]) };
  const state = stateAfter(run(three()));
  state.places.get('new-2').deleted_at = new Date();
  assert.deepEqual(mergesOf(run(inputs, state)), []);
});

test('a ban only a line’s research knows of is listed after its place was merged, whenever it is found', () => {
  const banned = (over) => found({ notice: 'prohibited', ...over });
  const base = { ...two(), others: [line('Kelpstone', 20)] };
  const early = { ...base, results: [...base.results, banned({ verdict: 'unclear', researched_at: '2026-11-30T12:00:00.000Z' })] };
  const told = { ...early, answers: one([A, B]) };
  const state = stateAfter(run(early));
  const plan = run(told, state);
  assert.deepEqual([asides(run(early, state)), asides(plan)], [[['node/1', 'wikidata_Q1']], [['node/2', 'wikidata_Q1']]]);
  assert.deepEqual(asides(run(told, settles(told, plan, state))), [['node/2', 'wikidata_Q1']]);
  // In the run that merges, and after it.
  const held = stateAfter(run(base));
  const late = { ...base, results: [...base.results, banned(LATER)], answers: one([A, B]) };
  assert.deepEqual(asides(run(late, held)), [['node/2', 'wikidata_Q1']]);
  const merged = { ...base, answers: one([A, B]) };
  assert.deepEqual(asides(run(late, settles(merged, run(merged, held), held))), [['node/2', 'wikidata_Q1']]);
});

test('the ban of a place that was merged is listed whatever becomes of the answer', () => {
  const base = { ...three(), results: [of(1, { notice: 'prohibited' }), of(2), of(3)] };
  const state = stateAfter(run(base));
  const told = { ...base, answers: one([A, B]) };
  const after = settles(told, run(told, state), state);
  for (const said of [one([A, B, 'no']), one([A, B], [C, B], [C, A, 'no', 6])]) assert.deepEqual(asides(run({ ...base, answers: said }, after)), [['node/2', 'node/1']]);
});

test('a place drawn anew is still what its old element was said to be', () => {
  const NEW = 'osm:node/7';
  const rock = { elements: [element(1, MALTA)], others: [line('Kelpstone', 20)], results: [of(1)] };
  const reef = element(3, north(MALTA, 900), { name: 'Reef' });
  const state = stateAfter(run({ ...rock, elements: [...rock.elements, reef], results: [of(1), of(3)] }));
  const drawn = { elements: [element(7, north(MALTA, 1500), { name: 'Rock' }), reef], others: rock.others, results: [of(7), of(3)] };
  const isNew = [NEW, 'yes', 'osm'];
  const no = one([A, C, 'no', 5]);
  const after = stateAfter(run({ ...drawn, answers: withLine(no, isNew) }, state), state);
  assert.ok(after.provenance.has('osm:node/7') && !after.provenance.has('osm:node/1'));
  const both = { ...drawn, answers: withLine(one([A, C, 'no', 5], [NEW, C, 'yes', 6]), isNew) };
  assert.deepEqual(mergesOf(run(both, after)), []);

  // …and one left out for it stays out.
  const only = stateAfter(run(rock));
  const left = { ...drawn, answers: withLine(one([C, A]), isNew) };
  const plan = run(left, only);
  assert.deepEqual(plan.inserts, []);
  assert.equal(alive(settles(left, plan, only)).length, 1);
  // Once the old element is on the map again, it is itself.
  const back = { ...left, elements: [...drawn.elements, element(1, MALTA)], results: [of(7), of(3), of(1)] };
  const again = stateAfter(plan, only);
  settles(back, run(back, again), again);
});

test('a line that is a site left out for a place without an element waits, and is listed', () => {
  const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
  const base = { elements: [element(1, MALTA, { name: 'Rock' })], others: [line('Reef', 300)], results: [of(1), found({ osm: { ...found().osm, name: 'Reef' } })] };
  const state = stateAfter(run(base));
  merge(state, 'new-1', ID);
  const second = { ...line('Wall two', 700), id: SECOND, source_id: 'wikidata_Q2' };
  const inputs = {
    elements: [...base.elements, element(2, north(MALTA, 600), { name: 'Wall' })],
    others: [...base.others, second],
    results: [...base.results, of(2), found({ key: `site:${SECOND}`, osm: { ...found().osm, name: 'Wall two' } })],
    answers: { ...one([A, B]), samePlace: new Map([[`${SECOND} ${B}`, { id: SECOND, key: B, answer: 'yes', pin: 'osm', at: day(3) }]]) },
  };
  const plan = run(inputs, state);
  assert.deepEqual([plan.inserts, whys(plan)], [[], ['same_place: yes, but the site is left out for being one with another: answer about that one']]);
  settles(inputs, plan, state);
});

test('of two yeses about a line and sites that are left out, or were merged, the last says whose pin is right', () => {
  const lat = (inputs, state) => alive(settles(inputs, run(inputs, state), state)).map((id) => stateAfter(run(inputs, state), state).places.get(id).values.location.latitude);
  const rows = [[A, 'yes', 'osm', 2], [B, 'yes', 'ours', 3]];
  for (const held of [[3], [1, 2, 3]]) {
    const state = stateAfter(run({ elements: three().elements.filter(({ id }) => held.includes(id)), results: three().results }));
    for (const order of [rows, [...rows].reverse()]) {
      const inputs = { ...three(), others: [line('Gate', 700)], results: [...three().results, found()], answers: withLine(one([A, C], [B, C]), ...order) };
      assert.deepEqual(lat(inputs, state), [north(MALTA, 700).lat]);
    }
  }
});

test('that a line and an element are two places of the catalogue is said also once the element’s was merged', () => {
  const base = { ...three(), others: [line('Gate', 5000)], results: [...three().results, found()] };
  const state = stateAfter(run(base));
  const yes = [A, 'yes', 'osm'];
  const twice = (plan) => plan.listed.samePlaceTwice.map(({ id, newSourceId }) => [id, newSourceId]);
  assert.deepEqual(twice(run({ ...base, answers: withLine(answers(), yes) }, state)), [[ID, 'node/1']]);
  const inputs = { ...base, answers: withLine(one([A, B]), yes) };
  const plan = run(inputs, state);
  assert.deepEqual(twice(plan), [[ID, 'node/2']]);
  assert.deepEqual(twice(run(inputs, settles(inputs, plan, state))), [[ID, 'node/2']]);
});

test('a place this run merges is not listed as one somebody else did', () => {
  const state = stateAfter(run(three()));
  const inputs = { ...three(), answers: one([A, B]) };
  const plan = run(inputs, state);
  assert.deepEqual(plan.listed.merged, []);
  assert.deepEqual(run(inputs, stateAfter(plan, state)).listed.merged, [{ id: 'new-1', sourceId: 'node/1' }]);
});

test('the old element of a place drawn anew is remembered also where its research is a line’s', () => {
  const NEW = 'osm:node/7';
  const FOUR = 'osm:node/4';
  const [rock, reef, wall] = [element(1, MALTA), element(3, north(MALTA, 900), { name: 'Reef' }), element(4, north(MALTA, 2000), { name: 'Wall' })];
  const base = { others: [line('Kelpstone', 20)], results: [found(), of(3), of(4)] };
  const drawn = (...more) => [element(7, north(MALTA, 1500), { name: 'Rock' }), ...more];
  const isNew = [NEW, 'yes', 'osm'];

  const held = stateAfter(run({ ...base, elements: [rock, reef] }));
  const first = { ...base, elements: drawn(reef), answers: withLine(one([A, C, 'no', 5]), isNew) };
  const after = settles(first, run(first, held), held);
  assert.deepEqual(mergesOf(run({ ...first, answers: withLine(one([A, C, 'no', 5], [NEW, C, 'yes', 6]), isNew) }, after)), []);
  // Another change of the line's row keeps it.
  const moved = { ...first, others: [line('Kelpstone', 40)] };
  const later = settles(moved, run(moved, after), after);
  assert.deepEqual(mergesOf(run({ ...moved, answers: withLine(one([A, C, 'no', 5], [NEW, C, 'yes', 6]), isNew) }, later)), []);

  const only = stateAfter(run({ ...base, elements: [rock] }));
  const left = { ...base, elements: drawn(reef), answers: withLine(one([C, A]), isNew) };
  const plan = run(left, only);
  assert.deepEqual(plan.inserts, []);
  settles(left, plan, only);

  const all = stateAfter(run({ ...base, elements: [rock, reef, wall] }));
  const refused = { ...base, elements: drawn(reef, wall), answers: withLine(one([C, A], [C, FOUR, 'yes', 6]), isNew, [FOUR, 'no', undefined, 3]) };
  const none = run(refused, all);
  assert.deepEqual(mergesOf(none), []);
  settles(refused, none, all);
});

test('a line that waits is not taken for a stranger of its name', () => {
  const SECOND = '01a2c65d-0000-7000-8000-00000000000b';
  const base = { elements: [element(1, MALTA, { name: 'Rock' })], others: [line('Reef', 300)], results: [of(1), found({ osm: { ...found().osm, name: 'Reef' } })] };
  const state = stateAfter(run(base));
  merge(state, 'new-1', ID);
  const inputs = {
    elements: [...base.elements, element(2, north(MALTA, 600), { name: 'Wall' }), element(4, north(MALTA, 710))],
    others: [...base.others, { ...line('Kelpstone', 700), id: SECOND, source_id: 'wikidata_Q2' }],
    results: [...base.results, of(2), of(4), found({ key: `site:${SECOND}` })],
    answers: { ...one([A, B]), samePlace: new Map([[`${SECOND} ${B}`, { id: SECOND, key: B, answer: 'yes', pin: 'osm', at: day(3) }]]) },
  };
  const plan = run(inputs, state);
  assert.deepEqual([plan.listed.joined, plan.inserts.map(({ sourceId }) => sourceId)], [[], ['node/4']]);
  settles(inputs, plan, state);
});

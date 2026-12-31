// Run with `node --test 'scripts/catalogue/*.test.mjs'`. What the import takes from the research of dive centres
// (#235, #236): the fields it fills, what only the owner decides, and what later runs make of both. Every
// centre here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { centreFacts, fillCentre, isProven, readCentreResults } from './centres.mjs';
import { planReset } from './reset.mjs';
import { centreFact as fact, centreResult, deadWebsite, stateAfter } from './testing.mjs';
import { MALTA, answers as noAnswers, quiet, run, settles } from './testing-sources.mjs';

const KEY = 'osm:node/5';
const SITE = 'https://kelp.example/';
const centre = (tags = {}) => ({ type: 'node', id: 5, ...MALTA, tags: { name: 'Kelp Divers', amenity: 'dive_centre', ...tags } });
const inputs = ({ tags, ...over } = {}) => ({ elements: [centre(tags)], centres: [centreResult({ facts: [fact('phone', '+356 111')] })], ...over });
const told = (map, row) => ({ ...noAnswers(), [map]: new Map([[KEY, { key: KEY, at: '2027-01-02T10:00:00.000Z', ...row }]]) });
const valuesIn = (state) => [...state.places.values()][0].values;
const idIn = (state) => [...state.places.keys()][0];
const website = (value = SITE, over = {}) => fact('website', value, over);

test('a centre’s results are read against their schema, and a broken one stops the run', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'centres-'));
  writeFileSync(path.join(dir, 'osm_node_5.json'), JSON.stringify(centreResult()));
  assert.deepEqual(readCentreResults(dir).map(({ key }) => key), [KEY]);
  writeFileSync(path.join(dir, 'osm_node_6.json'), JSON.stringify({ ...centreResult(), kind: 'pub' }));
  assert.throws(() => readCentreResults(dir), /osm_node_6\.json: .*\/kind/);
  assert.deepEqual(readCentreResults(path.join(dir, 'none')), []);
});

test('a website counts when something we hold is on it, or the owner says so, and never after their no', () => {
  const by = (website_proof) => centreResult({ website_proof, facts: [website()] });
  const said = (answer, url = SITE) => ({ key: KEY, answer, url });
  assert.deepEqual(['held', 'contact', 'name', null].map((proof) => isProven(by(proof), undefined)), [true, true, false, false]);
  assert.deepEqual(['held', 'name', null].map((proof) => isProven(by(proof), said('yes'))), [true, true, true]);
  assert.deepEqual(['held', 'contact', 'name'].map((proof) => isProven(by(proof), said('no'))), [false, false, false]);
  // An answer is about one website: a later pass that found another has to be asked about again.
  assert.deepEqual(['contact', 'name'].map((proof) => isProven(by(proof), said('no', 'https://other.example/'))), [true, false]);
  assert.equal(isProven(by('name'), said('yes', 'https://other.example/')), false);
  assert.equal(isProven(by('name'), said('yes', 'http://www.kelp.example')), true, 'the same address written another way');
  assert.equal(isProven(centreResult({ found: false, website_proof: null }), undefined), false);
});

test('what a centre’s pages say: only published facts, one of each and all of a set', () => {
  const result = centreResult({
    facts: [
      fact('phone', '+356 000', { published: false, unpublished_because: 'not_found' }),
      fact('phone', '+356 111'),
      fact('phone', '+356 222'),
      fact('services', 'nitrox'),
      fact('services', 'courses'),
      fact('services', 'nitrox'),
      fact('agencies', 'padi'),
      fact('name', 'Kelp Diving'),
      fact('about', 'A family centre.'),
    ],
  });
  assert.deepEqual(centreFacts(result, undefined), { website: null, phone: '+356 111', email: null, address: null, opening_hours: null, services: ['nitrox', 'courses'], agencies: ['padi'] });
  assert.equal(centreFacts({ ...result, website_proof: 'name' }, undefined), null);
});

test('opening hours are every line of them, and none when they would be cut', () => {
  const hours = (...lines) => centreFacts(centreResult({ facts: lines.map((line) => fact('opening_hours', line)) }), undefined).opening_hours;
  assert.equal(hours('Monday: closed', 'Tuesday to Sunday 9:00–17:00', 'Monday: closed'), 'Monday: closed; Tuesday to Sunday 9:00–17:00');
  assert.equal(hours('x'.repeat(200), 'y'.repeat(60)), null);
});

test('an empty field is filled, one OpenStreetMap has stays, and one filled before stays research’s', () => {
  const facts = { website: SITE, phone: '+356 111', email: null, address: null, opening_hours: null, services: ['nitrox'], agencies: [] };
  const osm = { website: 'https://osm.example/', phone: null, services: ['courses'], agencies: [] };
  assert.deepEqual(fillCentre(osm, facts, null), { phone: '+356 111', services: ['nitrox'] });
  assert.deepEqual(fillCentre({ ...osm, phone: '+356 999' }, facts, null), { services: ['nitrox'] });
  assert.deepEqual(fillCentre({ ...osm, phone: '+356 999' }, facts, { phone: '+356 000' }), { phone: '+356 111', services: ['nitrox'] });
  assert.deepEqual(fillCentre(osm, null, { phone: '+356 000' }), {});
});

test('a new centre goes in with its empty fields filled, and a second run writes nothing', () => {
  const facts = [fact('phone', '+356 111'), fact('email', 'dive@kelp.example'), fact('services', 'nitrox'), fact('services', 'courses')];
  const sources = inputs({ tags: { phone: '+356 999', 'scuba_diving:courses': 'yes' }, centres: [centreResult({ facts })] });
  const plan = run(sources);
  const [{ table, values }] = plan.inserts;
  assert.deepEqual([table, values.phone, values.email, values.services], ['dive_centers', '+356 999', 'dive@kelp.example', ['courses', 'nitrox']]);
  assert.deepEqual(plan.provenance.map((row) => [row.source, row.source_id, row.last_values.email, row.last_values.phone]), [
    ['osm', 'node/5', null, '+356 999'],
    ['centre_research', 'node/5', 'dive@kelp.example', undefined],
  ]);
  assert.deepEqual([plan.layers, plan.suggestions], [[], []]);
  settles(sources, plan);
});

test('a centre imported before is filled where it is empty', () => {
  const state = stateAfter(run(inputs({ centres: [] })));
  const plan = run(inputs(), state);
  assert.deepEqual(plan.updates.map(({ values }) => values.phone), ['+356 111']);
  assert.deepEqual(plan.suggestions, []);
  settles(inputs(), plan, state);
});

test('nothing is taken from a centre whose website nothing proves, nor remembered', () => {
  const plan = run(inputs({ centres: [centreResult({ website_proof: 'name', facts: [website(), fact('phone', '+356 111')] })] }));
  assert.deepEqual([plan.inserts[0].values.phone, plan.inserts[0].values.website], [null, null]);
  assert.deepEqual(plan.provenance.map(({ source }) => source), ['osm']);
});

test('a phone somebody emptied stays empty, before research fills it and after', () => {
  // OpenStreetMap's was taken out by a person, and then by a mapper too.
  let state = stateAfter(run(inputs({ tags: { phone: '+356 999' }, centres: [] })));
  valuesIn(state).phone = null;
  const plan = run(inputs(), state);
  assert.deepEqual([plan.updates, plan.suggestions], [[], []]);
  settles(inputs(), plan, state);

  // Research's was.
  state = stateAfter(run(inputs()));
  valuesIn(state).phone = null;
  quiet(run(inputs(), state));
  const anew = inputs({ centres: [centreResult({ researched_at: '2027-01-01T12:00:00.000Z', facts: [fact('phone', '+356 222')] })] });
  const next = run(anew, state);
  assert.deepEqual([next.updates, next.suggestions], [[], []], 'nor does another pass, or the queue');
  assert.deepEqual(next.listed.keptCorrections.map(({ field }) => field), ['phone']);
  settles(anew, next, state);
});

test('a person’s phone stays, and research’s goes to nobody’s queue', () => {
  const state = stateAfter(run(inputs({ centres: [] })));
  valuesIn(state).phone = '+356 777';
  const plan = run(inputs(), state);
  assert.deepEqual([plan.updates, plan.suggestions, plan.listed.bothChanged], [[], [], []]);
  settles(inputs(), plan, state);
});

test('another phone OpenStreetMap gives later is filed once, and research’s stays', () => {
  const state = stateAfter(run(inputs()));
  const later = inputs({ tags: { phone: '+356 999' } });
  const plan = run(later, state);
  assert.deepEqual([plan.updates, plan.suggestions.map(({ fields }) => fields)], [[], [{ phone: '+356 999' }]]);
  const after = settles(later, plan, state);
  assert.equal(valuesIn(after).phone, '+356 111');
  const same = run(inputs({ tags: { phone: '+356 111' } }), state);
  assert.deepEqual([same.updates, same.suggestions], [[], []], 'the same one is no disagreement');
});

test('a new pass brings its phone where nobody touched the old one, and takes back what it no longer finds', () => {
  const state = stateAfter(run(inputs()));
  const pass = (facts, over = {}) => inputs({ ...over, centres: [centreResult({ researched_at: '2027-01-01T12:00:00.000Z', facts })] });
  assert.deepEqual(run(pass([fact('phone', '+356 222')]), state).updates.map(({ values }) => values.phone), ['+356 222']);
  const none = run(pass([]), state);
  assert.deepEqual(none.updates.map(({ values }) => values.phone), [null]);
  settles(pass([]), none, state);
  // Taken out to be made again, it stands.
  quiet(run(inputs({ centres: [] }), state));
});

test('services are OpenStreetMap’s and research’s; what a mapper takes out goes, and what a person took out stays out', () => {
  const both = (tags) => inputs({ tags, centres: [centreResult({ facts: [fact('services', 'nitrox')] })] });
  const state = stateAfter(run(both({ 'scuba_diving:courses': 'yes', 'scuba_diving:rental': 'yes' })));
  assert.deepEqual([...valuesIn(state).services].sort(), ['courses', 'nitrox', 'rental']);
  const fewer = both({ 'scuba_diving:courses': 'yes' });
  const plan = run(fewer, state);
  assert.deepEqual([plan.updates.map(({ values }) => values.services), plan.suggestions], [[['courses', 'nitrox']], []]);
  settles(fewer, plan, state);

  valuesIn(state).services = ['courses'];
  const kept = run(both({ 'scuba_diving:courses': 'yes', 'scuba_diving:rental': 'yes' }), state);
  assert.deepEqual([kept.updates, kept.suggestions], [[], []]);
  const changed = run(fewer, state);
  assert.deepEqual([changed.updates, changed.suggestions], [[], []], 'the mapper came round to what the person left');
  const more = both({ 'scuba_diving:courses': 'yes', 'scuba_diving:rental': 'yes', 'scuba_diving:repair': 'yes' });
  const filed = run(more, state);
  assert.deepEqual(filed.suggestions.map(({ fields }) => [...fields.services].sort()), [['courses', 'rental', 'repair']], 'what is filed is OpenStreetMap’s alone');
  settles(more, filed, state);
});

test('a dead website stays until the owner says the new one is the centre’s own', () => {
  const dead = 'https://old.example/';
  const result = centreResult({ website_proof: 'contact', signs: [deadWebsite(dead)], facts: [website(), fact('phone', '+356 111')] });
  const sources = inputs({ tags: { website: dead }, centres: [result] });
  const state = stateAfter(run(sources));
  assert.deepEqual([valuesIn(state).website, valuesIn(state).phone], [dead, '+356 111']);

  const yes = { ...sources, answers: told('website', { answer: 'yes', url: SITE }) };
  const plan = run(yes, state);
  assert.deepEqual(plan.updates.map(({ values }) => values.website), [SITE]);
  const after = settles(yes, plan, state);
  // A mapper's change under it is filed; the owner's stands, also while the pass is out and the element gone.
  const mapped = run({ ...yes, elements: [centre({ website: 'https://third.example/' })] }, after);
  assert.deepEqual([mapped.updates, mapped.suggestions.map(({ fields }) => fields)], [[], [{ website: 'https://third.example/' }]]);
  quiet(run({ ...yes, centres: [] }, after));
  quiet(run({ ...yes, elements: [] }, after));

  const no = { ...sources, answers: told('website', { answer: 'no', url: SITE }) };
  const back = run(no, after);
  assert.deepEqual(back.updates.map(({ values }) => [values.website, values.phone]), [[dead, null]], 'after a no nothing of it is used');
  settles(no, back, after);
});

test('a website only its name speaks for is used once the owner says yes', () => {
  const sources = inputs({ centres: [centreResult({ website_proof: 'name', facts: [website(), fact('phone', '+356 111')] })] });
  const state = stateAfter(run(sources));
  const yes = { ...sources, answers: told('website', { answer: 'yes', url: SITE }) };
  const plan = run(yes, state);
  assert.deepEqual(plan.updates.map(({ values }) => [values.website, values.phone]), [[SITE, '+356 111']]);
  settles(yes, plan, state);
  // Another pass finds another website: the answer was not about that one.
  const other = { ...yes, centres: [centreResult({ website_proof: 'name', researched_at: '2027-02-01T12:00:00.000Z', facts: [website('https://other.example/'), fact('phone', '+356 333')] })] };
  const moved = run(other, stateAfter(plan, state));
  assert.deepEqual(moved.updates.map(({ values }) => [values.website, values.phone]), [[null, null]]);
  assert.deepEqual(moved.listed.answersUnused, [{ sourceId: 'node/5', why: 'website: yes, but its research has another website, or none' }]);
});

test('a centre left out on the owner’s word does not go in, and one that is in is hidden, until they say otherwise', () => {
  const out = inputs({ answers: told('leaveOut', { answer: 'yes' }) });
  const never = run(out);
  assert.deepEqual([never.inserts, never.listed.leftOut], [[], [{ sourceId: 'node/5' }]]);

  let state = stateAfter(run(inputs()));
  const plan = run(out, state);
  assert.deepEqual(plan.updates.map(({ values }) => values.status), ['hidden']);
  assert.deepEqual(plan.listed.leftOut, [{ id: idIn(state), sourceId: 'node/5' }]);
  state = settles(out, plan, state);
  quiet(run({ ...out, elements: [], centres: [] }, state));
  quiet(run({ ...inputs() }, state));
  const back = inputs({ answers: told('leaveOut', { answer: 'no' }) });
  const returned = run(back, state);
  assert.deepEqual(returned.updates.map(({ values }) => values.status), ['active']);
  settles(back, returned, state);
});

test('a centre OpenStreetMap no longer has hears the owner and research all the same', () => {
  const state = stateAfter(run(inputs({ centres: [] })));
  const gone = inputs({ elements: [], answers: told('leaveOut', { answer: 'yes' }) });
  const plan = run(gone, state);
  assert.deepEqual(plan.updates.map(({ values }) => [values.status, values.phone]), [['hidden', '+356 111']]);
  assert.deepEqual(plan.listed.vanished.map(({ sourceId }) => sourceId), ['node/5']);
  settles(gone, plan, state);
});

test('an answer about a centre nobody has is listed', () => {
  for (const [map, row, why] of [['leaveOut', { answer: 'yes' }, 'leave_out: yes'], ['website', { answer: 'no', url: SITE }, 'website: no']]) {
    assert.deepEqual(run({ answers: told(map, row) }).listed.answersUnused, [{ sourceId: 'node/5', why }]);
  }
});

test('a site and a centre with one OpenStreetMap id each keep a row of their own', () => {
  const site = { ...centre(), tags: { name: 'Kelp Divers', sport: 'scuba_diving' } };
  let state = stateAfter(run({ elements: [site], results: [] }));
  // Retagged, the place stays the site it is, and its element's research as a centre has nowhere to go.
  const plan = run(inputs(), state);
  assert.deepEqual([plan.inserts, plan.updates, plan.listed.kindChanged.length], [[], [], 1]);
  assert.deepEqual(plan.provenance, []);
  // And the other way round: a centre retagged as a site keeps what research filled in.
  state = stateAfter(run(inputs()));
  const retagged = run(inputs({ elements: [site] }), state);
  quiet(retagged);
});

test('the reset puts back what research filled in and what the owner decided', () => {
  const dead = 'https://old.example/';
  const sources = inputs({
    tags: { website: dead, 'scuba_diving:courses': 'yes' },
    centres: [centreResult({ website_proof: 'contact', signs: [deadWebsite(dead)], facts: [website(), fact('phone', '+356 111'), fact('services', 'nitrox')] })],
    answers: told('website', { answer: 'yes', url: SITE }),
  });
  const state = stateAfter(run(sources));
  Object.assign(valuesIn(state), { website: 'https://spoiled.example/', phone: null, services: [] });
  const [{ values }] = planReset(state).restores;
  assert.deepEqual([values.website, values.phone, values.services], [SITE, '+356 111', ['courses', 'nitrox']]);
  Object.assign(valuesIn(state), values);
  assert.deepEqual(planReset(state).restores, []);
});

// ---- the owner's yes and no, and what later runs make of them ----
const DEAD = 'https://old.example/';
const replaced = (over = {}, tags = { website: DEAD }) =>
  inputs({ tags, centres: [centreResult({ website_proof: 'contact', signs: [deadWebsite(DEAD)], facts: [website(), fact('phone', '+356 111')], ...over })], answers: told('website', { answer: 'yes', url: SITE }) });
const LATER = { researched_at: '2027-02-01T12:00:00.000Z' };
const [siteOf, phoneOf] = [(state) => valuesIn(state).website, (state) => valuesIn(state).phone];

test('a yes to a website stands when a later pass says nothing of the dead one, or gives another page of it', () => {
  const state = stateAfter(run(replaced()));
  assert.equal(siteOf(state), SITE);
  quiet(run(replaced({ signs: [] }), state));
  for (const facts of [[website('https://kelp.example/en/'), fact('phone', '+356 111')], [website('http://www.kelp.example/index.html'), fact('phone', '+356 111')]]) {
    const pass = replaced({ ...LATER, signs: [], facts });
    const plan = run(pass, state);
    assert.deepEqual([plan.updates, plan.listed.answersUnused], [[], []]);
    settles(pass, plan, state);
  }
  // Another website, or none, takes what was read there, and not the owner's word that this one is the centre's.
  for (const facts of [[], [website('https://other.example/')]]) {
    const pass = replaced({ ...LATER, website_proof: 'name', facts });
    const after = settles(pass, run(pass, state), state);
    assert.deepEqual([siteOf(after), phoneOf(after)], [SITE, null]);
  }
  // Only that it is dead itself does.
  const died = replaced({ ...LATER, website_proof: null, found: false, signs: [deadWebsite(DEAD), deadWebsite(SITE)], facts: [] });
  assert.equal(siteOf(settles(died, run(died, state), state)), DEAD);
  const both = replaced({ ...LATER, signs: [deadWebsite(DEAD), deadWebsite(SITE)] });
  assert.equal(siteOf(settles(both, run(both, state), state)), DEAD, 'dead and still given');
});

test('a yes replaces the website found dead, and none a mapper has put there since', () => {
  const third = { website: 'https://third.example/' };
  const early = run(replaced({}, third));
  assert.deepEqual([early.inserts[0].values.website, early.inserts[0].values.phone], ['https://third.example/', '+356 111']);
  assert.deepEqual(early.listed.answersUnused, [{ sourceId: 'node/5', why: 'website: yes, but OpenStreetMap has another one by now, which nobody found dead' }]);
  settles(replaced({}, third), early);

  // Where none was found dead, the yes lets the facts in, and there is nothing to tell.
  const alive = run(replaced({ website_proof: 'name', signs: [] }, { website: 'https://social.example/kelp' }));
  assert.deepEqual([alive.inserts[0].values.website, alive.inserts[0].values.phone, alive.listed.answersUnused], ['https://social.example/kelp', '+356 111', []]);

  // The mapper and the owner in one run, over a centre imported before.
  const state = stateAfter(run({ ...replaced(), answers: noAnswers() }));
  const both = run(replaced({}, third), state);
  assert.deepEqual([both.updates.map(({ values }) => values.website), both.suggestions], [['https://third.example/'], []]);
  settles(replaced({}, third), both, state);
});

test('a no is heard while the result is out', () => {
  const contact = inputs({ centres: [centreResult({ website_proof: 'contact', facts: [website(), fact('phone', '+356 111')] })] });
  const state = stateAfter(run(contact));
  const no = (url) => ({ ...contact, centres: [], answers: told('website', { answer: 'no', url }) });
  const plan = run(no(SITE), state);
  assert.deepEqual(plan.updates.map(({ values }) => [values.website, values.phone]), [[null, null]]);
  settles(no(SITE), plan, state);
  quiet(run(no('https://other.example/'), state));
});

test('a mapper who takes a value out, or writes the same one otherwise, is no news under research’s or the owner’s', () => {
  let state = stateAfter(run(replaced()));
  const emptied = replaced({}, {});
  let plan = run(emptied, state);
  assert.deepEqual([plan.updates, plan.suggestions], [[], []]);
  settles(emptied, plan, state);
  plan = run(replaced({}, { website: 'http://www.kelp.example' }), state);
  assert.deepEqual([plan.updates, plan.suggestions], [[], []], 'the same website');

  const filled = (tags, value = '+356 2111 1111') => inputs({ tags, centres: [centreResult({ facts: [fact('phone', value)] })] });
  state = stateAfter(run(filled({})));
  for (const phone of ['+35621111111', '2111 1111']) assert.deepEqual(run(filled({ phone }), state).suggestions, [], phone);
  const other = filled({ phone: '+356 2199 9999' });
  plan = run(other, state);
  assert.equal(plan.suggestions.length, 1);
  state = stateAfter(plan, state);
  assert.deepEqual(run(filled({ phone: '+35621999999' }), state).suggestions, [], 'nor the one filed already');
  assert.deepEqual(run(filled({}), state).suggestions, [], 'nor that it went again');

  // The same over a person's: theirs written otherwise is no disagreement.
  state = stateAfter(run(inputs({ centres: [] })));
  valuesIn(state).phone = '+356 2177 7777';
  assert.deepEqual(run(inputs({ centres: [], tags: { phone: '+35621777777' } }), state).suggestions, []);
});

test('what a person took out stays out, also when a pass finds none of it and the next one does again', () => {
  const pass = (n, facts) => inputs({ tags: { 'scuba_diving:courses': 'yes' }, centres: [centreResult({ researched_at: `2027-0${n}-01T12:00:00.000Z`, facts })] });
  const facts = [fact('phone', '+356 111'), fact('services', 'nitrox')];
  let state = stateAfter(run(pass(1, facts)));
  Object.assign(valuesIn(state), { phone: null, services: ['courses'] });
  for (const inputsNow of [pass(2, []), pass(3, facts), pass(4, [fact('phone', '+356 222')]), pass(5, facts)]) {
    state = settles(inputsNow, run(inputsNow, state), state);
    assert.deepEqual([valuesIn(state).phone, valuesIn(state).services], [null, ['courses']]);
  }
});

test('a centre gone from OpenStreetMap has the country it lies in when its pin comes back over a border', () => {
  const state = stateAfter(run(inputs()));
  const sicily = { latitude: 37.5, longitude: 14.1 };
  Object.assign(valuesIn(state), { location: sicily });
  const moved = settles(inputs(), run(inputs(), state), state);
  assert.equal(valuesIn(moved).country, 'IT');
  const { lat, lon } = MALTA;
  Object.assign(valuesIn(moved), { location: { latitude: lat, longitude: lon } });
  const gone = inputs({ elements: [] });
  assert.equal(valuesIn(settles(gone, run(gone, moved), moved)).country, 'MT');
});

// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The sites a dive centre goes to (#196, #236): which links
// the research gives, and what later runs, merges and people make of them. Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planLinks } from './links.mjs';
import { centreFact, centreResult, centreSite, result, stateAfter } from './testing.mjs';
import { MALTA, answers as noAnswers, element, north, other, found, run, ID } from './testing-sources.mjs';

const REEF = 'Kelp Reef';
const centre = (id = 5, over = {}) => ({ type: 'node', id, ...MALTA, tags: { name: `Divers ${id}`, amenity: 'dive_centre' }, ...over });
const reef = (id = 1, over = {}) => ({ ...element(id, north(MALTA, 3000)), tags: { name: REEF, sport: 'scuba_diving' }, ...over });
const goes = (id = 5, over = {}) => centreResult({ key: `osm:node/${id}`, sites: [centreSite(REEF)], ...over });
/** A place of the research's (places.mjs) that `centres` name, linked to `key`, or open. */
const place = (key, { id = '019ad000-0000-7000-8000-00000000f001', name = REEF, centres = [5] } = {}) => ({
  id,
  names: [{ name, by: centres.map((one) => `osm:node/${one}`) }],
  named_by: centres.map((one) => ({ centre: `osm:node/${one}`, name, goes_there: true })),
  area: [],
  status: key === null ? 'open' : 'linked',
  link: key === null ? null : { key, name, lat: 0, lon: 0, how: 'auto', at: '2026-12-30', against: 'results' },
  not: [],
});
const sources = (over = {}) => ({ elements: [centre(), reef()], centres: [goes()], places: [place('osm:node/1')], ...over });
const idOf = (state, key) => state.provenance.get(key).place_id;
const linksIn = (state) => state.links.filter(({ removed_at: off }) => off === null).map((row) => [row.center_id, row.site_id]);
const pair = (state, centreKey = 'osm:node/5', siteKey = 'osm:node/1') => [idOf(state, centreKey), idOf(state, siteKey)];
const NONE = { upserts: [], deletes: [], centers: [] };
/** Runs over `before`, checks that a second run has no link to write, and gives the state. */
const after = (inputs, before) => {
  const state = stateAfter(run(inputs, before), before);
  assert.deepEqual(run(inputs, state).links, NONE);
  return state;
};
const merge = (state, from, into) => {
  Object.assign(state.places.get(from), { merged_into: into });
  state.places.get(from).values.status = 'merged';
  // As `move_center_site_links` does it: the survivor takes the links it has not.
  const moved = state.links.map((row) => ({ ...row, center_id: row.center_id === from ? into : row.center_id, site_id: row.site_id === from ? into : row.site_id }));
  state.links = moved.filter((row, i) => moved.findIndex((one) => one.center_id === row.center_id && one.site_id === row.site_id) === i);
};

test('a centre goes to the site its page names, once somebody has placed it', () => {
  const plan = run(sources());
  const state = after(sources());
  assert.deepEqual(linksIn(state), [pair(state)]);
  assert.deepEqual(plan.links.upserts[0].evidence, {
    centres: ['osm:node/5'],
    name: REEF,
    quote: `We dive ${REEF}`,
    url: 'https://kelp.example/sites',
    read_at: '2026-12-01',
    place: '019ad000-0000-7000-8000-00000000f001',
  });
});

test('each thing a link needs is needed', () => {
  const site = (over) => ({ centres: [goes(5, { sites: [centreSite(REEF, over)] })] });
  const without = {
    'it does not go there': site({ goes_there: false }),
    'a trip abroad': site({ abroad: true }),
    'not published': site({ published: false, unpublished_because: 'not_found' }),
    'the website is not proven': { centres: [goes(5, { website_proof: 'name' })] },
    'nobody placed it': { places: [place(null)] },
    'the site is not in the catalogue': { places: [place('osm:node/77')] },
    'the place is of another centre': { places: [place('osm:node/1', { centres: [6] })] },
    'the centre is not in the catalogue': { elements: [reef()] },
    'the centre is left out': { answers: { ...noAnswers(), leaveOut: new Map([['osm:node/5', { key: 'osm:node/5', answer: 'yes', at: '2027-01-02' }]]) } },
    'its key is a centre’s': { places: [place('osm:node/5')] },
  };
  for (const [why, over] of Object.entries(without)) assert.deepEqual(run(sources(over)).links, NONE, why);
  assert.equal(run(sources(without['the site is not in the catalogue'])).listed.linksNoSite.length, 1);
  const yes = { ...noAnswers(), website: new Map([['osm:node/5', { key: 'osm:node/5', answer: 'yes', url: 'https://kelp.example', at: '2027-01-02' }]]) };
  const named = [goes(5, { website_proof: 'name', facts: [centreFact('website', 'https://kelp.example/')] })];
  assert.equal(run(sources({ centres: named, answers: yes })).links.upserts.length, 1, 'the owner’s yes proves it');
});

test('a site of another source is found by our own id, alone or joined', () => {
  const ours = { elements: [centre()], others: [other()], results: [found()], places: [place(`site:${ID}`)] };
  const state = after(sources(ours));
  assert.deepEqual(linksIn(state), [[idOf(state, 'osm:node/5'), ID]]);
  const joined = { ...ours, elements: [centre(), element(1, MALTA)] };
  const both = after(sources(joined));
  assert.deepEqual(linksIn(both), [pair(both)]);
});

test('coordinates a centre prints find the site by themselves, next door and by a name of its own', () => {
  const printed = (metres, name = REEF) => {
    const { lat, lon } = north(MALTA, 3000 + metres);
    return { places: [], centres: [goes(5, { sites: [centreSite(name, { coordinates: { lat, lon, quote: `${lat}, ${lon}` } })] })] };
  };
  const near = run(sources(printed(150)));
  assert.equal(near.links.upserts.length, 1);
  assert.equal(near.links.upserts[0].evidence.place, null);
  for (const over of [printed(300), { ...printed(20, 'House Reef'), elements: [centre(), reef(1, { tags: { name: 'House Reef', sport: 'scuba_diving' } })] }]) {
    const plan = run(sources(over));
    assert.deepEqual([plan.links, plan.listed.linksPrinted.length], [NONE, 1]);
  }
  // Two centres that print one site both go there.
  const two = printed(20);
  const both = run(sources({ ...two, elements: [centre(), centre(6), reef()], centres: [two.centres[0], { ...two.centres[0], key: 'osm:node/6' }] }));
  assert.equal(both.links.upserts.length, 2);
});

test('what research no longer says goes, a person’s word never does, and a result being made again changes nothing', () => {
  const state = after(sources());
  assert.deepEqual(run(sources({ centres: [] }), state).links, NONE);
  const stopped = run(sources({ centres: [goes(5, { sites: [] })] }), state);
  assert.deepEqual([stopped.links.deletes.length, stopped.links.centers], [1, [idOf(state, 'osm:node/5')]]);

  const [centerId, siteId] = pair(state);
  for (const off of [null, '2027-01-03T10:00:00Z']) {
    const said = { ...state, links: [{ center_id: centerId, site_id: siteId, origin: 'person', removed_at: off, evidence: {} }] };
    assert.deepEqual(run(sources(), said).links, NONE);
    assert.deepEqual(run(sources({ centres: [goes(5, { sites: [] })] }), said).links, NONE);
  }
  // Another quote for the same link is new evidence, and nothing else.
  const requoted = run(sources({ centres: [goes(5, { sites: [centreSite(REEF, { quote: `${REEF} is our favourite` })] })] }), state);
  assert.deepEqual([requoted.links.upserts.length, requoted.links.deletes], [1, []]);
});

test('a centre hidden, or whose website is refused, loses the links research gave it', () => {
  const state = after(sources());
  const answers = (map, row) => ({ ...noAnswers(), [map]: new Map([['osm:node/5', { key: 'osm:node/5', at: '2027-01-02', ...row }]]) });
  const facts = [centreFact('website', 'https://kelp.example/')];
  for (const over of [
    { answers: answers('leaveOut', { answer: 'yes' }) },
    { centres: [goes(5, { website_proof: 'contact', facts })], answers: answers('website', { answer: 'no', url: 'https://kelp.example/' }) },
  ]) {
    assert.equal(linksIn(after(sources(over), state)).length, 0);
  }
  state.places.get(idOf(state, 'osm:node/5')).values.status = 'hidden';
  assert.equal(run(sources(), state).links.deletes.length, 1, 'hidden by the admin');
});

test('two centres merged go on with the sites of both, also while one is researched again', () => {
  const wall = reef(2, { tags: { name: 'Kelp Wall', sport: 'scuba_diving' }, ...north(MALTA, 6000) });
  const both = sources({
    elements: [centre(), centre(6), reef(), wall],
    centres: [goes(), goes(6, { sites: [centreSite(REEF), centreSite('Kelp Wall')] })],
    places: [place('osm:node/1', { centres: [5, 6] }), place('osm:node/2', { id: '019ad000-0000-7000-8000-00000000f002', name: 'Kelp Wall', centres: [6] })],
  });
  let state = after(both);
  assert.equal(linksIn(state).length, 3);
  const [five, six] = [idOf(state, 'osm:node/5'), idOf(state, 'osm:node/6')];
  merge(state, six, five);
  state = after(both, state);
  assert.deepEqual(linksIn(state).sort(), [[five, idOf(state, 'osm:node/1')], [five, idOf(state, 'osm:node/2')]].sort());
  assert.deepEqual(run({ ...both, centres: [goes()] }, state).links.deletes, []);
  // One of the two that gave a link says it no more while the other is out: it may still.
  const quietFive = { ...both, centres: [goes(5, { sites: [] })] };
  state = after(quietFive, state);
  assert.equal(linksIn(state).length, 2);
  state = after({ ...both, centres: [goes(5, { sites: [] }), goes(6, { sites: [] })] }, state);
  assert.equal(linksIn(state).length, 0);
});

test('a site merged into another is that one, also one no source has', () => {
  const twin = reef(3, { tags: { name: 'Kelp Reef North', sport: 'scuba_diving' }, ...north(MALTA, 9000) });
  const inputs = sources({ elements: [centre(), reef(), twin] });
  let state = after(inputs);
  merge(state, idOf(state, 'osm:node/1'), idOf(state, 'osm:node/3'));
  state = after(inputs, state);
  assert.deepEqual(linksIn(state), [pair(state, 'osm:node/5', 'osm:node/3')]);

  // A diver's own, which no provenance row names (`readState` reads it for being merged into).
  state = after(sources());
  state.places.set('divers', { table: 'dive_sites', values: { name: REEF, alt_names: [], status: 'active', location: null }, merged_into: null, deleted_at: null, approved: true });
  merge(state, idOf(state, 'osm:node/1'), 'divers');
  assert.deepEqual(run(sources(), state).links, NONE);
  state.places.get('divers').approved = false;
  assert.equal(run(sources(), state).links.deletes.length, 1, 'a place in review is nobody’s to see');
});

test('a site that was drawn anew is found by the element it was researched as', () => {
  const same = (n) => [`${ID} osm:node/${n}`, { id: ID, key: `osm:node/${n}`, answer: 'yes', pin: 'osm', at: `2027-01-0${n}` }];
  const inputs = sources({ others: [other({ name: REEF, ...north(MALTA, 3000) })], results: [result({ key: 'osm:node/1' })], answers: { ...noAnswers(), samePlace: new Map([same(1)]) } });
  let state = after(inputs);
  const redrawn = { ...inputs, elements: [centre(), reef(2)], answers: { ...inputs.answers, samePlace: new Map([same(1), same(2)]) } };
  state = after(redrawn, state);
  assert.deepEqual(linksIn(state), [pair(state, 'osm:node/5', 'osm:node/2')]);
});

test('a site deleted is linked to no more', () => {
  const state = after(sources());
  state.places.get(idOf(state, 'osm:node/1')).deleted_at = new Date();
  assert.equal(run(sources(), state).links.deletes.length, 1);
});

test('planLinks: new, the same, other evidence, no longer wanted, a person’s, and a centre nobody read', () => {
  const row = (site, over = {}) => ({ center_id: 'c', site_id: site, origin: 'research', removed_at: null, evidence: { centres: ['osm:node/5'], name: site }, ...over });
  const wanted = { links: new Map([['c', new Map(['new', 'same', 'other', 'person'].map((site) => [site, { centres: ['osm:node/5'], name: site }]))]]), read: new Set(['osm:node/5']) };
  const stored = [row('same'), row('other', { evidence: { centres: ['osm:node/5'], name: 'was' } }), row('gone'), row('person', { origin: 'person', removed_at: 'then', evidence: {} }), row('unread', { evidence: { centres: ['osm:node/6'] } })];
  const plan = planLinks(wanted, stored);
  assert.deepEqual([plan.upserts.map(({ site_id: id }) => id), plan.deletes, plan.centers], [['new', 'other'], [{ center_id: 'c', site_id: 'gone' }], ['c']]);
});

test('a centre the owner left out gives its sites to none it is merged into', () => {
  const both = sources({ elements: [centre(), centre(6), reef()], centres: [goes(5, { sites: [] }), goes(6)], places: [place('osm:node/1', { centres: [6] })] });
  const state = after(both);
  merge(state, idOf(state, 'osm:node/6'), idOf(state, 'osm:node/5'));
  const out = { ...both, answers: { ...noAnswers(), leaveOut: new Map([['osm:node/6', { key: 'osm:node/6', answer: 'yes', at: '2027-01-02' }]]) } };
  assert.equal(linksIn(after(out, state)).length, 0);
});

test('a no to the website takes its links while the result is out', () => {
  const facts = [centreFact('website', 'https://kelp.example/')];
  const contact = sources({ centres: [goes(5, { website_proof: 'contact', facts })] });
  const state = after(contact);
  const no = (url) => ({ ...contact, centres: [], answers: { ...noAnswers(), website: new Map([['osm:node/5', { key: 'osm:node/5', answer: 'no', url, at: '2027-01-02' }]]) } });
  assert.equal(linksIn(after(no('https://kelp.example/'), state)).length, 0);
  assert.equal(linksIn(after(no('https://other.example/'), state)).length, 1);
});

test('printed coordinates never lead to a site a person said it is not, and are listed when no site is there', () => {
  const printed = (metres) => {
    const { lat, lon } = north(MALTA, 3000 + metres);
    return goes(5, { sites: [centreSite(REEF, { coordinates: { lat, lon, quote: 'as printed' } })] });
  };
  const refused = { ...place(null), not: [{ key: 'osm:node/1', name: REEF, lat: 0, lon: 0 }] };
  assert.deepEqual(run(sources({ centres: [printed(20)], places: [refused] })).links, NONE);
  const plan = run(sources({ centres: [printed(9000)], places: [] }));
  assert.deepEqual(plan.listed.linksPrinted, [{ sourceId: 'node/5', why: `no site of ours near "${REEF}"` }]);
});

test('a link that does not say whose result it is from is kept, and stops no run', () => {
  const state = after(sources());
  const [center_id, site_id] = pair(state);
  const bare = (evidence) => ({ ...state, links: [{ center_id, site_id, origin: 'research', removed_at: null, evidence }] });
  for (const evidence of [{}, { name: REEF }]) {
    assert.deepEqual(run(sources({ centres: [goes(5, { sites: [] })] }), bare(evidence)).links, NONE);
    assert.equal(run(sources(), bare(evidence)).links.upserts.length, 1, 'research that gives it says so');
  }
});

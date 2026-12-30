// Every centre, site and position here is made up, on an invented coast.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { leadsFor, readPlaces } from './leads.mjs';
import { answer, collect, gatherSites, match, matchReport, readPlacedFile } from './places.mjs';

const NOW = '2026-12-30T10:00:00.000Z';
// So many kilometres north of 10° N, 20° E.
const north = (km) => 10 + km / 111.195;
const site = (name, extra = {}) => ({
  name, quote: `We dive ${name}`, url: 'https://blue.example/sites', goes_there: true, abroad: false, max_depth_m: null, depth_quote: null,
  types: [], where: null, coordinates: null, evidence_check: 'found', published: true, unpublished_because: null, ...extra,
});
const centre = (n, km, sites, extra = {}) => ({
  key: `osm:node/${n}`,
  osm: { id: `node/${n}`, name: `Centre ${n}`, lat: north(km), lon: 20, tags: {} },
  found: true,
  sites: sites.map((s) => (typeof s === 'string' ? site(s) : s)),
  ...extra,
});
let ids = 0;
const newId = () => `019b0000-0000-7000-8000-${String((ids += 1)).padStart(12, '0')}`;
const collected = (results, places = []) => collect(results, places, { newId });
const namesOf = (places) => places.map((place) => place.names.map(({ name }) => name));
const placed = (key, name, km, extra = {}) => ({ key, names: [name], lat: north(km), lon: 20, max_depth_m: null, types: [], isNone: false, isOffered: true, ...extra });
// Sites of the set at hand, and those only the queue or the results have.
const matched = (places, sites, known = []) => {
  const { places: after, linked, confirm } = match(places, [...sites, ...known.map((one) => ({ ...one, isOffered: false }))], { at: NOW, against: 'queue' });
  return { places: after, linked, confirm };
};
const refusal = ({ key, names, lat, lon }) => ({ key, name: names[0], lat, lon });
const S = (n) => `osm:node/${n}`;

// ---- collect --------------------------------------------------------------------------------

test('every published site with no position becomes a place that says who names it and where it must lie', () => {
  const { places, added, joined } = collected([
    centre(1, 0, [
      site('Three Caves', { max_depth_m: 16, depth_quote: 'Three Caves (16 m)', types: ['cave'], where: 'north of the island' }),
      site('Far Atoll', { abroad: true }),
      site('Printed', { coordinates: { lat: 1, lon: 2, quote: '1.00, 2.00' } }),
      site('Not There', { published: false, unpublished_because: 'not_found' }),
    ]),
  ]);
  assert.deepEqual([added, joined], [1, 0]);
  assert.deepEqual(places, [{
    id: places[0].id,
    names: [{ name: 'Three Caves', by: ['osm:node/1'] }],
    named_by: [{
      centre: 'osm:node/1', centre_name: 'Centre 1', lat: 10, lon: 20, name: 'Three Caves', url: 'https://blue.example/sites', quote: 'We dive Three Caves',
      goes_there: true, max_depth_m: 16, depth_quote: 'Three Caves (16 m)', types: ['cave'], where: 'north of the island',
    }],
    area: [{ circle: [10, 20, 50], centre: 'osm:node/1' }],
    status: 'open',
    link: null,
    not: [],
  }]);
});

test('centres within reach of each other share a place by its name, farther ones do not', () => {
  const { places, joined } = collected([
    centre(1, 0, ['The Odyssey', 'Red Reef I', 'North Mole']),
    centre(2, 30, ['Odyssey', 'Red Reef II', 'South Mole', 'Red Reef 1']),
    centre(3, 60, ['Odyssey']), // near the second, not near the first
  ]);
  assert.equal(joined, 2);
  assert.deepEqual(namesOf(places), [['The Odyssey', 'Odyssey'], ['Red Reef I', 'Red Reef 1'], ['North Mole'], ['Red Reef II'], ['South Mole'], ['Odyssey']]);
  assert.equal(places[0].area.length, 2);
  assert.deepEqual(places[0].names[1], { name: 'Odyssey', by: ['osm:node/2'] });
});

test('collecting again changes nothing, and a centre read anew updates what it said', () => {
  const results = [centre(1, 0, ['Texas', 'Black Hole']), centre(2, 10, ['Texas'])];
  const first = collected(results).places;
  const again = collected(results, first);
  assert.deepEqual([again.added, again.joined, again.changed], [0, 0, []]);
  assert.deepEqual(again.places, first);
  const anew = collected([centre(1, 0, [site('Texas', { max_depth_m: 30, depth_quote: 'Texas, 30 m' })]), results[1]], first);
  assert.deepEqual([anew.changed.length, anew.updated], [1, 1]);
  assert.equal(anew.places[0].named_by[0].max_depth_m, 30);
  assert.equal(anew.places[0].id, first[0].id);
  // What it no longer says stays: another source may still place it.
  assert.deepEqual(namesOf(anew.places), [['Texas'], ['Black Hole']]);
  assert.deepEqual(first[0].named_by[0].max_depth_m, null, 'the places given are not written over');
});

test('a centre whose pin was put right brings its circle along, and an area of another source stays', () => {
  const own = { box: [9, 19, 12, 21] };
  const [place] = collected([centre(1, 0, ['Texas', 'Old Pier'])]).places;
  // The second time its website names one site of the two: the pin is right for both.
  const { places, changed } = collected([centre(1, 150, ['Texas'])], [{ ...place, area: [own, ...place.area] }, ...collected([centre(1, 0, ['Old Pier'])]).places]);
  assert.equal(changed.length, 2);
  assert.deepEqual(places.map(({ area }) => area), [[own, { circle: [north(150), 20, 50], centre: 'osm:node/1' }], [{ circle: [north(150), 20, 50], centre: 'osm:node/1' }]]);
  assert.equal(matched(places, [placed(S(1), 'Texas', 155)]).linked.length, 1);
  assert.deepEqual(collected([centre(1, 150, ['Texas'])], places).changed, []);
});

test('no centre joins a place that somebody or the match has judged: it starts one of its own for the match', () => {
  const [open] = collected([centre(1, 0, ['Texas'])]).places;
  const site = placed(S(1), 'Texas', 5);
  const linked = answer(open, site, 'yes', { at: NOW, against: 'queue' });
  const refused = answer(open, site, 'no', { at: NOW, against: 'queue' });
  for (const judged of [linked, refused]) {
    const both = [centre(1, 0, ['Texas']), centre(2, 5, ['Texas'])];
    const { places, added, joined } = collected(both, [judged]);
    assert.deepEqual([added, joined], [1, 0]);
    assert.deepEqual(places[0], judged, 'the judged one stands as it was');
    assert.deepEqual(places[1].named_by.map((one) => one.centre), ['osm:node/2']);
    assert.deepEqual(collected(both, places).changed, []);
  }
  // The new one is not linked by itself to a site that is taken.
  const { places } = collected([centre(1, 0, ['Texas']), centre(2, 5, ['Texas'])], [linked]);
  assert.deepEqual(matched(places, [site]).confirm.map(({ why }) => why), [['another place fits it too']]);
});

test('a name many places share joins nobody, so each centre has a record of its own', () => {
  const { places, joined } = collected([centre(1, 0, ['Japanese Garden', 'Aquarium II']), centre(2, 3, ['The Japanese Garden', 'Aquarium 2'])]);
  assert.equal(joined, 0);
  assert.deepEqual(namesOf(places), [['Japanese Garden'], ['Aquarium II'], ['The Japanese Garden'], ['Aquarium 2']]);
});

// ---- match ----------------------------------------------------------------------------------

test('one site of the same name within reach of every centre is linked, whatever else its record holds', () => {
  const { places } = collected([centre(1, 0, ['El Águila']), centre(2, 40, ['El Aguila'])]);
  const { linked, confirm, places: after } = matched(places, [placed(S(1), 'el aguila', 20), placed(S(2), 'El Aguila', 95), placed(S(3), 'Other', 20)]);
  assert.equal(linked.length, 1);
  assert.deepEqual(confirm, []);
  assert.equal(after[0].status, 'linked');
  assert.deepEqual(after[0].link, { key: S(1), name: 'el aguila', lat: north(20), lon: 20, how: 'auto', at: NOW, against: 'queue' });
  assert.equal(places[0].status, 'open', 'the places given are not written over');
});

test('another name of the site links too', () => {
  const { places } = collected([centre(1, 0, ['Texas'])]);
  assert.equal(matched(places, [placed(S(1), 'Teksas', 5, { names: ['Punta Nera', 'Texas'] })]).linked.length, 1);
});

const whyNot = (results, sites) => {
  const { linked, confirm } = matched(collected(results).places, sites);
  assert.equal(linked.length, 0);
  return confirm.map(({ candidates, why }) => [candidates.map((c) => c.site.key), why]);
};

test('two sites that fit, a shared name, a spelling a letter off and a second place are left to a person', () => {
  assert.deepEqual(whyNot([centre(1, 0, ['Texas'])], [placed(S(1), 'Texas', 5), placed(S(2), 'Texas', 9)]), [[[S(1), S(2)], ['2 sites fit']]]);
  assert.deepEqual(whyNot([centre(1, 0, ['Lighthouse'])], [placed(S(1), 'Lighthouse', 5)]), [[[S(1)], ['many places share the name']]]);
  assert.deepEqual(whyNot([centre(1, 0, ['Confetti Bay'])], [placed(S(1), 'Confettis Bay', 5)]), [[[S(1)], ['the names are only alike']]]);
  assert.deepEqual(
    whyNot([centre(1, 0, ['Texas']), centre(2, 60, ['Texas'])], [placed(S(1), 'Texas', 30)]),
    [[[S(1)], ['another place fits it too']], [[S(1)], ['another place fits it too']]],
  );
});

test('a site whose name is only like it neither links nor stands in the way of the one that has it', () => {
  const { places } = collected([centre(1, 0, ['Texas', 'Texas Hill'])]);
  const { linked, confirm } = matched(places, [placed(S(1), 'Texas North', 2), placed(S(2), 'Texas', 5)]);
  assert.deepEqual(linked.map(({ place, site: to }) => [place.names[0].name, to.key]), [['Texas', S(2)]]);
  // Nor does a place of a like name, but then its own list says that the site is taken.
  assert.deepEqual(confirm.map(({ candidates, why }) => [candidates.map((c) => c.site.key), why]), [[[S(2)], ['the names are only alike', 'another place fits it too']]]);
});

test('a number or a side tells sites apart, so a site of another is no candidate', () => {
  for (const [ours, theirs] of [['2 Mile Reef', '9 Mile Reef'], ['Aquarium I', 'Aquarium II'], ['North Point', 'South Point']]) {
    const { linked, confirm } = matched(collected([centre(1, 0, [ours])]).places, [placed(S(1), theirs, 5)]);
    assert.deepEqual([linked, confirm], [[], []], `${ours} is not ${theirs}`);
  }
});

test('another site of the name near one of the centres leaves the place to a person', () => {
  // The first site is within reach of both centres, the second of one alone: the centres may mean two places.
  const { places } = collected([centre(1, 0, ['Texas']), centre(2, 42, ['Texas'])]);
  const sites = [placed(S(1), 'Texas', 5), placed(S(2), 'Texas', 80)];
  const result = matched(places, sites);
  assert.deepEqual(result.linked, []);
  assert.deepEqual(result.confirm.map(({ candidates, rivals, why }) => [candidates.map((c) => c.site.key), rivals.map((r) => r.key), why]), [[[S(1)], [S(2)], ['another site of the name lies near one of its centres']]]);
  assert.ok(matchReport(result).includes('  not within reach of all: Texas · osm:node/2 · 80 km from Centre 1, 38 km from Centre 2'));
  // One that is only like it, farther off than any centre reaches, or answered already, is no other site of the name.
  for (const other of [placed(S(2), 'Texas Hill', 80), placed(S(2), 'Texas', 95)]) assert.equal(matched(places, [sites[0], other]).linked.length, 1);
  const answered = answer(places[0], sites[1], 'no', { at: NOW, against: 'queue' });
  assert.equal(matched([answered], sites).linked.length, 1);
});

test('a site outside the reach of one of the centres does not fit', () => {
  const { places } = collected([centre(1, 0, ['Texas']), centre(2, 45, ['Texas'])]);
  const { linked, confirm } = matched(places, [placed(S(1), 'Texas', 60)]);
  assert.deepEqual([linked, confirm], [[], []]);
});

test('matching twice changes nothing more', () => {
  const { places } = collected([centre(1, 0, ['Texas', 'Lighthouse'])]);
  const sites = [placed(S(1), 'Texas', 5), placed(S(2), 'Lighthouse', 5)];
  const once = matched(places, sites);
  const twice = match(once.places, sites, { at: '2027-01-01T00:00:00.000Z', against: 'results' });
  assert.deepEqual(twice.places, once.places);
  assert.deepEqual(twice.linked, []);
  assert.equal(twice.confirm.length, 1, 'what nobody has answered is asked again');
});

// ---- answers --------------------------------------------------------------------------------

test('a yes links, a no is remembered, and neither is asked again', () => {
  const { places: [place] } = collected([centre(1, 0, ['Lighthouse'])]);
  const [near, far] = [placed(S(1), 'Lighthouse', 5), placed(S(2), 'Lighthouse', 9)];
  const no = answer(place, near, 'no', { at: NOW, against: 'queue' });
  assert.deepEqual([no.status, no.not], ['open', [refusal(near)]]);
  assert.deepEqual(matched([no], [near]).confirm, []);
  assert.deepEqual(matched([no], [near, far]).confirm[0].candidates.map((c) => c.site.key), [S(2)]);
  const yes = answer(no, far, 'yes', { at: NOW, against: 'queue' });
  assert.deepEqual(yes.link, { key: S(2), name: 'Lighthouse', lat: north(9), lon: 20, how: 'confirmed', at: NOW, against: 'queue' });
  assert.deepEqual(matched([yes], [near, far]), { places: [yes], linked: [], confirm: [] });
  // A second place is not linked by itself to a site somebody has confirmed for another.
  const other = collected([centre(5, 40, ['Lighthouse Hill'])]).places;
  assert.deepEqual(matched([yes, ...other], [placed(S(2), 'Lighthouse Hill', 9)]).confirm[0].why, ['another place fits it too']);
});

test('a no takes a wrong link off for good; a yes does not write over a link', () => {
  const { places } = collected([centre(1, 0, ['Texas'])]);
  const sites = [placed(S(1), 'Texas', 5)];
  const [linked] = matched(places, sites).places;
  assert.throws(() => answer(linked, placed(S(2), 'Texas', 6), 'yes', { at: NOW, against: 'queue' }), /linked to osm:node\/1 .* answer that one no first/);
  const off = answer(linked, sites[0], 'no', { at: NOW, against: 'queue' });
  assert.deepEqual([off.status, off.link, off.not], ['open', null, [refusal(sites[0])]]);
  assert.deepEqual(matched([off], sites), { places: [off], linked: [], confirm: [] });
  assert.deepEqual(answer(off, sites[0], 'yes', { at: NOW, against: 'queue' }).not, [], 'and a yes takes the no back');
});

test('a no is about the site and not its key: a copy of it under another key is asked about, not linked', () => {
  const { places: [place] } = collected([centre(1, 0, ['Texas'])]);
  const refused = answer(place, placed(S(1), 'Texas', 5), 'no', { at: NOW, against: 'queue' });
  const [copy, beside, elsewhere] = [placed('catalogue:texas', 'Texas', 5.01), placed('catalogue:texas', 'Texas', 5.9), placed('catalogue:texas', 'Texas', 6.2)];
  for (const one of [copy, beside]) {
    const { linked, confirm } = matched([refused], [one]);
    assert.deepEqual([linked, confirm.map(({ why }) => why)], [[], [['a site there was refused before']]]);
  }
  assert.equal(matched([refused], [elsewhere]).linked.length, 1, 'more than a kilometre off it is another site');
  // The copy refused as well, both are kept and neither is asked about again.
  const both = answer(refused, copy, 'no', { at: NOW, against: 'x' });
  assert.deepEqual(both.not.map(({ key }) => key), [S(1), 'catalogue:texas']);
  assert.deepEqual(matched([both], [copy]).confirm, []);
});

test('a site of the name in the queue or the results stands in the way, whatever the match is against', () => {
  const { places } = collected([centre(1, 0, ['Texas'])]);
  const file = [placed('catalogue:texas', 'Texas', 30)];
  assert.equal(matched(places, file, [placed(S(1), 'Other', 5)]).linked.length, 1);
  const { linked, confirm } = matched(places, file, [placed(S(1), 'Texas', 5), placed(S(2), 'Texas', 9)]);
  assert.deepEqual(linked, []);
  assert.deepEqual(confirm.map(({ candidates, why }) => [candidates.map((c) => c.site.key), why]), [[[S(1), S(2), 'catalogue:texas'], ['3 sites fit']]]);
  // A place that nothing in the set fits is not listed for what is known already.
  assert.deepEqual(matched(places, [placed('catalogue:other', 'Other', 5)], [placed(S(1), 'Texas', 5)]).confirm, []);
  // Near one centre and not near them all counts as well.
  const two = collected([centre(1, 0, ['Texas']), centre(2, 42, ['Texas'])]).places;
  assert.deepEqual(matched(two, [placed('catalogue:texas', 'Texas', 5)], [placed(S(1), 'Texas', 80)]).confirm[0].why, ['another site of the name lies near one of its centres']);
});

test('the list to confirm gives the distances, both sides and the command', () => {
  const { places } = collected([centre(1, 0, [site('Texas', { max_depth_m: 18, depth_quote: '18 m', types: ['reef'] })]), centre(2, 12, [site('Texas\u001b')])]);
  const result = matched(places, [placed(S(7), 'Texxas', 4, { max_depth_m: 20, types: ['wall', 'reef\u001b[31m'] })]);
  const text = matchReport(result, { against: "/tmp/it's.json", repo: '/tmp/my research' });
  assert.match(text, /^1 place: 0 linked, 1 open\. 0 linked now, 1 to confirm\.$/m);
  assert.ok(text.includes(`Texas / Texas · ${places[0].id} · named by 2 centres · 18 m, reef`), text);
  assert.ok(text.includes('  Texxas · osm:node/7 · 4.0 km from Centre 1, 8.0 km from Centre 2 · 20 m, wall, reef [31m'));
  assert.ok(text.includes('  why: the names are only alike'));
  assert.ok(text.includes(`  node scripts/research/places.mjs answer '${places[0].id}' 'osm:node/7' yes --against '/tmp/it'\\''s.json' --repo '/tmp/my research'`));
  assert.doesNotMatch(text, /\u001b/);
});

// ---- the placed sites -----------------------------------------------------------------------

const result = (n, km, { name = `Site ${n}`, verdict = 'verified', notice = null, compact = {}, facts = [] } = {}) => ({
  key: S(n), osm: { name, lat: north(km), lon: 20, tags: { name } }, verdict, notice, facts, compact: { name: null, alt_names: [], max_depth_m: null, site_types: [], ...compact },
});

test('a site is one by its key, with every name the queue, the results and a list have for it', () => {
  const tags = { name: 'شعب', 'name:en': 'Texas', alt_name: 'Teksas;Punta Nera', 'scuba_diving:maxdepth': '30', 'scuba_diving:type:wall': 'yes' };
  const queue = [{ key: S(1), name: 'Texas', lat: north(5), lon: 20, tags }, queued(4, 'Waiting', 8)];
  const named = (value, published = true) => ({ field: 'alt_name', value, published });
  const results = [result(1, 5.2, { name: 'Texas', compact: { name: 'Texas Wall', alt_names: ['The Drop'], max_depth_m: 12, site_types: ['reef'] }, facts: [named('Big T'), named('Not Proven', false), { field: 'max_depth_m', value: 12, published: true }] }), result(9, 9)];
  const rows = [{ key: S(1), name: 'Row Name', alt_names: ['Texas'], lat: north(6), lon: 20 }, { key: 'catalogue:x', name: 'X', lat: 1, lon: 2 }];
  const sites = gatherSites({ queue, results, rows: readPlacedFile(JSON.stringify(rows)) }, 'rows');
  assert.deepEqual(sites.map(({ key, isOffered }) => [key, isOffered]), [[S(1), true], [S(4), false], [S(9), false], ['catalogue:x', true]]);
  const [first] = sites;
  // The position is the queue's, as it is OpenStreetMap's newest; the figures are the research's.
  assert.deepEqual(first, { key: S(1), names: ['Texas Wall', 'Texas', 'شعب', 'Teksas', 'Punta Nera', 'The Drop', 'Big T', 'Row Name'], lat: north(5), lon: 20, max_depth_m: 12, types: ['reef'], isNone: false, isOffered: true });
  assert.deepEqual(gatherSites({ queue, results }, 'queue').filter(({ isOffered }) => isOffered).map(({ key }) => key), [S(1), S(4)]);
  assert.deepEqual(gatherSites({ queue, results }, 'results').filter(({ isOffered }) => isOffered).map(({ key }) => key), [S(1), S(9)]);
  assert.equal(gatherSites({ queue, results }, null).every(({ isOffered }) => isOffered), true);
});

test('a site that has the name only in its result stands in the way of the one that has it in the queue', () => {
  const { places } = collected([centre(1, 0, ['Zebra Reef'])]);
  const queue = [queued(1, 'Zebra Reef', 11), queued(2, 'Site 12', 6)];
  const results = [result(2, 6, { name: 'Site 12', compact: { alt_names: ['Zebra Reef'] } })];
  for (const offered of ['queue', 'results']) {
    const { linked, confirm } = match(places, gatherSites({ queue, results }, offered), { at: NOW, against: offered });
    assert.deepEqual([linked.length, confirm[0].why], [0, ['2 sites fit']], offered);
  }
});

test('a site whose research says that it is none is no candidate from any list, and one of its name beside it is asked about', () => {
  const { places } = collected([centre(1, 0, ['Texas'])]);
  const of = (extra, rows) => match(places, gatherSites({ queue: [queued(1, 'Texas', 5)], results: [result(1, 5, { name: 'Texas', ...extra })], rows }, rows ? 'rows' : 'queue'), { at: NOW, against: 'x' });
  assert.deepEqual([of({ verdict: 'no' }).linked, of({ verdict: 'no' }).confirm], [[], []]);
  assert.equal(of({ verdict: 'no', notice: 'prohibited' }).linked.length, 1, 'where diving is banned is still the site');
  const row = (key, km) => [{ key, names: ['Texas'], lat: north(km), lon: 20, max_depth_m: null, types: [] }];
  assert.deepEqual(of({ verdict: 'no' }, row(S(1), 5)).confirm, [], 'a list with its key does not bring it back');
  assert.deepEqual(of({ verdict: 'no' }, row('catalogue:texas', 5.3)).confirm.map(({ why }) => why), [['research found no dive site there']]);
  assert.equal(of({ verdict: 'no' }, row('catalogue:texas', 7)).linked.length, 1);
});

test('a link is looked at again once the research says that its site is none, or the site is gone', () => {
  const { places } = collected([centre(1, 0, ['Texas'])]);
  const queue = [queued(1, 'Texas', 5)];
  const go = (given, sources, against = 'queue') => match(given, gatherSites(sources, against === 'queue' ? 'queue' : 'rows'), { at: NOW, against });
  const auto = go(places, { queue }).places;
  assert.equal(auto[0].link.how, 'auto');
  const none = { queue, results: [result(1, 5, { name: 'Texas', verdict: 'no' })] };
  const reopened = go(auto, none);
  assert.deepEqual([reopened.places[0].status, reopened.places[0].link, reopened.reopened.map(({ why }) => why)], ['open', null, ['its research says that it is no dive site']]);
  assert.deepEqual(go(reopened.places, none).reopened, [], 'once');
  assert.deepEqual(go(auto, { queue: [], results: [] }).reopened.map(({ why }) => why), ['it is in no source any more']);
  // OpenStreetMap drew it anew: open again, and linked again in the same run.
  const anew = go(auto, { queue: [queued(7, 'Texas', 5)] });
  assert.deepEqual([anew.reopened.length, anew.places[0].link.key], [1, S(7)]);
  // A person's word is told, not undone.
  const confirmed = [answer(places[0], placed(S(1), 'Texas', 5), 'yes', { at: NOW, against: 'queue' })];
  const told = go(confirmed, none);
  assert.deepEqual([told.places, told.reopened, told.doubtful.map(({ why }) => why)], [confirmed, [], ['its research says that it is no dive site']]);
  const text = matchReport(told, {});
  assert.ok(text.includes(`Texas is linked to Texas (osm:node/1) by your word, and its research says that it is no dive site:`), text);
  assert.ok(text.includes(`  node scripts/research/places.mjs answer '${places[0].id}' 'osm:node/1' no`));
  assert.ok(matchReport(reopened, {}).includes('Texas was linked to Texas (osm:node/1), and its research says that it is no dive site: it is open again.'));
  // A list that is not at hand, or a place a diver added, says nothing by not being there.
  const linkedBy = (key, against) => [{ ...auto[0], link: { ...auto[0].link, key, against } }];
  assert.deepEqual(go(linkedBy('catalogue:x', 'list.json'), { queue }).reopened, []);
  assert.deepEqual(go(linkedBy('catalogue:x', 'list.json'), { queue, rows: [] }, 'list.json').reopened.length, 1);
  assert.deepEqual(go(linkedBy('site:019ad000-0000-7000-8000-000000000001', 'queue'), { queue: [] }).reopened, []);
});

test('collecting and matching grow with the sites and not with their square', () => {
  const centres = Array.from({ length: 1500 }, (_, i) => ({ ...centre(i, 0, [1, 2, 3, 4].map((n) => `Name ${i} x${n}`)), osm: { name: `Centre ${i}`, lat: -40 + (i % 80), lon: -170 + ((i * 7) % 340), tags: {} } }));
  const start = process.hrtime.bigint();
  const { places } = collected(centres);
  assert.equal(places.length, 6000);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
});

test('a file of placed sites is JSON or JSON lines, and a row that is none is refused', () => {
  const rows = [{ key: 'other:blue_1', name: 'Texas', alt_names: ['Teksas'], lat: 1, lon: 2 }, { key: S(2), name: 'Two', lat: 3, lon: 4, max_depth_m: 10, types: ['reef'] }];
  const expected = [{ key: 'other:blue_1', names: ['Texas', 'Teksas'], lat: 1, lon: 2, max_depth_m: null, types: [] }, { key: S(2), names: ['Two'], lat: 3, lon: 4, max_depth_m: 10, types: ['reef'] }];
  assert.deepEqual(readPlacedFile(JSON.stringify(rows)), expected);
  assert.deepEqual(readPlacedFile(rows.map((row) => JSON.stringify(row)).join('\n') + '\n'), expected);
  assert.deepEqual(readPlacedFile(JSON.stringify(rows[0])), expected.slice(0, 1), 'one line is JSON too');
  for (const [bad, pattern] of [
    [{ ...rows[0], key: "x:1'; rm" }, /row 1: key/],
    [{ ...rows[0], key: 'no-colon' }, /row 1: key/],
    [{ ...rows[0], name: '' }, /row 1: name/],
    [{ ...rows[0], lat: '1' }, /row 1: lat/],
    [{ ...rows[0], lon: 181 }, /row 1: lon/],
    [{ ...rows[0], alt_names: 'x' }, /row 1: alt_names/],
  ]) assert.throws(() => readPlacedFile(JSON.stringify([bad])), pattern);
  assert.throws(() => readPlacedFile('{"sites": [}'), /line 1 is not JSON/);
});

// ---- leads ----------------------------------------------------------------------------------

test('a linked place gives its site the names, the pages and where the centres say it lies', () => {
  const { places } = collected([
    centre(1, 0, [site('Texas', { where: 'off the west end' })]),
    centre(2, 10, [site('Texas', { url: "https://blue.example/it's" }), site('Other')]),
  ]);
  const [linked] = matched(places, [placed(S(1), 'Texas', 5)]).places;
  assert.deepEqual(leadsFor([linked, places[1]], S(1)), { names: ['Texas'], pages: ['https://blue.example/sites'], where: ['off the west end'] });
  assert.equal(leadsFor([linked], S(2)), null);
  assert.equal(leadsFor(places, S(1)), null, 'an open place leads nowhere');
});

// ---- the script -----------------------------------------------------------------------------

function repoWith(results, queue) {
  const repo = mkdtempSync(path.join(tmpdir(), 'places-'));
  mkdirSync(path.join(repo, 'centres'));
  for (const r of results) writeFileSync(path.join(repo, 'centres', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  writeFileSync(path.join(repo, 'queue.jsonl'), queue.map((e) => JSON.stringify(e) + '\n').join(''));
  const cli = (...args) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'places.mjs'), ...args, '--repo', repo], { encoding: 'utf8' });
  const files = () => Object.fromEntries(readdirSync(path.join(repo, 'places')).map((f) => [f, readFileSync(path.join(repo, 'places', f), 'utf8')]));
  return { repo, cli, files };
}
const queued = (n, name, km) => ({ key: S(n), name, lat: north(km), lon: 20, tier: 3, kind: 'site', from_dive_links: false, tags: { name } });

test('collect, match and answer work over the files, and a second run writes nothing', () => {
  const { repo, cli, files } = repoWith([centre(1, 0, ['Texas', 'Lighthouse', 'Nowhere'])], [queued(1, 'Texas', 5), queued(2, 'Lighthouse', 6)]);
  const first = cli('collect');
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^3 places: 3 new, 0 joined by another centre, 0 updated\. 3 open, 0 linked\.$/m);
  const before = files();
  for (const [name, text] of Object.entries(before)) assert.match(name, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/, text);
  assert.ok(cli('match', '--against', 'results').stdout.startsWith('3 places'));
  assert.match(cli('collect').stdout, /3 places: 0 new, 0 joined by another centre, 0 updated/);
  assert.deepEqual(files(), before);

  const matchedNow = cli('match').stdout;
  assert.match(matchedNow, /3 places: 1 linked, 2 open\. 1 linked now, 1 to confirm\./);
  assert.ok(matchedNow.includes(`yes --repo '${repo}'`), 'the command works as it is printed');
  const after = files();
  const again = cli('match');
  assert.match(again.stdout, /0 linked now, 1 to confirm/);
  assert.deepEqual(files(), after);

  const lighthouse = readPlaces(repo).find((p) => p.names[0].name === 'Lighthouse');
  const yes = cli('answer', lighthouse.id, S(2), 'yes');
  assert.equal(yes.status, 0, yes.stderr);
  assert.match(yes.stdout, /Lighthouse is linked to Lighthouse \(osm:node\/2\)/);
  assert.match(cli('match').stdout, /2 linked, 1 open\. 0 linked now, 0 to confirm/);
});

test('match reads a file, and answer looks the site up there', () => {
  const { repo, cli } = repoWith([centre(1, 0, ['Lighthouse', 'Texas'])], []);
  cli('collect');
  const file = path.join(repo, 'catalogue.json');
  writeFileSync(file, JSON.stringify([{ key: 'open:light', name: 'Lighthouse', lat: north(3), lon: 20 }, { key: 'open:texas', name: 'Texas', lat: north(3), lon: 20 }]));
  assert.match(cli('match', '--against', file).stdout, /1 linked now, 1 to confirm/);
  const places = readPlaces(repo);
  assert.equal(places.find((p) => p.status === 'linked').link.against, 'catalogue.json');
  const { id } = places.find((p) => p.status === 'open');
  const unknown = cli('answer', id, 'open:light', 'yes');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /open:light is in neither the queue nor the results/);
  assert.equal(cli('answer', id, 'open:light', 'no').status, 1, 'nor without its position is a no worth anything later');
  assert.equal(cli('answer', id, 'open:light', 'no', '--against', file).status, 0);
  assert.deepEqual(readPlaces(repo).find((p) => p.id === id).not, [{ key: 'open:light', name: 'Lighthouse', lat: north(3), lon: 20 }]);
  assert.equal(cli('answer', id, 'open:light', 'yes', '--against', file).status, 0);
  // A link holds what a no has to keep, so it is taken off also when its list is gone.
  assert.equal(cli('answer', id, 'open:light', 'no').status, 0);
});

test('a match against a file asks the queue and the results too, and names no list for a site it knows from there', () => {
  const { repo, cli } = repoWith([centre(1, 0, ['Texas'])], [queued(1, 'Texas', 5)]);
  cli('collect');
  const file = path.join(repo, 'catalogue.json');
  writeFileSync(file, JSON.stringify([{ key: 'open:texas', name: 'Texas', lat: north(9), lon: 20 }]));
  const { stdout } = cli('match', '--against', file);
  assert.match(stdout, /0 linked now, 1 to confirm[\s\S]*why: 2 sites fit/);
  const [known, open] = stdout.split('\n').filter((line) => line.includes('places.mjs answer'));
  assert.ok(known.includes("'osm:node/1' yes --repo"), known);
  assert.ok(open.includes(`'open:texas' yes --against '${file}' --repo`), open);
});

test('the default match leaves out a site whose research says that it is none', () => {
  const { repo, cli } = repoWith([centre(1, 0, ['Texas'])], [queued(1, 'Texas', 5)]);
  mkdirSync(path.join(repo, 'sites'));
  const result = { key: S(1), osm: { name: 'Texas', lat: north(5), lon: 20, tags: { name: 'Texas' } }, verdict: 'no', notice: null, compact: { name: null, alt_names: [], max_depth_m: null, site_types: [] } };
  const write = (extra) => writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), JSON.stringify({ ...result, ...extra }));
  cli('collect');
  write({});
  assert.match(cli('match').stdout, /0 linked now, 0 to confirm/);
  assert.match(cli('answer', readPlaces(repo)[0].id, S(1), 'yes').stderr, /its research says that it is no dive site/);
  write({ notice: 'prohibited' });
  assert.match(cli('match').stdout, /1 linked now/);
  // And the other way round: linked first, then researched.
  write({});
  assert.match(cli('match').stdout, /it is open again/);
  assert.equal(readPlaces(repo)[0].status, 'open');
});

test('a wrong command, id, key or file is refused, and a place that cannot be read stops the run', () => {
  const { repo, cli } = repoWith([centre(1, 0, ['Texas'])], []);
  for (const args of [[], ['list'], ['answer'], ['answer', '../x', S(1), 'yes'], ['answer', newId(), 'x y', 'yes'], ['answer', newId(), S(1), 'maybe'], ['match', '--against']]) {
    assert.equal(cli(...args).status, 2, args.join(' '));
  }
  assert.match(cli('answer', newId(), S(1), 'no').stderr, /no place/);
  assert.equal(cli('match', '--against', '/nowhere.json').status, 1);
  mkdirSync(path.join(repo, 'places'));
  writeFileSync(path.join(repo, 'places', `${newId()}.json`), '{"id"');
  const broken = cli('collect');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /cannot read .*places/);
  assert.equal(readdirSync(path.join(repo, 'places')).length, 1, 'nothing is collected twice beside it');
});

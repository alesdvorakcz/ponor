// Run with `node --test 'scripts/research/*.test.mjs'`. Every page, quote, note and
// position here is made up. Some of the names are OpenStreetMap's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { REASONS, noteDistanceKm, positionsIn, report, review } from './review.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'review.mjs');

let n = 0;
const source = (host, kind = 'dive_centre') => ({ n: 1, kind, url: `https://${host}/page`, final_url: `https://${host}/page`, title: host, publisher: host, read_at: '2026-12-01T10:00:00Z' });
const fact = (field, value, { host = 'one.example', kind, evidence = `${field} ${value}`, published = true, reason } = {}) => ({
  id: `f${(n += 1)}`,
  field,
  value,
  scope: 'site',
  source: source(host, kind),
  evidence,
  evidence_check: published ? 'found' : 'not_found',
  published,
  unpublished_because: published ? null : 'not_found',
  ...(reason === undefined ? {} : { reason }),
});
const yes = (...hosts) => hosts.map((host) => fact('is_dive_site', 'yes', { host }));

// One result as finish.mjs writes it: verified from two publishers, with the researcher's account of the
// place first among the notes. Such a result gives no reason to look at it.
function result({ id = `node/${(n += 1)}`, name = `Place ${n}`, lat = 10, lon = 20, tags = {}, verdict = 'verified', notice = null, noticeText = null, rename = null, altNames = [], facts = yes('one.example', 'two.example'), notes = [] } = {}) {
  return {
    key: `osm:${id}`,
    osm: { id, name, lat, lon, tags: { sport: 'scuba_diving', ...(name === null ? {} : { name }), ...tags } },
    research_version: 1,
    researched_at: '2026-12-01T10:00:00Z',
    verdict,
    notice,
    compact: { name: rename, alt_names: altNames },
    region: { id: null, proposal: null },
    details: { notice_text: noticeText === null ? null : { text: noticeText, sources: [1] } },
    facts,
    review_notes: [{ kind: 'identity', note: 'Two pages name the place beside the pin.' }, ...notes],
    effort: { searches: 3, pages_read: 2, pages_unreadable: 0 },
  };
}
// The places of a report's blocks, in order.
const keys = (text) => [...text.matchAll(/^\S.* · (osm:\S+) · (?:verified|unclear|no) · -?\d/gm)].map((m) => m[1]);
const reasonsOf = (results) => Object.fromEntries(review(results).entries.map((entry) => [entry.key, entry.reasons]));
const only = (r, others = []) => reasonsOf([r, ...others])[r.key] ?? [];
// So many metres north of a latitude.
const north = (lat, metres) => lat + metres / 111_195;

test('a verified place two publishers agree on is not listed', () => {
  const { entries, counts, total } = review([result()]);
  assert.deepEqual(entries, []);
  assert.equal(total, 1);
  assert.ok(counts.every(({ count }) => count === 0));
});

test('the verdicts and notices that need a person are listed', () => {
  assert.deepEqual(only(result({ verdict: 'unclear' })), ['unclear']);
  assert.deepEqual(only(result({ verdict: 'no', facts: [fact('is_dive_site', 'no', { host: 'a.example' }), fact('is_dive_site', 'no', { host: 'b.example' })] })), ['no']);
  assert.deepEqual(only(result({ notice: 'sensitive', noticeText: 'A war grave.' })), ['sensitive']);
  assert.deepEqual(only(result({ notice: 'prohibited', noticeText: 'Closed to divers.' })), ['prohibited']);
});

test('a notice comes with its text and its quotes, and a grave under a ban is listed as both', () => {
  const ban = fact('notice', 'prohibited', { host: 'a.example', evidence: 'No diving at the wreck.' });
  const grave = fact('notice', 'sensitive', { host: 'b.example', evidence: 'The crew rests on board.' });
  const other = fact('notice', 'sensitive', { host: 'c.example', evidence: 'Never published.', published: false });
  const both = result({ notice: 'prohibited', noticeText: 'Diving here is banned.', facts: [...yes('a.example', 'b.example'), ban, grave, other] });
  assert.deepEqual(only(both), ['prohibited', 'sensitive']);
  const text = report(review([both]), ['sensitive']);
  assert.match(text, /^ {2}prohibited: Diving here is banned\.\n {4}"No diving at the wreck\." \(a\.example\)$/m);
  assert.match(text, /^ {2}sensitive: published too, but the place shows its prohibited notice\n {4}"The crew rests on board\." \(b\.example\)$/m);
  assert.ok(!text.includes('Never published.'));
  assert.match(report(review([result({ notice: 'sensitive' })])), /^ {2}sensitive: no sentence$/m);
});

test('review notes are listed by kind, a region note is not', () => {
  for (const kind of ['position', 'name', 'conflict']) assert.deepEqual(only(result({ notes: [{ kind, note: 'Something.' }] })), [kind]);
  const region = { notes: [{ kind: 'region', note: 'Proposed region: Somewhere (CZ)' }] };
  assert.deepEqual(only(result(region)), []);
  assert.ok(!report(review([result({ ...region, verdict: 'unclear' })])).includes('Proposed region'));
});

test("the first identity note is the researcher's account; one after it is a doubt", () => {
  assert.deepEqual(only(result()), []);
  const doubted = result({ notes: [{ kind: 'identity', note: 'The pages may describe another reef.' }] });
  assert.deepEqual(only(doubted), ['identity']);
  const text = report(review([doubted]));
  assert.match(text, /account: Two pages name the place beside the pin\./);
  assert.match(text, /identity note: The pages may describe another reef\./);
});

test('sources that say both yes and no are listed, with a sentence for each', () => {
  const r = result({ verdict: 'unclear', facts: [...yes('a.example', 'b.example'), fact('is_dive_site', 'no', { host: 'c.example', evidence: 'It is a shop.' })] });
  assert.deepEqual(only(r), ['disputed', 'unclear']);
  const text = report(review([r]));
  assert.match(text, /not a dive site: "It is a shop\." \(c\.example\)/);
  for (const host of ['a', 'b']) assert.match(text, new RegExp(`^  a dive site: "is_dive_site yes" \\(${host}\\.example\\)$`, 'm'));
  // Where nobody says no, the yes needs no quote.
  assert.ok(!report(review([result({ verdict: 'unclear' })])).includes('a dive site: '));
  // A "no" that was not published counts for nothing.
  assert.deepEqual(only(result({ facts: [...yes('a.example', 'b.example'), fact('is_dive_site', 'no', { published: false })] })), []);
});

test('publishers are counted once each, two pages of one website and OpenStreetMap aside', () => {
  const same = result({ facts: [...yes('www.a.example', 'blog.a.example'), fact('is_dive_site', 'yes', { host: 'openstreetmap.org', kind: 'osm' }), fact('max_depth_m', 18, { host: 'c.example' })] });
  assert.deepEqual(only(same), ['one-publisher']);
  assert.match(report(review([same])), /publishers: 2 behind 3 published facts, 1 for is_dive_site/);
  assert.deepEqual(only(result({ facts: yes('a.example', 'b.example') })), []);
});

test('a result with no published fact is listed as empty, not as resting on one publisher', () => {
  assert.deepEqual(only(result({ verdict: 'unclear', facts: [fact('is_dive_site', 'yes', { published: false })] })), ['unclear', 'empty']);
});

test('OSM notes and fixmes are listed, however they are written', () => {
  for (const tag of ['fixme', 'FIXME', 'note', 'note2', 'note:en', 'fixme:position']) assert.deepEqual(only(result({ tags: { [tag]: 'position estimated' } })), ['osm-note'], tag);
  assert.deepEqual(only(result({ tags: { 'website:note': 'x', notes_page: 'y' } })), []);
  assert.match(report(review([result({ tags: { fixme: 'position estimated' } })])), /OSM fixme: position estimated/);
});

test('a rename is listed with both names, its reason and the quote', () => {
  const r = result({ name: 'Cystal Rock', rename: 'Crystal Rock', facts: [...yes('a.example', 'b.example'), fact('name', 'Crystal Rock', { host: 'a.example', evidence: 'Crystal Rock is a pinnacle', reason: 'misspelling' })] });
  assert.deepEqual(only(r), ['renamed']);
  const text = report(review([r]));
  assert.match(text, /^Crystal Rock · /m);
  assert.match(text, /renamed: Cystal Rock → Crystal Rock \(misspelling\): "Crystal Rock is a pinnacle" \(a\.example\)$/m);
  // Another name's quote is not this one's.
  r.facts.push(fact('name', 'Cristal', { host: 'b.example', evidence: 'the Cristal' }));
  assert.match(report(review([r])), /"Crystal Rock is a pinnacle" \(a\.example\)\n {2}name in the sources, not used: Cristal: "the Cristal" \(b\.example\)$/m);
});

test('renames are counted and sorted by their reason', () => {
  const renamed = (rename, reason, lat) => result({ name: 'Wrong', rename, lat, facts: [...yes('a.example', 'b.example'), fact('name', rename, { reason })] });
  const [a, b, c, d] = [renamed('Alpha', undefined, 1), renamed('Bravo', 'misspelling', 20), renamed('Charlie', 'description', 40), renamed('Delta', 'misspelling', 60)];
  const text = report(review([a, b, c, d]), ['renamed']);
  assert.match(text, /^ +4 +renamed .*\(2 misspelling, 1 description, 1 no reason recorded\)$/m);
  assert.deepEqual(keys(text), [c.key, b.key, d.key, a.key]);
});

test('a published name that a doubt holds back is shown in the block', () => {
  const doubt = { kind: 'position', note: 'It is elsewhere.' };
  const named = (value, more = {}) => fact('name', value, { host: 'a.example', evidence: `They call it ${value}`, ...more });
  const r = result({ name: 'Cystal Rock', altNames: ['The Crystal'], notes: [doubt], facts: [...yes('a.example', 'b.example'), named('Crystal Rock'), named('the crystal'), named('cystal rock'), named('Quartz Rock', { published: false })] });
  const text = report(review([r]));
  assert.match(text, /^ {2}name in the sources, not used: Crystal Rock: "They call it Crystal Rock" \(a\.example\)$/m);
  assert.equal(text.split('not used').length, 2, 'only the name the place does not go by');
});

test('a place with no name is not like any other', () => {
  const nameless = (lat, more) => result({ name: null, lat, verdict: 'unclear', ...more });
  const [a, b] = [nameless(10), nameless(north(10, 50))];
  assert.deepEqual(reasonsOf([a, b]), { [a.key]: ['unclear'], [b.key]: ['unclear'] });
  assert.match(report(review([a])), /^\(no name\) · /m);
  const named = nameless(10, { rename: 'Blue Hole', facts: [fact('name', 'Blue Hole')] });
  assert.match(report(review([named])), /renamed: \(no name\) → Blue Hole /);
});

test('a name the catalogue would show anyway is no rename (#120)', () => {
  // OSM's own name is in another script, so the place goes by its English one, which research found too.
  assert.deepEqual(only(result({ name: 'Красная скала', tags: { 'name:en': 'Red Rock' }, rename: 'Red Rock' })), []);
  assert.deepEqual(only(result({ name: 'Red Rock', rename: 'red  rock' })), []);
});

test('places that show one name within one area are listed with the distance, two hidden ones are not', () => {
  const a = result({ name: 'Diving Spot', lat: 10 });
  const b = result({ name: 'diving spot', lat: north(10, 3300) });
  const far = result({ name: 'Diving Spot', lat: north(10, 28_500) });
  assert.deepEqual(reasonsOf([a, b, far]), { [a.key]: ['same-name'], [b.key]: ['same-name'] });
  assert.match(report(review([a, b, far])), new RegExp(`same name: diving spot · ${b.key} · verified · 3\\.3 km`));
  // Up to 25 km, in either direction.
  const apart = (metres, east = 0) => only(result({ name: 'Wall' }), [result({ name: 'Wall', lat: north(10, metres), lon: 20 + east })]);
  assert.deepEqual(apart(24_500), ['same-name']);
  assert.deepEqual(apart(25_500), []);
  assert.deepEqual(apart(0, 0.22), ['same-name'], '24.1 km east');
  assert.deepEqual(apart(0, 0.24), [], '26.3 km east');
  // The date line is no distance.
  const [west, east] = [result({ name: 'Wall', lat: -17, lon: 179.9996 }), result({ name: 'Wall', lat: -17, lon: -179.9996 })];
  assert.deepEqual(only(west, [east]), ['duplicate']);
  // Research gave both the same name.
  const c = result({ name: 'Est', rename: 'Ramon', lat: 50 });
  const d = result({ name: 'Ouest', rename: 'Ramon', lat: north(50, 400) });
  assert.ok(only(c, [d]).includes('same-name'));
  // A `no` hides the place, unless it is a ban.
  const no = (more) => result({ name: 'Club', verdict: 'no', facts: [fact('is_dive_site', 'no', { host: 'a.example' }), fact('is_dive_site', 'no', { host: 'b.example' })], ...more });
  assert.deepEqual(only(no(), [no({ lat: north(10, 2000) })]), ['no']);
  assert.deepEqual(only(no(), [no({ lat: north(10, 2000), notice: 'prohibited', noticeText: 'No diving.' })]), ['no', 'same-name']);
});

test('a pair is a possible duplicate or two places of one name, never both', () => {
  const [a, b] = [result({ name: 'Riedsort' }), result({ name: 'Riedsort', lat: north(10, 11) })];
  assert.deepEqual(only(a, [b]), ['duplicate']);
  const text = report(review([a, b]));
  assert.match(text, new RegExp(`possible duplicate: Riedsort · ${b.key} · verified · 11 m \\(the same name\\)`));
  assert.ok(!text.includes('same name: '));
  // Nor twice, whatever it is found by.
  const tags = { wikidata: 'Q1', wikipedia: 'en:Riedsort' };
  const [c, d] = [result({ name: 'Riedsort', tags }), result({ name: 'Riedsort', lat: north(10, 11), tags })];
  assert.equal(report(review([c, d])).split('possible duplicate: ').length, 3, 'one line in each of the two blocks');
});

test("a place's neighbours come with the nearest first", () => {
  const [a, b, c] = [result({ name: 'Wall' }), result({ name: 'Wall', lat: north(10, -9000) }), result({ name: 'Wall', lat: north(10, 999.7) })];
  const block = report(review([b, a, c])).split(/\n(?=\S)/).find((text) => text.includes(` · ${a.key} · verified · 10,`));
  assert.deepEqual([...block.matchAll(/same name: .* · (osm:\S+) · verified · (.*)$/gm)].map((m) => [m[1], m[2]]), [[c.key, '1.0 km'], [b.key, '9.0 km']]);
});

const pair = (a, b, metres, more = {}) => {
  const first = result({ name: a, lat: 10, ...more.a });
  const second = result({ name: b, lat: north(10, metres), ...more.b });
  const [one, two] = [only(first, [second]), only(second, [first])];
  assert.deepEqual(one.includes('duplicate'), two.includes('duplicate'), 'a pair is listed on both sides');
  return one.includes('duplicate');
};

test('near-equal names close together are possible duplicates', () => {
  assert.ok(pair('Brisés', 'Les Brisés', 27), 'an article');
  assert.ok(pair("L'Enfer de Taillat", 'enfer de taillat', 11), 'an elided article and case');
  assert.ok(pair('Quairolle, Sud', 'Les Quairolles', 111), 'a part after a comma, and one letter');
  assert.ok(pair('Les Quairolles', 'Quairolle, Sud', 111), 'the same with the part on the other side');
  // The name without its comma is another way to write it, and must not put the part out of sight.
  assert.ok(pair('Quairolle, Sud', 'Les Quairolles', 100, { a: { altNames: ['Quairolle Sud'] } }));
  assert.ok(pair('Gota Abu Galaua', 'Jotao Abu Galawa', 40), 'a small edit distance');
  assert.ok(pair('Levanzo Wreck', 'Levanzo', 11), 'every word of one in the other');
  assert.ok(pair('Brisés', 'Les Brisés', 195));
  assert.ok(!pair('Brisés', 'Les Brisés', 205), 'too far apart');
  assert.ok(pair('Reef Elphinstone', 'Elphinstone Reef', 11), 'the same words in another order');
  assert.ok(!pair('Lapus Lapus', 'Lapus Rock', 11));
  assert.ok(!pair('Reef', 'Reel', 11), 'too short for a slip of one letter');
  assert.ok(!pair('Big Wall', 'Little Bay', 16), 'other names');
});

test('names that differ in a number, a side of the compass or a part are different places', () => {
  assert.ok(!pair('Plattform 6m', 'Plattform 3m', 5));
  assert.ok(!pair('Charlotte I', 'Charlotte IV', 48));
  assert.ok(!pair('Gili Tepekong South', 'Gili Tepekong North', 61));
  assert.ok(!pair('Lapus Lapus', 'Lapus Lapus 2', 61), 'the next one of the name');
  assert.ok(!pair('Einstieg E4A', 'Einstieg E4B', 30), 'a letter after a number');
  assert.ok(!pair('Einstieg 4 a', 'Einstieg 4 b', 30));
  assert.ok(!pair('Tepekong Northeast', 'Tepekong Northwest', 30), 'two sides in one word');
  assert.ok(!pair('Tepekong North', 'Tepekong Nordost', 30));
  assert.ok(!pair('Rubis, Sud', 'Rubis, Nord', 60));
  assert.ok(!pair('ハハ', 'ババ', 10), 'marks that make another letter');
  // A part's base is compared with a name that has no part of its own, whichever of the two has it.
  assert.ok(!pair('Rubis, Arche', 'Rubis Tek, Cathédrale', 20));
  assert.ok(!pair('Rubis Tek, Cathédrale', 'Rubis, Arche', 20));
});

test("a ship's prefix is one word however it is written, not a Roman numeral", () => {
  for (const [a, b] of [['M.V. Bardini Reefer', 'Bardini Reefer'], ['M.V. Bardini Reefer', 'MV Bardini Reefer'], ['M/V Dania', 'Dania'], ['S.V. Stephen Whitney', 'Stephen Whitney'], ['M. I. Wilcox', 'Wilcox'], ['U.S.S. Yorktown', 'USS Yorktown']]) {
    assert.ok(pair(a, b, 44), `${a} / ${b}`);
  }
  assert.ok(!pair('M.V. Dania 1', 'M.V. Dania 2', 44), 'the numbers after it still count');
  assert.ok(pair('Quai No. V', 'Quai No 5', 44), 'a word with a full stop is no initial');
});

test('a number or a side is the same however it is written', () => {
  assert.ok(pair('Gili Nord', 'Gili North', 20));
  assert.ok(pair('Gili Sud', 'Gili South', 20), 'more letters apart than a slip is');
  for (const [a, b] of [['Norte', 'North'], ['Sur', 'South'], ['Este', 'East'], ['Oeste', 'West'], ['Ovest', 'West']]) assert.ok(pair(`Gili ${a}`, `Gili ${b}`, 20), a);
  assert.ok(pair('Tank 1 und 2', 'Tank 2 und 1', 20), 'the same numbers in another order');
  assert.ok(pair('Exit 8', 'Exit VIII', 20));
  assert.ok(pair('Wreck 07', 'Wreck 7', 20));
  assert.ok(pair('Plattform 6m', 'Plattform 6 m', 20));
  assert.ok(pair('Riff Nordost', 'Riff North-East', 20));
  assert.ok(pair('Arrecife Noreste', 'Arrecife Nordeste', 20));
  assert.ok(pair('Riff Südwest', 'Riff Sud-Ouest', 20));
  assert.ok(pair('Plattform 6m', 'Plattform 6', 20), 'metres are no letter of the number');
  assert.ok(pair('Rubis, Sud', 'Rubis, South', 20));
  assert.ok(!pair('Exit 100', 'Exit 10', 20), 'a zero that is not a leading one');
  // Far apart they do not show one name.
  assert.deepEqual(only(result({ name: 'Exit 8' }), [result({ name: 'Exit VIII', lat: north(10, 3000) })]), []);
});

test('a side only one of two names has does not keep them apart, a slip in the rest does not join them', () => {
  assert.ok(pair('Rainbow Spring', 'Rainbow Spring North', 47));
  assert.ok(!pair('Rainbow Spring', 'Rainbaw Spring North', 47));
  assert.ok(!pair('Swallow Reef West', 'Swallow Reef Nest', 47), 'one letter apart, but a side is a side');
  // Two sides do, under another name too.
  assert.ok(!pair('Telegraph Bay', 'Cadboro Point', 20, { a: { altNames: ['Wall North'] }, b: { altNames: ['North Wall East'] } }));
});

test('two parts of one place are no duplicates, whatever other name they share', () => {
  const shared = { a: { altNames: ['Rubis'] }, b: { altNames: ['Rubis'] } };
  assert.ok(!pair('Rubis, Sud', 'Rubis, Nord', 20, shared));
  assert.ok(!pair('Rubis, Arche', 'Rubis, Cathédrale', 20, shared));
  assert.ok(!pair('Barracuda East', 'Barracuda West', 139, shared));
  assert.ok(!pair('Barracuda 1', 'Barracuda 2', 139, shared));
  assert.ok(pair('Rubis', 'Rubis, Nord', 10, shared));
  // Once research calls both by one name, that is what a diver sees.
  assert.ok(pair('Rubis, Sud', 'Rubis, Nord', 20, { a: { rename: 'Rubis' }, b: { rename: 'Rubis' } }));
});

test('an area allows 1 km, as its position is its middle', () => {
  assert.ok(pair('Monad Shoal', 'Monad Shoel', 865, { b: { id: 'way/7' } }));
  assert.ok(!pair('Monad Shoal', 'Monad Shoel', 865));
  assert.ok(pair('Monad Shoal', 'Monad Shoel', 995, { a: { id: 'relation/1' } }));
  assert.ok(!pair('Monad Shoal', 'Monad Shoel', 1005, { a: { id: 'relation/1' } }));
});

test('names research published are compared too, and each of several in one OSM name', () => {
  assert.ok(pair('WZT;Luftverbund', 'Wassersportzentrum (WZT)', 153, { a: { rename: 'Tiefenbrunnen' }, b: { rename: 'Tiefenbrunnen' } }));
  assert.ok(pair('Old Pier;Harbour Wall', 'Harbor Wall', 60));
  assert.ok(pair('Telegraph Bay', 'Cadboro Point', 60, { a: { altNames: ['Cadboro Point'] } }));
  const published = { facts: [...yes('a.example', 'b.example'), fact('name', 'Cadboro Point')] };
  assert.ok(pair('Telegraph Bay', 'Cadboro Point', 60, { a: published }));
  // OpenStreetMap's other names.
  for (const key of ['alt_name', 'old_name', 'name:en']) assert.ok(pair('Telegraph Bay', 'Cadboro Point', 60, { b: { tags: { [key]: 'Telegraph Bay' } } }), key);
});

test('a shared Wikipedia or Wikidata tag makes a possible duplicate at any distance', () => {
  assert.ok(pair('Umbria', 'Harbour', 90_000, { a: { tags: { wikidata: 'Q1;Q2' } }, b: { tags: { wikidata: 'Q2' } } }));
  assert.ok(pair('Umbria', 'Harbour', 90_000, { a: { tags: { wikipedia: 'en:SS Umbria' } }, b: { tags: { 'wikipedia:en': 'SS_Umbria' } } }));
  assert.ok(!pair('Umbria', 'Harbour', 90_000, { a: { tags: { wikidata: 'Q1' } }, b: { tags: { wikidata: 'Q2' } } }));
  assert.ok(!pair('Umbria', 'Harbour', 90_000, { a: { tags: { 'operator:wikidata': 'Q1' } }, b: { tags: { 'operator:wikidata': 'Q1' } } }));
});

test("a position note's distance is the one so far of the pin", () => {
  const km = (note) => noteDistanceKm(note);
  assert.equal(km('The club puts the barge about 7 km west-south-west of the OSM pin.'), 7);
  assert.equal(km('The barge is 640 m east of the pin. The pin is 1.2 km from the pier.'), 0.64);
  assert.equal(km('She went down 9 nautical miles off the cape, some 21 km north of the pin.'), 21);
  assert.equal(km('The pin is 80 km from the port, so the reef is 3 to 5 km south or south-east of the pin.'), 5);
  for (const range of ['3-5', '3–5', '3 - 5']) assert.equal(km(`The reef is ${range} km south of the pin.`), 5, range);
  assert.equal(km('The bay is 40 km south of this pin. The town is 90 km from the pin.'), 40);
  assert.equal(km("The bay is 40 km south of OSM's pin. The town is 90 km from the pin."), 40);
  assert.equal(km('The bay is 40 km south of the OpenStreetMap pin. The town is 90 km from the pin.'), 40);
  // With none, the longest in the sentences about the pin, whatever it is measured from.
  assert.equal(km('The town is 90 km away. The pin is 2 km inland, 4 km from the bay.'), 4);
  assert.equal(km('The pin is on the next reef, 200 m from the pin of the wall and 1.1 km from the bay.'), 1.1);
  assert.equal(km('The pin is 20 m from the ramp, 40 minutes by boat.'), 0.02, 'minutes are no metres');
  // Then the longest of all.
  assert.equal(km('The club puts it 1.6 km to the east, 300 m off the shore.'), 1.6);
  assert.equal(km('The pier is about 3 nautical miles east of the pin.'), 5.56);
  assert.equal(km('It is 2,300 m west of the pin.'), 2.3);
  assert.equal(km('It is 10 miles west of the pin.'), 16.09);
  assert.equal(km('The reef is somewhere else, at Km 31 of the old road.'), null);
});

test('positions are read out of a text however they are written', () => {
  const near = (text, latitude, longitude) => {
    const found = positionsIn(text);
    assert.equal(found.length, 1, text);
    assert.ok(Math.abs(found[0].latitude - latitude) < 0.0001 && Math.abs(found[0].longitude - longitude) < 0.0001, `${text}: ${JSON.stringify(found[0])}`);
  };
  near('at 52.3418, -5.2630 off the island', 52.3418, -5.263);
  near('The chart gives 52.3418, -5.2630.', 52.3418, -5.263);
  near('gives 52 20 30 N, 5 15 45 W there', 52.34167, -5.2625);
  near('gives 52 20.508 N, 5 15.780 W there', 52.3418, -5.263);
  near(`gives 52° 20' 30.6" N, 5° 15' 46.8" W there`, 52.34183, -5.263);
  near('at 52 deg 20.508 min N, 5 deg 15.780 min E', 52.3418, 5.263);
  near('puts it at N52 20.508 W5 15.780 there', 52.3418, -5.263);
  near('near 3.25 S, 61.40 E', -3.25, 61.4);
  assert.deepEqual(positionsIn('a barge 31 m long, 12.5, sunk in 1944'), []);
  assert.deepEqual(positionsIn('version 52.3418, -5.2630.7'), []);
  assert.deepEqual(positionsIn('at 92.3418, -5.2630 or 52 72 8 N, 5 15 45 W'), [], 'no such place on the globe');
});

// A pin of 52° 20.51' N, 5° 15.78' W whose minutes were typed as decimals: it lies 17 km from there.
const typed = { lat: 52.2051, lon: -5.1578 };
const gives = (evidence, more) => ({ facts: [...yes('a.example', 'b.example'), fact('other', 'position', { evidence, ...more })] });
const elsewhere = (note) => ({ notes: [{ kind: 'position', note }] });
const pinLine = (r) => /^ {2}pin: .*$/m.exec(report(review([r])))?.[0].trim();

test('a pin whose decimals are minutes is listed when a source has the place there', () => {
  const r = result({ ...typed, ...gives('The barge lies at 52.3436, -5.2630.') });
  assert.deepEqual(only(r), ['position']);
  assert.equal(pinLine(r), 'pin: its decimals read as minutes give 52.3418, -5.2630; positions in the sources are 196 m from there');
  // A quote that is not on its page is no source.
  assert.deepEqual(only(result({ ...typed, ...gives('The barge lies at 52.3436, -5.2630.', { published: false }) })), []);
  // The limit is 1 km.
  assert.deepEqual(only(result({ ...typed, ...gives('At 52.3503, -5.2630.') })), ['position'], '945 m');
  assert.deepEqual(only(result({ ...typed, ...gives('At 52.3513, -5.2630.') })), [], '1.06 km');
});

test('a pin whose decimals cannot be minutes, or that fits the source better as it is, is not listed for them', () => {
  // The source agrees with the pin as it stands.
  assert.deepEqual(only(result({ ...typed, ...gives('At 52.2051, -5.1578.') })), []);
  // Read either way, this pin is in the same place.
  assert.deepEqual(only(result({ lat: 52.01, lon: -5.01, ...gives('At 52.0167, -5.0167.') })), []);
  // 0.75 cannot be 75 minutes, though 52.7518 read so would be 53.2530.
  assert.deepEqual(only(result({ lat: 52.7518, lon: -5.1578, ...gives('At 53.2530, -5.2630.') })), []);
  // Read as minutes the pin is 990 m from the source, but as it stands only 490 m.
  assert.deepEqual(only(result({ lat: 52.02, lon: -5, ...gives('At 52.0244, -5.0000.') })), []);
});

test('a position only a review note gives is called that, and every distance is given', () => {
  const noted = (note) => result({ ...typed, verdict: 'unclear', ...elsewhere(note) });
  const said = 'The club gives 52.3436, -5.2630.';
  const sum = 'Its digits read like 52 20.51 N, 5 15.78 W typed as decimal degrees.';
  // The note may do this same sum: that is the 0 m, and the others are told beside it.
  assert.equal(pinLine(noted(`${said} A guide has 52.3427, -5.2630. The pin is 17 km south-east of them. ${sum}`)), 'pin: its decimals read as minutes give 52.3418, -5.2630; positions in a review note are 0 m, 96 m, 196 m from there');
  assert.match(pinLine(noted(sum)), /; positions in a review note are 0 m from there$/);
  // One said twice is told once, and one over 1 km off is no such position.
  assert.match(pinLine(noted(`${said} ${said} A guide has 52.3613, -5.2630.`)), /; positions in a review note are 196 m from there$/);
  // However the sentence is worded.
  for (const text of ['The list puts it at 52°21′N 5°16′W, given to the minute, some 18 km north-west of the pin.', 'It is 40 minutes by boat, at 52.3436, -5.2630.', 'The club has 52 20.6 N, 5 15.8 W, read as decimal minutes.', 'The page gives it to two decimals, 52.34, -5.26.', 'Wikipedia has 52 20.6 N, 5 15.8 W, the same digits as the pin.']) {
    assert.match(pinLine(noted(text)) ?? '', /; positions in a review note are \d+ m from there$/, text);
  }
  // A region note is not printed, so it is not pointed to either.
  assert.deepEqual(only(result({ ...typed, notes: [{ kind: 'region', note: said }] })), []);
  // A quote comes before a note.
  assert.match(pinLine(result({ ...typed, ...gives('At 52.3427, -5.2630.'), ...elsewhere(said) })), /; positions in the sources are 96 m from there$/);
});

test('counts come per reason, one site under each of its own', () => {
  const { counts, total, verdicts } = review([
    result({ verdict: 'unclear', facts: [] }),
    result({ verdict: 'unclear', notes: [{ kind: 'position', note: 'It is 2 km north of the pin.' }], lat: 40 }),
    result({ lat: 60 }),
  ]);
  const count = Object.fromEntries(counts.map((c) => [c.reason, c.count]));
  assert.equal(total, 3);
  assert.deepEqual(verdicts, { verified: 1, unclear: 2, no: 0 });
  assert.deepEqual([count.unclear, count.empty, count.position, count.no], [2, 1, 1, 0]);
  assert.deepEqual(counts.map((c) => c.reason), REASONS.map(([id]) => id));
});

test('a `no` says whether it is a ban, in the counts and in its block', () => {
  const no = (more) => result({ verdict: 'no', facts: ['a.example', 'b.example'].map((host) => fact('is_dive_site', 'no', { host, evidence: 'The club meets on Monday' })), ...more });
  const text = report(review([no({ lat: 1 }), no({ lat: 30 }), no({ lat: 60, notice: 'prohibited', noticeText: 'Diving is banned in the lake.' })]));
  assert.match(text, /^ +3 +no .*\(2 not a dive site, 1 a ban\)$/m);
  assert.match(text, /not a dive site: "The club meets on Monday" \(a\.example\)/);
  assert.match(text, /prohibited: Diving is banned in the lake\./);
});

test('unclear places are grouped by position in 1° cells, the fullest first', () => {
  const at = (lat, lon, count) => Array.from({ length: count }, (_, i) => result({ verdict: 'unclear', lat: lat + i * 0.1, lon }));
  const { areas } = review([...at(-0.95, 130.5, 6), ...at(12.05, 81.5, 7), ...at(40, 10, 2), result({ lat: 12.1, lon: 81.5 })]);
  assert.deepEqual(areas.map(({ latitude, longitude, count }) => [latitude, longitude, count]), [[12, 81, 7], [-1, 130, 6], [40, 10, 2]]);
  const text = report({ ...review(at(12.05, 81.5, 7)) });
  assert.match(text, /^ +7 +12\.\.13, 81\.\.82 .*Place \d+, Place \d+, Place \d+, …$/m);
  // Five is enough for a line of its own; the rest is a number.
  const some = report(review([...at(12.05, 81.5, 5), ...at(40, 10, 4)]));
  assert.match(report(review(at(50.05, 14.4, 5))), /^ +5 +50\.\.51, 14\.\.15 +CZ +Place/m);
  assert.match(some, /5 or more \(4 lie elsewhere\):\n +5 +12\.\.13, 81\.\.82 .*\n\n/);
});

test('position notes come with the farthest first, bans with the verdicts together', () => {
  const off = (note, lat) => result({ lat, verdict: 'unclear', notes: [{ kind: 'position', note }] });
  const [near, unsaid, far] = [off('It is 300 m west of the pin.', 1), off('It is elsewhere.', 20), off('It is 48 km south of the pin.', 40)];
  const text = report(review([near, unsaid, far]), ['position']);
  assert.deepEqual(keys(text), [far.key, near.key, unsaid.key]);
  assert.match(text, /^ {2}position note \(about 300 m\): It is 300 m west of the pin\.$/m);
  assert.match(text, /^ {2}position note: It is elsewhere\.$/m);
  // A pin found by its minutes counts with the distance to where they put it, 17 km here.
  const minutes = result({ ...typed, ...gives('At 52.3436, -5.2630.') });
  assert.deepEqual(keys(report(review([near, minutes, far]), ['position'])), [far.key, minutes.key, near.key]);
  const ban = (verdict, lat) => result({ lat, verdict, notice: 'prohibited', noticeText: 'No diving.' });
  const [a, b, c] = [ban('verified', 1), ban('unclear', 20), ban('verified', 40)];
  const bans = report(review([a, b, c]), ['prohibited']);
  assert.deepEqual(keys(bans), [a.key, c.key, b.key]);
  assert.match(bans, /^ +3 +prohibited .*\(2 verified, 1 unclear\)$/m);
});

test('blocks come by the reasons in their order, those of one reason with neighbours together', () => {
  const unclear = (name, lat, lon) => result({ name, lat, lon, verdict: 'unclear' });
  const [a, b, c, d] = [unclear('Charlie', 10.5, 20.5), unclear('Alpha', 40, 20), unclear('Bravo', 10.1, 20.9), unclear('Delta', 10.5, 5)];
  const doubted = (more) => result({ notes: [{ kind: 'name', note: 'Another reef.' }], ...more });
  const [e, f] = [doubted({ lat: 70 }), doubted({ lat: 1, verdict: 'unclear' })];
  const reviewed = review([a, b, c, d, e, f]);
  assert.deepEqual(keys(report(reviewed)), [f.key, e.key, d.key, c.key, a.key, b.key]);
  // `only` puts them in the order it names them, a place with two under the first.
  assert.deepEqual(keys(report(reviewed, ['unclear', 'name'])), [f.key, d.key, c.key, a.key, b.key, e.key]);
  assert.deepEqual(keys(report(review([a, f, e]), ['name', 'unclear'])), [f.key, e.key, a.key]);
});

test('a block links the place in OpenStreetMap and names its country', () => {
  const r = result({ id: 'way/12', name: 'Hidden Reef', lat: 50.1, lon: 14.4, verdict: 'unclear' });
  assert.match(report(review([r])), /^Hidden Reef · osm:way\/12 · unclear · 50\.1, 14\.4 · CZ\n {2}unclear\n {2}https:\/\/www\.openstreetmap\.org\/way\/12$/m);
});

test('a site has one block whatever its number of reasons, and `only` picks the blocks', () => {
  const r = result({ verdict: 'unclear', notice: 'sensitive', noticeText: 'A war grave.', facts: [], tags: { fixme: 'position' } });
  const other = result({ verdict: 'unclear', lat: 60 });
  const all = report(review([r, other]));
  assert.equal(all.split(r.key).length - 1, 1);
  assert.match(all, new RegExp(`· ${r.key} · .*\\n +sensitive, unclear, empty, osm-note\\n`));
  const picked = report(review([r, other]), ['sensitive']);
  assert.ok(picked.includes(r.key) && !picked.includes(other.key));
  // The counts stay whole: they say what else there is.
  assert.match(picked, /^ +2 +unclear /m);
});

test('a page cannot write to the terminal through anything it gives', () => {
  const bad = (word) => `${word}\u001b[2J\n${word}`;
  const facts = [fact('is_dive_site', 'no', { evidence: bad('quote') }), fact('name', bad('held'), { evidence: 'x' }), fact('notice', 'sensitive', { evidence: bad('grave') })];
  const notes = [{ kind: 'conflict', note: bad('note') }];
  const r = result({ name: bad('place'), verdict: 'unclear', notice: 'sensitive', noticeText: bad('notice'), facts, notes, tags: { fixme: bad('fixme'), 'note:\u001b[2Jkey': 'x', wikidata: 'q\u001b[2Jid' } });
  const twin = result({ name: bad('place'), rename: bad('new'), facts: [fact('name', bad('new'))], verdict: 'unclear' });
  const shared = result({ name: bad('place'), verdict: 'unclear', lat: 11, tags: { wikidata: 'q\u001b[2Jid' } });
  for (const one of [r, twin, shared]) one.review_notes[0].note = bad('account');
  const text = report(review([r, twin, shared, ...Array.from({ length: 5 }, () => result({ name: bad('cell'), lat: 40, verdict: 'unclear' }))]));
  assert.ok(!/[^\n\P{Cc}]/u.test(text), 'no control character but the end of a line');
  for (const word of ['quote', 'held', 'grave', 'note', 'place', 'notice', 'fixme', 'new', 'account', 'cell']) assert.ok(text.includes(`${word} [2J ${word}`), word);
});

const repoWith = (results) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'research-review-'));
  mkdirSync(path.join(repo, 'sites'));
  for (const r of results) writeFileSync(path.join(repo, 'sites', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  return repo;
};
const run = (repo, ...args) => spawnSync(process.execPath, [SCRIPT, '--repo', repo, ...args], { encoding: 'utf8' });

test('the script prints the list and changes no result', () => {
  const repo = repoWith([result({ verdict: 'unclear', name: 'Hidden Reef' })]);
  const files = () => readdirSync(path.join(repo, 'sites')).map((file) => [file, readFileSync(path.join(repo, 'sites', file), 'utf8')]);
  const before = files();
  const done = run(repo);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /^1 result: 0 verified, 1 unclear, 0 no\. 1 to look at\.\n/);
  assert.match(done.stdout, /^Hidden Reef · osm:node\/\d+ · unclear · 10, 20/m);
  assert.deepEqual(files(), before);
  assert.deepEqual(readdirSync(repo), ['sites']);
});

test('a place a diver added has no OpenStreetMap element to link to, and is no area (#148)', () => {
  const own = (n, over) => {
    const r = result({ name: 'Diver’s Reef', ...over });
    return { ...r, key: `site:019ad000-0000-7000-8000-00000000000${n}`, osm: { ...r.osm, id: null, tags: {} } };
  };
  const text = run(repoWith([own(1, { verdict: 'unclear' })])).stdout;
  assert.match(text, /^Diver’s Reef · site:019ad000-0000-7000-8000-000000000001 · unclear/m);
  assert.doesNotMatch(text, /openstreetmap\.org/);
  // 500 m apart: near enough for two areas to be one place, not for two pins.
  assert.ok(!(reasonsOf([own(1), own(2, { lat: north(10, 500) })])['site:019ad000-0000-7000-8000-000000000001'] ?? []).includes('duplicate'));
});

test('--only takes reasons separated by commas and refuses one that does not exist', () => {
  const unclear = result({ verdict: 'unclear' });
  const banned = result({ notice: 'prohibited', noticeText: 'No diving.', lat: 50 });
  const repo = repoWith([unclear, banned, result({ lat: 70, notes: [{ kind: 'conflict', note: 'Depths differ.' }] })]);
  const some = run(repo, '--only', 'unclear,prohibited').stdout;
  assert.ok(some.includes(unclear.key) && some.includes(banned.key) && !some.includes('Depths differ.'));
  assert.equal(run(repo, '--only=unclear,prohibited').stdout, some);
  assert.equal(run(repo, '--only', 'unclear, prohibited').stdout, some, 'a space after the comma');
  assert.deepEqual(keys(some), [unclear.key, banned.key], 'in the order they are named');
  for (const bad of [['--only', 'unclear,nonsense'], ['--only', '']]) {
    const refused = run(repo, ...bad);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^--only takes one or more of: prohibited, .*osm-note\n$/);
    assert.equal(refused.stdout, '');
  }
  // A slip in an option prints no list that looks like an answer.
  for (const bad of [['--only'], ['--onyl', 'unclear'], ['unclear']]) {
    const refused = run(repo, ...bad);
    assert.deepEqual([refused.status, refused.stdout], [1, ''], bad.join(' '));
    assert.match(refused.stderr, /^\S.*\n$/);
  }
});

test('no results is an answer, not an error', () => {
  const done = run(mkdtempSync(path.join(tmpdir(), 'research-review-')));
  assert.equal(done.status, 0, done.stderr);
  assert.equal(done.stdout, 'No results yet.\n');
});

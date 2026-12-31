// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The places whose pin research doubts, for the owner to
// look at (#236). Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { disputedPlaces, report } from './disputed.mjs';
import { result } from './testing.mjs';

const PAGE = 'https://wrecks.example/kelpstone';
const source = { n: 1, kind: 'article', url: PAGE, final_url: null, title: 'A', publisher: 'Wrecks', read_at: '2026-12-01' };
const fact = (over = {}) => ({
  id: 'f1', field: 'is_dive_site', value: 'yes', scope: 'site', source, evidence: 'We dive the Kelpstone all summer', evidence_check: 'found', published: true, unpublished_because: null, ...over,
});
const note = (text, kind = 'position') => ({ kind, note: text });
const doubted = (over = {}) =>
  result({ verdict: 'unclear', facts: [fact()], review_notes: [note('A page has it at 35.9500, 14.5000, off the pin.')], ...over });
const position = (over = {}) => ({ lat: 35.93, lon: 14.5, quote: 'lies at 35.9300, 14.5000', url: PAGE, evidence_check: 'found', ...over });

test('a place is listed when its pin is all that is doubted', () => {
  assert.equal(disputedPlaces([doubted()]).length, 1);
  assert.deepEqual(disputedPlaces([doubted({ verdict: 'verified' })]), []);
  assert.deepEqual(disputedPlaces([doubted({ verdict: 'no' })]), []);
  assert.deepEqual(disputedPlaces([doubted({ review_notes: [note('Another wreck, maybe.', 'name')] })]), []);
  assert.deepEqual(disputedPlaces([doubted({ facts: [fact({ published: false, unpublished_because: 'single_directory' })] })]), []);
  assert.deepEqual(disputedPlaces([doubted({ facts: [] })]), []);
});

test('its other positions are those research quotes, each with its page and how far it is', () => {
  const [place] = disputedPlaces([doubted({ positions: [position(), position({ lat: 36, evidence_check: 'not_found' })] })]);
  assert.deepEqual([place.key, place.name, place.pin], ['osm:node/1', 'Site', { lat: 35.9, lon: 14.5 }]);
  assert.deepEqual(place.others.map(({ lat, lon, quote, url }) => [lat, lon, quote, url]), [[35.93, 14.5, 'lies at 35.9300, 14.5000', PAGE]]);
  assert.ok(Math.abs(place.others[0].km - 3.34) < 0.01, `${place.others[0].km}`);
  assert.equal(place.needsReading, false);
});

test('without them, those in a fact’s quote, and then those in the note', () => {
  const quoting = doubted({ facts: [fact(), fact({ id: 'f2', field: 'other', value: 'Its position.', evidence: 'found at 35.9400, 14.5000' })] });
  assert.deepEqual(disputedPlaces([quoting])[0].others.map(({ lat, url }) => [lat, url]), [[35.94, PAGE]]);
  const [noted] = disputedPlaces([doubted()]);
  assert.deepEqual(noted.others.map(({ lat, quote, url }) => [lat, quote, url]), [[35.95, null, null]]);
  assert.equal(noted.needsReading, false);
  assert.deepEqual(noted.pages, [PAGE]);
});

test('the pin itself is no other position, one position is listed once, and with none the page has to be read', () => {
  const [both] = disputedPlaces([doubted({ review_notes: [note('The pin is at 35.9000, 14.5000; the club has 35.9500, 14.5000.'), note('Again 35.95001, 14.5000.')] })]);
  assert.deepEqual(both.others.map(({ lat }) => lat), [35.95]);
  const [none] = disputedPlaces([doubted({ review_notes: [note('The pin, 35.9000, 14.5000, is 3 km north of the reef the club names.')] })]);
  assert.deepEqual([none.others, none.needsReading], [[], true]);
});

test('the report counts them, prints the ones still to answer, and says how to answer each', () => {
  const results = [doubted({ positions: [position()] }), doubted({ key: 'osm:node/2', review_notes: [note('It is elsewhere.\u001b[2J')] })];
  const text = report(results, new Map());
  assert.match(text, /^2 places whose pin research doubts, 1 with a page to read again/);
  assert.match(text, /answer\.mjs position osm:node\/1 here --lat 35\.93 --lon 14\.5 --url 'https:\/\/wrecks\.example\/kelpstone'/);
  assert.ok(!text.includes('\u001b'), 'a stranger’s page writes nothing to the terminal');
  const answered = (at) => report(results, new Map([['osm:node/1', { key: 'osm:node/1', answer: 'keep', at }]]));
  assert.match(answered('2027-01-05T10:00:00.000Z'), /1 answered already/);
  assert.doesNotMatch(answered('2027-01-05T10:00:00.000Z'), /osm:node\/1/);
  // An answer from before the pass was made is about what an older one said.
  assert.match(answered('2026-11-01T10:00:00.000Z'), /osm:node\/1/);
});

test('a quoted position that agrees with the pin hides no other', () => {
  const agreeing = position({ lat: 35.9001, quote: 'lies at 35.9001, 14.5000' });
  const [place] = disputedPlaces([doubted({ positions: [agreeing] })]);
  assert.deepEqual([place.others.map(({ lat }) => lat), place.needsReading], [[35.9001, 35.95], false]);
  const [alone] = disputedPlaces([doubted({ positions: [agreeing], review_notes: [note('It is elsewhere.')] })]);
  assert.deepEqual([alone.others.length, alone.needsReading], [1, true]);
});

test('the command it prints is safe to paste, whatever a page’s address holds', () => {
  const text = report([doubted({ positions: [position({ url: "https://wrecks.example/?a=1&b=$(id)'x" })] })], new Map());
  assert.ok(text.includes(`--url 'https://wrecks.example/?a=1&b=$(id)'\\''x'`), text);
});

test('the command stops where the research repo is not there, and takes --repo=DIR', () => {
  const script = fileURLToPath(new URL('./disputed.mjs', import.meta.url));
  const env = { ...process.env };
  delete env.PONOR_RESEARCH_DIR;
  const missing = spawnSync(process.execPath, [script, '--repo', path.join(tmpdir(), 'no-such-research-236')], { encoding: 'utf8', env });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /research repo is not there/);
  const repo = mkdtempSync(path.join(tmpdir(), 'disputed-'));
  mkdirSync(path.join(repo, 'sites'));
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), JSON.stringify(doubted()));
  assert.match(spawnSync(process.execPath, [script, `--repo=${repo}`], { encoding: 'utf8', env }).stdout, /^1 place whose pin research doubts/);
});

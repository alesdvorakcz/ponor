import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildQueue, queueEntry, tierOf } from './queue.mjs';

const spot = { 'scuba_diving:divespot': 'yes' };
const node = (id, tags, extra = {}) => ({ type: 'node', id, lat: 1, lon: 2, tags, ...extra });

test('a wikipedia or wikidata tag makes tier 1', () => {
  assert.equal(tierOf({ ...spot, wikipedia: 'en:X' }, 'site', false), 1);
  assert.equal(tierOf({ ...spot, wikidata: 'Q1' }, 'site', false), 1);
});

test('two kinds of detail make tier 2, one does not', () => {
  assert.equal(tierOf({ ...spot, 'scuba_diving:maxdepth': '20', description: 'x' }, 'site', false), 2);
  assert.equal(tierOf({ ...spot, 'scuba_diving:type:wreck': 'yes', 'scuba_diving:entry:boat': 'yes' }, 'site', false), 2);
  assert.equal(tierOf({ ...spot, website: 'https://a', 'contact:website': 'https://b' }, 'site', false), 3);
  assert.equal(tierOf({ ...spot, depth: '20' }, 'site', false), 3);
  assert.equal(tierOf(spot, 'site', false), 3);
});

test('a dive-links row is tier 3 even with two good tags, tier 1 with a wikidata tag', () => {
  const good = { ...spot, 'scuba_diving:maxdepth': '20', description: 'x' };
  assert.equal(tierOf(good, 'site', true), 3);
  assert.equal(tierOf({ ...good, wikidata: 'Q1' }, 'site', true), 1);
});

test('a wreck candidate is tier 4, whatever else it carries', () => {
  assert.equal(tierOf({ wikipedia: 'en:X' }, 'wreck_candidate', false), 4);
});

test('buildQueue keeps named sites and wreck candidates with a position, ordered tier then key', () => {
  const wreck = { historic: 'wreck', name: 'W', 'seamark:wreck:depth': '30' };
  const elements = [
    node(9, { ...spot, name: 'Plain' }),
    node(3, { ...spot, name: 'Linked', source: 'https://www.dive-links.com/x' }),
    node(2, { ...spot, name: 'Famous', wikidata: 'Q1' }),
    { type: 'way', id: 1, center: { lat: 5, lon: 6 }, tags: { ...spot, name: 'Way', wikipedia: 'en:Y' } },
    node(5, { ...spot }),
    node(6, { amenity: 'dive_centre', name: 'Centre' }),
    node(7, { ...spot, name: 'Nowhere' }, { lat: undefined, lon: undefined }),
    node(4, { ...spot, name: 'Rich', description: 'd', 'scuba_diving:maxdepth': '9' }),
    node(8, wreck),
  ];
  const queue = buildQueue(elements);
  assert.deepEqual(queue.map((e) => [e.key, e.tier]), [
    ['osm:node/2', 1],
    ['osm:way/1', 1],
    ['osm:node/4', 2],
    ['osm:node/3', 3],
    ['osm:node/9', 3],
    ['osm:node/8', 4],
  ]);
  assert.deepEqual(Object.keys(queue[0]), ['key', 'name', 'lat', 'lon', 'kind', 'tier', 'from_dive_links', 'tags']);
  assert.equal(queue[1].lat, 5);
  assert.equal(queue[3].from_dive_links, true);
  assert.equal(queue[5].kind, 'wreck_candidate');
});

const script = fileURLToPath(new URL('./queue.mjs', import.meta.url));

function runOn(response) {
  const repo = mkdtempSync(path.join(tmpdir(), 'queue-'));
  const input = path.join(repo, 'overpass.json');
  writeFileSync(input, JSON.stringify(response));
  return { repo, run: spawnSync(process.execPath, [script, '--input', input, '--repo', repo], { encoding: 'utf8' }) };
}

test('an Overpass runtime error writes no queue, even with elements', () => {
  // A timed-out query still returns what it found so far, so the remark is the only sign.
  const elements = [node(1, { ...spot, name: 'Partial' })];
  const failed = runOn({ elements, remark: 'runtime error: Query timed out in "query" at line 3' });
  assert.equal(failed.run.status, 1);
  assert.match(failed.run.stderr, /Overpass: runtime error/);
  assert.equal(existsSync(path.join(failed.repo, 'queue.jsonl')), false);

  const ok = runOn({ elements });
  assert.equal(ok.run.status, 0, ok.run.stderr);
  assert.equal(JSON.parse(readFileSync(path.join(ok.repo, 'queue.jsonl'), 'utf8')).key, 'osm:node/1');
});

test('a site named in another script is queued by its English name, and an older queue is read so (#120)', () => {
  const [built] = buildQueue([node(1, { ...spot, name: 'شعب جاكسون', 'name:en': 'Jackson Reef' })]);
  assert.equal(built.name, 'Jackson Reef');
  assert.equal(built.tags.name, 'شعب جاكسون');
  assert.equal(queueEntry({ ...built, name: 'شعب جاكسون' }).name, 'Jackson Reef');
  assert.equal(queueEntry({ key: 'osm:node/2', name: 'Plain', tags: {} }).name, 'Plain');
});

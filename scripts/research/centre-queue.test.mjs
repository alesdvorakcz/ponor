// Every centre here is made up.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildCentreQueue, centreTierOf, ownWebsite } from './centre-queue.mjs';
import { loadDomainLists } from './domains.mjs';

const centre = { amenity: 'dive_centre' };
const node = (id, tags, extra = {}) => ({ type: 'node', id, lat: 45.1, lon: 13.6, tags: { ...centre, ...tags }, ...extra });
const lists = loadDomainLists();
const tier = (held) => centreTierOf(held, lists);

test('a website of its own makes tier 1, a contact or an address tier 2, a name alone tier 3', () => {
  assert.equal(tier({ website: 'https://bluedive.example/' }), 1);
  assert.equal(tier({ website: 'www.bluedive.example' }), 1, 'as OSM often has it, with no scheme');
  assert.equal(tier({ phone: '+385 51 555 031' }), 2);
  assert.equal(tier({ email: 'info@bluedive.example' }), 2);
  assert.equal(tier({ address: 'Izmišljena 1' }), 2);
  assert.equal(tier({ opening_hours: 'Mo-Fr 09:00-17:00', services: ['courses'] }), 3);
  assert.equal(tier({}), 3);
});

test('a page on a social network, a directory or a domain that never opens is no website of its own', () => {
  for (const website of [
    'https://www.facebook.com/bluedive',
    'https://instagram.com/bluedive/',
    'https://travel.padi.com/dive-center/x',
    'https://www.padi.com/x',
    'https://dive-links.com/x',
    'https://diveboard.com/x',
    'not a website',
  ]) {
    assert.equal(ownWebsite(website, lists), null, website);
    assert.equal(tier({ website }), 2, website);
  }
  // OSM separates several values with a semicolon; any of them may be the centre's own.
  assert.equal(ownWebsite('https://facebook.com/x; bluedive.example/en', lists), 'https://bluedive.example/en');
});

test('the queue holds named, placed centres in tier order with what we hold of each', () => {
  const queue = buildCentreQueue([
    node(9, { name: 'Plain' }),
    node(3, { name: 'Phone', phone: '+385 51 555 031' }),
    node(20, { name: 'Web', website: 'https://web.example', 'scuba_diving:rental': 'yes', 'addr:street': 'Izmišljena', 'addr:housenumber': '1', 'addr:city': 'Rovinj' }),
    { type: 'way', id: 1, center: { lat: -20.2, lon: 57.4 }, tags: { ...centre, name: 'Island', website: 'https://island.example' } },
    node(5, {}),
    node(6, { name: 'Nowhere' }, { lat: undefined, lon: undefined }),
    node(7, { name: 'Reef' }, { tags: { name: 'Reef', 'scuba_diving:divespot': 'yes' } }),
  ], lists);
  assert.deepEqual(queue.map((e) => [e.key, e.tier]), [['osm:node/20', 1], ['osm:way/1', 1], ['osm:node/3', 2], ['osm:node/9', 3]]);
  assert.deepEqual(Object.keys(queue[0]), ['key', 'name', 'lat', 'lon', 'country', 'kind', 'tier', 'held', 'tags']);
  assert.deepEqual(queue[0].held, { website: 'https://web.example', address: 'Izmišljena 1, Rovinj', services: ['rental'] });
  assert.equal(queue[0].kind, 'centre');
  assert.equal(queue[0].country, 'HR');
  assert.equal(queue[1].country, 'MU');
  assert.deepEqual(queue[3].held, {});
});

const script = fileURLToPath(new URL('./centre-queue.mjs', import.meta.url));

function runOn(response) {
  const repo = mkdtempSync(path.join(tmpdir(), 'centre-queue-'));
  const input = path.join(repo, 'overpass.json');
  writeFileSync(input, JSON.stringify(response));
  return { repo, run: spawnSync(process.execPath, [script, '--input', input, '--repo', repo], { encoding: 'utf8' }) };
}

test('the script writes centre-queue.jsonl beside the sites\' queue, and nothing from a partial answer', () => {
  const elements = [node(1, { name: 'Web', website: 'https://web.example' }), node(2, { name: 'Plain' })];
  const ok = runOn({ elements });
  assert.equal(ok.run.status, 0, ok.run.stderr);
  assert.equal(readFileSync(path.join(ok.repo, 'centre-queue.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.equal(existsSync(path.join(ok.repo, 'queue.jsonl')), false);
  assert.match(ok.run.stdout, /tier 1: 1\ntier 2: 0\ntier 3: 1\ntotal: 2/);

  for (const response of [{ elements, remark: 'runtime error: Query timed out in "query" at line 3' }, { elements: [] }, {}]) {
    const failed = runOn(response);
    assert.equal(failed.run.status, 1);
    assert.match(failed.run.stderr, /^Overpass: /);
    assert.equal(existsSync(path.join(failed.repo, 'centre-queue.jsonl')), false);
  }
});

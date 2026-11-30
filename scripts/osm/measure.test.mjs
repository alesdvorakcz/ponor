// Run with `node --test 'scripts/osm/*.test.mjs'`. It drives `measure.mjs --input` on small
// saved responses, so it never touches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MEASURE = fileURLToPath(new URL('./measure.mjs', import.meta.url));

const runOn = (response) => {
  const dir = mkdtempSync(join(tmpdir(), 'osm-measure-'));
  try {
    const file = join(dir, 'response.json');
    writeFileSync(file, JSON.stringify(response));
    return spawnSync(process.execPath, [MEASURE, '--input', file], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('an Overpass runtime error fails the run instead of reporting an empty OSM', () => {
  // A timed-out query still returns what it found so far, so the remark is the only sign.
  const partial = [{ type: 'node', id: 1, lat: 45.1, lon: 14.3, tags: { amenity: 'dive_centre', name: 'Harbour Divers' } }];
  const run = runOn({ elements: partial, remark: 'runtime error: Query timed out in "query" at line 3' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /runtime error/);
});

test('an empty answer fails the run instead of reporting an empty OSM', () => {
  for (const response of [{}, { elements: [] }]) {
    const run = runOn(response);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Overpass/);
  }
});

test('an element without coordinates is counted as skipped, not fatal', () => {
  const run = runOn({
    elements: [
      { type: 'way', id: 1, tags: { amenity: 'dive_centre', name: 'No Centre Point' } },
      { type: 'node', id: 2, lat: 45.1, lon: 14.3, tags: { amenity: 'dive_centre', name: 'Harbour Divers' } },
    ],
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /skipped \(no coordinates\): 1/);
  assert.match(run.stdout, /centres: 1\b/);
});

test('a site counts as from dive-links.com wherever the source tag names it', () => {
  const site = (id, source) => ({ type: 'node', id, lat: 47, lon: 13, tags: { 'scuba_diving:divespot': 'yes', name: `Spot ${id}`, source } });
  const run = runOn({ elements: [site(1, 'www.dive-links.com'), site(2, 'ENDA SeeDABa;www.dive-links.com'), site(3, 'http://www.dive-links.com/x'), site(4, 'survey')] });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /of which from dive-links\.com: 3\b/);
});

test('--input without a file fails with a reason, not a stack trace', () => {
  const run = spawnSync(process.execPath, [MEASURE, '--input'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /--input needs a file/);
});

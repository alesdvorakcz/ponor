// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Invented results only (testing.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { detailsDiffer, detailsRow, factRows, layersStale, noteRows, readResults } from './research.mjs';
import { result } from './testing.mjs';

const dirWith = (files) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'catalogue-research-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return dir;
};

test('readResults reads every result in the folder', () => {
  const dir = dirWith({
    'osm_node_1.json': JSON.stringify(result()),
    'osm_node_2.json': JSON.stringify(result({ key: 'osm:node/2' })),
    'notes.txt': 'not a result',
  });
  assert.deepEqual(readResults(dir).map((r) => r.key).sort(), ['osm:node/1', 'osm:node/2']);
});

test('readResults rejects a file that breaks the schema, naming it', () => {
  const dir = dirWith({ 'osm_node_1.json': JSON.stringify(result()), 'osm_node_3.json': '{ "key": 1 }' });
  assert.throws(() => readResults(dir), /osm_node_3\.json/);
});

test('readResults rejects a file that is not JSON, naming it', () => {
  const dir = dirWith({ 'osm_node_4.json': '{ half' });
  assert.throws(() => readResults(dir), /osm_node_4\.json/);
});

test('readResults of a folder that is not there is no results', () => {
  assert.deepEqual(readResults(path.join(tmpdir(), 'catalogue-no-such-folder-76')), []);
});

test('detailsRow is the details plus the two stamps', () => {
  const row = detailsRow(result());
  assert.equal(row.current, 'mild');
  assert.deepEqual(row.best_months, [6, 7, 8]);
  assert.equal(row.researched_at, '2026-12-01T12:00:00.000Z');
  assert.equal(row.research_version, 1);
});

test('detailsDiffer: nothing stored, the same row, a changed hazard', () => {
  const row = detailsRow(result());
  assert.equal(detailsDiffer(null, row), true);
  assert.equal(detailsDiffer(structuredClone(row), row), false);
  const stored = structuredClone(row);
  stored.researched_at = '2026-12-01T12:00:00Z'; // the database's spelling of the same moment
  assert.equal(detailsDiffer(stored, row), false);
  const changed = structuredClone(row);
  changed.hazards = [{ text: 'Boats overhead.', sources: [1] }];
  assert.equal(detailsDiffer(changed, row), true);
});

test('factRows keep the fact id and whether it is published', () => {
  const unpublished = result({
    facts: [{ ...result().facts[0], id: 'f7', published: false, unpublished_because: 'single_directory' }],
  });
  const [fact] = factRows(unpublished);
  assert.equal(fact.fact_key, 'f7');
  assert.equal(fact.published, false);
  assert.equal(fact.unpublished_because, 'single_directory');
  assert.equal(fact.scope, 'site');
  assert.equal(fact.source.url, 'https://example.org/a');
  assert.equal(fact.research_version, 1);
  assert.equal(fact.researched_at, '2026-12-01T12:00:00.000Z');
});

test('noteRows say which research wrote them', () => {
  assert.deepEqual(noteRows(result()), [
    { kind: 'identity', note: 'The sources describe this place.', research_version: 1, researched_at: '2026-12-01T12:00:00.000Z' },
  ]);
});

test('layersStale: nothing stored, the same stamps, a newer research', () => {
  const r = result();
  assert.equal(layersStale(undefined, r), true);
  assert.equal(layersStale({ researched_at: '2026-12-01T12:00:00Z', research_version: 1 }, r), false);
  assert.equal(layersStale({ researched_at: '2026-11-01T12:00:00Z', research_version: 1 }, r), true);
  assert.equal(layersStale({ researched_at: '2026-12-01T12:00:00Z', research_version: 2 }, r), true);
});

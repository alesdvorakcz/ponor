// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { planRegions, readRegions } from './regions.mjs';

const file = (content) => {
  const at = path.join(mkdtempSync(path.join(tmpdir(), 'catalogue-regions-')), 'regions.json');
  writeFileSync(at, content);
  return at;
};

test('readRegions reads the list, and refuses what is not one', () => {
  assert.deepEqual(readRegions(file('[{"id":"r1","name":"Malta","countries":["MT"]}]')), [
    { id: 'r1', name: 'Malta', countries: ['MT'] },
  ]);
  assert.throws(() => readRegions(file('{}')), /regions\.json/);
  assert.throws(() => readRegions(file('[{"name":"No id"}]')), /regions\.json/);
});

test('readRegions of a missing file is an empty list', () => {
  assert.deepEqual(readRegions(path.join(tmpdir(), 'catalogue-no-such-76', 'regions.json')), []);
});

const stored = (entries) => new Map(entries.map(([id, name, countries, deleted_at = null]) => [id, { name, countries, deleted_at }]));

test('planRegions: new, the same, renamed', () => {
  const plan = planRegions(
    [
      { id: 'a', name: 'Malta', countries: ['MT'] },
      { id: 'b', name: 'Red Sea', countries: ['EG', 'SD'] },
      { id: 'c', name: 'Istria', countries: ['HR'] },
    ],
    stored([
      ['b', 'Red Sea', ['EG', 'SD']],
      ['c', 'Istra', ['HR']],
    ]),
    new Set(),
  );
  assert.deepEqual(
    plan.upserts.map((r) => r.id),
    ['a', 'c'],
  );
  assert.deepEqual(plan.retire, []);
});

test('planRegions: gone from the file — retired when unused, listed when a place points at it', () => {
  const plan = planRegions(
    [],
    stored([
      ['x', 'Old', []],
      ['y', 'Used', []],
      ['z', 'Retired already', [], '2026-12-01T00:00:00Z'],
    ]),
    new Set(['y']),
  );
  assert.deepEqual(plan.upserts, []);
  assert.deepEqual(plan.retire, ['x']);
  assert.deepEqual(plan.stillReferenced, ['y']);
});

test('planRegions: a retired region back in the file comes back', () => {
  const plan = planRegions([{ id: 'z', name: 'Back', countries: [] }], stored([['z', 'Back', [], '2026-12-01T00:00:00Z']]), new Set());
  assert.deepEqual(plan.upserts, [{ id: 'z', name: 'Back', countries: [] }]);
});

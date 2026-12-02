// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { planRegions, readRegions, regionRefsAfter } from './regions.mjs';

const file = (content) => {
  const at = path.join(mkdtempSync(path.join(tmpdir(), 'catalogue-regions-')), 'regions.json');
  writeFileSync(at, content);
  return at;
};

const R1 = '019ad000-0000-7000-8000-0000000000a1';

test('readRegions reads the list, and refuses what is not one', () => {
  assert.deepEqual(readRegions(file(`[{"id":"${R1}","name":"Malta","countries":["MT"]}]`)), [
    { id: R1, name: 'Malta', countries: ['MT'] },
  ]);
  assert.throws(() => readRegions(file('{}')), /regions\.json/);
  assert.throws(() => readRegions(file('[{"name":"No id"}]')), /regions\.json/);
});

test('readRegions refuses an id that is not a lower-case UUID, naming it', () => {
  assert.throws(() => readRegions(file(`[{"id":"${R1.toUpperCase()}","name":"Malta","countries":[]}]`)), new RegExp(R1.toUpperCase()));
  assert.throws(() => readRegions(file('[{"id":"malta","name":"Malta","countries":[]}]')), /malta/);
});

test('readRegions refuses a missing file: a research repo without one is the wrong folder', () => {
  assert.throws(() => readRegions(path.join(tmpdir(), 'catalogue-no-such-76', 'regions.json')), /regions\.json/);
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

test('regionRefsAfter: what sites will point at once the plan is written, divers’ places included', () => {
  const state = {
    places: new Map([
      ['s1', { table: 'dive_sites', values: { region_id: 'r-old' } }],
      ['s2', { table: 'dive_sites', values: { region_id: 'r-kept' } }],
      ['c1', { table: 'dive_centers', values: {} }],
    ]),
    foreignRegionRefs: new Set(['r-diver']),
  };
  const plan = {
    inserts: [{ table: 'dive_sites', id: 's3', values: { region_id: 'r-new' } }],
    updates: [{ table: 'dive_sites', id: 's1', values: { region_id: null } }],
  };
  assert.deepEqual([...regionRefsAfter(plan, state)].sort(), ['r-diver', 'r-kept', 'r-new']);
});

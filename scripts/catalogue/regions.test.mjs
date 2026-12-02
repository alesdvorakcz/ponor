// Run with `node --test 'scripts/catalogue/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { planRegions, readRegions, regionAt, regionRefsAfter } from './regions.mjs';

const file = (content) => {
  const at = path.join(mkdtempSync(path.join(tmpdir(), 'catalogue-regions-')), 'regions.json');
  writeFileSync(at, content);
  return at;
};

const R1 = '019ad000-0000-7000-8000-0000000000a1';

test('readRegions reads the list, and refuses what is not one', () => {
  assert.deepEqual(readRegions(file(`[{"id":"${R1}","name":"Malta","countries":["MT"]}]`)), [
    { id: R1, name: 'Malta', countries: ['MT'], areas: [] },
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

const withAreas = (areas) => file(JSON.stringify([{ id: R1, name: 'Red Sea', countries: ['EG'], areas }]));

test('readRegions keeps the areas, and refuses one that could not hold a place, naming the region', () => {
  const areas = [{ box: [12.5, 32.3, 30.2, 43.5] }, { circle: [27.5, 34, 40], countries: ['EG', null] }];
  assert.deepEqual(readRegions(withAreas(areas))[0].areas, areas);
  for (const bad of [
    'all of it',
    [{}],
    [{ box: [12.5, 32.3, 30.2] }],
    [{ box: [12.5, 32.3, 30.2, '43.5'] }],
    [{ box: [30.2, 32.3, 12.5, 43.5] }], // south and north the wrong way round
    [{ box: [12.5, 43.5, 30.2, 32.3] }], // west and east the wrong way round
    [{ box: [12.5, 32.3, 95, 43.5] }], // past the pole: latitude and longitude swapped
    [{ circle: [27.5, 34, 0] }],
    [{ box: [1, 1, 2, 2], circle: [1, 1, 1] }],
    [{ box: [1, 1, 2, 2], countries: 'EG' }],
    [{ box: [1, 1, 2, 2], countries: [] }],
    [{ box: [1, 1, 2, 2], countries: ['EGY'] }],
  ]) {
    assert.throws(() => readRegions(withAreas(bad)), /regions\.json: Red Sea/, JSON.stringify(bad));
  }
});

test('readRegions refuses a key it does not know, in a region or an area: a typo would read as a wider area', () => {
  // `country` for `countries`: the limit would be lost and the box would hold every country's places.
  assert.throws(() => readRegions(withAreas([{ box: [45, 5, 48, 16], country: ['AT'] }])), /Red Sea.*country/);
  // `area` for `areas`: the region would hold nothing.
  const list = [{ id: R1, name: 'Red Sea', countries: ['EG'], area: [{ box: [12, 32, 30, 44] }] }];
  assert.throws(() => readRegions(file(JSON.stringify(list))), /Red Sea.*area/);
});

test('readRegions refuses a circle too large to be kilometres', () => {
  assert.throws(() => readRegions(withAreas([{ circle: [47, 9, 38000] }])), /Red Sea.*circle/); // 38 km in metres
  assert.equal(readRegions(withAreas([{ circle: [47, 9, 300] }])).length, 1);
});

test('readRegions says which country code is wrong, and not that the area is', () => {
  assert.throws(() => readRegions(withAreas([{ box: [1, 1, 2, 2], countries: ['EGY'] }])), (error) => {
    assert.match(error.message, /Red Sea.*EGY/);
    assert.doesNotMatch(error.message, /box|circle/);
    return true;
  });
});

test('readRegions refuses countries of a region that are not a list of two-letter codes', () => {
  const withCountries = (countries) => file(JSON.stringify([{ id: R1, name: 'Red Sea', countries }]));
  for (const bad of ['AT', ['EGY'], ['at'], [null], [7], { 0: 'AT' }]) {
    assert.throws(() => readRegions(withCountries(bad)), /Red Sea.*countr/, JSON.stringify(bad));
  }
  assert.deepEqual(readRegions(withCountries([]))[0].countries, []);
  assert.deepEqual(readRegions(withCountries(['EG', 'SD']))[0].countries, ['EG', 'SD']);
});

test('readRegions refuses an id used twice, naming it', () => {
  const twice = [
    { id: R1, name: 'Red Sea', countries: ['EG'] },
    { id: R1, name: 'Gulf of Aden', countries: ['DJ'] },
  ];
  assert.throws(() => readRegions(file(JSON.stringify(twice))), new RegExp(`${R1}.*(Red Sea|Gulf of Aden)`));
});

test('readRegions says in one line that the file is not JSON', () => {
  assert.throws(() => readRegions(file('[{]')), (error) => {
    assert.match(error.message, /^regions\.json: not JSON/);
    assert.equal(error.message.includes('\n'), false);
    return true;
  });
});

const region = (id, ...areas) => ({ id, name: id, countries: [], areas });
const at = (latitude, longitude) => ({ latitude, longitude });

test('regionAt: inside a box, its edge included, and outside it', () => {
  const list = [region('red', { box: [12, 32, 30, 44] })];
  assert.equal(regionAt(list, at(27.8, 33.9), 'EG'), 'red');
  assert.equal(regionAt(list, at(30, 44), 'SA'), 'red');
  assert.equal(regionAt(list, at(30.01, 40), 'SA'), null);
  assert.equal(regionAt(list, at(20, 31.9), 'SD'), null);
});

test('regionAt: a circle is measured in kilometres on the ground, not in degrees', () => {
  // One degree of longitude is 111 km on the equator and 56 km at 60° north.
  const list = [region('north', { circle: [60, 10, 60] })];
  assert.equal(regionAt(list, at(60, 11), 'NO'), 'north');
  assert.equal(regionAt(list, at(61, 10), 'NO'), null);
});

test('regionAt: the first region in the list whose area holds the place', () => {
  const small = region('small', { circle: [47.6, 9.3, 38] });
  const large = region('large', { box: [45, 5, 48, 16] });
  assert.equal(regionAt([small, large], at(47.6, 9.3), 'CH'), 'small');
  assert.equal(regionAt([large, small], at(47.6, 9.3), 'CH'), 'large');
});

test('regionAt: an area limited to countries holds only their places; null means no country', () => {
  const list = [region('sea', { box: [54, 13, 56, 20], countries: ['DK', null] })];
  assert.equal(regionAt(list, at(55, 14), 'DK'), 'sea');
  assert.equal(regionAt(list, at(55, 14), null), 'sea');
  assert.equal(regionAt(list, at(55, 14), 'PL'), null);
});

test('regionAt: a region without areas, and an empty list, hold nothing', () => {
  assert.equal(regionAt([region('named only')], at(0, 0), null), null);
  assert.equal(regionAt([], at(0, 0), null), null);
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

test('regionRefsAfter: a deleted or merged place keeps no region on the list', () => {
  const state = {
    places: new Map([
      ['s1', { table: 'dive_sites', values: { region_id: 'r-deleted', status: 'active' }, deleted_at: new Date(0) }],
      ['s2', { table: 'dive_sites', values: { region_id: 'r-merged', status: 'merged' }, deleted_at: null }],
      ['s3', { table: 'dive_sites', values: { region_id: 'r-hidden', status: 'hidden' }, deleted_at: null }],
    ]),
    foreignRegionRefs: new Set(),
  };
  assert.deepEqual([...regionRefsAfter({ inserts: [], updates: [] }, state)], ['r-hidden']);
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

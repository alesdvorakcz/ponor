import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FIELDS, pickValues } from './values.mjs';

const src = (n, url, kind = 'article') => [n, { n, url, kind }];
const fact = (id, field, value, source, scope = 'site') => ({ id, field, value, scope, source, evidence: 'q' });

const sources = new Map([
  src(1, 'https://a.com/x'),
  src(2, 'https://www.b.org/x'),
  src(3, 'https://c.net/x'),
  src(4, 'https://c.net/y'),
  src(5, 'https://d.com/x', 'wikipedia'),
  src(6, 'https://e.com/x', 'dive_centre'),
  src(7, 'https://f.com/x', 'official'),
]);

test('most publishers win; two pages of one site count once', () => {
  const { values, variants } = pickValues(
    [
      fact('a', 'max_depth_m', 30, 1),
      fact('b', 'max_depth_m', 30, 2),
      fact('c', 'max_depth_m', 35, 3),
      fact('d', 'max_depth_m', 35, 4),
    ],
    sources,
  );
  assert.equal(values.max_depth_m, 30);
  assert.deepEqual(variants, [
    { field: 'max_depth_m', values: [{ value: 30, sources: [1, 2] }, { value: 35, sources: [3, 4] }] },
  ]);
});

test('a tie on max depth goes deeper, on visibility lower', () => {
  const { values } = pickValues(
    [
      fact('a', 'max_depth_m', 20, 1),
      fact('b', 'max_depth_m', 30, 2),
      fact('c', 'visibility_max_m', 10, 1),
      fact('d', 'visibility_max_m', 20, 2),
      fact('e', 'water_temp_min_c', 8, 1),
      fact('f', 'water_temp_min_c', 12, 2),
      fact('g', 'min_depth_m', 3, 1),
      fact('h', 'min_depth_m', 5, 2),
    ],
    sources,
  );
  assert.equal(values.max_depth_m, 30);
  assert.equal(values.visibility_max_m, 10);
  assert.equal(values.water_temp_min_c, 8);
  assert.equal(values.min_depth_m, 5);
});

test('numbers compare after rounding to 0.1', () => {
  const { values, variants } = pickValues(
    [fact('a', 'max_depth_m', 30.04, 1), fact('b', 'max_depth_m', 30.0, 2)],
    sources,
  );
  assert.equal(values.max_depth_m, 30);
  assert.deepEqual(variants, []);
});

test('site facts beat area facts, which still show as variants', () => {
  const { values, variants } = pickValues(
    [
      fact('a', 'visibility_max_m', 15, 1, 'site'),
      fact('b', 'visibility_max_m', 30, 2, 'area'),
      fact('c', 'visibility_max_m', 30, 3, 'area'),
    ],
    sources,
  );
  assert.equal(values.visibility_max_m, 15);
  assert.deepEqual(variants, [
    { field: 'visibility_max_m', values: [{ value: 15, sources: [1] }, { value: 30, sources: [2, 3] }] },
  ]);
});

test('area facts decide when there are no site facts', () => {
  const { values } = pickValues([fact('a', 'visibility_max_m', 30, 2, 'area')], sources);
  assert.equal(values.visibility_max_m, 30);
});

test('an osm source is the publisher openstreetmap.org whatever its url', () => {
  const s = new Map([src(1, 'https://example.com/a', 'osm'), src(2, 'https://other.org/a', 'osm'), src(3, 'https://z.com/a')]);
  const { values } = pickValues(
    [fact('a', 'max_depth_m', 10, 1), fact('b', 'max_depth_m', 10, 2), fact('c', 'max_depth_m', 40, 3)],
    s,
  );
  // 10 comes from one publisher (osm) and 40 from one: tie, deeper wins.
  assert.equal(values.max_depth_m, 40);
  const t = pickValues([fact('a', 'max_depth_m', 10, 1), fact('b', 'max_depth_m', 40, 3), fact('c', 'max_depth_m', 40, 3)], s);
  assert.equal(t.values.max_depth_m, 40);
});

test('current ties go to the stronger word; variants are alphabetical', () => {
  const { values, variants } = pickValues(
    [fact('a', 'current', 'mild', 1), fact('b', 'current', 'variable', 2), fact('c', 'current', 'strong', 3)],
    sources,
  );
  assert.equal(values.current, 'strong');
  assert.deepEqual(variants[0].values.map((v) => v.value), ['mild', 'strong', 'variable']);
});

test('a tied water body is left empty; a clear one is kept', () => {
  assert.equal(
    pickValues([fact('a', 'water_body', 'lake', 1), fact('b', 'water_body', 'quarry', 2)], sources).values.water_body,
    null,
  );
  assert.equal(
    pickValues([fact('a', 'water_body', 'lake', 1), fact('b', 'water_body', 'lake', 2), fact('c', 'water_body', 'quarry', 3)], sources)
      .values.water_body,
    'lake',
  );
});

test('sunk year tie: Wikipedia beats a dive centre, then the earlier year', () => {
  assert.equal(
    pickValues([fact('a', 'wreck_sunk_year', 1912, 6), fact('b', 'wreck_sunk_year', 1914, 5)], sources).values
      .wreck_sunk_year,
    1914,
  );
  assert.equal(
    pickValues([fact('a', 'wreck_sunk_year', 1914, 1), fact('b', 'wreck_sunk_year', 1912, 2)], sources).values
      .wreck_sunk_year,
    1912,
  );
  // The best kind among a value's sources counts: official outranks wikipedia.
  assert.equal(
    pickValues(
      [fact('a', 'wreck_sunk_year', 1914, 5), fact('b', 'wreck_sunk_year', 1912, 6), fact('c', 'wreck_sunk_year', 1912, 7)],
      sources,
    ).values.wreck_sunk_year,
    1912,
  );
});

test('sets are the union of the deciding scope, sorted, with no variants', () => {
  const { values, variants } = pickValues(
    [
      fact('a', 'best_months', 9, 1),
      fact('b', 'best_months', 6, 2),
      fact('c', 'best_months', 12, 3, 'area'),
      fact('d', 'site_types', 'wreck', 1),
      fact('e', 'site_types', 'reef', 2, 'area'),
      fact('f', 'entry', 'boat', 1, 'area'),
      fact('g', 'entry', 'shore', 2, 'area'),
    ],
    sources,
  );
  assert.deepEqual(values.best_months, [6, 9]);
  assert.deepEqual(values.site_types, ['wreck']);
  assert.deepEqual(values.entry, ['boat', 'shore']);
  assert.deepEqual(variants, []);
});

test('values has every number, word and set field; empty ones are null or []', () => {
  const { values, variants } = pickValues([], sources);
  for (const f of [...FIELDS.number, ...FIELDS.word]) assert.equal(values[f], null, f);
  for (const f of FIELDS.set) assert.deepEqual(values[f], [], f);
  for (const f of [...FIELDS.verdict, ...FIELDS.text]) assert.equal(f in values, false, f);
  assert.deepEqual(variants, []);
});

test('variants follow FIELDS order, sources are ascending and deduplicated', () => {
  const { variants } = pickValues(
    [
      fact('a', 'current', 'mild', 2),
      fact('b', 'current', 'strong', 1),
      fact('c', 'max_depth_m', 30, 2),
      fact('d', 'max_depth_m', 30, 2),
      fact('e', 'max_depth_m', 30, 1),
      fact('f', 'max_depth_m', 20, 3),
    ],
    sources,
  );
  assert.deepEqual(variants.map((v) => v.field), ['max_depth_m', 'current']);
  assert.deepEqual(variants[0].values, [{ value: 20, sources: [3] }, { value: 30, sources: [1, 2] }]);
});

test('facts citing an unknown source are dropped before scope is chosen', () => {
  const { values } = pickValues(
    [
      fact('a', 'max_depth_m', 99, 99, 'site'),
      fact('b', 'max_depth_m', 20, 1, 'area'),
      fact('c', 'site_types', 'wreck', 99, 'site'),
      fact('d', 'site_types', 'reef', 1, 'area'),
    ],
    sources,
  );
  assert.equal(values.max_depth_m, 20);
  assert.deepEqual(values.site_types, ['reef']);
});

// ---- review of PR #101 ------------------------------------------------------------------------

test('a minimum picked above its maximum is dropped; its values stay as variants', () => {
  const { values, variants } = pickValues(
    [
      fact('a', 'min_depth_m', 5, 1),
      fact('b', 'max_depth_m', 20, 1),
      fact('c', 'min_depth_m', 25, 2),
      fact('d', 'max_depth_m', 20, 3),
      fact('e', 'visibility_min_m', 15, 1),
      fact('f', 'visibility_max_m', 10, 2),
      fact('g', 'water_temp_min_c', 20, 1),
      fact('h', 'water_temp_max_c', 18, 2),
    ],
    sources,
  );
  assert.equal(values.max_depth_m, 20);
  assert.equal(values.min_depth_m, null);
  assert.equal(values.visibility_max_m, 10);
  assert.equal(values.visibility_min_m, null);
  assert.equal(values.water_temp_max_c, 18);
  assert.equal(values.water_temp_min_c, null);
  assert.deepEqual(variants.find((v) => v.field === 'min_depth_m').values.map((v) => v.value), [5, 25]);
});

test('a minimum equal to its maximum, or with no maximum, stays', () => {
  const { values } = pickValues(
    [fact('a', 'min_depth_m', 12, 1), fact('b', 'max_depth_m', 12, 1), fact('c', 'visibility_min_m', 15, 1)],
    sources,
  );
  assert.equal(values.min_depth_m, 12);
  assert.equal(values.max_depth_m, 12);
  assert.equal(values.visibility_min_m, 15);
  assert.equal(values.visibility_max_m, null);
});

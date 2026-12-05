// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Invented results only (testing.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { DETAIL_TYPES } from './db.mjs';
import { detailsDiffer, detailsRow, factRows, fieldSourcesOf, layersStale, noteRows, readResults } from './research.mjs';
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

/** A fact of the invented result's shape, with its own id, field, source number and publication. */
const fact = (id, field, n, published = true) => ({
  ...result().facts[0],
  id,
  field,
  source: { ...result().facts[0].source, n },
  published,
  unpublished_because: published ? null : 'single_directory',
});

test('fieldSourcesOf: the description’s, each published fact’s field, and the basis facts’ for suitable_for', () => {
  const researched = result({
    compact: { ...result().compact, description: { text: 'A wreck on sand.', sources: [1, 2, 4] }, suitable_for_basis: ['f2', 'f5'] },
    facts: [
      fact('f1', 'max_depth_m', 3),
      fact('f2', 'max_depth_m', 1),
      fact('f3', 'max_depth_m', 3),
      fact('f4', 'current', 2),
      fact('f5', 'hazard', 2),
      fact('f6', 'current', 5, false),
      fact('f7', 'visibility_min_m', 6, false),
    ],
  });
  assert.deepEqual(fieldSourcesOf(researched), {
    description: [1, 2, 4],
    max_depth_m: [1, 3],
    current: [2],
    hazard: [2],
    suitable_for: [1, 2],
  });
});

test('fieldSourcesOf: no description sources and no basis leave both keys out; an unpublished basis fact gives nothing', () => {
  const bare = result({
    compact: { ...result().compact, description: null, suitable_for: null, suitable_for_basis: [] },
    facts: [fact('f1', 'current', 2)],
  });
  assert.deepEqual(fieldSourcesOf(bare), { current: [2] });
  const empty = result({
    compact: { ...result().compact, description: { text: 'Text.', sources: [] }, suitable_for_basis: ['f9'] },
    facts: [fact('f9', 'hazard', 3, false)],
  });
  assert.deepEqual(fieldSourcesOf(empty), {});
});

test('detailsRow carries the field sources', () => {
  const r = result();
  assert.deepEqual(detailsRow(r).field_sources, fieldSourcesOf(r));
  assert.deepEqual(detailsRow(r).field_sources, { description: [1], max_depth_m: [1], suitable_for: [1] });
});

test('detailsRow leaves out only the sources of compact columns whose value on the place is not research’s', () => {
  const researched = result({
    compact: { ...result().compact, suitable_for_basis: ['f1'] },
    facts: [fact('f1', 'max_depth_m', 1), fact('f2', 'alt_name', 2), fact('f3', 'current', 3), fact('f4', 'difficulty_wording', 4)],
  });
  const asked = [];
  const row = detailsRow(researched, (column) => {
    asked.push(column);
    return column === 'max_depth_m';
  });
  assert.deepEqual(row.field_sources, { max_depth_m: [1], current: [3], difficulty_wording: [4] });
  assert.deepEqual(asked.sort(), ['alt_names', 'description', 'max_depth_m', 'suitable_for']);
});

test('a detail row read back through its columns is the row the import plans: no rewrite on every run', () => {
  const row = detailsRow(result());
  // `readState` reads back only the columns DETAIL_TYPES names: this proves it names every key `detailsRow`
  // writes (that pg reads jsonb back as an equal value is db.test.mjs's, against a real database).
  const stored = Object.fromEntries(Object.keys(DETAIL_TYPES).map((column) => [column, structuredClone(row[column])]));
  assert.equal(detailsDiffer(stored, row), false);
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

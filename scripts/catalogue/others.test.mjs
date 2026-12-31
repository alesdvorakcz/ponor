// Run with `node --test 'scripts/catalogue/*.test.mjs'`. Every place here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { appendLines } from './jsonl.mjs';
import { buildOthers, readOthers, withPage, writeableOthers } from './others.mjs';

const A = '01a2c65d-0000-7000-8000-00000000000a';
const B = '01a2c65d-0000-7000-8000-00000000000b';
const C = '01a2c65d-0000-7000-8000-00000000000c';
const row = (over = {}) => ({
  id: A,
  source: 'wikidata',
  source_id: 'wikidata_Q1',
  name: 'Kelpstone',
  lat: 10,
  lon: 20,
  page: 'https://example.org/Q1',
  read_at: '2026-12-30',
  ...over,
});
const file = (...lines) => {
  const at = path.join(mkdtempSync(path.join(tmpdir(), 'others-')), 'other-places.jsonl');
  writeFileSync(at, lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n') + '\n');
  return at;
};

test('readOthers gives the rows as they stand, and none for a file that is not there', () => {
  assert.deepEqual(readOthers(file(row(), row({ id: B, source_id: 'wikidata_Q2' }))), [row(), row({ id: B, source_id: 'wikidata_Q2' })]);
  assert.deepEqual(readOthers('/no/such/other-places.jsonl'), []);
});

test('readOthers stops at a row it cannot trust, and names its line', () => {
  const second = (over) => file(row(), row({ id: B, source_id: 'wikidata_Q2', ...over }));
  assert.throws(() => readOthers(second({ source: 'osm' })), /line 2: source/);
  assert.throws(() => readOthers(second({ source: 'elsewhere' })), /line 2: source/);
  assert.throws(() => readOthers(second({ id: 'kelpstone' })), /line 2: id/);
  assert.throws(() => readOthers(second({ source_id: '' })), /line 2: source_id/);
  assert.throws(() => readOthers(second({ name: ' ' })), /line 2: name/);
  assert.throws(() => readOthers(second({ lat: 91 })), /line 2: lat/);
  assert.throws(() => readOthers(second({ lon: '20' })), /line 2: lon/);
  assert.throws(() => readOthers(second({ page: 'example.org' })), /line 2: page/);
  assert.throws(() => readOthers(second({ read_at: 'yesterday' })), /line 2: read_at/);
  assert.throws(() => readOthers(file(row(), '{"id":')), /line 2: not JSON/);
});

test('readOthers refuses a place, or a source’s own id, that is there twice', () => {
  assert.throws(() => readOthers(file(row(), row({ source_id: 'wikidata_Q2' }))), /line 2: id .* is on line 1 too/);
  assert.throws(() => readOthers(file(row(), row({ id: B }))), /line 2: wikidata wikidata_Q1 is on line 1 too/);
  assert.throws(() => readOthers(file('', row(), '', row({ id: B }))), /line 4: wikidata wikidata_Q1 is on line 2 too/);
  // Two catalogues may use one id for two places.
  assert.equal(readOthers(file(row(), row({ id: B, source: 'fknms' }))).length, 2);
});

const pilots = {
  submersion: {
    sites: [
      { queue_key: `site:${A}`, name: 'Kelpstone', lat: 10, lon: 20, submersion_id: 'wikidata_Q1', source: 'wikidata', source_ref: 'https://example.org/Q1' },
      { queue_key: `site:${B}`, name: 'Stone Gate', lat: 11, lon: 21, submersion_id: 'research_xa_stone_gate', source: 'research', source_ref: 'https://example.org/sites.json' },
    ],
  },
  positions: {
    sites: [
      {
        name: 'Lone Rock',
        queue_key: `site:${C}`,
        positions: [
          { lat: 30.5, lon: 40.5, url: 'https://far.example/rock', ok: true },
          { lat: 30, lon: 40, url: 'https://unread.example/rock', ok: false },
          { lat: 30.0001, lon: 40, url: 'https://near.example/rock', ok: true },
        ],
      },
      { name: 'Known already', queue_key: null, positions: [] },
      { name: 'Never placed', positions: [] },
    ],
  },
  queue: [{ key: `site:${C}`, name: 'Lone Rock', lat: 30, lon: 40 }],
};

test('withPage numbers the page after the last source, where research left a number out', () => {
  const read = { details: { sources: [{ n: 1, url: 'https://a.example/' }, { n: 5, url: 'https://b.example/' }] } };
  assert.deepEqual(withPage(read, row({ source: 'page', page: 'https://club.example/x' })).details.sources.map(({ n }) => n), [1, 5, 6]);
  assert.equal(withPage(read, row()), read, 'a source with a credit of its own adds none');
  assert.equal(withPage(read, row({ page: 'https://b.example/' }), true), read);
});

test('buildOthers takes a catalogue’s word for its source, and its own id of the place', () => {
  const rows = buildOthers(pilots, '2026-12-30');
  assert.deepEqual(rows[0], row());
  assert.deepEqual(rows[1], {
    id: B,
    source: 'submersion',
    source_id: 'research_xa_stone_gate',
    name: 'Stone Gate',
    lat: 11,
    lon: 21,
    page: 'https://example.org/sites.json',
    read_at: '2026-12-30',
  });
});

test('buildOthers names the page a quoted position is from: the nearest to the pin whose quote was found', () => {
  assert.deepEqual(buildOthers(pilots, '2026-12-30')[2], {
    id: C,
    source: 'page',
    source_id: C,
    name: 'Lone Rock',
    lat: 30,
    lon: 40,
    page: 'https://near.example/rock',
    read_at: '2026-12-30',
  });
});

test('buildOthers stops at a place it can give no pin or no page', () => {
  assert.throws(() => buildOthers({ ...pilots, queue: [] }, '2026-12-30'), /Lone Rock is not in the queue/);
  const unread = { sites: [{ ...pilots.positions.sites[0], positions: [{ lat: 30, lon: 40, url: 'https://x.example', ok: false }] }] };
  assert.throws(() => buildOthers({ ...pilots, positions: unread }, '2026-12-30'), /no page gives Lone Rock/);
  const other = { sites: [{ ...pilots.submersion.sites[0], source: 'somebody' }] };
  assert.throws(() => buildOthers({ ...pilots, submersion: other }, '2026-12-30'), /source/);
});

test('appendLines starts a line of its own, also after one that has no end', () => {
  const at = file(row());
  writeFileSync(at, JSON.stringify(row()));
  appendLines(at, [row({ id: B, source_id: 'wikidata_Q2' }), row({ id: C, source_id: 'wikidata_Q3' })]);
  assert.deepEqual(readOthers(at).map(({ id }) => id), [A, B, C]);
});

test('writeableOthers keeps the lines there are and adds only the new places', () => {
  const held = [row({ name: 'Corrected by hand' })];
  assert.deepEqual(writeableOthers(held, buildOthers(pilots, '2026-12-30')).map(({ id, name }) => [id, name]), [
    [B, 'Stone Gate'],
    [C, 'Lone Rock'],
  ]);
});

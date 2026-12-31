import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RESEARCH_VERSION, assemble, copyGuard, readUnreadable, schemaErrors, validateTexts } from './finish.mjs';
import { NUMBER_BOUNDS } from './values.mjs';

const entry = { key: 'osm:node/42', name: 'Test Wreck', lat: 1, lon: 2, kind: 'wreck', tier: 1, from_dive_links: false, tags: { name: 'Test Wreck' } };

const source = (n, url, extra = {}) => ({ n, url, final_url: url, title: `T${n}`, publisher: `P${n}`, kind: 'article', read_at: '2026-11-30', ...extra });
const fact = (id, field, value, n, published = true, extra = {}) => ({
  id, field, value, scope: 'site', source: n, evidence: `evidence for ${id}`, evidence_check: published ? 'found' : 'not_found',
  published, unpublished_because: published ? null : 'not_found', ...extra,
});

// Source 2 has no published fact; source 3 is the OSM one, renumbered to 2.
function makeChecked() {
  return {
    key: entry.key,
    entry,
    identity_note: 'same place',
    review_notes: [{ kind: 'identity', note: 'Sources agree on the place.' }],
    effort: { searches: 2, pages_read: 3, pages_unreadable: 1 },
    sources: [
      source(1, 'https://a.example/x', { final_url: 'https://a.example/final' }),
      source(2, 'https://b.example/y', { final_url: null, read_at: null }),
      { n: 3, kind: 'osm', url: 'https://www.openstreetmap.org/node/42', title: 'Test Wreck', publisher: 'OpenStreetMap', read_at: '2026-12-01' },
    ],
    facts: [
      fact('f1', 'max_depth_m', 30, 1),
      fact('f2', 'max_depth_m', 35, 3),
      fact('f3', 'alt_name', 'The Old Wreck', 1),
      fact('f4', 'max_depth_m', 99, 2, false),
      fact('osm1', 'site_types', 'wreck', 3),
    ],
    values: { max_depth_m: 30, min_depth_m: null, site_types: ['wreck'], entry: [], best_months: [3, 4] },
    variants: [{ field: 'max_depth_m', values: [{ value: 30, sources: [1] }, { value: 35, sources: [3] }] }],
    verdict: 'verified',
    notice: null,
  };
}
const goodTexts = () => ({
  description: { text: 'A small wreck resting upright on sand.', sources: [1, 3] },
  history: null,
  highlights: [{ text: 'Schools of fish gather around the bow.', sources: [1] }],
  hazards: [],
  notice_text: null,
  source_level: null,
  suitable_for: 'advanced',
  suitable_for_basis: ['f1'],
  region: null,
  alt_names: ['the old wreck'],
});
const regions = [{ id: 'r1', name: 'Test Coast', countries: ['HR'] }];

test('a text citing a source with no published fact is refused', () => {
  const texts = { ...goodTexts(), hazards: [{ text: 'Strong surge.', sources: [2] }] };
  const errors = validateTexts(texts, makeChecked(), regions);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /hazards\[0\] cites source 2/);
  assert.deepEqual(validateTexts(goodTexts(), makeChecked(), regions), []);
  const uncited = { ...goodTexts(), description: { text: 'No source.', sources: [] } };
  assert.match(validateTexts(uncited, makeChecked(), regions)[0], /at least one source/);
});

test('suitable_for needs a vocabulary word and a basis of published facts', () => {
  const bad = { ...goodTexts(), suitable_for: 'expert', suitable_for_basis: ['f4'] };
  const errors = validateTexts(bad, makeChecked(), regions);
  assert.ok(errors.some((e) => e.includes('suitable_for must be one of')));
  assert.ok(errors.some((e) => e.includes('"f4"')));
  assert.ok(validateTexts({ ...goodTexts(), suitable_for_basis: [] }, makeChecked(), regions).some((e) => e.includes('needs suitable_for_basis')));
});

test('caps: a 601-character description and a seventh hazard are refused', () => {
  const texts = {
    ...goodTexts(),
    description: { text: 'x'.repeat(601), sources: [1] },
    hazards: Array.from({ length: 7 }, (_, i) => ({ text: `Hazard ${i}.`, sources: [1] })),
  };
  const errors = validateTexts(texts, makeChecked(), regions);
  assert.ok(errors.some((e) => e.includes('601 characters')));
  assert.ok(errors.some((e) => e.includes('hazards has 7 entries')));
  const ok = { ...goodTexts(), description: { text: 'x'.repeat(600), sources: [1] } };
  assert.deepEqual(validateTexts(ok, makeChecked(), regions), []);
  const long = { ...goodTexts(), highlights: [{ text: 'y'.repeat(256), sources: [1] }] };
  assert.ok(validateTexts(long, makeChecked(), regions).some((e) => e.includes('highlights[0]')));
});

test('an alt name no published fact gives is refused', () => {
  const errors = validateTexts({ ...goodTexts(), alt_names: ['Something Else'] }, makeChecked(), regions);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Something Else/);
  assert.ok(validateTexts({ ...goodTexts(), alt_names: Array(11).fill('the old wreck') }, makeChecked(), regions).some((e) => e.includes('11 entries')));
});

test('a region id not in regions.json is refused; a proposal becomes a review note', () => {
  assert.ok(validateTexts({ ...goodTexts(), region: { id: 'nope' } }, makeChecked(), regions).some((e) => e.includes('"nope"')));
  assert.deepEqual(validateTexts({ ...goodTexts(), region: { id: 'r1' } }, makeChecked(), regions), []);
  const bad = { ...goodTexts(), region: { proposal: { name: 'Coast', countries: ['hr'] } } };
  assert.ok(validateTexts(bad, makeChecked(), regions).some((e) => e.includes('two-letter')));

  const proposal = { name: 'North Coast', countries: ['HR', 'SI'] };
  const texts = { ...goodTexts(), region: { proposal } };
  assert.deepEqual(validateTexts(texts, makeChecked(), []), []);
  const result = assemble(makeChecked(), texts, { researchedAt: '2026-12-01T10:00:00.000Z', version: RESEARCH_VERSION });
  assert.deepEqual(result.region, { id: null, proposal });
  assert.deepEqual(result.review_notes.at(-1), { kind: 'region', note: 'Proposed region: North Coast (HR, SI)' });
  assert.deepEqual(schemaErrors(result), []);
});

const guardTexts = { description: null, history: null, highlights: [], hazards: [], notice_text: null, source_level: null };

test('the copy guard finds an eight-word run from a page', () => {
  assert.deepEqual(
    copyGuard({ ...guardTexts, description: { text: 'Here the old wooden walkway begins at about seventeen metres and fades.', sources: [1] } }, [], ['an old wooden walkway begins at about seventeen metres deep']),
    ['description: "old wooden walkway begins at about seventeen metres"'],
  );
  assert.deepEqual(
    copyGuard({ ...guardTexts, hazards: [{ text: 'Mind the old wooden walkway begins at about seventeen metres.', sources: [1] }] }, ['old wooden walkway begins at about seventeen metres'], []),
    ['hazards[0]: "old wooden walkway begins at about seventeen metres"'],
  );
});

test('seven shared words pass the copy guard', () => {
  const texts = { ...guardTexts, description: { text: 'The old wooden walkway begins at about seventeen deep.', sources: [1] } };
  assert.deepEqual(copyGuard(texts, ['old wooden walkway begins at about seventeen metres'], ['old wooden walkway begins at about seventeen metres']), []);
});

test('assemble renumbers sources and the result matches schema.json', () => {
  const texts = goodTexts();
  const result = assemble(makeChecked(), texts, { researchedAt: '2026-12-01T10:00:00.000Z', version: RESEARCH_VERSION });
  assert.deepEqual(schemaErrors(result), []);

  // Source 2 has no published fact and goes; the OSM source (3) becomes 2.
  assert.deepEqual(result.details.sources, [
    { n: 1, kind: 'article', url: 'https://a.example/final', title: 'T1', publisher: 'P1', read_at: '2026-11-30' },
    { n: 2, kind: 'osm', url: 'https://www.openstreetmap.org/node/42', title: 'Test Wreck', publisher: 'OpenStreetMap', read_at: '2026-12-01' },
  ]);
  assert.deepEqual(result.compact.description.sources, [1, 2]);
  assert.deepEqual(result.details.variants[0].values.map((v) => v.sources), [[1], [2]]);
  assert.deepEqual(result.compact.suitable_for_basis, ['f1']);
  const f2 = result.facts.find((f) => f.id === 'f2');
  assert.deepEqual(f2.source, { n: 2, kind: 'osm', url: 'https://www.openstreetmap.org/node/42', final_url: null, title: 'Test Wreck', publisher: 'OpenStreetMap', read_at: '2026-12-01' });
  assert.equal(result.facts.find((f) => f.id === 'f1').source.final_url, 'https://a.example/final');
  // Source 2 is only cited by an unpublished fact: it is numbered after the kept ones, so no number repeats.
  assert.equal(result.facts.find((f) => f.id === 'f4').source.n, 3);
  assert.deepEqual(result.osm, { id: 'node/42', name: 'Test Wreck', lat: 1, lon: 2, tags: { name: 'Test Wreck' } });
  assert.equal(result.compact.max_depth_m, 30);
  assert.equal(result.compact.min_depth_m, null);
  assert.deepEqual(result.details.best_months, [3, 4]);
  assert.equal(result.research_version, 1);
  assert.equal(result.researched_at, '2026-12-01T10:00:00.000Z');
  assert.deepEqual(result.compact.alt_names, ['the old wreck']);

  const broken = structuredClone(result);
  broken.details.extra = 1;
  assert.ok(schemaErrors(broken).length > 0);
  const longHazards = structuredClone(result);
  longHazards.details.highlights = Array(7).fill({ text: 'x', sources: [1] });
  assert.ok(schemaErrors(longHazards).length > 0);
});

test('sources with no published fact are numbered after the published ones, uniquely', () => {
  const checked = makeChecked();
  checked.sources = [source(1, 'https://a.example/'), source(2, 'https://b.example/'), source(3, 'https://c.example/')];
  checked.facts = [fact('u1', 'max_depth_m', 5, 1, false), fact('p', 'max_depth_m', 30, 2), fact('u3', 'max_depth_m', 6, 3, false)];
  checked.variants = [];
  const result = assemble(checked, { ...guardTexts, suitable_for: null }, { researchedAt: 'x', version: 1 });
  assert.deepEqual(result.details.sources.map((s) => s.n), [1]);
  assert.equal(result.details.sources[0].url, 'https://b.example/');
  assert.deepEqual(result.facts.map((f) => f.source.n), [2, 1, 3]);
});

// ---- the CLI --------------------------------------------------------------------------------

const script = fileURLToPath(new URL('./finish.mjs', import.meta.url));
const sha1 = (s) => createHash('sha1').update(s).digest('hex');
const PAGE_TEXT = 'The wreck of the Test lies at 30 metres on sand. Visitors report that schools of fish gather around the bow in summer and divers praise the calm water.';

function tempRepo(texts, queueEntry = entry) {
  const repo = mkdtempSync(path.join(tmpdir(), 'finish-'));
  const url = 'https://a.example/';
  mkdirSync(path.join(repo, '.cache', 'pages'), { recursive: true });
  mkdirSync(path.join(repo, 'work'), { recursive: true });
  const page = { url, finalUrl: url, title: 't', readAt: '2026-11-30', kind: 'html', text: PAGE_TEXT };
  writeFileSync(path.join(repo, '.cache', 'pages', `${sha1(url)}.json`), JSON.stringify({ cachedAt: 0, page }));
  writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify(queueEntry) + '\n');
  const draft = {
    key: entry.key,
    identity_note: 'same place',
    review_notes: [],
    sources: [{ n: 1, url, title: 'T1', publisher: 'P1', kind: 'article' }],
    facts: [
      { id: 'f1', field: 'max_depth_m', value: 30, scope: 'site', source: 1, evidence: 'lies at 30 metres on sand' },
      { id: 'f2', field: 'max_depth_m', value: 40, scope: 'site', source: 1, evidence: 'lies at 40 metres on sand' },
    ],
    effort: { searches: 1, pages_read: 1, pages_unreadable: 0 },
  };
  const work = path.join(repo, 'work');
  for (const ext of ['draft', 'checked', 'claim']) writeFileSync(path.join(work, `osm_node_42.${ext}.json`), ext === 'draft' ? JSON.stringify(draft) : '{}');
  writeFileSync(path.join(work, 'osm_node_42.texts.json'), JSON.stringify(texts));
  return repo;
}
const cli = (repo, args = [entry.key]) =>
  spawnSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, PONOR_RESEARCH_DIR: repo } });

const cliTexts = (description) => ({
  description: { text: description, sources: [1] },
  history: null, highlights: [], hazards: [], notice_text: null, source_level: null,
  suitable_for: null, suitable_for_basis: [], region: null, alt_names: [],
});

test('CLI writes the result, removes the work files and prints one line', () => {
  const repo = tempRepo(cliTexts('A wreck on a sandy bed, popular in summer.'));
  const r = cli(repo);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const line = JSON.parse(r.stdout);
  assert.deepEqual({ ...line, uncommitted: null }, { key: entry.key, verdict: 'unclear', published: 1, uncommitted: null });
  assert.equal(r.stdout.trim().split('\n').length, 1);

  const text = readFileSync(path.join(repo, 'sites', 'osm_node_42.json'), 'utf8');
  assert.ok(text.endsWith('}\n'));
  const result = JSON.parse(text);
  assert.deepEqual(schemaErrors(result), []);
  assert.equal(result.compact.max_depth_m, 30);
  assert.equal(result.facts.find((f) => f.id === 'f2').published, false);
  assert.equal(result.details.sources.length, 1);
  for (const ext of ['draft', 'checked', 'texts', 'claim']) assert.equal(existsSync(path.join(repo, 'work', `osm_node_42.${ext}.json`)), false);
});

test('CLI: the copy guard refuses, nothing is written and the work files stay', () => {
  const repo = tempRepo(cliTexts('Visitors report that schools of fish gather around the bow in summer.'));
  const r = cli(repo);
  assert.equal(r.status, 1);
  const { errors } = JSON.parse(r.stdout);
  assert.ok(errors.some((e) => e.includes('copied from a source, description:')));
  assert.equal(existsSync(path.join(repo, 'sites', 'osm_node_42.json')), false);
  assert.equal(existsSync(path.join(repo, 'work', 'osm_node_42.texts.json')), true);
  assert.equal(existsSync(path.join(repo, 'work', 'osm_node_42.draft.json')), true);
});

test('CLI: missing texts name the file; no key exits 2', () => {
  const repo = tempRepo(cliTexts('Fine.'));
  rmSync(path.join(repo, 'work', 'osm_node_42.texts.json'));
  const r = cli(repo);
  assert.equal(r.status, 1);
  assert.ok(JSON.parse(r.stdout).errors[0].includes('osm_node_42.texts.json'));
  assert.equal(cli(repo, []).status, 2);
});

test('a region is null, an id alone or a proposal alone', () => {
  const proposal = { name: 'North Coast', countries: ['HR'] };
  const both = validateTexts({ ...goodTexts(), region: { id: 'r1', proposal } }, makeChecked(), regions);
  assert.ok(both.some((e) => e.includes('not both')));
  const text = validateTexts({ ...goodTexts(), region: { id: 'r1', proposal: 'Kvarner' } }, makeChecked(), regions);
  assert.ok(text.length > 0);
  assert.ok(validateTexts({ ...goodTexts(), region: { proposal: 'Kvarner' } }, makeChecked(), regions).length > 0);
  assert.ok(validateTexts({ ...goodTexts(), region: { id: 'r1', extra: 1 } }, makeChecked(), regions).length > 0);

  const result = assemble(makeChecked(), { ...goodTexts(), region: { id: 'r1' } }, { researchedAt: 'x', version: 1 });
  result.region = { id: 'r1', proposal };
  assert.ok(schemaErrors(result).length > 0);
});

test('a non-empty identity_note becomes the first review note, before a region note', () => {
  const texts = { ...goodTexts(), region: { proposal: { name: 'North Coast', countries: ['HR'] } } };
  const result = assemble(makeChecked(), texts, { researchedAt: 'x', version: 1 });
  assert.deepEqual(result.review_notes.map((n) => n.kind), ['identity', 'identity', 'region']);
  assert.deepEqual(result.review_notes[0], { kind: 'identity', note: 'same place' });
  const blank = { ...makeChecked(), identity_note: '  ' };
  assert.equal(assemble(blank, goodTexts(), { researchedAt: 'x', version: 1 }).review_notes.length, 1);
});

test('CLI: a malformed list gives one JSON line, never a crash', () => {
  const repo = tempRepo({ ...cliTexts('A wreck on a sandy bed.'), highlights: 'x', hazards: { a: 1 } });
  const r = cli(repo);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim().split('\n').length, 1);
  assert.equal(r.stderr, '');
  assert.ok(JSON.parse(r.stdout).errors.some((e) => e.includes('highlights must be an array')));
});

test('CLI: words copied from an OSM tag are refused too', () => {
  // The writer sees the queue entry's tags in the checked file, and an OSM description is often
  // copied from somewhere else.
  const description = 'A steep wall covered in red gorgonians drops from the lighthouse to the sandy plain.';
  const tagged = { ...entry, tags: { ...entry.tags, description } };
  const copied = tempRepo(cliTexts('Here a steep wall covered in red gorgonians drops from the lighthouse.'), tagged);
  const r = cli(copied);
  assert.equal(r.status, 1, r.stdout);
  const { errors } = JSON.parse(r.stdout);
  assert.ok(errors.some((e) => e.startsWith('copied from a source, description:') && e.includes('red gorgonians')), errors.join('\n'));
  assert.equal(existsSync(path.join(copied, 'sites', 'osm_node_42.json')), false);

  const ownWords = tempRepo(cliTexts('A wall with red sea fans runs down from below the lighthouse.'), tagged);
  assert.equal(cli(ownWords).status, 0);
});

// ---- review of PR #101 ------------------------------------------------------------------------

test('the schema knows value_not_in_quote', () => {
  const checked = makeChecked();
  checked.facts.push(fact('f5', 'max_depth_m', 45, 1, false, { evidence_check: 'found', unpublished_because: 'value_not_in_quote' }));
  const result = assemble(checked, goodTexts(), { researchedAt: 'x', version: 1 });
  assert.deepEqual(schemaErrors(result), []);
});

test('the schema holds the figures to the ranges the check does', () => {
  const ok = assemble(makeChecked(), goodTexts(), { researchedAt: 'x', version: 1 });
  for (const [part, field, value] of [
    ['compact', 'min_depth_m', 0], ['compact', 'wreck_sunk_year', -3000], ['compact', 'wreck_sunk_year', -200],
    ['compact', 'wreck_sunk_year', 50], ['compact', 'wreck_sunk_year', 2100],
    ['details', 'visibility_min_m', 0], ['details', 'water_temp_min_c', -5], ['details', 'water_temp_max_c', 40],
  ]) {
    const result = structuredClone(ok);
    result[part][field] = value;
    assert.deepEqual(schemaErrors(result), [], `${field} ${value}`);
  }
  for (const [part, field, value] of [
    ['compact', 'min_depth_m', -1], ['compact', 'max_depth_m', -0.5], ['compact', 'wreck_sunk_year', -3001],
    ['compact', 'wreck_sunk_year', 2101], ['compact', 'wreck_sunk_year', 1942.5], ['details', 'visibility_min_m', -1],
    ['details', 'visibility_max_m', -1], ['details', 'water_temp_min_c', -6], ['details', 'water_temp_max_c', 41],
  ]) {
    const result = structuredClone(ok);
    result[part][field] = value;
    assert.ok(schemaErrors(result).some((e) => e.includes(`/${part}/${field}`)), `${field} ${value}`);
  }
});

test('schema.json and the check share one set of bounds', () => {
  const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url), 'utf8'));
  const props = { ...schema.properties.compact.properties, ...schema.properties.details.properties };
  for (const [field, { min, max, integer }] of Object.entries(NUMBER_BOUNDS)) {
    assert.equal(props[field].minimum, min, field);
    assert.equal(props[field].maximum, max, field);
    assert.deepEqual(props[field].type, [integer ? 'integer' : 'number', 'null'], field);
  }
});

// ---- #118: a corrected name ---------------------------------------------------------------------

test('the result carries the corrected name beside OpenStreetMap’s, or null', () => {
  const checked = makeChecked();
  checked.values.name = 'Wreck of the Test';
  const result = assemble(checked, goodTexts(), { researchedAt: 'x', version: RESEARCH_VERSION });
  assert.equal(result.compact.name, 'Wreck of the Test');
  assert.equal(result.osm.name, 'Test Wreck');
  assert.deepEqual(schemaErrors(result), []);
  const none = assemble(makeChecked(), goodTexts(), { researchedAt: 'x', version: RESEARCH_VERSION });
  assert.equal(none.compact.name, null);
  assert.deepEqual(schemaErrors(none), []);
});

test('the schema takes a result from before corrected names, and only a name that fits', () => {
  const result = assemble(makeChecked(), goodTexts(), { researchedAt: 'x', version: RESEARCH_VERSION });
  const before = structuredClone(result);
  delete before.compact.name;
  assert.deepEqual(schemaErrors(before), []);
  for (const name of ['', 'x'.repeat(256), 7]) {
    const bad = structuredClone(result);
    bad.compact.name = name;
    assert.ok(schemaErrors(bad).some((e) => e.includes('/compact/name')), String(name).slice(0, 5));
  }
});

test('the corrected name is no other name of the place', () => {
  const checked = makeChecked();
  checked.values.name = 'The Old Wreck';
  const errors = validateTexts(goodTexts(), checked, regions);
  assert.deepEqual(errors, ['alt name "the old wreck" is the site\'s corrected name']);
  checked.values.name = 'Wreck of the Test';
  assert.deepEqual(validateTexts(goodTexts(), checked, regions), []);
});

// ---- #129: why a name changed, and the pages that could not be read ------------------------------

test('readUnreadable keeps one entry per URL, the first reason, in order; a damaged line or no file is no error (#129)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'finish-reads-'));
  const file = path.join(dir, 'osm_node_42.reads.jsonl');
  assert.deepEqual(readUnreadable(file), []);
  writeFileSync(file, [
    JSON.stringify({ url: 'https://a.example/', reason: 'robots' }),
    '{"url": "https://broken',
    JSON.stringify({ url: 'https://b.example/', reason: 'bot-protection' }),
    JSON.stringify({ url: 'https://a.example/', reason: 'timeout' }),
    JSON.stringify({ url: '', reason: 'robots' }),
    JSON.stringify({ url: 'https://c.example/' }),
    '',
  ].join('\n'));
  assert.deepEqual(readUnreadable(file), [
    { url: 'https://a.example/', reason: 'robots' },
    { url: 'https://b.example/', reason: 'bot-protection' },
  ]);
});

test('the result keeps the unreadable pages and a name fact\'s reason, and older results stay valid (#129)', () => {
  const checked = makeChecked();
  checked.facts.push({ ...checked.facts[0], id: 'n1', field: 'name', value: 'Wreck of the Test', reason: 'misspelling' });
  const unreadable = [{ url: 'https://x.example/', reason: 'robots' }];
  const result = assemble(checked, goodTexts(), { researchedAt: 'x', version: RESEARCH_VERSION, unreadable });
  assert.deepEqual(result.effort.unreadable, unreadable);
  assert.equal(result.facts.find((f) => f.id === 'n1').reason, 'misspelling');
  assert.equal('reason' in result.facts.find((f) => f.id !== 'n1'), false);
  assert.deepEqual(schemaErrors(result), []);
  assert.deepEqual(assemble(makeChecked(), goodTexts(), { researchedAt: 'x', version: 1 }).effort.unreadable, []);
  // A result from before #129 has neither.
  const older = structuredClone(result);
  delete older.effort.unreadable;
  for (const f of older.facts) delete f.reason;
  assert.deepEqual(schemaErrors(older), []);
  const wrong = structuredClone(result);
  wrong.facts.find((f) => f.id === 'n1').reason = 'translation';
  assert.notDeepEqual(schemaErrors(wrong), []);
});

test('CLI: the reads log goes into the result and is removed with the work files (#129)', () => {
  const repo = tempRepo(cliTexts('A wreck on a sandy bed, popular in summer.'));
  const log = path.join(repo, 'work', 'osm_node_42.reads.jsonl');
  writeFileSync(log, JSON.stringify({ url: 'https://closed.example/', reason: 'bot-protection' }) + '\n');
  const r = cli(repo);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const result = JSON.parse(readFileSync(path.join(repo, 'sites', 'osm_node_42.json'), 'utf8'));
  assert.deepEqual(result.effort.unreadable, [{ url: 'https://closed.example/', reason: 'bot-protection' }]);
  assert.equal(existsSync(log), false);
});

test('the result carries the positions its pages give; one without any, or from before them, is as it was (#236)', () => {
  const made = (checked) => assemble(checked, goodTexts(), { researchedAt: '2026-12-01T10:00:00.000Z', version: RESEARCH_VERSION });
  const position = { lat: 1.0512, lon: 2.0305, quote: 'lies at 1.0512, 2.0305', url: 'https://a.example/', evidence_check: 'found' };
  const result = made({ ...makeChecked(), positions: [position] });
  assert.deepEqual(result.positions, [position]);
  assert.deepEqual(schemaErrors(result), []);
  for (const checked of [makeChecked(), { ...makeChecked(), positions: [] }]) {
    assert.ok(!('positions' in made(checked)));
    assert.deepEqual(schemaErrors(made(checked)), []);
  }
  assert.notDeepEqual(schemaErrors({ ...result, positions: [{ ...position, lat: 95 }] }), []);
  assert.notDeepEqual(schemaErrors({ ...result, positions: [{ ...position, quote: undefined }] }), []);
});

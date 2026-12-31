import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkDraft, NAME_REASONS, partOf, quotedFigures, validateDraft } from './check.mjs';

const lists = { blocked: ['blocked.example'], directory: ['dir1.example', 'dir2.example'] };
const today = '2026-12-01';
const entry = { key: 'osm:node/42', name: 'Test Wreck', lat: 1, lon: 2, kind: 'wreck', tier: 1, from_dive_links: false, tags: {} };

const src = (n, url, kind = 'article') => ({ n, url, title: `T${n}`, publisher: `P${n}`, kind });
const fact = (id, field, value, source, evidence, scope = 'site') => ({ id, field, value, scope, source, evidence });
const draftWith = (facts, sources = [src(1, 'https://a.example/')], extra = {}) => ({
  key: entry.key,
  identity_note: 'same place',
  review_notes: [],
  sources,
  facts,
  effort: { searches: 1, pages_read: 1, pages_unreadable: 0 },
  ...extra,
});
const pages = (map) => async (url) =>
  url in map ? { url, finalUrl: url, title: 't', readAt: '2026-11-30', kind: 'html', text: map[url] } : { url, unreadable: 'fetch-failed' };
const byId = (checked, id) => checked.facts.find((f) => f.id === id);
const run = (draft, pageMap, e = entry) => checkDraft({ draft, entry: e, pageOf: pages(pageMap), lists, today });

test('a fact whose quote is not on its page is dropped', async () => {
  const checked = await run(
    draftWith([
      fact('f1', 'max_depth_m', 30, 1, 'the wreck lies at 30 metres'),
      fact('f2', 'max_depth_m', 40, 1, 'the wreck lies at 40 metres'),
    ]),
    { 'https://a.example/': 'Divers say the wreck lies at 30 metres on sand.' },
  );
  assert.equal(byId(checked, 'f1').evidence_check, 'found');
  assert.equal(byId(checked, 'f1').published, true);
  assert.equal(byId(checked, 'f2').evidence_check, 'not_found');
  assert.equal(byId(checked, 'f2').published, false);
  assert.equal(byId(checked, 'f2').unpublished_because, 'not_found');
  assert.equal(checked.values.max_depth_m, 30);
  assert.equal(checked.sources[0].read_at, '2026-11-30');
});

test('a page the researcher never read is read now; unreadable leaves the fact unchecked', async () => {
  const calls = [];
  const pageOf = async (url) => {
    calls.push(url);
    return url === 'https://late.example/'
      ? { url, finalUrl: url, title: 't', readAt: '2026-12-01', kind: 'html', text: 'The reef drops to 18 metres here.' }
      : { url, unreadable: 'fetch-failed' };
  };
  const draft = draftWith(
    [
      fact('f1', 'max_depth_m', 18, 1, 'drops to 18 metres'),
      fact('f2', 'max_depth_m', 18, 2, 'drops to 18 metres'),
      fact('f3', 'min_depth_m', 3, 2, 'from 3 metres'),
    ],
    [src(1, 'https://late.example/'), src(2, 'https://gone.example/'), src(3, 'https://late.example/')],
  );
  const checked = await checkDraft({ draft, entry, pageOf, lists, today });
  assert.equal(byId(checked, 'f1').evidence_check, 'found');
  assert.equal(byId(checked, 'f2').evidence_check, 'unchecked');
  assert.equal(byId(checked, 'f2').unpublished_because, 'unchecked');
  assert.equal(checked.sources[1].read_at, null);
  assert.deepEqual(calls.sort(), ['https://gone.example/', 'https://late.example/']);
});

test('a blocked-domain source is never fetched and is unchecked as blocked_source', async () => {
  const calls = [];
  const draft = draftWith([fact('f1', 'max_depth_m', 9, 1, 'nine metres deep')], [src(1, 'https://www.blocked.example/x')]);
  const checked = await checkDraft({ draft, entry, pageOf: async (u) => (calls.push(u), { url: u, unreadable: 'x' }), lists, today });
  assert.deepEqual(calls, []);
  assert.equal(byId(checked, 'f1').evidence_check, 'unchecked');
  assert.equal(byId(checked, 'f1').unpublished_because, 'blocked_source');
});

test('a single directory does not publish; two directories do', async () => {
  const text = 'Max depth is 25 metres.';
  const one = await run(
    draftWith([fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres')], [src(1, 'https://dir1.example/a', 'other')]),
    { 'https://dir1.example/a': text },
  );
  assert.equal(byId(one, 'f1').published, false);
  assert.equal(byId(one, 'f1').unpublished_because, 'single_directory');
  assert.equal(one.sources[0].kind, 'directory');
  assert.equal(one.values.max_depth_m, null);

  const two = await run(
    draftWith(
      [fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres'), fact('f2', 'max_depth_m', 25.04, 2, 'max depth is 25 metres')],
      [src(1, 'https://dir1.example/a'), src(2, 'https://www.dir2.example/b')],
    ),
    { 'https://dir1.example/a': text, 'https://www.dir2.example/b': text },
  );
  assert.equal(byId(two, 'f1').published, true);
  assert.equal(byId(two, 'f2').published, true);

  const sameSite = await run(
    draftWith(
      [fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres'), fact('f2', 'max_depth_m', 25, 2, 'max depth is 25 metres')],
      [src(1, 'https://dir1.example/a'), src(2, 'https://dir1.example/b')],
    ),
    { 'https://dir1.example/a': text, 'https://dir1.example/b': text },
  );
  assert.equal(byId(sameSite, 'f1').published, false);

  const mixed = await run(
    draftWith(
      [fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres'), fact('f2', 'max_depth_m', 25, 2, 'max depth is 25 metres')],
      [src(1, 'https://dir1.example/a'), src(2, 'https://a.example/b')],
    ),
    { 'https://dir1.example/a': text, 'https://a.example/b': text },
  );
  assert.equal(byId(mixed, 'f1').published, true);
});

test('a directory text fact is never published', async () => {
  const text = 'A lovely reef with turtles everywhere.';
  const draft = draftWith(
    [
      fact('f1', 'highlight', 'Turtles', 1, 'reef with turtles everywhere'),
      fact('f2', 'highlight', 'Turtles', 2, 'reef with turtles everywhere'),
      fact('f3', 'highlight', 'Turtles', 3, 'reef with turtles everywhere'),
    ],
    [src(1, 'https://dir1.example/'), src(2, 'https://dir2.example/'), src(3, 'https://a.example/')],
  );
  const checked = await run(draft, { 'https://dir1.example/': text, 'https://dir2.example/': text, 'https://a.example/': text });
  assert.equal(byId(checked, 'f1').unpublished_because, 'single_directory');
  assert.equal(byId(checked, 'f2').unpublished_because, 'single_directory');
  assert.equal(byId(checked, 'f3').published, true);
});

test('OSM tags join as a source, except on dive-links rows', async () => {
  const withTags = { ...entry, tags: { 'seamark:wreck:category': 'x', 'wreck:date_sunk': '1944', alt_name: 'Old Wreck;Other' } };
  const checked = await run(draftWith([], [src(1, 'https://a.example/')]), {}, withTags);
  const osmSource = checked.sources.find((s) => s.kind === 'osm');
  assert.deepEqual(osmSource, {
    n: 2, kind: 'osm', url: 'https://www.openstreetmap.org/node/42', title: 'Test Wreck', publisher: 'OpenStreetMap', read_at: today,
  });
  const osmFacts = checked.facts.filter((f) => f.id.startsWith('osm'));
  assert.ok(osmFacts.length >= 2);
  assert.deepEqual(osmFacts.map((f) => f.id), osmFacts.map((_, i) => `osm${i + 1}`));
  assert.ok(osmFacts.every((f) => f.scope === 'site' && f.source === 2 && f.evidence_check === 'found' && f.published));
  assert.equal(checked.values.wreck_sunk_year, 1944);

  const fromLinks = await run(draftWith([]), {}, { ...withTags, from_dive_links: true });
  assert.equal(fromLinks.sources.some((s) => s.kind === 'osm'), false);
  assert.equal(fromLinks.facts.length, 0);
});

test('an OSM evidence that is not a tag of the entry is not found', async () => {
  // The first = splits key from value, so a value may itself contain =.
  const tags = { alt_name: 'A=B' };
  const checked = await run(draftWith([]), {}, { ...entry, tags });
  const alt = checked.facts.find((f) => f.field === 'alt_name');
  assert.equal(alt.evidence_check, 'found');
  assert.equal(alt.evidence, 'alt_name=A=B');
});

test('a listed directory overrides the researcher’s kind', async () => {
  const checked = await run(
    draftWith([fact('f1', 'current', 'mild', 1, 'mild current')], [src(1, 'https://dir2.example/x', 'official')]),
    { 'https://dir2.example/x': 'Usually a mild current here.' },
  );
  assert.equal(checked.sources[0].kind, 'directory');
  assert.equal(byId(checked, 'f1').published, false);
});

test('verdicts: yes → verified, no → no, both → unclear with a note, a position note → unclear', async () => {
  const text = 'This is a dive site. Others say it is not a dive site.';
  const sources = [src(1, 'https://a.example/'), src(2, 'https://b.example/')];
  const yes = fact('y', 'is_dive_site', 'yes', 1, 'this is a dive site');
  const no = fact('n', 'is_dive_site', 'no', 2, 'it is not a dive site');
  const pageMap = { 'https://a.example/': text, 'https://b.example/': text };

  assert.equal((await run(draftWith([yes], sources), pageMap)).verdict, 'verified');
  assert.equal((await run(draftWith([no], sources), pageMap)).verdict, 'no');
  assert.equal((await run(draftWith([], sources), pageMap)).verdict, 'unclear');

  const both = await run(draftWith([yes, no], sources), pageMap);
  assert.equal(both.verdict, 'unclear');
  assert.deepEqual(both.review_notes.map((n) => n.kind), ['conflict']);

  const moved = await run(draftWith([yes], sources, { review_notes: [{ kind: 'position', note: 'pin is 2 km off' }] }), pageMap);
  assert.equal(moved.verdict, 'unclear');
  const identity = await run(draftWith([yes], sources, { review_notes: [{ kind: 'identity', note: 'ok' }] }), pageMap);
  assert.equal(identity.verdict, 'verified');
  // The unpublished no does not count.
  const dropped = await run(draftWith([yes, fact('n', 'is_dive_site', 'no', 2, 'never said this')], sources), pageMap);
  assert.equal(dropped.verdict, 'verified');
});

test('notice: prohibited beats sensitive', async () => {
  const sources = [src(1, 'https://a.example/')];
  const text = 'Access is sensitive. Diving is prohibited.';
  const s = fact('s', 'notice', 'sensitive', 1, 'access is sensitive');
  const p = fact('p', 'notice', 'prohibited', 1, 'diving is prohibited');
  const pageMap = { 'https://a.example/': text };
  assert.equal((await run(draftWith([s], sources), pageMap)).notice, 'sensitive');
  assert.equal((await run(draftWith([s, p], sources), pageMap)).notice, 'prohibited');
  assert.equal((await run(draftWith([], sources), pageMap)).notice, null);
});

test('validateDraft names every broken rule', () => {
  assert.deepEqual(validateDraft(draftWith([fact('f1', 'max_depth_m', 30, 1, 'q')]), entry), []);
  const broken = {
    key: 'other',
    identity_note: 5,
    review_notes: [{ kind: 'bogus', note: 'x' }, { kind: 'name', note: '' }],
    sources: [
      src(1, 'ftp://a.example/'),
      { ...src(1, 'https://b.example/'), kind: 'osm' },
      { n: 0, url: 'https://c.example/', title: 1, publisher: 2, kind: 'article' },
    ],
    facts: [
      fact('f1', 'nope', 1, 1, 'q'),
      fact('f1', 'max_depth_m', 'deep', 1, 'q'),
      fact('osm9', 'max_depth_m', 1, 1, 'q'),
      fact('f4', 'current', 'raging', 1, 'q'),
      fact('f5', 'best_months', 13, 1, 'q'),
      fact('f6', 'notice', 'maybe', 1, 'q'),
      fact('f7', 'history', 'x'.repeat(256), 1, 'q'),
      fact('f8', 'history', '', 1, 'q'),
      { ...fact('f9', 'hazard', 'ok', 99, ' '), scope: 'galaxy' },
      fact('f10', 'hazard', 'ok', 1, Array(26).fill('word').join(' ')),
      fact('f11', 'max_depth_m', Infinity, 1, 'q'),
    ],
    effort: { searches: -1, pages_read: 1.5 },
  };
  const errors = validateDraft(broken, entry);
  for (const part of [
    'key "other"', 'identity_note', 'review_notes[0].kind', 'review_notes[1].note', 'sources[0].url', 'is used twice',
    'sources[1].kind', 'sources[2].n', 'sources[2].title', 'sources[2].publisher', 'facts[0].field', 'facts[1].id', 'facts[1].value',
    'facts[2].id', 'facts[3].value', 'facts[4].value', 'facts[5].value', 'facts[6].value', 'facts[7].value', 'facts[8].scope',
    'facts[8].source', 'facts[8].evidence', 'facts[9].evidence', 'facts[10].value', 'effort',
  ]) {
    assert.ok(errors.some((e) => e.includes(part)), `no error mentioning ${part}:\n${errors.join('\n')}`);
  }
  assert.deepEqual(validateDraft(null, entry), ['the draft is not a JSON object']);
  // finish.mjs puts the account first among the notes, so a blank one would leave a doubt in its place.
  for (const identity_note of ['', '  ']) assert.deepEqual(validateDraft({ ...draftWith([]), identity_note }, entry), ['identity_note must be a non-empty string']);
});

// ---- the CLI --------------------------------------------------------------------------------

const script = fileURLToPath(new URL('./check.mjs', import.meta.url));
const sha1 = (s) => createHash('sha1').update(s).digest('hex');

function tempRepo(draft) {
  const repo = mkdtempSync(path.join(tmpdir(), 'check-'));
  const url = 'https://a.example/';
  mkdirSync(path.join(repo, '.cache', 'pages'), { recursive: true });
  mkdirSync(path.join(repo, 'work'), { recursive: true });
  const page = { url, finalUrl: url, title: 't', readAt: '2026-11-30', kind: 'html', text: 'The wreck lies at 30 metres on sand.' };
  writeFileSync(path.join(repo, '.cache', 'pages', `${sha1(url)}.json`), JSON.stringify({ cachedAt: 0, page }));
  writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify(entry) + '\n');
  if (draft) writeFileSync(path.join(repo, 'work', 'osm_node_42.draft.json'), JSON.stringify(draft));
  return repo;
}
const cli = (repo, args = [entry.key]) =>
  spawnSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, PONOR_RESEARCH_DIR: repo } });

test('CLI writes the checked file and prints one line of counts', () => {
  const repo = tempRepo(draftWith([
    fact('f1', 'max_depth_m', 30, 1, 'wreck lies at 30 metres'),
    fact('f2', 'max_depth_m', 40, 1, 'wreck lies at 40 metres'),
  ]));
  const out = execFileSync('node', [script, entry.key], { encoding: 'utf8', env: { ...process.env, PONOR_RESEARCH_DIR: repo } });
  assert.deepEqual(JSON.parse(out), {
    key: entry.key, facts: 2, found: 1, not_found: 1, unchecked: 0, published: 1, verdict: 'unclear', pages_unreadable: 0,
  });
  const checked = JSON.parse(readFileSync(path.join(repo, 'work', 'osm_node_42.checked.json'), 'utf8'));
  assert.equal(checked.values.max_depth_m, 30);
});

test('CLI: invalid draft exits 1 with errors and writes nothing; missing draft names the path; no key exits 2', () => {
  const bad = tempRepo(draftWith([fact('f1', 'nope', 1, 1, 'q')]));
  const r = cli(bad);
  assert.equal(r.status, 1);
  assert.ok(JSON.parse(r.stdout).errors.some((e) => e.includes('facts[0].field')));
  assert.equal(existsSync(path.join(bad, 'work', 'osm_node_42.checked.json')), false);

  const missing = cli(tempRepo(null));
  assert.equal(missing.status, 1);
  assert.ok(JSON.parse(missing.stdout).errors[0].includes('osm_node_42.draft.json'));

  const unknown = cli(tempRepo(draftWith([])), ['osm:node/7']);
  assert.equal(unknown.status, 1);
  assert.ok(JSON.parse(unknown.stdout).errors[0].includes('osm:node/7'));

  assert.equal(cli(bad, []).status, 2);
});

// ---- review fixes: exact matches only, and the page actually read -----------------------------

test('only an exact quote is found: a changed number, stitched runs or a dropped "not" are not', async () => {
  const long = 'we dived the old wreck near the harbour wall and found it lies at 30 metres on a sandy bottom with plenty of fish';
  const q1 = 'we dived the old wreck near the harbour wall and found it lies at 40 metres on a sandy bottom with plenty of fish';
  const checked = await run(
    draftWith([
      fact('a', 'max_depth_m', 40, 1, q1),
      fact('b', 'max_depth_m', 40, 1, 'the wreck lies at 40 metres on good days'),
      fact('c', 'is_dive_site', 'yes', 1, 'Diving is allowed at the old harbour pier any more'),
    ]),
    { 'https://a.example/': `${long}. The wreck lies at 30 metres. Visibility reaches 40 metres on good days. Diving is not allowed at the old harbour pier any more.` },
  );
  for (const id of ['a', 'b', 'c']) {
    assert.equal(byId(checked, id).evidence_check, 'not_found', id);
    assert.equal(byId(checked, id).published, false, id);
  }
  assert.equal(checked.values.max_depth_m, null);
});

test('validateDraft: is_dive_site and notice evidence needs at least 5 words', () => {
  const errors = validateDraft(
    draftWith([fact('f1', 'is_dive_site', 'yes', 1, 'dive site here'), fact('f2', 'notice', 'sensitive', 1, 'diving'), fact('f3', 'is_dive_site', 'yes', 1, 'it is a dive site')]),
    entry,
  );
  assert.ok(errors.some((e) => e.includes('facts[0].evidence')));
  assert.ok(errors.some((e) => e.includes('facts[1].evidence')));
  assert.equal(errors.some((e) => e.includes('facts[2]')), false);
});

const redirecting = (map) => async (url) => {
  const hit = map[url];
  return hit ? { url, finalUrl: hit.finalUrl, title: 't', readAt: '2026-11-30', kind: 'html', text: hit.text } : { url, unreadable: 'x' };
};

test('a source that redirects to a listed directory counts as a directory', async () => {
  const draft = draftWith([fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres')], [src(1, 'https://short.example/x')]);
  const checked = await checkDraft({
    draft, entry, lists, today,
    pageOf: redirecting({ 'https://short.example/x': { finalUrl: 'https://dir1.example/a', text: 'Max depth is 25 metres.' } }),
  });
  assert.equal(checked.sources[0].kind, 'directory');
  assert.equal(checked.sources[0].final_url, 'https://dir1.example/a');
  assert.equal(byId(checked, 'f1').unpublished_because, 'single_directory');
});

test('a redirect to a blocked domain leaves the fact unchecked as blocked_source', async () => {
  const draft = draftWith([fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres')], [src(1, 'https://short.example/x')]);
  const checked = await checkDraft({
    draft, entry, lists, today,
    pageOf: redirecting({ 'https://short.example/x': { finalUrl: 'https://blocked.example/a', text: 'Max depth is 25 metres.' } }),
  });
  assert.equal(byId(checked, 'f1').unpublished_because, 'blocked_source');
});

test('the same page cited directly and via a redirecting old domain is one publisher', async () => {
  const text = 'Max depth is 25 metres.';
  const draft = draftWith(
    [fact('f1', 'max_depth_m', 25, 1, 'max depth is 25 metres'), fact('f2', 'max_depth_m', 25, 2, 'max depth is 25 metres')],
    [src(1, 'https://dir1.example/a'), src(2, 'https://old.example/a')],
  );
  const checked = await checkDraft({
    draft, entry, lists, today,
    pageOf: redirecting({
      'https://dir1.example/a': { finalUrl: 'https://dir1.example/a', text },
      'https://old.example/a': { finalUrl: 'https://dir1.example/a', text },
    }),
  });
  assert.equal(byId(checked, 'f1').published, false);
  assert.equal(byId(checked, 'f2').published, false);
});

// ---- final review: the rules do not depend on fact order, and a "no" heeds the notes -----------

test('a website with a listed directory part stays a directory, whatever order its facts come in', async () => {
  // travel.shop.example is a listed directory; www.shop.example is the same website's own page.
  const own = { blocked: [], directory: ['travel.shop.example'] };
  const text = 'The wreck lies at a depth of 30 metres on sand.';
  const sources = [src(1, 'https://travel.shop.example/site/x', 'other'), src(2, 'https://www.shop.example/dive/y', 'dive_centre')];
  const a = fact('a', 'max_depth_m', 30, 1, 'the wreck lies at a depth of 30 metres');
  const b = fact('b', 'max_depth_m', 30, 2, 'the wreck lies at a depth of 30 metres');
  const pageMap = { 'https://travel.shop.example/site/x': text, 'https://www.shop.example/dive/y': text };
  for (const facts of [[a, b], [b, a]]) {
    const checked = await checkDraft({ draft: draftWith(facts, sources), entry, pageOf: pages(pageMap), lists: own, today });
    const order = facts.map((f) => f.id).join(',');
    assert.equal(byId(checked, 'a').unpublished_because, 'single_directory', order);
    assert.equal(byId(checked, 'b').unpublished_because, 'single_directory', order);
    assert.equal(checked.values.max_depth_m, null, order);
  }
});

test('a published "not a dive site" with a position or name note is unclear', async () => {
  const text = 'The Blue Hole dive shop is on the main street of the town.';
  const no = fact('n', 'is_dive_site', 'no', 1, 'The Blue Hole dive shop is on the main street');
  const pageMap = { 'https://a.example/': text };
  for (const kind of ['position', 'name']) {
    const checked = await run(draftWith([no], undefined, { review_notes: [{ kind, note: 'The page describes a shop about 2 km inland.' }] }), pageMap);
    assert.equal(byId(checked, 'n').published, true, kind);
    assert.equal(checked.verdict, 'unclear', kind);
  }
  const identity = await run(draftWith([no], undefined, { review_notes: [{ kind: 'identity', note: 'ok' }] }), pageMap);
  assert.equal(identity.verdict, 'no');
});

// ---- review of PR #101: a number fact's value has to be written in its own quote ---------------

test('a number whose value the quote does not write is found but not published', async () => {
  const quote = 'The wreck lies at 30 metres';
  const checked = await run(
    draftWith([
      fact('deep', 'max_depth_m', 45, 1, quote),
      fact('shallow', 'min_depth_m', 40, 1, quote),
      fact('right', 'max_depth_m', 30, 1, quote),
    ]),
    { 'https://a.example/': 'Divers say the wreck lies at 30 metres on sand.' },
  );
  for (const id of ['deep', 'shallow']) {
    assert.equal(byId(checked, id).evidence_check, 'found', id);
    assert.equal(byId(checked, id).published, false, id);
    assert.equal(byId(checked, id).unpublished_because, 'value_not_in_quote', id);
  }
  assert.equal(byId(checked, 'right').published, true);
  assert.equal(checked.values.max_depth_m, 30);
  assert.equal(checked.values.min_depth_m, null);
  assert.deepEqual(checked.variants, []);
});

test('the quote\'s figures: a decimal comma, a range, feet, °F, a year', async () => {
  const cases = [
    ['visibility_min_m', 4.6, 'Die Sicht beträgt meist 4,6 m', true],
    ['visibility_min_m', 6, 'Die Sicht beträgt meist 4,6 m', false],
    ['min_depth_m', 9, 'Depths range from 9–30 m', true],
    ['max_depth_m', 30, 'Depths range from 9–30 m', true],
    ['min_depth_m', 9, 'Depths range from 9-30 m', true],
    ['max_depth_m', 30, 'Depths range from 9-30 m', true],
    ['max_depth_m', 30.5, 'The wreck lies in 100 feet of water', true],
    ['max_depth_m', 30.48, 'The wreck lies in 100 feet of water', true],
    ['max_depth_m', 30.5, 'The wreck lies in 100 feet (30 m) of water', true],
    ['max_depth_m', 30, 'The wreck lies in 100 feet (30 m) of water', true],
    ['max_depth_m', 18.3, "The reef wall drops to 60' here", true],
    ['max_depth_m', 30.5, 'The wreck lies at 100 metres', false],
    ['water_temp_max_c', 23.9, 'The water is around 75°F in summer', true],
    ['water_temp_max_c', 23.9, 'The water is around 75 ° F in summer', true],
    ['water_temp_max_c', 23.9, 'Water temperature is 75 degrees Fahrenheit', true],
    ['water_temp_max_c', 23.9, 'The water is around 75 °C in summer', false],
    ['water_temp_min_c', -1, 'Under the ice the water is −1 °C', true],
    ['wreck_sunk_year', 1942, 'The steamer sank in 1942', true],
    ['wreck_sunk_year', 1943, 'The steamer sank in 1942', false],
  ];
  for (const [field, value, quote, published] of cases) {
    const checked = await run(draftWith([fact('f1', field, value, 1, quote)]), { 'https://a.example/': `${quote}.` });
    const f = byId(checked, 'f1');
    assert.equal(f.evidence_check, 'found', quote);
    assert.equal(f.published, published, `${field} ${value} from "${quote}"`);
    if (!published) assert.equal(f.unpublished_because, 'value_not_in_quote', quote);
  }
});

test('an OSM figure is read from its tag value: a range, feet, a list comma', async () => {
  for (const [tag, value] of [['5-30', 30], ['100 ft', 30.5], ['8,24', 24]]) {
    const checked = await run(draftWith([]), {}, { ...entry, tags: { 'scuba_diving:maxdepth': tag } });
    const depth = checked.facts.find((f) => f.field === 'max_depth_m');
    assert.equal(depth.value, value, tag);
    assert.equal(depth.published, true, tag);
    assert.equal(checked.values.max_depth_m, value, tag);
  }
});

test('a fact whose value is not in its quote backs no other source\'s value', async () => {
  const checked = await run(
    draftWith(
      [fact('a', 'max_depth_m', 30, 1, 'max depth is 30 metres'), fact('b', 'max_depth_m', 30, 2, 'max depth is 45 metres')],
      [src(1, 'https://dir1.example/a'), src(2, 'https://dir2.example/b')],
    ),
    { 'https://dir1.example/a': 'Max depth is 30 metres.', 'https://dir2.example/b': 'Max depth is 45 metres.' },
  );
  assert.equal(byId(checked, 'b').unpublished_because, 'value_not_in_quote');
  assert.equal(byId(checked, 'a').unpublished_because, 'single_directory');
  assert.equal(checked.values.max_depth_m, null);
});

test('a source URL that will not parse is a draft error, not a crash', async () => {
  const draft = draftWith([fact('f1', 'max_depth_m', 30, 1, 'wreck lies at 30 metres')], [src(1, 'https://example.org:99999/a')]);
  const errors = validateDraft(draft, entry);
  assert.ok(errors.includes('sources[0].url is not a valid URL'), errors.join('\n'));

  const r = cli(tempRepo(draft));
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout.trim().split('\n').length, 1);
  assert.deepEqual(JSON.parse(r.stdout), { key: entry.key, errors: ['sources[0].url is not a valid URL'] });
});

test('CLI: any error while checking still prints one JSON line', () => {
  const repo = tempRepo(draftWith([fact('f1', 'max_depth_m', 30, 1, 'wreck lies at 30 metres')]));
  // A folder where the checked file goes makes the final rename throw.
  mkdirSync(path.join(repo, 'work', 'osm_node_42.checked.json'));
  const r = cli(repo);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout.trim().split('\n').length, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(out.key, entry.key);
  assert.equal(out.errors.length, 1);
  assert.match(out.errors[0], /^check failed: /);
});

test('figures stay in their range: depths and visibility not negative, a year -3000 to 2100, water -5 to 40 °C', () => {
  const ok = [
    ['min_depth_m', 0], ['max_depth_m', 120], ['visibility_min_m', 0], ['visibility_max_m', 40],
    ['wreck_sunk_year', -3000], ['wreck_sunk_year', -200], ['wreck_sunk_year', 50], ['wreck_sunk_year', 2100],
    ['water_temp_min_c', -5], ['water_temp_max_c', 40],
  ];
  const bad = [
    ['min_depth_m', -1], ['max_depth_m', -0.5], ['visibility_min_m', -2], ['visibility_max_m', -1],
    ['wreck_sunk_year', -3001], ['wreck_sunk_year', 2101], ['wreck_sunk_year', 1942.5],
    ['water_temp_min_c', -5.1], ['water_temp_max_c', 40.5],
  ];
  const facts = (list) => list.map(([field, value], i) => fact(`f${i + 1}`, field, value, 1, 'q'));
  assert.deepEqual(validateDraft(draftWith(facts(ok)), entry), []);
  const errors = validateDraft(draftWith(facts(bad)), entry);
  bad.forEach(([field, value], i) => {
    assert.ok(errors.some((e) => e.startsWith(`facts[${i}].value for ${field}`)), `${field} ${value}:\n${errors.join('\n')}`);
  });
});

test('an OSM figure out of its range is no fact', async () => {
  const checked = await run(draftWith([]), {}, { ...entry, tags: { 'wreck:date_sunk': '2206', 'scuba_diving:maxdepth': '30' } });
  assert.equal(checked.facts.some((f) => f.field === 'wreck_sunk_year'), false);
  assert.equal(checked.values.wreck_sunk_year, null);
  assert.equal(checked.values.max_depth_m, 30);
});

// ---- review round 1 follow-ups: a figure's unit belongs to that figure --------------------------

test('a figure in feet or °F allows only its conversion; a range shares the unit written after it', async () => {
  const cases = [
    ['max_depth_m', 100, 'The wreck lies in 100 feet of water', false],
    ['max_depth_m', 30.5, 'The wreck lies in 100 feet of water', true],
    ['max_depth_m', 100, 'The wreck lies in 100 feet (30 m) of water', false],
    ['max_depth_m', 30.5, 'The wreck lies in 100 feet (30 m) of water', true],
    ['max_depth_m', 30, 'The wreck lies in 100 feet (30 m) of water', true],
    ['water_temp_max_c', 75, 'The water is around 75°F in summer', false],
    ['water_temp_max_c', 23.9, 'The water is around 75°F in summer', true],
    ['min_depth_m', 9.1, 'The reef runs from 30–100 ft', true],
    ['max_depth_m', 30.5, 'The reef runs from 30–100 ft', true],
    ['min_depth_m', 30, 'The reef runs from 30–100 ft', false],
    ['max_depth_m', 100, 'The reef runs from 30–100 ft', false],
    ['min_depth_m', 18.3, 'The wall drops from 60 to 100 feet', true],
    ['min_depth_m', 60, 'The wall drops from 60 to 100 feet', false],
    ['min_depth_m', 9, 'Depths range from 9–30 m', true],
    ['max_depth_m', 30, 'Depths range from 9–30 m', true],
    ['max_depth_m', 9, 'The deck lies at 9 m, the keel at 100 ft', true],
    ['max_depth_m', 30.5, 'The deck lies at 9 m, the keel at 100 ft', true],
    ['max_depth_m', 2.7, 'The deck lies at 9 m, the keel at 100 ft', false],
    ['wreck_sunk_year', 1940, "The freighter sank in the 1940's", true],
  ];
  for (const [field, value, quote, published] of cases) {
    const checked = await run(draftWith([fact('f1', field, value, 1, quote)]), { 'https://a.example/': `${quote}.` });
    const f = byId(checked, 'f1');
    assert.equal(f.evidence_check, 'found', quote);
    assert.equal(f.published, published, `${field} ${value} from "${quote}"`);
    if (!published) assert.equal(f.unpublished_because, 'value_not_in_quote', quote);
  }
});

test('OSM tag values follow the same rule', () => {
  const osm = (value) => [...quotedFigures(value, { listComma: true })].sort((a, b) => a - b);
  assert.deepEqual(osm('100 ft'), [30.5]);
  assert.deepEqual(osm("60'"), [18.3]);
  assert.deepEqual(osm('30-100 ft'), [9.1, 30.5]);
  assert.deepEqual(osm('5-30'), [5, 30]);
  assert.deepEqual(osm('8,24'), [8, 24]);
  assert.deepEqual(osm('12.5metres'), [12.5]);
});

test('a year before Christ is negative: BC and its local spellings make the figure negative only', async () => {
  const cases = [
    [-200, 'The Roman cargo ship sank around 200 BC', true],
    [200, 'The Roman cargo ship sank around 200 BC', false],
    [-150, 'Das Handelsschiff sank um 150 v. Chr. vor der Küste', true],
    [-80, 'Antički brod potonuo je oko 80. pr. Kr. kod otoka', true],
    [-60, 'La nave romana affondò intorno al 60 a.C. al largo', true],
    [50, 'The Roman ship sank in AD 50 off the cape', true],
  ];
  for (const [value, quote, published] of cases) {
    const checked = await run(draftWith([fact('f1', 'wreck_sunk_year', value, 1, quote)]), { 'https://a.example/': `${quote}.` });
    const f = byId(checked, 'f1');
    assert.equal(f.evidence_check, 'found', quote);
    assert.equal(f.published, published, `${value} from "${quote}"`);
  }
});

// ---- review round 2 -----------------------------------------------------------------------------

const figures = (text, opts) => [...quotedFigures(text, opts)].sort((a, b) => a - b);

test('feet written as ’, fsw, Fuß, Fuss, pied or pieds allow only their conversion', async () => {
  for (const quote of ['a sheer wall dropping to 100’', 'the wreck sits in 100 fsw', 'das Wrack liegt auf 100 Fuß', 'das Wrack liegt auf 100 Fuss', 'l’épave repose à 100 pieds', 'une profondeur de 100 pied']) {
    assert.deepEqual(figures(quote), [30.5], quote);
    const checked = await run(
      draftWith([fact('ok', 'max_depth_m', 30.5, 1, quote), fact('raw', 'max_depth_m', 100, 1, quote)]),
      { 'https://a.example/': `${quote}.` },
    );
    assert.equal(byId(checked, 'ok').published, true, quote);
    assert.equal(byId(checked, 'raw').unpublished_because, 'value_not_in_quote', quote);
  }
  // A curly apostrophe before a letter is English's possessive or plural, not feet.
  assert.deepEqual(figures('sank in the 1940’s off the cape'), [1940]);
});

test('a comma before exactly three digits groups thousands; elsewhere it is a decimal comma, and in OSM a list', () => {
  assert.deepEqual(figures('the wall reaches 1,200 ft'), [365.8]);
  assert.deepEqual(figures('a drop-off of 6,000 feet'), [1828.8]);
  assert.deepEqual(figures('Sicht 4,6 m'), [4.6]);
  assert.deepEqual(figures('Sicht 4,60 m'), [4.6]);
  assert.deepEqual(figures('Tiefe 1,2345 m'), [1.2]);
  assert.deepEqual(figures('1,200', { listComma: true }), [1, 200]);
});

test('an en dash with no digit before it is a minus; between digits it joins a range', () => {
  assert.deepEqual(figures('water at –2 °C in winter'), [-2, 2]);
  assert.deepEqual(figures('depths of 9–30 m'), [9, 30]);
});

test('a draft whose researcher never searched does not pass', () => {
  const draft = (searches) => draftWith([], undefined, { effort: { searches, pages_read: 4, pages_unreadable: 2 } });
  const errors = validateDraft(draft(0), entry);
  assert.equal(errors.length, 1, errors.join('; '));
  assert.match(errors[0], /effort\.searches is 0.*Search at least once.*never change the count alone.*release\.mjs/);
  assert.deepEqual(validateDraft(draft(1), entry), []);
});

// ---- #118: a corrected name ---------------------------------------------------------------------

const YES = fact('yes', 'is_dive_site', 'yes', 1, 'We dive the Cannon Reef every week');
const REEF = 'We dive the Cannon Reef every week, and the reef is full of cannons.';
const named = (name, source = 1, evidence = 'We dive the Cannon Reef', reason = 'misspelling') => ({
  ...fact(`n${source}`, 'name', name, source, evidence),
  reason,
});

test('a published name is the place’s corrected name, and the place stays verified', async () => {
  const checked = await run(draftWith([YES, named('Cannon Reef')]), { 'https://a.example/': REEF });
  assert.equal(byId(checked, 'n1').published, true);
  assert.equal(checked.values.name, 'Cannon Reef');
  assert.equal(checked.verdict, 'verified');
});

test('without a name fact there is no corrected name', async () => {
  const checked = await run(draftWith([YES]), { 'https://a.example/': REEF });
  assert.equal(checked.values.name, null);
});

test('a name its quote does not give is not published, part of a word included', async () => {
  for (const name of ['Cannon Bay', 'Cannon Ree']) {
    const checked = await run(draftWith([YES, named(name)]), { 'https://a.example/': REEF });
    assert.equal(byId(checked, 'n1').unpublished_because, 'value_not_in_quote', name);
    assert.equal(checked.values.name, null, name);
  }
});

test('a name is published only as its page spells it; case, spaces and the shape of a dash or an apostrophe aside', async () => {
  const of = async (name, text, quote) => {
    const checked = await run(draftWith([named(name, 1, quote)]), { 'https://a.example/': text });
    assert.equal(byId(checked, 'n1').evidence_check, 'found', name);
    return byId(checked, 'n1').unpublished_because;
  };
  const dive = 'We dive Cannon Reef';
  for (const [name, text, quote] of [
    ['Cannón Reef', dive, dive],
    ['CANNÓN *reef*!', dive, dive],
    ['Cannon-Reef', dive, dive],
    ['ババ', 'ダイビング: ハハ (沖縄)', 'ハハ'],
    ['Cannon Reef', 'We dive Cannón Reef', 'We dive Cannón Reef'],
  ]) {
    assert.equal(await of(name, text, quote), 'value_not_in_quote', name);
  }
  for (const [name, text, quote] of [
    ['Cannon Reef', 'CANNON\n REEF is a dive for all levels', 'CANNON REEF is a dive'],
    ["Diver's Cave – North", 'We dive Diver’s Cave - North', 'We dive Diver’s Cave - North'],
    ['Soto\u2011umi', 'We dive Soto-umi', 'We dive Soto-umi'],
    ['ババ', 'ダイビング: ババ (沖縄)', 'ババ'],
    ['Cannon Reef', 'We dive Can\u00adnon Reef', 'We dive Cannon Reef'],
  ]) {
    assert.equal(await of(name, text, quote), null, name);
  }
});

test('a name no source proves is left for the admin, and the place stays as it was', async () => {
  const onDirectory = draftWith([YES, named('Cannon Reef', 2)], [src(1, 'https://a.example/'), src(2, 'https://dir1.example/a')]);
  const checked = await run(onDirectory, { 'https://a.example/': REEF, 'https://dir1.example/a': REEF });
  assert.equal(checked.verdict, 'verified');
  assert.equal(checked.values.name, null);
  assert.equal(checked.review_notes.length, 1);
  assert.equal(checked.review_notes[0].kind, 'conflict');
  assert.match(checked.review_notes[0].note, /"Cannon Reef".*"Test Wreck".*single_directory/);
  const published = await run(draftWith([YES, named('Cannon Reef')]), { 'https://a.example/': REEF });
  assert.deepEqual(published.review_notes, []);
});

test('a name one directory gives is not published; two directories that agree publish it', async () => {
  const urls = ['https://dir1.example/a', 'https://dir2.example/b'];
  const sources = urls.map((url, i) => src(i + 1, url));
  const pageMap = Object.fromEntries(urls.map((url) => [url, REEF]));
  const one = await run(draftWith([named('Cannon Reef', 1)], sources), pageMap);
  assert.equal(byId(one, 'n1').unpublished_because, 'single_directory');
  assert.equal(one.values.name, null);
  const two = await run(draftWith([named('Cannon Reef', 1), named('Cannon Reef', 2)], sources), pageMap);
  assert.equal(two.values.name, 'Cannon Reef');
});

test('a doubt about which place the sources describe leaves its name alone', async () => {
  for (const kind of ['identity', 'position', 'name']) {
    const draft = draftWith([YES, named('Cannon Reef')], undefined, { review_notes: [{ kind, note: 'It may be the reef to the north.' }] });
    const checked = await run(draft, { 'https://a.example/': REEF });
    assert.equal(checked.values.name, null, kind);
    assert.equal(checked.verdict, kind === 'identity' ? 'verified' : 'unclear', kind);
  }
  const other = draftWith([YES, named('Cannon Reef')], undefined, { review_notes: [{ kind: 'conflict', note: 'The sources differ on the depth.' }] });
  assert.equal((await run(other, { 'https://a.example/': REEF })).values.name, 'Cannon Reef');
});

test('validateDraft: a name is one name, the site’s own, and not the one the place has', () => {
  const errorsOf = (facts) => validateDraft(draftWith(facts, [src(1, 'https://a.example/'), src(2, 'https://b.example/')]), entry);
  assert.deepEqual(errorsOf([named('Cannon Reef', 1), named('Cannon Reef', 2)]), []);
  const refused = [
    [[named('Cannon Reef', 1), named('The Cannons', 2)], /2 different names.*alt_name/],
    [[named(entry.name)], /facts\[0\]\.value for name is the name the place has/],
    [[{ ...named('Cannon Reef'), scope: 'area' }], /facts\[0\]\.scope for name must be site/],
    [[named('')], /facts\[0\]\.value for name must be a non-empty string/],
    [[named(7)], /facts\[0\]\.value for name must be a non-empty string/],
    [[named(' Cannon Reef')], /facts\[0\]\.value for name must be words with one plain space between them/],
    [[named('Cannon  Reef')], /one plain space between them/],
    [[named('Cannon\nReef')], /one plain space between them/],
    [[named('Cannon\u00a0Reef')], /one plain space between them/],
    [[named('Cannon\u0007Reef')], /facts\[0\]\.value for name must hold no invisible character/],
    [[named('Cannon\u202eReef')], /must hold no invisible character/],
    [[named('Can\u00adnon')], /must hold no invisible character/],
    [[named('؟')], /facts\[0\]\.value for name must hold a letter or a digit/],
    [[named('x'.repeat(256))], /facts\[0\]\.value for name must be at most 255 characters/],
  ];
  for (const [facts, message] of refused) {
    const errors = errorsOf(facts);
    assert.equal(errors.length, 1, `${message}: ${errors.join('; ')}`);
    assert.match(errors[0], message);
  }
  // Persian and Indic names are written with joiners.
  const persian = { ...entry, name: 'خواهم' };
  assert.deepEqual(validateDraft(draftWith([named('می\u200cخواهم', 1, undefined, 'other_script')]), persian), []);
});

test('validateDraft: a name in another script never replaces one in Latin letters (#120)', () => {
  const errorsOf = (facts, at = entry) => validateDraft(draftWith(facts), at);
  const errors = errorsOf([named('شعب جاكسون')]);
  assert.equal(errors.length, 1, errors.join('; '));
  assert.match(errors[0], /facts\[0\]\.value for name is not in Latin letters, and "Test Wreck" is: record it as an alt_name/);
  assert.deepEqual(errorsOf([named('Moskvich', 1, undefined, 'other_script')], { ...entry, name: 'Москвич под водой' }), []);
  assert.deepEqual(errorsOf([named('Москвич', 1, undefined, 'misspelling')], { ...entry, name: 'Москвич под водой' }), []);
});

test('CLI: the check reads an older queue entry by the name the place goes by now (#120)', () => {
  const repo = tempRepo(draftWith([named('Jackson Reef')]));
  const older = { ...entry, name: 'شعب جاكسون', tags: { name: 'شعب جاكسون', 'name:en': 'Jackson Reef' } };
  writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify(older) + '\n');
  const r = cli(repo);
  assert.equal(r.status, 1);
  assert.ok(JSON.parse(r.stdout).errors.some((e) => e.includes('is the name the place has')), r.stdout);
});

// ---- #129: a corrected name says why, and keeps the part of a place -----------------------------

test('validateDraft: a name fact gives one of the reasons, and a translation is none of them (#129)', () => {
  assert.deepEqual(NAME_REASONS, ['misspelling', 'placeholder', 'description', 'old_name', 'other_script']);
  const errorsOf = (facts, at = entry) => validateDraft(draftWith(facts), at);
  for (const reason of ['misspelling', 'placeholder', 'description', 'old_name']) assert.deepEqual(errorsOf([named('Cannon Reef', 1, undefined, reason)]), [], reason);
  const missing = errorsOf([{ ...fact('n1', 'name', 'Cannon Reef', 1, 'We dive the Cannon Reef') }]);
  assert.equal(missing.length, 1, missing.join('; '));
  assert.match(missing[0], /facts\[0\]\.reason for name must be one of misspelling\/placeholder\/description\/old_name\/other_script/);
  const translated = errorsOf([named('Big Reef', 1, undefined, 'translation')]);
  assert.equal(translated.length, 1, translated.join('; '));
  assert.match(translated[0], /a translation of a right name is an alt_name/);
  const elsewhere = errorsOf([{ ...fact('a1', 'alt_name', 'Cannons', 1, 'We dive the Cannon Reef'), reason: 'misspelling' }]);
  assert.equal(elsewhere.length, 1, elsewhere.join('; '));
  assert.match(elsewhere[0], /facts\[0\]\.reason is for a name fact only/);
});

test('validateDraft: other_script is the reason only where the entry\'s name is not in Latin letters (#129)', () => {
  const errors = validateDraft(draftWith([named('Cannon Reef', 1, undefined, 'other_script')]), entry);
  assert.equal(errors.length, 1, errors.join('; '));
  assert.match(errors[0], /facts\[0\]\.reason other_script.*"Test Wreck" is in Latin letters/);
});

test('partOf: the words after the entry name\'s last comma (#129)', () => {
  assert.equal(partOf('Ramon Mambru, Est'), 'Est');
  assert.equal(partOf('Sardinaux, Sèche à l\'Huile Nord'), 'Sèche à l\'Huile Nord');
  assert.equal(partOf('A, B, Nord'), 'Nord');
  assert.equal(partOf('Wreck,'), null);
  assert.equal(partOf(', Nord'), null);
  assert.equal(partOf('Cannon Reef'), null);
  assert.equal(partOf(null), null);
});

test('validateDraft: a corrected name keeps the part the entry names (#129)', () => {
  const part = { ...entry, name: 'Ramon Mambru, Est' };
  const errorsOf = (name, at = part) => validateDraft(draftWith([named(name)]), at);
  const dropped = errorsOf('Ramon Meumbru');
  assert.equal(dropped.length, 1, dropped.join('; '));
  assert.match(dropped[0], /facts\[0\]\.value for name drops "Est", the part "Ramon Mambru, Est" names: record it as an alt_name/);
  assert.deepEqual(errorsOf('Ramon Meumbru, Est'), []);
  assert.deepEqual(errorsOf('Ramon Meumbru East Est'), []);
  assert.deepEqual(errorsOf('Rubis, Sud', { ...entry, name: 'Rubís, sud' }), []);
  assert.deepEqual(errorsOf('Rubis Süd', { ...entry, name: 'Rubis, Sud' }), []);
  // A part is a whole word, not the start of a longer one.
  assert.equal(errorsOf('Estuary Reef').length, 1);
  // An entry with nothing after its comma names no part.
  assert.deepEqual(errorsOf('Cannon Reef', { ...entry, name: 'Wreck,' }), []);
});

const AT = { lat: 1.0512, lon: 2.0305, quote: 'the wreck lies at 1.0512, 2.0305 on sand', source: 1 };
const PAGE = { 'https://a.example/': 'We dive the Test Wreck every week: the wreck lies at 1.0512, 2.0305 on sand.' };
const DIVED = fact('f1', 'is_dive_site', 'yes', 1, 'We dive the Test Wreck every week');

test('a position a page gives is kept with its quote and page, and moves nothing (#236)', async () => {
  const without = await run(draftWith([DIVED]), PAGE);
  const checked = await run(draftWith([DIVED], undefined, { positions: [AT] }), PAGE);
  assert.deepEqual(checked.positions, [{ lat: 1.0512, lon: 2.0305, quote: AT.quote, url: 'https://a.example/', evidence_check: 'found' }]);
  assert.deepEqual([checked.verdict, checked.values, checked.entry], [without.verdict, without.values, without.entry]);
  assert.deepEqual(without.positions, []);
});

test('a position’s quote is looked for on its page like any other, and a blocked page gives none', async () => {
  const sources = [src(1, 'https://a.example/'), src(2, 'https://gone.example/'), src(3, 'https://www.blocked.example/x')];
  const positions = [{ ...AT, quote: 'She lies at 1.0512, 2.0305' }, { ...AT, source: 2 }, { ...AT, source: 3 }];
  const checked = await run(draftWith([DIVED], sources, { positions }), PAGE);
  assert.deepEqual(checked.positions.map(({ url, evidence_check: check }) => [url, check]), [
    ['https://a.example/', 'not_found'],
    ['https://gone.example/', 'unchecked'],
  ]);
});

test('validateDraft refuses a position its quote does not give (#236)', () => {
  const errors = (...positions) => validateDraft(draftWith([DIVED], undefined, { positions }), entry);
  assert.deepEqual(errors(AT), []);
  assert.deepEqual(errors({ ...AT, lat: 1.0612 }), ['positions[0] is not the one its quote gives: copy that one']);
  assert.deepEqual(errors({ ...AT, source: 7 }), ['positions[0].source 7 is not one of the sources']);
  assert.deepEqual(errors({ ...AT, lat: '1.0512' }), ['positions[0] needs lat and lon, in degrees']);
  assert.deepEqual(errors({ ...AT, lat: 91 }), ['positions[0] needs lat and lon, in degrees']);
  assert.deepEqual(errors({ ...AT, quote: '' }), ['positions[0].quote must be a non-empty string']);
  assert.deepEqual(errors({ ...AT, quote: `${AT.quote} ${'and on '.repeat(12)}` }), ['positions[0].quote is longer than 25 words']);
  assert.deepEqual(errors('1.0512, 2.0305'), ['positions[0] must be an object']);
  assert.deepEqual(validateDraft(draftWith([DIVED], undefined, { positions: AT }), entry), ['positions must be an array']);
});

test('a position turned round by a sign or a letter its quote leaves out is not found (#236)', async () => {
  const check = async (text, quote, lat, lon) => {
    const draft = draftWith([], undefined, { positions: [{ lat, lon, quote, source: 1 }] });
    assert.deepEqual(validateDraft(draft, entry), [], quote);
    return (await run(draft, { 'https://a.example/': text })).positions[0].evidence_check;
  };
  const page = 'She lies at 52.3418, -5.2630 in the bay.';
  assert.equal(await check(page, 'lies at 52.3418, -5.2630', 52.3418, -5.263), 'found');
  assert.equal(await check(page, 'lies at 52.3418, 5.2630', 52.3418, 5.263), 'not_found');
  const south = 'Position: \u22128.2739, 115.5926.';
  assert.equal(await check(south, '\u22128.2739, 115.5926', -8.2739, 115.5926), 'found');
  assert.equal(await check(south, '-8.2739, 115.5926', -8.2739, 115.5926), 'found', 'whichever minus is typed');
  assert.equal(await check(south, '8.2739, 115.5926', 8.2739, 115.5926), 'not_found');
  const west = 'Position: 52.3418, 5.2630 W.';
  assert.equal(await check(west, '52.3418, 5.2630', 52.3418, 5.263), 'not_found');
  assert.equal(await check(`${west} Another page has 52.3418, 5.2630 for it.`, '52.3418, 5.2630', 52.3418, 5.263), 'found');
});

test('validateDraft says when it cannot read the position a quote gives', () => {
  const errors = validateDraft(draftWith([DIVED], undefined, { positions: [{ ...AT, quote: 'grid reference SM 723 237' }] }), entry);
  assert.match(errors[0], /positions\[0\]\.quote gives no position the check can read.*leave it out/);
});

test('CLI: the counts say how many positions were found, where there are any', () => {
  const draft = draftWith([DIVED], undefined, { positions: [AT, { ...AT, quote: 'She lies at 1.0512, 2.0305' }] });
  const repo = tempRepo(draft);
  writeFileSync(path.join(repo, '.cache', 'pages', `${sha1('https://a.example/')}.json`), JSON.stringify({ cachedAt: 0, page: { url: 'https://a.example/', finalUrl: 'https://a.example/', title: 't', readAt: today, kind: 'html', text: PAGE['https://a.example/'] } }));
  const line = JSON.parse(cli(repo).stdout);
  assert.deepEqual([line.positions, line.positions_found], [2, 1]);
});

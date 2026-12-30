import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { claim, claimNext, pickNext, readState, recordFailure, releaseSite, uncommittedSites } from './state.mjs';

const NOW = new Date('2026-01-10T12:00:00Z');
const hours = (n) => new Date(NOW.getTime() + n * 3600_000);
const entry = (n, tier = 1) => ({ key: `osm:node/${n}`, name: `Site ${n}`, lat: 1, lon: 2, tier, kind: 'site' });
const state = (extra = {}) => ({
  queue: [entry(1), entry(2), entry(3)],
  done: new Set(),
  failures: new Map(),
  claims: new Map(),
  checked: new Set(),
  drafted: new Set(),
  ...extra,
});
const keys = (picks) => picks.map((p) => p.key);

test('a live claim is never handed out twice', () => {
  const s = state();
  const first = pickNext(s, { count: 2, now: NOW });
  for (const p of first) s.claims.set(p.key, hours(6));
  const second = pickNext(s, { count: 2, now: NOW });
  assert.deepEqual(keys(first), ['osm:node/1', 'osm:node/2']);
  assert.deepEqual(keys(second), ['osm:node/3']);
});

test('an expired claim with a checked draft resumes at write, and is not a failure', () => {
  const k = 'osm:node/1';
  const s = state({ claims: new Map([[k, hours(-1)]]), checked: new Set([k]), drafted: new Set([k]) });
  const [pick] = pickNext(s, { count: 1, now: NOW });
  assert.equal(pick.key, k);
  assert.equal(pick.stage, 'write');
  assert.equal(pick.file, 'osm_node_1');
  assert.equal(s.failures.size, 0);
});

test('two failures skip a site; done sites are skipped', () => {
  const s = state({ failures: new Map([['osm:node/1', 2], ['osm:node/2', 1]]), done: new Set(['osm:node/3']) });
  assert.deepEqual(keys(pickNext(s, { count: 5, now: NOW })), ['osm:node/2']);
});

test('queue order is kept across tiers', () => {
  const s = state({ queue: [entry(9, 1), entry(2, 2), entry(5, 3), entry(1, 4)] });
  assert.deepEqual(keys(pickNext(s, { count: 3, now: NOW })), ['osm:node/9', 'osm:node/2', 'osm:node/5']);
});

const tempRepo = () => mkdtempSync(path.join(tmpdir(), 'ponor-state-'));
const writeQueue = (repo, entries) =>
  writeFileSync(path.join(repo, 'queue.jsonl'), entries.map((e) => JSON.stringify(e) + '\n').join(''));

test('readState reads an older queue entry by the name the place goes by now (#120)', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [{ ...entry(1), name: 'شعب جاكسون', tags: { name: 'شعب جاكسون', 'name:en': 'Jackson Reef' } }]);
    assert.equal(readState(repo).queue[0].name, 'Jackson Reef');
    assert.equal(pickNext(readState(repo), { count: 1, now: NOW })[0].name, 'Jackson Reef');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('readState reads done, claims, drafts, checks and failures from files', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2), entry(3), entry(4)]);
    mkdirSync(path.join(repo, 'sites'));
    mkdirSync(path.join(repo, 'work'));
    mkdirSync(path.join(repo, 'state'));
    writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
    claim(repo, [{ key: 'osm:node/2', file: 'osm_node_2' }], NOW);
    const draft = path.join(repo, 'work', 'osm_node_3.draft.json');
    const checkedFile = path.join(repo, 'work', 'osm_node_3.checked.json');
    writeFileSync(draft, '{}');
    writeFileSync(checkedFile, '{}');
    utimesSync(draft, hours(0), hours(0));
    utimesSync(checkedFile, hours(1), hours(1));
    writeFileSync(path.join(repo, 'work', 'osm_node_4.draft.json'), '{}');
    writeFileSync(path.join(repo, 'work', 'osm_node_4.checked.json'), '{}');
    utimesSync(path.join(repo, 'work', 'osm_node_4.checked.json'), hours(0), hours(0));
    utimesSync(path.join(repo, 'work', 'osm_node_4.draft.json'), hours(1), hours(1));
    writeFileSync(
      path.join(repo, 'state', 'failures.jsonl'),
      '{"key":"osm:node/2","at":"x","reason":"r"}\nnot json\n{"key":"osm:node/2","at":"y","reason":"r"}\n',
    );

    const s = readState(repo);
    assert.equal(s.queue.length, 4);
    assert.deepEqual([...s.done], ['osm:node/1']);
    assert.equal(s.claims.get('osm:node/2').toISOString(), hours(6).toISOString());
    assert.deepEqual([...s.drafted].sort(), ['osm:node/3', 'osm:node/4']);
    assert.deepEqual([...s.checked], ['osm:node/3']);
    assert.equal(s.failures.get('osm:node/2'), 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a missing queue is an error that names the fix; missing failures mean none', () => {
  const repo = tempRepo();
  try {
    assert.throws(() => readState(repo), /node scripts\/research\/queue\.mjs/);
    writeQueue(repo, [entry(1)]);
    assert.equal(readState(repo).failures.size, 0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('recordFailure appends a line and removes the claim', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], NOW);
    recordFailure(repo, 'osm:node/1', 'no pages', NOW);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), false);
    const lines = readFileSync(path.join(repo, 'state', 'failures.jsonl'), 'utf8').trim().split('\n');
    assert.deepEqual(JSON.parse(lines[0]), { key: 'osm:node/1', at: NOW.toISOString(), reason: 'no pages' });
    recordFailure(repo, 'osm:node/1', 'again', NOW);
    assert.equal(readState(repo).failures.get('osm:node/1'), 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a released site is free at once, loses no try, and goes back to research with its draft', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }, { key: 'osm:node/2', file: 'osm_node_2' }], NOW);
    const work = (name) => path.join(repo, 'work', name);
    writeFileSync(work('osm_node_1.draft.json'), '{}');
    writeFileSync(work('osm_node_1.checked.json'), '{}');
    releaseSite(repo, 'osm:node/1');
    // A checked file left behind would send the next batch straight to the writer.
    assert.deepEqual(readdirSync(path.join(repo, 'work')).sort(), ['osm_node_1.draft.json', 'osm_node_2.claim.json']);
    const s = readState(repo);
    assert.equal(s.failures.size, 0);
    const picks = pickNext(s, { count: 5, now: NOW });
    assert.deepEqual(picks.map((p) => [p.key, p.stage]), [['osm:node/1', 'research']]);
    releaseSite(repo, 'osm:node/1');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('uncommittedSites counts changed lines under sites, null outside git', () => {
  const repo = tempRepo();
  try {
    assert.equal(uncommittedSites(repo), null);
    execFileSync('git', ['init', '-q'], { cwd: repo });
    mkdirSync(path.join(repo, 'sites'));
    assert.equal(uncommittedSites(repo), 0);
    writeFileSync(path.join(repo, 'sites', 'a.json'), '{}');
    writeFileSync(path.join(repo, 'sites', 'b.json'), '{}');
    writeFileSync(path.join(repo, 'other.txt'), 'x');
    assert.equal(uncommittedSites(repo), 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// The CLIs as the workflow calls them: the repo comes from PONOR_RESEARCH_DIR, no --repo flag.
const run = (script, args, repo) => {
  try {
    const stdout = execFileSync('node', [path.join(import.meta.dirname, script), ...args], {
      // HOME too: next.mjs would find the owner's database settings there and connect with them (#148).
      env: { ...process.env, HOME: repo, PONOR_RESEARCH_DIR: repo },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: error.stdout, stderr: error.stderr };
  }
};

test('fail.mjs takes the key first and the repo from the environment', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], NOW);
    const result = run('fail.mjs', ['osm:node/1', '--reason', 'x'], repo);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), false);
    const [line] = readFileSync(path.join(repo, 'state', 'failures.jsonl'), 'utf8').trim().split('\n');
    const failure = JSON.parse(line);
    assert.equal(failure.key, 'osm:node/1');
    assert.equal(failure.reason, 'x');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('fail.mjs without a reason or without a key is a usage error', () => {
  const repo = tempRepo();
  try {
    assert.equal(run('fail.mjs', ['osm:node/1'], repo).code, 2);
    assert.equal(run('fail.mjs', ['--reason', 'x'], repo).code, 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('release.mjs frees the site and logs no failure; a key that is not an OSM key is a usage error', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], NOW);
    const result = run('release.mjs', ['osm:node/1'], repo);
    assert.equal(result.code, 0, result.stderr);
    // The line fits the workflow's schema, where `released` is the reason, so an agent can return it as is.
    assert.deepEqual(JSON.parse(result.stdout), { key: 'osm:node/1', released: 'the web search was refused' });
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), false);
    assert.equal(existsSync(path.join(repo, 'state', 'failures.jsonl')), false);
    for (const args of [[], ['--repo', repo], ['../../x'], ['osm:node/1/../2']]) assert.equal(run('release.mjs', args, repo).code, 2);
    assert.equal(run('release.mjs', ['osm:node/1'], repo).code, 0, 'a claim already gone is no error');
    const foreign = run('release.mjs', ['osm:node/9'], repo);
    assert.equal(foreign.code, 1, 'a key the queue does not hold');
    assert.equal(foreign.stdout, '');
    assert.match(foreign.stderr, /osm:node\/9 is not in the queue.*nothing was released/i);
    const missing = run('release.mjs', ['osm:node/1', '--repo', path.join(repo, 'nowhere')], repo);
    assert.equal(missing.code, 1, 'a folder that is not the research repo');
    assert.equal(missing.stdout, '');
    assert.match(missing.stderr, /nothing was released/i);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('release.mjs frees its site whatever happens to the files of another', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], NOW);
    // A draft another agent's finish deletes between the listing and the stat: listed, and not there.
    const work = (name) => path.join(repo, 'work', name);
    symlinkSync(work('gone.json'), work('osm_node_2.draft.json'));
    writeFileSync(work('osm_node_2.checked.json'), '{}');
    const result = run('release.mjs', ['osm:node/1'], repo);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(existsSync(work('osm_node_1.claim.json')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('next.mjs with a missing queue exits 1 and names queue.mjs', () => {
  const repo = tempRepo();
  try {
    const result = run('next.mjs', [], repo);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /node scripts\/research\/queue\.mjs/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('next.mjs rejects a count that is not a positive integer', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    assert.equal(run('next.mjs', ['--count', '0'], repo).code, 2);
    assert.equal(run('next.mjs', ['--count', 'abc'], repo).code, 2);
    assert.equal(run('next.mjs', ['--count'], repo).code, 2);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('next.mjs prints the picks and the uncommitted count, and claims the picks', () => {
  const repo = tempRepo();
  try {
    const tags = { name: 'Site 1', 'scuba_diving:maxdepth': '30', source: 'dive-links.com' };
    writeQueue(repo, [{ ...entry(1), from_dive_links: true, tags }, entry(2), entry(3)]);
    const result = run('next.mjs', ['--count', '2'], repo);
    assert.equal(result.code, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.equal(out.repo, repo);
    assert.deepEqual(out.sites.map((s) => s.key), ['osm:node/1', 'osm:node/2']);
    assert.equal(out.sites[0].stage, 'research');
    // The researcher starts from the whole queue entry, so the pick carries it.
    assert.deepEqual(out.sites[0], {
      key: 'osm:node/1',
      file: 'osm_node_1',
      stage: 'research',
      name: 'Site 1',
      lat: 1,
      lon: 2,
      tier: 1,
      kind: 'site',
      from_dive_links: true,
      tags,
    });
    assert.equal(out.sites[1].from_dive_links, false);
    assert.deepEqual(out.sites[1].tags, {});
    assert.equal(out.uncommitted, null);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), true);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_2.claim.json')), true);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_3.claim.json')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// The workflow hands this path to agents that may run from another folder, so it must be absolute.
test('next.mjs prints the research repo as an absolute path, even when --repo is relative', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    const stdout = execFileSync(
      'node',
      [path.join(import.meta.dirname, 'next.mjs'), '--count', '1', '--repo', path.basename(repo)],
      { cwd: path.dirname(repo), env: { ...process.env, HOME: repo }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const out = JSON.parse(stdout);
    assert.equal(path.isAbsolute(out.repo), true);
    assert.equal(realpathSync(out.repo), realpathSync(repo));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// ---- review of PR #101: two batches started together never claim one site ------------------------

const claimText = (repo, n) => readFileSync(path.join(repo, 'work', `osm_node_${n}.claim.json`), 'utf8');

test('a claim is never written over while it is live', () => {
  const repo = tempRepo();
  try {
    const pick = { key: 'osm:node/1', file: 'osm_node_1' };
    assert.deepEqual(claim(repo, [pick], NOW), [pick]);
    const first = claimText(repo, 1);
    assert.deepEqual(claim(repo, [pick], hours(1)), []);
    assert.equal(claimText(repo, 1), first);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a site another batch claimed after this one read the state is skipped, and the next one taken instead', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2), entry(3), entry(4)]);
    const s = readState(repo);
    // The other batch claims site 1 between this batch's read and its claim.
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], hours(-1));
    const theirs = claimText(repo, 1);
    const picks = claimNext(repo, s, { count: 2, now: NOW });
    assert.deepEqual(keys(picks), ['osm:node/2', 'osm:node/3']);
    assert.equal(claimText(repo, 1), theirs, 'the other batch keeps its claim');
    assert.equal(JSON.parse(claimText(repo, 2)).expires_at, hours(6).toISOString());
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_4.claim.json')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('an expired or unreadable claim is replaced', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2)]);
    claim(repo, [{ key: 'osm:node/1', file: 'osm_node_1' }], hours(-7));
    writeFileSync(path.join(repo, 'work', 'osm_node_2.claim.json'), '{"key":"osm:node/2","exp');
    const picks = claimNext(repo, readState(repo), { count: 2, now: NOW });
    assert.deepEqual(keys(picks), ['osm:node/1', 'osm:node/2']);
    for (const n of [1, 2]) assert.equal(JSON.parse(claimText(repo, n)).expires_at, hours(6).toISOString());
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a fresh claim another batch writes while this one sets the expired claim aside is put back, and the site skipped', () => {
  const repo = tempRepo();
  try {
    const pick = { key: 'osm:node/1', file: 'osm_node_1' };
    const file = path.join(repo, 'work', 'osm_node_1.claim.json');
    claim(repo, [pick], hours(-7));
    let fresh = null;
    // The other batch, between this batch's read of the expired claim and its move: it moves the
    // expired claim aside itself and writes its own.
    const beforeMove = () => {
      renameSync(file, `${file}.other.expired`);
      rmSync(`${file}.other.expired`);
      assert.equal(claim(repo, [pick], hours(1)).length, 1);
      fresh = readFileSync(file, 'utf8');
    };
    assert.deepEqual(claim(repo, [pick], NOW, { beforeMove }), [], 'this batch skips the site');
    assert.ok(fresh, 'the other batch claimed it');
    assert.equal(readFileSync(file, 'utf8'), fresh, 'the other batch keeps its claim');
    assert.deepEqual(readdirSync(path.join(repo, 'work')), ['osm_node_1.claim.json'], 'nothing is left aside');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// ---- leads: a place somebody named without a position, once it is linked to a site (#235) --------

const linkedPlace = (key, extra = {}) => ({
  id: '019b0000-0000-7000-8000-000000000001',
  names: [{ name: 'Three Caves', by: ['osm:node/90'] }],
  named_by: [{ centre: 'osm:node/90', centre_name: 'Blue Dive', lat: 1, lon: 2, name: 'Three Caves', url: 'https://blue.example/sites', quote: 'Three Caves (16 m)', where: 'north of the island' }],
  area: [], status: 'linked', link: { key, name: 'Site 2', lat: 1, lon: 2, how: 'auto', at: NOW.toISOString(), against: 'queue' }, not: [], ...extra,
});

test('next.mjs gives a picked site the leads of the place linked to it, and no other site any', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1), entry(2)]);
    mkdirSync(path.join(repo, 'places'));
    const place = linkedPlace('osm:node/2');
    writeFileSync(path.join(repo, 'places', `${place.id}.json`), JSON.stringify(place));
    const { sites } = JSON.parse(run('next.mjs', ['--count', '2'], repo).stdout);
    assert.equal('leads' in sites[0], false);
    assert.deepEqual(sites[1].leads, { names: ['Three Caves'], pages: ['https://blue.example/sites'], where: ['north of the island'] });
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('next.mjs claims nothing when a place cannot be read, and names the file', () => {
  const repo = tempRepo();
  try {
    writeQueue(repo, [entry(1)]);
    mkdirSync(path.join(repo, 'places'));
    writeFileSync(path.join(repo, 'places', 'broken.json'), '{');
    const result = run('next.mjs', [], repo);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /broken\.json.*Nothing was claimed/s);
    assert.equal(existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

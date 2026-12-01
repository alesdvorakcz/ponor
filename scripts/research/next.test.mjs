import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { claim, pickNext, readState, recordFailure, uncommittedSites } from './state.mjs';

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

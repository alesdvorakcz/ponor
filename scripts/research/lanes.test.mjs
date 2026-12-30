// The sites and the centres are two lanes of one machine (#235): the same claims, failures and picks
// over their own queue, results and work folder. next.test.mjs holds how a lane works; this holds that
// the two never meet, also over one key.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CENTRES, SITES, laneOf } from './paths.mjs';
import { claim, claimNext, findEntry, readResults, readState, recordFailure, releaseSite, uncommittedSites } from './state.mjs';

const NOW = new Date('2026-12-30T12:00:00Z');
const KEY = 'osm:node/1';
const site = (n) => ({ key: `osm:node/${n}`, name: `Site ${n}`, lat: 1, lon: 2, tier: 1, kind: 'site', from_dive_links: false, tags: {} });
const centre = (n) => ({ key: `osm:node/${n}`, name: `Centre ${n}`, lat: 1, lon: 2, country: 'HR', kind: 'centre', tier: 1, held: { phone: '1' }, tags: { name: `Centre ${n}` } });

// OpenStreetMap may turn a place into a centre between two queues, so one key can stand in both.
function withRepo(run) {
  const repo = mkdtempSync(path.join(tmpdir(), 'ponor-lanes-'));
  try {
    writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify(site(1)) + '\n');
    writeFileSync(path.join(repo, 'centre-queue.jsonl'), [centre(1), centre(2)].map((e) => JSON.stringify(e) + '\n').join(''));
    return run(repo);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

test('a flag names the centres\' lane, and the sites\' is the default', () => {
  assert.equal(laneOf(['osm:node/1', '--repo', '/x']), SITES);
  assert.equal(laneOf(['osm:node/1', '--centre']), CENTRES);
});

test('a centre is picked with what we hold of it, and claimed in its own lane', () => withRepo((repo) => {
  const picks = claimNext(repo, readState(repo, CENTRES), { count: 1, now: NOW });
  assert.deepEqual(picks, [{ key: KEY, file: 'osm_node_1', name: 'Centre 1', lat: 1, lon: 2, country: 'HR', kind: 'centre', tier: 1, held: { phone: '1' }, tags: { name: 'Centre 1' } }]);
  assert.deepEqual(readdirSync(path.join(repo, 'work')), ['centres']);
  assert.deepEqual(readdirSync(path.join(repo, 'work', 'centres')), ['osm_node_1.claim.json']);
  assert.equal(readState(repo).claims.size, 0, 'the site of the same key is free');
  assert.equal(findEntry(repo, KEY, CENTRES).name, 'Centre 1');
  assert.equal(findEntry(repo, KEY).name, 'Site 1');
}));

test('done, failed and released count in one lane only', () => withRepo((repo) => {
  mkdirSync(path.join(repo, 'centres'));
  writeFileSync(path.join(repo, 'centres', 'osm_node_1.json'), JSON.stringify({ key: KEY }));
  assert.deepEqual([...readState(repo, CENTRES).done], [KEY]);
  assert.deepEqual([...readState(repo).done], []);
  assert.deepEqual(readResults(repo, CENTRES), [{ key: KEY }]);
  assert.deepEqual(readResults(repo), []);

  claim(repo, [{ key: KEY, file: 'osm_node_1' }], NOW);
  recordFailure(repo, KEY, 'no page', NOW, CENTRES);
  assert.equal(readState(repo, CENTRES).failures.get(KEY), 1);
  assert.equal(readState(repo).failures.size, 0);
  releaseSite(repo, KEY, CENTRES);
  assert.equal(readState(repo).claims.size, 1, 'the site keeps its claim');
}));

test('the sites the admin marked are no centres', () => withRepo((repo) => {
  mkdirSync(path.join(repo, 'work'));
  writeFileSync(path.join(repo, 'work', 'marked.jsonl'), JSON.stringify({ ...site(7), tier: 0 }) + '\n');
  assert.equal(readState(repo).queue.length, 2);
  assert.deepEqual(readState(repo, CENTRES).queue.map((e) => e.name), ['Centre 1', 'Centre 2']);
}));

test('a missing queue names the script that builds it', () => withRepo((repo) => {
  rmSync(path.join(repo, 'centre-queue.jsonl'));
  assert.throws(() => readState(repo, CENTRES), /centre-queue\.jsonl is missing: run `node scripts\/research\/centre-queue\.mjs` first/);
  assert.equal(readState(repo).queue.length, 1);
}));

const run = (script, args) => {
  try {
    return { code: 0, stdout: execFileSync('node', [path.join(import.meta.dirname, script), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: error.stdout, stderr: error.stderr };
  }
};

test('fail.mjs and release.mjs with --centre act on the centre alone, wherever the flag stands', () => withRepo((repo) => {
  const both = () => [SITES, CENTRES].forEach((lane) => claim(repo, [{ key: KEY, file: 'osm_node_1' }], new Date(), {}, lane));
  const claimed = () => [existsSync(path.join(repo, 'work', 'osm_node_1.claim.json')), existsSync(path.join(repo, 'work', 'centres', 'osm_node_1.claim.json'))];
  both();
  const failed = run('fail.mjs', ['--centre', KEY, '--reason', 'no page', '--repo', repo]);
  assert.equal(failed.code, 0, failed.stderr);
  assert.deepEqual(claimed(), [true, false]);
  assert.equal(JSON.parse(readFileSync(path.join(repo, 'state', 'centre-failures.jsonl'), 'utf8')).reason, 'no page');
  assert.equal(existsSync(path.join(repo, 'state', 'failures.jsonl')), false);
  both();
  const released = run('release.mjs', [KEY, '--centre', '--repo', repo]);
  assert.equal(released.code, 0, released.stderr);
  assert.deepEqual(JSON.parse(released.stdout), { key: KEY, released: 'the web search was refused' });
  assert.deepEqual(claimed(), [true, false]);
  const unknown = run('release.mjs', ['osm:node/9', '--centre', '--repo', repo]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /not in the queue/);
}));

test('the reader logs a centre\'s unreadable page in the centres\' lane', () => withRepo((repo) => {
  const read = run('page.mjs', ['https://dive-links.com/x', '--site', KEY, '--centre', '--repo', repo]);
  assert.equal(read.stdout, 'UNREADABLE: blocked-domain\n');
  assert.deepEqual(readdirSync(path.join(repo, 'work', 'centres')), ['osm_node_1.reads.jsonl']);
}));

test('uncommittedSites counts the results of its lane', () => withRepo((repo) => {
  execFileSync('git', ['init', '-q'], { cwd: repo });
  mkdirSync(path.join(repo, 'centres'));
  writeFileSync(path.join(repo, 'centres', 'a.json'), '{}');
  assert.equal(uncommittedSites(repo, CENTRES), 1);
  assert.equal(uncommittedSites(repo), 0);
}));

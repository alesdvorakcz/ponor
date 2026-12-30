import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitMessage } from './commit.mjs';
import { proposals } from './regions.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'commit.mjs');

test('commitMessage counts sites per tier, ascending', () => {
  const tiers = [...Array(3).fill(2), ...Array(20).fill(1)].map((tier) => ({ tier }));
  assert.equal(commitMessage(tiers), 'Research: 23 sites (tier 1: 20, tier 2: 3)');
  assert.equal(commitMessage([{ tier: 1 }]), 'Research: 1 site (tier 1: 1)');
  assert.equal(commitMessage([{ tier: '?' }, { tier: 3 }]), 'Research: 2 sites (tier 3: 1, tier ?: 1)');
  assert.equal(commitMessage([{ tier: 1 }, { tier: 1 }, { tier: 1 }], 1), 'Research: 3 sites (tier 1: 3); 1 removed');
  assert.equal(commitMessage([], 2), 'Research: 2 removed');
});

const result = (key, name, countries) => ({ key, region: { id: null, proposal: { name, countries } } });

test('commitMessage names marked sites as such, before the tiers (#148)', () => {
  assert.equal(commitMessage([{ tier: 2 }, { tier: 0 }, { tier: 0 }]), 'Research: 3 sites (marked: 2, tier 2: 1)');
});

test('proposals fold spellings together, merge countries and rank by sites', () => {
  const list = proposals([
    result('osm:node/1', 'Red Sea', ['EG']),
    result('osm:node/2', 'Bali', ['ID']),
    result('osm:node/3', 'red sea', ['SA']),
    result('osm:node/4', 'Red  Sea', ['EG']),
    result('osm:node/5', 'Red Sea', ['EG']),
    { key: 'osm:node/6', region: { id: 'x', proposal: null } },
  ]);
  assert.deepEqual(list, [
    { name: 'Red Sea', countries: ['EG', 'SA'], sites: 4, examples: ['osm:node/1', 'osm:node/3', 'osm:node/4'] },
    { name: 'Bali', countries: ['ID'], sites: 1, examples: ['osm:node/2'] },
  ]);
});

const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });

function makeRepo({ withRemote = true } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ponor-commit-'));
  const remote = path.join(root, 'remote.git');
  const repo = path.join(root, 'repo');
  mkdirSync(repo);
  git(repo, 'init', '-b', 'main');
  writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify({ key: 'osm:node/1', tier: 1 }) + '\n' + JSON.stringify({ key: 'osm:node/2', tier: 2 }) + '\n');
  writeFileSync(path.join(repo, '.gitignore'), 'work/\n.cache/\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'init');
  if (withRemote) {
    git(root, 'init', '--bare', '-b', 'main', remote);
    git(repo, 'remote', 'add', 'origin', remote);
    git(repo, 'push', '-u', 'origin', 'main');
  }
  mkdirSync(path.join(repo, 'sites'));
  return { repo, remote };
}

const run = (repo) => spawnSync('node', [script, '--repo', repo], { env, encoding: 'utf8' });
const count = (repo) => git(repo, 'rev-list', '--count', 'HEAD').trim();

test('commit.mjs makes one commit, pushes it, and a second run has nothing to do', () => {
  const { repo, remote } = makeRepo();
  mkdirSync(path.join(repo, 'work'));
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
  writeFileSync(path.join(repo, 'sites', 'osm_node_2.json'), '{}');
  writeFileSync(path.join(repo, 'work', 'osm_node_3.draft.json'), '{}');

  const first = run(repo);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Research: 2 sites \(tier 1: 1, tier 2: 1\)/);
  assert.equal(count(repo), '2');
  assert.equal(git(remote, 'rev-parse', 'main').trim(), git(repo, 'rev-parse', 'HEAD').trim());
  assert.equal(git(repo, 'ls-files', 'work').trim(), '');

  const second = run(repo);
  assert.equal(second.status, 0);
  assert.match(second.stdout, /Nothing to commit\./);
  assert.equal(count(repo), '2');
});

test('commit.mjs leaves changes staged outside the research paths alone', () => {
  const { repo } = makeRepo();
  writeFileSync(path.join(repo, 'other.txt'), 'x');
  git(repo, 'add', 'other.txt');
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');

  const result = run(repo);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git(repo, 'show', '--name-only', '--format=', 'HEAD').trim(), 'sites/osm_node_1.json');
  assert.equal(git(repo, 'diff', '--cached', '--name-only').trim(), 'other.txt');

  // Only an unrelated staged file: still nothing for research to commit.
  assert.match(run(repo).stdout, /Nothing to commit\./);
});

test('commit.mjs commits and reports removed site files', () => {
  const { repo } = makeRepo();
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
  writeFileSync(path.join(repo, 'sites', 'osm_node_2.json'), '{}');
  assert.equal(run(repo).status, 0);

  rmSync(path.join(repo, 'sites', 'osm_node_2.json'));
  const removed = run(repo);
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /^Research: 1 removed$/m);
  assert.match(removed.stdout, /osm_node_2/);
  assert.equal(git(repo, 'ls-files', 'sites').trim(), 'sites/osm_node_1.json');

  writeFileSync(path.join(repo, 'sites', 'osm_node_3.json'), '{}');
  rmSync(path.join(repo, 'sites', 'osm_node_1.json'));
  const both = run(repo);
  assert.match(both.stdout, /Research: 1 site \(tier \?: 1\); 1 removed/);
});

test('commit.mjs counts a result under our own id as marked, though its mark is closed by now (#148)', () => {
  const { repo } = makeRepo();
  writeFileSync(path.join(repo, 'sites', 'site_019ad000-0000-7000-8000-000000000001.json'), '{}');
  assert.match(run(repo).stdout, /Research: 1 site \(marked: 1\)/);
});

test('commit.mjs commits a state-only change as an update', () => {
  const { repo } = makeRepo();
  mkdirSync(path.join(repo, 'state'));
  writeFileSync(path.join(repo, 'state', 'failures.jsonl'), '{}\n');
  const result = run(repo);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Research: update state/);
});

test('commit.mjs keeps the commit and exits 1 when the push fails', () => {
  const { repo } = makeRepo({ withRemote: false });
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
  const result = run(repo);
  assert.equal(result.status, 1);
  assert.notEqual(result.stderr.trim(), '');
  assert.equal(count(repo), '2');
});

test('a failed push says how to finish it, and the next run pushes what waits', () => {
  const { repo, remote } = makeRepo();
  const head = () => git(repo, 'rev-parse', 'HEAD').trim();
  const pushed = () => git(remote, 'rev-parse', 'main').trim();
  git(repo, 'remote', 'set-url', 'origin', path.join(path.dirname(remote), 'missing.git'));
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');

  const failed = run(repo);
  assert.equal(failed.status, 1);
  assert.ok(
    failed.stderr.includes('Committed locally — run `node scripts/research/commit.mjs` again or `git push` in the research repo.'),
    failed.stderr,
  );
  assert.equal(count(repo), '2');
  assert.notEqual(pushed(), head());

  git(repo, 'remote', 'set-url', 'origin', remote);
  const rerun = run(repo);
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.match(rerun.stdout, /Pushed\./);
  assert.equal(count(repo), '2', 'nothing new is committed');
  assert.equal(pushed(), head());
  assert.match(run(repo).stdout, /^Nothing to commit\.$/m);
});

// ---- centres, finds and places (#235) ---------------------------------------------------------

test('commitMessage says what else is there after the sites, whose wording stays', () => {
  const sites = [{ tier: 1 }, { tier: 1 }];
  assert.equal(commitMessage(sites, 0, {}), 'Research: 2 sites (tier 1: 2)');
  assert.equal(commitMessage([], 0, { centres: 20 }), 'Research: 20 centres');
  assert.equal(commitMessage([], 0, { centres: 1 }), 'Research: 1 centre');
  assert.equal(commitMessage([], 0, { linked: 3 }), 'Research: 3 places linked');
  assert.equal(commitMessage([], 0, { places: 1, linked: 1 }), 'Research: 1 new place without a position, 1 place linked');
  assert.equal(commitMessage(sites, 1, { centres: 20, finds: ['CZ', 'MU'], places: 41, linked: 3 }), 'Research: 2 sites (tier 1: 2), 20 centres, centres found in CZ and MU, 41 new places without a position, 3 places linked; 1 removed');
  assert.equal(commitMessage([], 2, { centres: 1 }), 'Research: 1 centre; 2 removed');
});

test('commit.mjs commits the centres, the finds, the places and the centres\' queue, and counts a link once', () => {
  const { repo } = makeRepo();
  const put = (file, data) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), JSON.stringify(data));
  };
  const place = (n, status) => put(`places/019b0000-0000-7000-8000-00000000000${n}.json`, { id: `${n}`, status });
  put('centre-queue.jsonl', {});
  put('centres/osm_node_1.json', {});
  put('centres/osm_node_2.json', {});
  put('finds/CZ.json', {});
  place(1, 'open');
  place(2, 'open');
  place(3, 'linked');
  const first = run(repo);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^Research: 2 centres, centres found in CZ, 3 new places without a position, 1 place linked$/m);
  assert.equal(git(repo, 'status', '--porcelain').trim(), '');

  // A place that changes without being linked anew says only that something changed.
  put('places/019b0000-0000-7000-8000-000000000003.json', { id: '3', status: 'linked', more: true });
  assert.match(run(repo).stdout, /^Research: update state$/m);
  place(1, 'linked');
  assert.match(run(repo).stdout, /^Research: 1 place linked$/m);

  rmSync(path.join(repo, 'centres', 'osm_node_2.json'));
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
  const both = run(repo);
  assert.match(both.stdout, /^Research: 1 site \(tier 1: 1\); 1 removed$/m);
  assert.match(both.stdout, /^Removed: centres\/osm_node_2$/m);
});

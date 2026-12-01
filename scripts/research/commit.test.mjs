import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
});

const result = (key, name, countries) => ({ key, region: { id: null, proposal: { name, countries } } });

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

test('commit.mjs makes one commit, pushes it, and a second run has nothing to do', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ponor-commit-'));
  const remote = path.join(root, 'remote.git');
  const repo = path.join(root, 'repo');
  mkdirSync(repo);
  git(root, 'init', '--bare', '-b', 'main', remote);
  git(repo, 'init', '-b', 'main');
  git(repo, 'remote', 'add', 'origin', remote);
  writeFileSync(path.join(repo, 'queue.jsonl'), JSON.stringify({ key: 'osm:node/1', tier: 1 }) + '\n' + JSON.stringify({ key: 'osm:node/2', tier: 2 }) + '\n');
  writeFileSync(path.join(repo, '.gitignore'), 'work/\n.cache/\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'init');
  git(repo, 'push', '-u', 'origin', 'main');

  mkdirSync(path.join(repo, 'sites'));
  mkdirSync(path.join(repo, 'work'));
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{}');
  writeFileSync(path.join(repo, 'sites', 'osm_node_2.json'), '{}');
  writeFileSync(path.join(repo, 'work', 'osm_node_3.draft.json'), '{}');

  const run = () => spawnSync('node', [script, '--repo', repo], { env, encoding: 'utf8' });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Research: 2 sites \(tier 1: 1, tier 2: 1\)/);
  assert.equal(git(repo, 'rev-list', '--count', 'HEAD').trim(), '2');
  assert.equal(git(remote, 'rev-parse', 'main').trim(), git(repo, 'rev-parse', 'HEAD').trim());
  assert.equal(git(repo, 'ls-files', 'work').trim(), '');

  const second = run();
  assert.equal(second.status, 0);
  assert.match(second.stdout, /Nothing to commit\./);
  assert.equal(git(repo, 'rev-list', '--count', 'HEAD').trim(), '2');
});

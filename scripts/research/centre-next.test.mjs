// How a pick and a claim work is held by next.test.mjs and lanes.test.mjs; this holds the script.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CENTRE_SCRIPTS, preflight } from './preflight.mjs';

const centre = (n) => ({ key: `osm:node/${n}`, name: `Centre ${n}`, lat: 1, lon: 2, country: 'HR', kind: 'centre', tier: 1, held: {}, tags: { name: `Centre ${n}` } });
const run = (...args) => spawnSync(process.execPath, [path.join(import.meta.dirname, 'centre-next.mjs'), ...args], { encoding: 'utf8' });

test('centre-next.mjs prints and claims the picks, ten without a count', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'centre-next-'));
  assert.match(run('--repo', repo).stderr, /centre-queue\.jsonl is missing/);
  writeFileSync(path.join(repo, 'centre-queue.jsonl'), Array.from({ length: 13 }, (_, i) => JSON.stringify(centre(i + 1)) + '\n').join(''));
  const two = run('--count', '2', '--repo', repo);
  assert.equal(two.status, 0, two.stderr);
  const out = JSON.parse(two.stdout);
  assert.deepEqual(Object.keys(out), ['repo', 'centres', 'uncommitted']);
  assert.equal(out.repo, repo);
  assert.deepEqual(out.centres.map((c) => c.file), ['osm_node_1', 'osm_node_2']);
  const next = JSON.parse(run('--repo', repo).stdout);
  assert.equal(next.centres.length, 10);
  assert.equal(next.centres[0].key, 'osm:node/3', 'a claimed centre is not handed out twice');
  assert.equal(readdirSync(path.join(repo, 'work', 'centres')).length, 12);
  for (const bad of ['0', 'abc', '-1']) assert.equal(run('--count', bad, '--repo', repo).status, 2);
});

test('the scripts a centre\'s agent runs all load here, and a missing package names the one it stops', async () => {
  assert.equal(await preflight({ scripts: CENTRE_SCRIPTS }), null);
  for (const script of CENTRE_SCRIPTS) assert.ok(existsSync(path.join(import.meta.dirname, script)), script);
  const line = await preflight({ scripts: CENTRE_SCRIPTS, load: async (script) => { if (script.includes('centre-check')) throw new Error("Cannot find package 'x'"); } });
  assert.match(line, /centre-check\.mjs fails to load.*npm install/);
});

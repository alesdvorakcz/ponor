// Run with `node --test 'scripts/research/*.test.mjs'`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'regions.mjs');
const ID = '019ad000-0000-7000-8000-0000000000a1';

const repoWith = (regions) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'research-regions-'));
  if (regions !== null) writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(regions));
  return repo;
};

const at = (position, repo) => spawnSync(process.execPath, [SCRIPT, '--at', position, '--repo', repo], { encoding: 'utf8' });

// Limited to Indonesia, so the answer also depends on the position's country.
const BALI = [{ id: ID, name: 'Bali', countries: ['ID'], areas: [{ box: [-8.95, 114.4, -8, 115.78], countries: ['ID'] }] }];

test('--at prints the region a position lies in, south and west included', () => {
  const run = at('-8.2739,115.5926', repoWith(BALI));
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { id: ID, name: 'Bali' });
});

test('--at prints null where no region is, and when there is no list yet', () => {
  assert.equal(at('64.2558,-21.1172', repoWith(BALI)).stdout.trim(), 'null');
  assert.equal(at('-8.2739,115.5926', repoWith(null)).stdout.trim(), 'null');
});

test('--at refuses what is not a position', () => {
  for (const bad of ['here', '-8.27', '-8.27,', '115.59,-8.27']) {
    const run = at(bad, repoWith(BALI));
    assert.equal(run.status, 1, bad);
    assert.match(run.stderr, /--at/);
  }
});

test('--at says in one line what is wrong with the list, without a stack trace', () => {
  const run = at('-8.2739,115.5926', repoWith([{ ...BALI[0], areas: [{ box: [-8, 114.4, -8.95, 115.78] }] }]));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^regions\.json: Bali[^\n]*\n$/);
  assert.equal(run.stdout, '');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { researchRepo, fileOf, repoPaths } from './paths.mjs';

test('fileOf and an explicit --repo', () => {
  assert.equal(fileOf('osm:way/42'), 'osm_way_42');
  assert.equal(fileOf('site:0190abc'), 'site_0190abc');
  assert.equal(researchRepo({ argv: ['--repo', '/tmp/r'], env: {}, cwd: '/' }), '/tmp/r');
});

test('the environment variable is used when --repo is absent', () => {
  assert.equal(researchRepo({ argv: [], env: { PONOR_RESEARCH_DIR: '/tmp/e' }, cwd: '/' }), '/tmp/e');
});

test('the default sits beside the main checkout, also from a worktree', () => {
  const dir = researchRepo({ argv: [], env: {}, cwd: process.cwd() });
  assert.match(dir, /\/ponor-research$/);
});

test('repoPaths lays out the research repo', () => {
  const p = repoPaths('/r');
  assert.equal(p.queue, '/r/queue.jsonl');
  assert.equal(p.regions, '/r/regions.json');
  assert.equal(p.sites, '/r/sites');
  assert.equal(p.work, '/r/work');
  assert.equal(p.cache, '/r/.cache/pages');
  assert.equal(p.state, '/r/state');
  assert.equal(p.failures, '/r/state/failures.jsonl');
  assert.equal(p.others, '/r/other-places.jsonl');
  assert.equal(p.answers, '/r/answers.jsonl');
});

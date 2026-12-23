// A batch on a checkout whose packages are missing (node_modules from before a dependency was
// added) must stop before it claims a site, and must never charge a site for it. On 2026-12-01 a
// batch of eight claimed every site, then every agent found the reader crashing on a missing package
// and five of them logged it as the site's failure.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { preflight } from './preflight.mjs';

const SCRIPTS = path.join(import.meta.dirname, '..');
const CHECKOUT = path.join(SCRIPTS, '..');

// A copy of scripts/research and the folders it imports from, in a folder with no node_modules above it, so every
// package the scripts import is missing, as after a pull that added one. Its real path, because a
// script runs its main only when started by that path, and macOS's temp folder sits behind a link.
function bareCheckout() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ponor-bare-')));
  for (const dir of ['research', 'osm', 'catalogue']) cpSync(path.join(SCRIPTS, dir), path.join(root, 'scripts', dir), { recursive: true });
  return root;
}

function researchRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), 'ponor-state-'));
  const entry = (n) => ({ key: `osm:node/${n}`, name: `Site ${n}`, lat: 1, lon: 2, tier: 1, kind: 'site' });
  writeFileSync(path.join(repo, 'queue.jsonl'), [entry(1), entry(2)].map((e) => JSON.stringify(e) + '\n').join(''));
  return repo;
}

// With no HOME of the owner's: next.mjs would find the database settings there and connect with them (#148).
const run = (root, script, args) => {
  const env = { ...process.env, HOME: tmpdir() };
  delete env.PONOR_DATABASE_URL;
  try {
    const stdout = execFileSync('node', [path.join(root, 'scripts', 'research', script), ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: error.stdout, stderr: error.stderr };
  }
};

test('next.mjs claims nothing when the research scripts cannot start, and says to run npm install', () => {
  const root = bareCheckout();
  const repo = researchRepo();
  try {
    const result = run(root, 'next.mjs', ['--count', '2', '--repo', repo]);
    assert.equal(result.code, 1, result.stdout);
    assert.equal(result.stdout, '', 'no pick for the workflow to act on');
    // Whichever package the scripts load first: not one by name.
    assert.match(result.stderr, /Cannot find package/);
    assert.match(result.stderr, /npm install/);
    assert.match(result.stderr, /nothing was claimed/i);
    assert.equal(existsSync(path.join(repo, 'work')), false, 'no claim file was written');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('fail.mjs records no failure when the research scripts cannot start, and keeps the claim', () => {
  const root = bareCheckout();
  const repo = researchRepo();
  try {
    mkdirSync(path.join(repo, 'work'));
    const claim = path.join(repo, 'work', 'osm_node_1.claim.json');
    writeFileSync(claim, JSON.stringify({ key: 'osm:node/1', claimed_at: '2026-01-10T12:00:00Z', expires_at: '2026-01-10T18:00:00Z' }));
    const result = run(root, 'fail.mjs', ['osm:node/1', '--reason', 'the page reader crashes', '--repo', repo]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /npm install/);
    assert.match(result.stderr, /not the site/i);
    assert.equal(existsSync(path.join(repo, 'state', 'failures.jsonl')), false, 'no failure is charged to the site');
    assert.equal(existsSync(claim), true, 'the claim runs out on its own');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test('preflight passes in this checkout, where the packages are installed', async () => {
  assert.equal(await preflight(), null);
});

test('a missing package names the script and says to run npm install', async () => {
  const missing = Object.assign(new Error("Cannot find package 'left-pad' imported from /x/page.mjs"), { code: 'ERR_MODULE_NOT_FOUND' });
  const line = await preflight({ load: async () => { throw missing; } });
  assert.match(line, /page\.mjs/);
  assert.match(line, /Cannot find package 'left-pad'/);
  assert.match(line, /npm install/);
});

// A bumped package fails with other words than a missing one (an export it no longer has is a
// SyntaxError, a new subpath "Cannot find module"), so npm install comes first for every load error,
// and the script named is what to fix when it still fails: a parse error, or a schema Ajv refuses.
test('any other load error says npm install first, then to fix the script it names', async () => {
  const load = async (script) => {
    if (script === './finish.mjs') throw new SyntaxError("The requested module 'ajv' does not provide an export named 'Ajv2020'");
  };
  const line = await preflight({ load });
  assert.match(line, /does not provide an export named/);
  assert.match(line, /npm install.*if it still fails, fix finish\.mjs/);
});

test('the region lookup the writer runs is checked too', async () => {
  const load = async (script) => {
    if (script === './regions.mjs') throw new Error("Cannot find package '@rapideditor/country-coder'");
  };
  assert.match(await preflight({ load }), /regions\.mjs fails to load.*country-coder/);
});

const BAD_AREA = [{ id: '019ad000-0000-7000-8000-0000000000a1', name: 'Bali', countries: ['ID'], areas: [{ box: [1, 1, 2, 2], country: ['ID'] }] }];

test('next.mjs claims nothing when the region list cannot be used, and names the region', () => {
  const repo = researchRepo();
  try {
    writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(BAD_AREA));
    const result = run(CHECKOUT, 'next.mjs', ['--count', '2', '--repo', repo]);
    assert.equal(result.code, 1, result.stdout);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /regions\.json: Bali/);
    assert.match(result.stderr, /nothing was claimed/i);
    assert.equal(existsSync(path.join(repo, 'work')), false, 'no claim file was written');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('fail.mjs charges no site with a region list that cannot be used, and keeps the claim', () => {
  const repo = researchRepo();
  try {
    writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(BAD_AREA));
    mkdirSync(path.join(repo, 'work'));
    const claim = path.join(repo, 'work', 'osm_node_1.claim.json');
    writeFileSync(claim, JSON.stringify({ key: 'osm:node/1', claimed_at: '2026-01-10T12:00:00Z', expires_at: '2026-01-10T18:00:00Z' }));
    const result = run(CHECKOUT, 'fail.mjs', ['osm:node/1', '--reason', 'the region lookup crashes', '--repo', repo]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /regions\.json: Bali/);
    assert.match(result.stderr, /not the site/i);
    assert.equal(existsSync(path.join(repo, 'state', 'failures.jsonl')), false);
    assert.equal(existsSync(claim), true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('a good region list, and none yet, let a batch start', () => {
  for (const list of [null, [], [{ ...BAD_AREA[0], areas: [{ box: [1, 1, 2, 2] }] }]]) {
    const repo = researchRepo();
    try {
      if (list !== null) writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(list));
      const result = run(CHECKOUT, 'next.mjs', ['--count', '1', '--repo', repo]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).sites.length, 1);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }
});

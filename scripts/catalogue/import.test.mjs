// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The command end to end needs the throwaway
// database (testing-db.mjs); the rest runs anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDesired, checkOverpass } from './import.mjs';
import { result } from './testing.mjs';
import { DB, freshCatalogue, integration } from './testing-db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'overpass-small.json');
const elements = JSON.parse(readFileSync(FIXTURE, 'utf8')).elements;

test('checkOverpass stops a partial or empty answer', () => {
  assert.match(checkOverpass({ remark: 'runtime error: Query timed out in "query"', elements: [{}] }), /runtime error/);
  assert.match(checkOverpass({ elements: [] }), /no elements/);
  assert.match(checkOverpass({}), /no elements/);
  assert.equal(checkOverpass({ elements: [{ type: 'node' }] }), null);
});

test('buildDesired: what goes in, what is left out, and research by key', () => {
  const results = [result({ key: 'osm:node/1' }), result({ key: 'osm:node/4' }), result({ key: 'osm:node/99' }), result({ key: 'osm:way/3' })];
  const built = buildDesired(elements, results, []);
  assert.deepEqual(
    built.desired.map((want) => [want.sourceId, want.table, want.kind, want.research !== null]),
    [
      ['node/1', 'dive_sites', 'site', true],
      ['node/2', 'dive_sites', 'site', false],
      ['way/3', 'dive_centers', 'centre', false],
      ['node/4', 'dive_sites', 'wreck_candidate', true],
      ['node/5', 'dive_sites', 'wreck_candidate', false],
    ],
  );
  assert.equal(built.desired[1].osm.research, 'unclear');
  assert.equal(built.skipped.unnamed, 1);
  assert.deepEqual(built.researchWithoutSite.sort(), ['node/99', 'way/3']);
  assert.equal(built.noCountry, 0);
});

const R1 = '019ad000-0000-7000-8000-0000000000a1';
const R2 = '019ad000-0000-7000-8000-0000000000a2';
// The fixture's sites lie between 35.90 and 35.95 north; node/2 is the one at 35.95.
const REGIONS = [
  { id: R1, name: 'South', countries: ['MT'], areas: [{ box: [35.5, 14, 35.94, 15] }] },
  { id: R2, name: 'Elsewhere', countries: ['IT'], areas: [] },
];

test('buildDesired: a site gets the region its position is in, researched or not; a centre gets none', () => {
  const built = buildDesired(elements, [result({ key: 'osm:node/1' })], REGIONS);
  const of = Object.fromEntries(built.desired.map((want) => [want.sourceId, want]));
  assert.equal(of['node/1'].osm.region_id, R1);
  assert.equal(of['node/1'].research.region_id, null, 'a result naming no region leaves the position to decide');
  assert.equal(of['node/5'].osm.region_id, R1);
  assert.equal(of['node/2'].osm.region_id, null);
  assert.equal('region_id' in of['way/3'].osm, false);
  assert.equal(built.noRegion, 1);
  assert.deepEqual(built.regionByResearch, []);
});

test('buildDesired: research naming another region than the position is kept and listed', () => {
  const moved = result({ key: 'osm:node/1', region: { id: R2, proposal: null } });
  const same = result({ key: 'osm:node/4', region: { id: R1, proposal: null } });
  const built = buildDesired(elements, [moved, same], REGIONS);
  const of = Object.fromEntries(built.desired.map((want) => [want.sourceId, want]));
  assert.equal(of['node/1'].research.region_id, R2);
  assert.deepEqual(built.regionByResearch, ['node/1']);
});

test('buildDesired: research giving a site without a region one is listed, and counts as having one', () => {
  const built = buildDesired(elements, [result({ key: 'osm:node/2', region: { id: R2, proposal: null } })], REGIONS);
  assert.equal(built.noRegion, 0);
  assert.deepEqual(built.regionByResearch, ['node/2']);
});

const researchRepoWith = (results) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'catalogue-repo-'));
  mkdirSync(path.join(repo, 'sites'));
  writeFileSync(path.join(repo, 'regions.json'), '[]');
  for (const r of results) writeFileSync(path.join(repo, 'sites', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  return repo;
};

const command = (args, env) =>
  spawnSync(process.execPath, [path.join(here, 'import.mjs'), '--input', FIXTURE, ...args], { encoding: 'utf8', env });

const withoutDatabase = () => {
  const env = { ...process.env };
  delete env.PONOR_DATABASE_URL;
  delete env.PONOR_DATABASE_CA;
  return env;
};

test('with no connection setting the command stops with one sentence and writes nothing', () => {
  const run = command(['--repo', researchRepoWith([])], withoutDatabase());
  assert.equal(run.status, 1);
  assert.match(run.stderr, /PONOR_DATABASE_URL is not set/);
});

test('a research repo that is not there stops the command before anything is read as "no research"', () => {
  const missing = command(['--repo', path.join(tmpdir(), 'catalogue-no-such-repo-76')], withoutDatabase());
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /research repo/);
  const repo = researchRepoWith([]);
  rmSync(path.join(repo, 'regions.json'));
  const noRegions = command(['--repo', repo], withoutDatabase());
  assert.equal(noRegions.status, 1);
  assert.match(noRegions.stderr, /regions\.json/);
});

test('a partial Overpass answer stops the command before it connects', () => {
  const partial = path.join(mkdtempSync(path.join(tmpdir(), 'catalogue-overpass-')), 'partial.json');
  writeFileSync(partial, JSON.stringify({ remark: 'runtime error: Query timed out in "query"', elements: elements.slice(0, 2) }));
  // A database nobody listens on: had the command connected first, it would say so.
  const env = { ...withoutDatabase(), PONOR_DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:9/none' };
  const run = spawnSync(process.execPath, [path.join(here, 'import.mjs'), '--input', partial, '--repo', researchRepoWith([])], {
    encoding: 'utf8',
    env,
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Overpass stopped the query/);
  assert.doesNotMatch(run.stderr, /connect/i);
});

test('a broken research file stops the command and names the file', () => {
  const repo = researchRepoWith([]);
  writeFileSync(path.join(repo, 'sites', 'osm_node_1.json'), '{ "key": 1 }');
  const run = command(['--repo', repo], withoutDatabase());
  assert.equal(run.status, 1);
  assert.match(run.stderr, /osm_node_1\.json/);
});

test('the command: a dry run writes nothing, --write loads, a second --write changes nothing', integration, async () => {
  const client = await freshCatalogue();
  const count = async () =>
    Number((await client.query('select (select count(*) from public.dive_sites) + (select count(*) from public.dive_centers) as n')).rows[0].n);
  try {
    const repo = researchRepoWith([result({ key: 'osm:node/1' }), result({ key: 'osm:node/4' })]);
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    const dry = command(['--repo', repo], env);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /Dry run/);
    assert.equal(await count(), 0);

    const first = command(['--repo', repo, '--write'], env);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /dive_sites: 3 new/);
    assert.match(first.stdout, /dive_centers: 1 new/);
    assert.equal(await count(), 4);
    assert.doesNotMatch(first.stdout + first.stderr, /throwaway@/);

    const second = command(['--repo', repo, '--write'], env);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /dive_sites: 0 new, 0 updated, 3 unchanged/);
    assert.match(second.stdout, /dive_centers: 0 new, 0 updated, 1 unchanged/);
    assert.match(second.stdout, /Nothing to write/);
  } finally {
    await client.end();
  }
});


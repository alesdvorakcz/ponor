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
});

test('buildDesired: research naming a region of the list is kept beside the position’s', () => {
  const built = buildDesired(elements, [result({ key: 'osm:node/1', region: { id: R2, proposal: null } })], REGIONS);
  const site = built.desired.find((want) => want.sourceId === 'node/1');
  assert.equal(site.osm.region_id, R1);
  assert.equal(site.research.region_id, R2);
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


test('the command: a marked site a diver added is loaded by its id, and its mark is closed (#148)', integration, async () => {
  const client = await freshCatalogue();
  try {
    const id = '019ad000-0000-7000-8000-000000000001';
    await client.query(
      `insert into public.dive_sites (id, name, country, location, status, approved_at, approved_via)
       values ($1, 'Cove', 'MT', extensions.st_setsrid(extensions.st_makepoint(14.5, 35.9), 4326)::extensions.geography, 'active', now(), 'admin')`,
      [id],
    );
    await client.query("insert into public.dive_site_review_notes (site_id, kind, note) values ($1, 'research', 'Research first')", [id]);
    const repo = researchRepoWith([result({ key: `site:${id}`, osm: { id: null, name: 'Cove', lat: 35.9, lon: 14.5, tags: {} } })]);
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    const open = async () => (await client.query("select count(*)::int as n from public.dive_site_review_notes where kind = 'research' and status = 'open'")).rows[0].n;

    const dry = command(['--repo', repo], env);
    assert.match(dry.stdout, /Research first marks answered: 1/);
    assert.equal(await open(), 1);
    const run = command(['--repo', repo, '--write'], env);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /1 marks answered/);
    assert.equal(await open(), 0);
    const { rows } = await client.query('select name, description from public.dive_sites where id = $1', [id]);
    assert.deepEqual(rows, [{ name: 'Cove', description: 'A wreck on sand.' }]);
    assert.match(command(['--repo', repo, '--write'], env).stdout, /Nothing to write/);
  } finally {
    await client.end();
  }
});

test('the command: a site moved in the catalogue gets the region and country of where it is now', integration, async () => {
  const client = await freshCatalogue();
  try {
    const repo = researchRepoWith([]);
    const regions = [...REGIONS, { id: '019ad000-0000-7000-8000-0000000000a3', name: 'Bali', countries: ['ID'], areas: [{ box: [-9, 114, -8, 116], countries: ['ID'] }] }];
    writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(regions));
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    assert.equal(command(['--repo', repo, '--write'], env).status, 0);
    const site = async () =>
      (await client.query("select name, country, region_id, extensions.st_y(location::extensions.geometry) as lat from public.dive_sites where name = 'Invented Reef'")).rows[0];
    assert.deepEqual(await site(), { name: 'Invented Reef', country: 'MT', region_id: R1, lat: 35.9026619 });

    await client.query(
      "update public.dive_sites set location = extensions.st_setsrid(extensions.st_makepoint(115.5926, -8.2739), 4326)::extensions.geography, updated_at = now() where name = 'Invented Reef'",
    );
    const second = command(['--repo', repo, '--write'], env);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(await site(), { name: 'Invented Reef', country: 'ID', region_id: regions[2].id, lat: -8.2739 });
    assert.match(command(['--repo', repo, '--write'], env).stdout, /Nothing to write/);
  } finally {
    await client.end();
  }
});

test('buildDesired: a name research corrected comes with OpenStreetMap’s as another name (#118)', () => {
  const corrected = result({ key: 'osm:node/1', compact: { ...result().compact, name: 'The Right Name' } });
  const [want] = buildDesired(elements, [corrected], []).desired;
  assert.equal(want.research.name, 'The Right Name');
  assert.deepEqual(want.research.alt_names, [want.osm.name]);
});

test('the command: a line whose source was put right keeps its place, and its old row goes (#236)', integration, async () => {
  const client = await freshCatalogue();
  try {
    const id = '01a2c65d-0000-7000-8000-00000000000a';
    const line = { id, source: 'wikidata', source_id: 'wikidata_Q1', name: 'Kelpstone', lat: 36.2, lon: 14.5, page: 'https://data.example/Q1', read_at: '2026-12-30' };
    const repo = researchRepoWith([result({ key: `site:${id}`, osm: { id: null, name: 'Kelpstone', lat: 36.2, lon: 14.5, tags: {} } })]);
    const list = (row) => writeFileSync(path.join(repo, 'other-places.jsonl'), `${JSON.stringify(row)}\n`);
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    const rows = async () => (await client.query('select source, source_id from public.catalogue_provenance where place_id = $1 order by source', [id])).rows.map((row) => `${row.source}:${row.source_id}`);
    list(line);
    assert.equal(command(['--repo', repo, '--write'], env).status, 0);
    assert.deepEqual(await rows(), [`research:${id}`, 'wikidata:wikidata_Q1']);

    list({ ...line, source: 'submersion', source_id: 'research_xa_kelpstone' });
    const second = command(['--repo', repo, '--write'], env);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(await rows(), [`research:${id}`, 'submersion:research_xa_kelpstone']);
    assert.equal((await client.query('select source from public.dive_sites where id = $1', [id])).rows[0].source, 'submersion');
    assert.match(command(['--repo', repo, '--write'], env).stdout, /Nothing to write/);
  } finally {
    await client.end();
  }
});

test('the command: a place the owner put right has the pin, its region and the word, and keeps them (#236)', integration, async () => {
  const client = await freshCatalogue();
  try {
    const repo = researchRepoWith([result({ key: 'osm:node/1', verdict: 'unclear', review_notes: [{ kind: 'position', note: 'A page puts it elsewhere.' }] })]);
    const regions = [...REGIONS, { id: '019ad000-0000-7000-8000-0000000000a3', name: 'Bali', countries: ['ID'], areas: [{ box: [-9, 114, -8, 116], countries: ['ID'] }] }];
    writeFileSync(path.join(repo, 'regions.json'), JSON.stringify(regions));
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    const site = async () =>
      (
        await client.query(
          `select s.country, s.region_id, s.research, extensions.st_y(s.location::extensions.geometry) as lat
           from public.dive_sites s join public.catalogue_provenance p on p.place_id = s.id where p.source = 'osm' and p.source_id = 'node/1'`,
        )
      ).rows[0];
    assert.equal(command(['--repo', repo, '--write'], env).status, 0);
    const before = await site();
    assert.deepEqual([before.country, before.research], ['MT', 'unclear']);

    const answers = (row) => writeFileSync(path.join(repo, 'answers.jsonl'), `${JSON.stringify({ at: '2027-01-05T10:00:00.000Z', question: 'position', key: 'osm:node/1', ...row })}\n`);
    answers({ answer: 'here', lat: -8.2739, lon: 115.5926, url: 'https://wrecks.example/a' });
    const run = command(['--repo', repo, '--write'], env);
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(await site(), { country: 'ID', region_id: regions[2].id, research: 'verified', lat: -8.2739 });
    assert.match(command(['--repo', repo, '--write'], env).stdout, /Nothing to write/);

    answers({ answer: 'unknown', at: '2027-01-06T10:00:00.000Z' });
    assert.equal(command(['--repo', repo, '--write'], env).status, 0);
    assert.deepEqual(await site(), before);
    assert.match(command(['--repo', repo, '--write'], env).stdout, /Nothing to write/);
  } finally {
    await client.end();
  }
});

test('the command stops where the catalogue holds the owner’s answers and the file of them is not there (#236)', integration, async () => {
  const client = await freshCatalogue();
  try {
    const id = '01a2c65d-0000-7000-8000-00000000000a';
    const repo = researchRepoWith([result({ key: `site:${id}`, osm: { id: null, name: 'Kelpstone', lat: 35.93, lon: 14.5, tags: {} } })]);
    const line = { id, source: 'wikidata', source_id: 'wikidata_Q1', name: 'Kelpstone', lat: 35.93, lon: 14.5, page: 'https://data.example/Q1', read_at: '2026-12-30' };
    writeFileSync(path.join(repo, 'other-places.jsonl'), `${JSON.stringify(line)}\n`);
    writeFileSync(path.join(repo, 'answers.jsonl'), `${JSON.stringify({ at: '2027-01-02T10:00:00.000Z', question: 'same_place', id, key: 'osm:node/1', answer: 'yes', pin: 'ours' })}\n`);
    const env = { ...process.env, PONOR_DATABASE_URL: DB };
    assert.equal(command(['--repo', repo, '--write'], env).status, 0);
    rmSync(path.join(repo, 'answers.jsonl'));
    const run = command(['--repo', repo], env);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /answers\.jsonl .*Nothing was written/);
  } finally {
    await client.end();
  }
});

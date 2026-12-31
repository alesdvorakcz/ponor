// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The plan runs anywhere; the command needs
// the throwaway database (testing-db.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { planImport } from './plan.mjs';
import { planReset } from './reset.mjs';
import { emptyState, result, stateAfter } from './testing.mjs';
import { DB, freshCatalogue, integration } from './testing-db.mjs';
import { osmValues, researchValues } from './values.mjs';

const element = (id, tags = {}) => ({ type: 'node', id, lat: 35.9 + id / 1000, lon: 14.5, tags: { name: `Place ${id}`, sport: 'scuba_diving', ...tags } });

const want = (el, res = null) => {
  const { table, sourceId, values } = osmValues(el, 'site');
  return { table, sourceId, kind: 'site', osm: values, research: res ? researchValues(res, new Set()).values : null, result: res };
};

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

const imported = (desired) => stateAfter(planImport(desired, emptyState(), ids()));

test('planReset puts back an edit, an admin hide, a merge and a tombstone', () => {
  const state = imported([
    want(element(1, { 'scuba_diving:maxdepth': '30' })),
    want(element(2)),
    want(element(3)),
    want(element(4)),
  ]);
  state.places.get('id-1').values.max_depth_m = 32;
  state.places.get('id-2').values.status = 'hidden';
  state.places.get('id-3').values.status = 'merged';
  state.places.get('id-3').merged_into = 'id-4';
  state.places.get('id-4').deleted_at = new Date();
  const plan = planReset(state);
  assert.deepEqual(plan.restores.map((row) => row.id).sort(), ['id-1', 'id-2', 'id-3', 'id-4']);
  const byId = new Map(plan.restores.map((row) => [row.id, row]));
  assert.equal(byId.get('id-1').values.max_depth_m, 30);
  assert.equal(byId.get('id-2').values.status, 'active');
  assert.equal(byId.get('id-3').values.status, 'active');
  assert.equal(plan.unchanged, 0);
});

test('a restore carries the moment its row was read', () => {
  const state = imported([want(element(1, { 'scuba_diving:maxdepth': '30' }))]);
  state.places.get('id-1').values.max_depth_m = 32;
  state.places.get('id-1').readAt = '2026-12-02 10:00:00.123456+00';
  assert.equal(planReset(state).restores[0].readAt, '2026-12-02 10:00:00.123456+00');
});

test('the reset does not point a place back at a region that has been retired', () => {
  const region = '019ad000-0000-7000-8000-0000000000a1';
  let state = imported([want(element(1), result({ region: { id: region, proposal: null } }))]);
  // planned without the region in the file, so research's value holds none: rebuild with it known
  state = stateAfter(
    planImport(
      [{ ...want(element(1)), research: researchValues(result({ region: { id: region, proposal: null } }), new Set([region])).values, result: result({ region: { id: region, proposal: null } }) }],
      emptyState(),
      ids(),
    ),
  );
  assert.equal(state.places.get('id-1').values.region_id, region);
  state.places.get('id-1').values.region_id = null; // testing cleared it …
  state.regions.set(region, { name: 'Malta', countries: ['MT'], deleted_at: new Date() }); // … and the region was retired
  const restore = planReset(state).restores.find((row) => row.id === 'id-1');
  assert.equal(restore, undefined, 'nothing to put back: the region it would point at is gone');
});

test('planReset leaves an untouched place alone and never touches a place without provenance', () => {
  const state = imported([want(element(1))]);
  state.places.set('diver-place', {
    table: 'dive_sites',
    values: { name: 'Mine', status: 'active' },
    merged_into: null,
    deleted_at: null,
  });
  const plan = planReset(state);
  assert.deepEqual(plan.restores, []);
  assert.equal(plan.unchanged, 1);
});

test('a place research found no dive site at is put back hidden, not active', () => {
  let state = imported([want(element(1), result())]);
  state = stateAfter(planImport([want(element(1), result({ verdict: 'no', researched_at: '2026-12-02T00:00:00.000Z' }))], state, ids()), state);
  state.places.get('id-1').values.status = 'active'; // an admin unhid it while testing
  const plan = planReset(state);
  assert.equal(plan.restores[0].values.status, 'hidden');
});

test('research’s values are what a researched place goes back to', () => {
  const state = imported([want(element(1, { 'scuba_diving:maxdepth': '30' }), result())]);
  state.places.get('id-1').values.max_depth_m = 40;
  assert.equal(planReset(state).restores[0].values.max_depth_m, 16);
});

test('a place two sources have goes back to OpenStreetMap’s values, whichever row came first; one no source names stays (#236)', () => {
  const state = imported([want(element(1), result())]);
  const osm = state.provenance.get('osm:node/1');
  const listed = { ...osm, source: 'wikidata', source_id: 'wikidata_Q1', last_values: { ...osm.last_values, name: 'The list’s name', source: 'wikidata' } };
  state.provenance = new Map([['wikidata:wikidata_Q1', listed], ...state.provenance]);
  state.places.get('id-1').values.name = 'Spoiled';
  assert.deepEqual(planReset(state).restores.map(({ values }) => [values.name, values.source]), [['Place 1', 'osm']]);

  for (const source of ['research', 'centre_research', 'owner']) {
    const only = { ...emptyState(), places: state.places, provenance: new Map([[`${source}:x`, { ...osm, source, source_id: 'x' }]]) };
    assert.deepEqual(planReset(only), { restores: [], unchanged: 0 }, source);
  }
});

// ---- the command, on the throwaway --------------------------------------------------------------

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, 'fixtures', 'overpass-small.json');

const node = (script, args) =>
  spawnSync(process.execPath, [path.join(here, script), ...args], { encoding: 'utf8', env: { ...process.env, PONOR_DATABASE_URL: DB } });

const repoWith = (results) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'catalogue-repo-'));
  mkdirSync(path.join(repo, 'sites'));
  writeFileSync(path.join(repo, 'regions.json'), '[]');
  for (const r of results) writeFileSync(path.join(repo, 'sites', `${r.key.replace(/[:/]/g, '_')}.json`), JSON.stringify(r));
  return repo;
};

test('the reset: refused without the marker; on a marked project it undoes the testing and nothing else', integration, async () => {
  const client = await freshCatalogue();
  const q = async (sql, params) => (await client.query(sql, params)).rows;
  try {
    const repo = repoWith([result({ key: 'osm:node/1' }), result({ key: 'osm:node/4' })]);
    assert.equal(node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']).status, 0);
    const placeOf = async (sourceId) => (await q('select place_id from public.catalogue_provenance where source = $1 and source_id = $2', ['osm', sourceId]))[0].place_id;
    const reef = await placeOf('node/1');
    const cove = await placeOf('node/2');
    const wreck = await placeOf('node/4');

    // What testing does to imported places …
    const diver = '11111111-1111-7111-8111-111111111111';
    await q('insert into auth.users (id) values ($1) on conflict do nothing', [diver]);
    await q("update public.dive_sites set max_depth_m = 99, updated_at = now() where id = $1", [reef]);
    await q("update public.dive_sites set status = 'merged', merged_into = $2, updated_at = now() where id = $1", [cove, reef]);
    await q("update public.dive_sites set deleted_at = now(), updated_at = now() where id = $1", [wreck]);
    await q("insert into public.site_edits (site_id, fields) values ($1, '{\"max_depth_m\": 50}')", [reef]);
    // … a place put back into review, one turned down, and a suggestion on an imported centre.
    await q('update public.dive_sites set approved_at = null, approved_via = null where id = $1', [cove]);
    await q("update public.dive_sites set rejected_at = now(), rejection_note = 'Not a site.' where id = $1", [wreck]);
    const centre = (await q('select id from public.dive_centers limit 1'))[0].id;
    await q('update public.dive_centers set approved_at = null, approved_via = null where id = $1', [centre]);
    await q("insert into public.center_edits (center_id, fields) values ($1, '{\"name\": \"X\"}')", [centre]);
    await q('insert into public.site_duplicate_suspicions (site_id, candidate_id) values ($1, $2)', [cove, reef]);
    await q("insert into public.dive_site_review_notes (site_id, kind, note) values ($1, 'conflict', 'An admin note.')", [reef]);
    // … a diver's own place, and a dive a merge repointed to the survivor.
    const mine = '019ad000-0000-7000-8000-000000000001';
    await q(
      `insert into public.dive_sites (id, name, location, created_by)
       values ($1, 'My quarry', extensions.st_setsrid(extensions.st_makepoint(14.3, 49.7), 4326)::extensions.geography, $2)`,
      [mine, diver],
    );
    await q("insert into public.dives (id, user_id, date, site_id, site_name) values ('019ad000-0000-7000-8000-0000000000d1', $1, '2026-11-01', $2, 'Invented Cove')", [diver, reef]);
    const stamps = async () => new Map((await q('select id, updated_at from public.dive_sites')).map((row) => [row.id, row.updated_at.getTime()]));
    const before = await stamps();

    const refused = node('reset.mjs', ['--write']);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /not marked as a test project/);
    assert.deepEqual(await stamps(), before);

    await q('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    await q('insert into public.ponor_test_project default values');
    const dry = node('reset.mjs', []);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /4 imported places to put back/);
    assert.deepEqual(await stamps(), before);

    const reset = node('reset.mjs', ['--write']);
    assert.equal(reset.status, 0, reset.stderr);
    const sites = new Map((await q('select id, max_depth_m, status, merged_into, deleted_at from public.dive_sites')).map((row) => [row.id, row]));
    assert.equal(sites.get(reef).max_depth_m, 16);
    assert.deepEqual([sites.get(cove).status, sites.get(cove).merged_into], ['active', null]);
    assert.equal(sites.get(wreck).deleted_at, null);
    assert.equal((await q('select count(*)::int as n from public.site_edits'))[0].n, 0);
    assert.equal((await q('select count(*)::int as n from public.site_duplicate_suspicions'))[0].n, 0);
    assert.equal((await q('select count(*)::int as n from public.center_edits'))[0].n, 0);
    const unapproved = await q(
      `select (select count(*)::int from public.dive_sites where created_by is null and (approved_at is null or approved_via is distinct from 'import'
                 or rejected_at is not null or rejection_note is not null))
            + (select count(*)::int from public.dive_centers where approved_at is null or approved_via is distinct from 'import') as n`,
    );
    assert.equal(unapproved[0].n, 0);
    assert.equal((await q('select approved_at from public.dive_sites where id = $1', [mine]))[0].approved_at, null);
    assert.equal((await q('select count(*)::int as n from public.dive_site_review_notes'))[0].n, 0);
    assert.equal((await q('select count(*)::int as n from public.dive_site_facts'))[0].n, 0);
    assert.equal((await q("select site_id from public.dives where id = '019ad000-0000-7000-8000-0000000000d1'"))[0].site_id, reef);
    const after = await stamps();
    assert.equal(after.get(mine), before.get(mine));
    assert.match(reset.stdout, /Run the import next/);

    assert.equal(node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']).status, 0);
    assert.equal((await q('select count(*)::int as n from public.dive_site_facts'))[0].n, 2);
    const again = node('reset.mjs', []);
    assert.match(again.stdout, /0 imported places to put back/);
  } finally {
    await client.end();
  }
});

test('the reset puts a place of another source back too, a joined one once, and its confirmed pin with it (#236)', integration, async () => {
  const client = await freshCatalogue();
  const q = async (sql, params) => (await client.query(sql, params)).rows;
  try {
    const ALONE = '01a2c65d-0000-7000-8000-00000000000a';
    const JOINED = '01a2c65d-0000-7000-8000-00000000000b';
    const DIVERS = '01a2c65d-0000-7000-8000-00000000000d';
    const place = (id, name, lat) => ({ id, source: 'wikidata', source_id: `wikidata_${id.at(-1)}`, name, lat, lon: 14.5, page: 'https://data.example/q', read_at: '2026-12-30' });
    const read = (id, name, lat) => result({ key: `site:${id}`, osm: { id: null, name, lat, lon: 14.5, tags: {} } });
    // The fixture's reef, node/1, is the one the owner says is ours too, with our pin.
    const repo = repoWith([read(ALONE, 'Stone Gate', 36.2), read(JOINED, 'Kelpstone', 35.93), read(DIVERS, 'My quarry', 35.7)]);
    writeFileSync(path.join(repo, 'other-places.jsonl'), [place(ALONE, 'Stone Gate', 36.2), place(JOINED, 'Kelpstone', 35.93)].map((row) => `${JSON.stringify(row)}\n`).join(''));
    writeFileSync(path.join(repo, 'answers.jsonl'), `${JSON.stringify({ at: '2027-01-02T10:00:00.000Z', question: 'same_place', id: JOINED, key: 'osm:node/1', answer: 'yes', pin: 'ours' })}\n`);
    // A diver's own place that research has read: in no list, so it is nobody's to put back.
    await q(
      `insert into public.dive_sites (id, name, country, location, status, approved_at, approved_via)
       values ($1, 'My quarry', 'MT', extensions.st_setsrid(extensions.st_makepoint(14.5, 35.7), 4326)::extensions.geography, 'active', now(), 'review')`,
      [DIVERS],
    );
    const imported = node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']);
    assert.equal(imported.status, 0, imported.stderr);
    assert.match(node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']).stdout, /Nothing to write/);

    const sites = async () =>
      new Map(
        (
          await q(`select id, name, source, status, max_depth_m, country, extensions.st_y(location::extensions.geometry) as lat from public.dive_sites order by id`)
        ).map(({ id, ...rest }) => [id, rest]),
      );
    const before = await sites();
    assert.deepEqual([before.get(ALONE).source, before.get(ALONE).lat], ['wikidata', 36.2]);
    assert.deepEqual([before.get(JOINED).name, before.get(JOINED).source, before.get(JOINED).lat], ['Invented Reef', 'osm', 35.93]);

    await q("update public.dive_sites set name = 'Spoiled', max_depth_m = 99, updated_at = now() where id = any($1)", [[ALONE, JOINED, DIVERS]]);
    await q('update public.dive_sites set location = null where id = $1', [JOINED]);
    await q('insert into public.site_edits (site_id, fields) values ($1, \'{"name": "X"}\'), ($2, \'{"name": "Y"}\')', [ALONE, DIVERS]);
    await q('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    await q('insert into public.ponor_test_project default values');
    assert.match(node('reset.mjs', []).stdout, /^2 imported places to put back/);
    const reset = node('reset.mjs', ['--write']);
    assert.equal(reset.status, 0, reset.stderr);

    const after = await sites();
    assert.deepEqual([after.get(ALONE), after.get(JOINED)], [before.get(ALONE), before.get(JOINED)]);
    assert.equal(after.get(DIVERS).name, 'Spoiled');
    assert.deepEqual((await q('select site_id from public.site_edits')).map((row) => row.site_id), [DIVERS]);
    assert.deepEqual((await q('select distinct site_id from public.dive_site_facts')).map((row) => row.site_id), [DIVERS]);

    assert.equal(node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']).status, 0);
    assert.equal((await q('select count(distinct site_id)::int as n from public.dive_site_facts'))[0].n, 3);
    assert.match(node('import.mjs', ['--input', FIXTURE, '--repo', repo, '--write']).stdout, /Nothing to write/);
    assert.match(node('reset.mjs', []).stdout, /^0 imported places to put back/);
  } finally {
    await client.query('drop table if exists public.ponor_test_project');
    await client.end();
  }
});

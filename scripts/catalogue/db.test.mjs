// Run with `node --test 'scripts/catalogue/*.test.mjs'`. The connection checks always run; the rest
// needs a throwaway Postgres with files 1–9 applied (the session's Docker harness) named by
// PONOR_TEST_DATABASE_URL, and is skipped without one. Integration tests share that database, so run
// them one file at a time: `node --test --test-concurrency=1 …`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { uuidv7 } from 'uuidv7';

import { applyImport, applyReset, connectionConfig, countResetRows, inTransaction, isTestProject, readState } from './db.mjs';
import { freshCatalogue, integration } from './testing-db.mjs';
import { fieldsOf, sameValue } from './fields.mjs';
import { decide } from './import.mjs';
import { planImport } from './plan.mjs';
import { planRegions } from './regions.mjs';
import { planReset } from './reset.mjs';
import { centreFact, centreResult, centreSite, result } from './testing.mjs';
import { MALTA, answers, element, north, quiet } from './testing-sources.mjs';
import { osmValues, researchValues } from './values.mjs';

const SECRET_URL = 'postgres://postgres.someref:s3cret-pass@pooler.example.com:5432/postgres';

test('connectionConfig: no URL, not a postgres URL', () => {
  assert.throws(() => connectionConfig({}), /PONOR_DATABASE_URL is not set/);
  assert.throws(() => connectionConfig({ PONOR_DATABASE_URL: 'https://x' }), /not a postgres:\/\/ URL/);
});

test('connectionConfig: a remote host needs the CA, and the message gives nothing away', () => {
  let message = '';
  try {
    connectionConfig({ PONOR_DATABASE_URL: SECRET_URL });
  } catch (error) {
    message = error.message;
  }
  assert.match(message, /PONOR_DATABASE_CA is not set/);
  for (const secret of ['s3cret-pass', 'someref', 'pooler.example.com']) assert.ok(!message.includes(secret));
});

test('connectionConfig: a remote host is verified against the CA file; sslmode in the URL changes nothing', () => {
  const ca = path.join(mkdtempSync(path.join(tmpdir(), 'catalogue-ca-')), 'ca.crt');
  writeFileSync(ca, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n');
  const config = connectionConfig({ PONOR_DATABASE_URL: `${SECRET_URL}?sslmode=disable`, PONOR_DATABASE_CA: ca });
  assert.equal(config.host, 'pooler.example.com');
  assert.equal(config.port, 5432);
  assert.equal(config.user, 'postgres.someref');
  assert.equal(config.password, 's3cret-pass');
  assert.equal(config.database, 'postgres');
  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.match(config.ssl.ca, /BEGIN CERTIFICATE/);
  assert.equal('connectionString' in config, false);
  assert.throws(
    () => connectionConfig({ PONOR_DATABASE_URL: SECRET_URL, PONOR_DATABASE_CA: '/no/such/ca.crt' }),
    (error) => /PONOR_DATABASE_CA names no readable file/.test(error.message) && !error.message.includes('s3cret'),
  );
});

test('connectionConfig: a malformed %-escape is named, and not repeated', () => {
  assert.throws(
    () => connectionConfig({ PONOR_DATABASE_URL: 'postgres://postgres.someref:ab%zz@pooler.example.com:5432/postgres' }),
    (error) => /PONOR_DATABASE_URL has a malformed %-escape/.test(error.message) && !/ab%zz|someref/.test(error.message),
  );
});

test('connectionConfig: a local throwaway needs no TLS', () => {
  const config = connectionConfig({ PONOR_DATABASE_URL: 'postgres://postgres:throwaway@localhost:55476/fresh' });
  assert.equal(config.ssl, false);
  assert.equal(config.database, 'fresh');
});

test('a connection lost while the commit is in flight says the outcome is unknown, not that nothing was written', async () => {
  const sent = [];
  const client = {
    query: async (sql) => {
      sent.push(sql);
      if (sql === 'commit' || sql === 'rollback') throw Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
      return { rowCount: 0, rows: [] };
    },
  };
  await assert.rejects(inTransaction(client, async () => ({})), (error) => error.outcomeUnknown === true && /unknown/.test(error.message));
  assert.ok(sent.includes('commit'));
});

test('a failure before the commit is rolled back and reported as itself, even when the rollback fails too', async () => {
  const client = {
    query: async (sql) => {
      if (sql === 'rollback') throw new Error('rollback failed too');
      return { rowCount: 0, rows: [] };
    },
  };
  await assert.rejects(
    inTransaction(client, async () => {
      throw new Error('the real reason');
    }),
    (error) => error.message === 'the real reason' && error.outcomeUnknown !== true,
  );
});

// ---- against a real Postgres --------------------------------------------------------------------



const el = (id, tags, lat = 35.9026619, lon = 14.5155983) => ({ type: 'node', id, lat, lon, tags: { name: `Place ${id}`, ...tags } });

const desired = () => {
  const site = osmValues(el(1, { sport: 'scuba_diving', alt_name: 'A;B', 'scuba_diving:maxdepth': '30' }), 'site');
  const res = result();
  const centre = osmValues(el(2, { amenity: 'dive_centre', website: 'https://x.example', 'scuba_diving:rental': 'yes' }, 27.8136, 33.9206), 'centre');
  return [
    { table: site.table, sourceId: site.sourceId, kind: 'site', osm: site.values, research: researchValues(res, new Set()).values, result: res },
    { table: centre.table, sourceId: centre.sourceId, kind: 'centre', osm: centre.values, research: null, result: null },
  ];
};

const noRegions = { upserts: [], retire: [], stillReferenced: [] };

test('readState on an empty catalogue', integration, async () => {
  const client = await freshCatalogue();
  try {
    const state = await readState(client);
    assert.equal(state.provenance.size, 0);
    assert.equal(state.places.size, 0);
    assert.equal(state.regions.size, 0);
  } finally {
    await client.end();
  }
});

test('an import is read back as it was planned, and planning again from the database finds nothing to do', integration, async () => {
  const client = await freshCatalogue();
  try {
    const plan = planImport(desired(), await readState(client), uuidv7);
    const written = await applyImport(client, plan, noRegions);
    assert.equal(written.inserted, 2);
    assert.ok(Number.isFinite(written.ms) && written.ms >= 0 && written.ms < 30_000);
    const state = await readState(client);
    assert.equal(state.places.size, 2);
    assert.equal(state.provenance.size, 3);
    for (const { table, id, values } of plan.inserts) {
      const place = state.places.get(id);
      assert.equal(place.table, table);
      for (const field of fieldsOf(table)) assert.ok(sameValue(place.values[field], values[field]), `${table}.${field}`);
    }
    const site = plan.inserts.find((insert) => insert.table === 'dive_sites');
    assert.equal(state.details.get(site.id).current, 'mild');
    assert.deepEqual(state.details.get(site.id).field_sources, { description: [1], max_depth_m: [1], suitable_for: [1] });
    for (const place of state.places.values()) assert.equal(place.values.source, 'osm');
    assert.equal(state.layersMeta.get(site.id).research_version, 1);
    assert.equal(state.layersMeta.get(site.id).clearable, true);
    assert.match(state.places.get(site.id).readAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/);
    const { rows } = await client.query('select created_by, published, fact_key from public.dive_sites s join public.dive_site_facts f on f.site_id = s.id');
    assert.deepEqual(rows, [{ created_by: null, published: true, fact_key: 'f1' }]);

    const again = planImport(desired(), state, uuidv7);
    assert.deepEqual([again.inserts, again.updates, again.provenance, again.layers], [[], [], [], []]);
  } finally {
    await client.end();
  }
});

test('an imported place is approved', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    for (const table of ['dive_sites', 'dive_centers']) {
      const { rows } = await client.query(`select approved_at, approved_via, rejected_at from public.${table}`);
      assert.equal(rows.length, 1);
      assert.ok(rows[0].approved_at instanceof Date, table);
      assert.deepEqual([rows[0].approved_via, rows[0].rejected_at], ['import', null]);
    }
  } finally {
    await client.end();
  }
});

test('an update stamps only the rows it writes', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const before = (await client.query('select id, updated_at from public.dive_sites union all select id, updated_at from public.dive_centers')).rows;
    const changed = desired();
    changed[0].osm = { ...changed[0].osm, altitude_m: 3 }; // OSM's elevation changes; research does not set it
    const plan = planImport(changed, await readState(client), uuidv7);
    assert.equal(plan.updates.length, 1);
    await applyImport(client, plan, noRegions);
    const after = new Map(
      (await client.query('select id, updated_at, altitude_m from public.dive_sites union all select id, updated_at, null from public.dive_centers')).rows.map((row) => [row.id, row]),
    );
    for (const row of before) {
      const moved = after.get(row.id).updated_at.getTime() !== row.updated_at.getTime();
      assert.equal(moved, row.id === plan.updates[0].id, row.id);
    }
    assert.equal(after.get(plan.updates[0].id).altitude_m, 3);
  } finally {
    await client.end();
  }
});

test('every row a write touches is stamped at its end, however long the upload before it took', integration, async () => {
  const client = await freshCatalogue();
  try {
    // 600 sites travel in two statements, so rows of the first chunk were written before the second.
    const many = Array.from({ length: 600 }, (_, i) => {
      const { table, sourceId, values } = osmValues(el(1000 + i, { sport: 'scuba_diving' }, 35 + i / 1000), 'site');
      return { table, sourceId, kind: 'site', osm: values, research: null, result: null };
    });
    await applyImport(client, planImport(many, await readState(client), uuidv7), noRegions);
    const { rows } = await client.query('select min(updated_at) as first_stamp, max(created_at) as last_written from public.dive_sites');
    assert.ok(rows[0].first_stamp >= rows[0].last_written, `${rows[0].first_stamp.toISOString()} < ${rows[0].last_written.toISOString()}`);
  } finally {
    await client.end();
  }
});

test('a diver\u2019s version an update folds is stamped at the end with the places, and no other version is', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const { rows: imported } = await client.query(`select place_id, place_table from public.catalogue_provenance where source = 'osm'`);
    const siteId = imported.find((row) => row.place_table === 'dive_sites').place_id;
    const centerId = imported.find((row) => row.place_table === 'dive_centers').place_id;
    const userId = uuidv7();
    await client.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    await client.query(
      `insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
         ($1, $3, 'site', '{"altitude_m": 3, "description": "mine"}', '{}', '2020-01-01'),
         ($2, $3, 'center', '{"name": "mine"}', '{}', '2020-01-01')`,
      [siteId, centerId, userId],
    );

    const changed = desired();
    changed[0].osm = { ...changed[0].osm, altitude_m: 3 }; // the public place comes to hold the diver's value
    const plan = planImport(changed, await readState(client), uuidv7);
    assert.equal(plan.updates.length, 1);
    await applyImport(client, plan, noRegions);

    const site = (await client.query('select updated_at from public.dive_sites where id = $1', [siteId])).rows[0];
    const versions = new Map(
      (await client.query('select id, fields, deleted_at, updated_at from public.place_versions')).rows.map((row) => [row.id, row]),
    );
    const folded = versions.get(siteId);
    assert.deepEqual(folded.fields, { description: 'mine' });
    assert.equal(folded.deleted_at, null);
    // Stamped after the place, not at the transaction's start: a pull that read before the commit
    // still comes back for it.
    assert.ok(folded.updated_at >= site.updated_at, `${folded.updated_at.toISOString()} < ${site.updated_at.toISOString()}`);
    assert.equal(versions.get(centerId).updated_at.toISOString(), '2020-01-01T00:00:00.000Z');
  } finally {
    await client.query('delete from public.place_versions');
    await client.end();
  }
});

test('a reset stamps the versions it tombstones and the ones its restores fold after the places', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const { rows: imported } = await client.query(`select place_id, place_table from public.catalogue_provenance where source = 'osm'`);
    const siteId = imported.find((row) => row.place_table === 'dive_sites').place_id;
    const centerId = imported.find((row) => row.place_table === 'dive_centers').place_id;
    const { rows: names } = await client.query('select name from public.dive_sites where id = $1', [siteId]);
    await client.query(`update public.dive_sites set name = 'Edited by hand' where id = $1`, [siteId]);
    const userId = uuidv7();
    await client.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    // The site's version holds the name the restore puts back, so the restore folds it to a tombstone;
    // the centre's is tombstoned by the reset itself.
    await client.query(
      `insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
         ($1, $3, 'site', jsonb_build_object('name', $4::text), '{}', '2020-01-01'),
         ($2, $3, 'center', '{"name": "mine"}', '{}', '2020-01-01')`,
      [siteId, centerId, userId, names[0].name],
    );
    await client.query('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    await client.query('insert into public.ponor_test_project default values');

    const plan = planReset(await readState(client));
    assert.deepEqual(plan.restores.map((row) => row.id), [siteId]);
    await applyReset(client, plan);

    const site = (await client.query('select name, updated_at from public.dive_sites where id = $1', [siteId])).rows[0];
    assert.equal(site.name, names[0].name);
    const { rows } = await client.query('select id, fields, deleted_at, updated_at from public.place_versions');
    assert.equal(rows.length, 2);
    for (const row of rows) {
      assert.deepEqual(row.fields, {});
      assert.ok(row.deleted_at instanceof Date, row.id);
      assert.ok(row.updated_at >= site.updated_at, `${row.id}: ${row.updated_at.toISOString()} < ${site.updated_at.toISOString()}`);
    }
  } finally {
    await client.query('drop table if exists public.ponor_test_project');
    await client.query('delete from public.place_versions');
    await client.end();
  }
});

test('two imports planned from the same read: the second is refused whole and nothing duplicates', integration, async () => {
  const client = await freshCatalogue();
  try {
    const state = await readState(client);
    const first = planImport(desired(), state, uuidv7);
    const second = planImport(desired(), state, uuidv7);
    await applyImport(client, first, noRegions);
    await assert.rejects(applyImport(client, second, noRegions), /changed since this run read it/);
    const { rows } = await client.query('select (select count(*) from public.dive_sites) + (select count(*) from public.dive_centers) as n');
    assert.equal(Number(rows[0].n), 2);
  } finally {
    await client.end();
  }
});

test('an edit made after the run read the catalogue is not overwritten: the run is refused whole', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const stale = await readState(client);
    const changed = desired();
    changed[0].osm = { ...changed[0].osm, altitude_m: 3 };
    const plan = planImport(changed, stale, uuidv7);
    assert.equal(plan.updates.length, 1);
    const siteId = plan.updates[0].id;
    await client.query('update public.dive_sites set max_depth_m = 77, updated_at = now() where id = $1', [siteId]);
    await assert.rejects(applyImport(client, plan, noRegions), /changed since this run read it/);
    const { rows } = await client.query('select max_depth_m, altitude_m from public.dive_sites where id = $1', [siteId]);
    assert.deepEqual(rows[0], { max_depth_m: 77, altitude_m: null });
  } finally {
    await client.end();
  }
});

test('suggestions go in with the run and a refused run files none', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    // The admin corrects both places in Studio, and then OpenStreetMap changes the same two fields.
    await client.query('update public.dive_sites set altitude_m = 5, updated_at = now()');
    await client.query("update public.dive_centers set website = 'https://ours.example', updated_at = now()");
    const changed = desired();
    changed[0].osm = { ...changed[0].osm, altitude_m: 3 };
    changed[1].osm = { ...changed[1].osm, website: 'https://osm.example' };
    const plan = planImport(changed, await readState(client), uuidv7);
    assert.equal(plan.suggestions.length, 2);
    const queued = async () =>
      (
        await client.query(`select 'site' as kind, site_id as place_id, suggested_by, fields, note, origin, status from public.site_edits
                            union all
                            select 'centre', center_id, suggested_by, fields, note, origin, status from public.center_edits
                            order by kind desc`)
      ).rows;

    // A provenance row another run moved after this one read it refuses the run, after its suggestions went in.
    const { rows: moved } = await client.query(
      "update public.catalogue_provenance set place_id = gen_random_uuid() where source = 'osm' and place_table = 'dive_centers' returning source_id",
    );
    assert.equal(moved.length, 1);
    await assert.rejects(applyImport(client, plan, noRegions), /changed since this run read it/);
    assert.deepEqual(await queued(), []);

    const [site, centre] = ['dive_sites', 'dive_centers'].map((table) => plan.suggestions.find((s) => s.table === table).placeId);
    await client.query("update public.catalogue_provenance set place_id = $1 where source = 'osm' and place_table = 'dive_centers'", [centre]);
    const written = await applyImport(client, plan, noRegions);
    assert.equal(written.suggestions, 2);
    assert.deepEqual(await queued(), [
      { kind: 'site', place_id: site, suggested_by: null, fields: { altitude_m: 3 }, note: 'node/1', origin: 'import', status: 'open' },
      { kind: 'centre', place_id: centre, suggested_by: null, fields: { website: 'https://osm.example' }, note: 'node/2', origin: 'import', status: 'open' },
    ]);
    // Planned again from the database: the last values advanced, so nothing more is filed.
    const again = planImport(changed, await readState(client), uuidv7);
    assert.deepEqual(again.suggestions, []);
    assert.deepEqual(again.listed.keptCorrections.map((item) => item.field), ['altitude_m', 'website']);
  } finally {
    await client.end();
  }
});

test('a site’s research stamps come from its facts, whatever closed notes of other passes say', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const site = (await client.query("select place_id from public.catalogue_provenance where source = 'osm' and place_table = 'dive_sites'")).rows[0].place_id;
    // A note from a later pass the admin closed — then the result file went back to the earlier pass.
    await client.query(
      `insert into public.dive_site_review_notes (site_id, kind, note, status, research_version, researched_at)
       values ($1, 'conflict', 'From a later pass.', 'closed', 2, '2026-12-20T00:00:00Z')`,
      [site],
    );
    const state = await readState(client);
    assert.equal(state.layersMeta.get(site).research_version, 1);
    const again = planImport(desired(), state, uuidv7);
    assert.deepEqual(again.layers, []);
  } finally {
    await client.end();
  }
});

test('regions: upserted, then retired when they leave the file', integration, async () => {
  const client = await freshCatalogue();
  try {
    const id = uuidv7();
    let state = await readState(client);
    await applyImport(client, planImport([], state, uuidv7), planRegions([{ id, name: 'Malta', countries: ['MT'] }], state.regions, state.regionRefs));
    state = await readState(client);
    assert.deepEqual(state.regions.get(id).countries, ['MT']);
    await applyImport(client, planImport([], state, uuidv7), planRegions([], state.regions, state.regionRefs));
    state = await readState(client);
    assert.ok(state.regions.get(id).deleted_at instanceof Date);
  } finally {
    await client.end();
  }
});

test('a place without provenance keeps its region on the list unless it is deleted or merged', integration, async () => {
  const client = await freshCatalogue();
  try {
    const ids = { live: uuidv7(), deleted: uuidv7(), merged: uuidv7() };
    for (const id of Object.values(ids)) {
      await client.query("insert into public.dive_regions (id, name, countries) values ($1, 'A region', '[]')", [id]);
    }
    await client.query("insert into public.dive_sites (id, name, region_id) values ($1, 'Live', $2)", [uuidv7(), ids.live]);
    await client.query("insert into public.dive_sites (id, name, region_id, deleted_at) values ($1, 'Deleted', $2, now())", [uuidv7(), ids.deleted]);
    await client.query("insert into public.dive_sites (id, name, region_id, status) values ($1, 'Merged', $2, 'merged')", [uuidv7(), ids.merged]);
    assert.deepEqual([...(await readState(client)).foreignRegionRefs], [ids.live]);
  } finally {
    await client.end();
  }
});

test('isTestProject: no marker, then the README’s marker', integration, async () => {
  const client = await freshCatalogue();
  try {
    assert.equal(await isTestProject(client), false);
    await client.query('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    assert.equal(await isTestProject(client), false);
    await client.query('insert into public.ponor_test_project default values');
    assert.equal(await isTestProject(client), true);
  } finally {
    await client.query('drop table if exists public.ponor_test_project');
    await client.end();
  }
});

test('applyReset tombstones the versions of imported places and stamps them; countResetRows counts them', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const { rows: imported } = await client.query(
      `select place_id, place_table from public.catalogue_provenance where source = 'osm'`,
    );
    const siteId = imported.find((row) => row.place_table === 'dive_sites').place_id;
    const centerId = imported.find((row) => row.place_table === 'dive_centers').place_id;
    const ownId = uuidv7();
    const userId = uuidv7();
    await client.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    await client.query(
      `insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
         ($1, $4, 'site', '{"name":"mine"}', '{"name":1}', '2020-01-01'),
         ($2, $4, 'center', '{"name":"mine"}', '{}', '2020-01-01'),
         ($3, $4, 'site', '{"name":"mine"}', '{}', '2020-01-01')`,
      [siteId, centerId, ownId, userId],
    );
    await client.query('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    await client.query('insert into public.ponor_test_project default values');

    assert.equal((await countResetRows(client)).versionRows, 2);
    const done = await applyReset(client, { restores: [], unchanged: 0 });
    assert.equal(done.versionRows, 2);
    assert.equal((await countResetRows(client)).versionRows, 0);

    const { rows } = await client.query('select id, fields, waiting, deleted_at, updated_at from public.place_versions');
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const id of [siteId, centerId]) {
      const row = byId.get(id);
      assert.deepEqual([row.fields, row.waiting], [{}, {}]);
      assert.ok(row.deleted_at instanceof Date);
      assert.ok(row.updated_at > new Date('2020-01-02'));
    }
    const own = byId.get(ownId);
    assert.deepEqual(own.fields, { name: 'mine' });
    assert.equal(own.deleted_at, null);
    assert.equal(own.updated_at.toISOString(), '2020-01-01T00:00:00.000Z');
  } finally {
    await client.query('drop table if exists public.ponor_test_project');
    await client.query('delete from public.place_versions');
    await client.end();
  }
});

test('applyReset deletes the reports on imported places, whatever their state, and countResetRows counts them (#57)', integration, async () => {
  const client = await freshCatalogue();
  try {
    await applyImport(client, planImport(desired(), await readState(client), uuidv7), noRegions);
    const { rows: imported } = await client.query(
      `select place_id, place_table from public.catalogue_provenance where source = 'osm'`,
    );
    const siteId = imported.find((row) => row.place_table === 'dive_sites').place_id;
    const centerId = imported.find((row) => row.place_table === 'dive_centers').place_id;
    const ownId = uuidv7();
    const userId = uuidv7();
    await client.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    await client.query("insert into public.dive_sites (id, name, created_by) values ($1, 'My quarry', $2)", [ownId, userId]);
    await client.query('create table public.ponor_test_project (marked_at timestamptz not null default now())');
    await client.query('insert into public.ponor_test_project default values');
    const queueBefore = (await countResetRows(client)).queueRows;

    // Three on imported places, open or closed; one on a diver's own place, and one whose kind
    // names the other table (a centre report carrying the imported site's id): neither is the import's.
    const [open, dismissed, acted, own, otherKind] = [uuidv7(), uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    await client.query(
      `insert into public.reports (id, kind, target_id, reported_by, reason, status) values
         ($1, 'site', $6, $9, 'spam', 'open'),
         ($2, 'site', $6, null, 'other', 'dismissed'),
         ($3, 'centre', $7, $9, 'personal', 'acted'),
         ($4, 'site', $8, $9, 'spam', 'open'),
         ($5, 'centre', $6, $9, 'spam', 'open')`,
      [open, dismissed, acted, own, otherKind, siteId, centerId, ownId, userId],
    );
    assert.equal((await countResetRows(client)).queueRows, queueBefore + 3);

    const done = await applyReset(client, { restores: [], unchanged: 0 });
    assert.equal(done.queueRows, queueBefore + 3);
    assert.equal((await countResetRows(client)).queueRows, 0);
    const { rows: left } = await client.query('select id from public.reports order by id');
    assert.deepEqual(left.map((row) => row.id).sort(), [own, otherKind].sort());
  } finally {
    await client.query('drop table if exists public.ponor_test_project');
    await client.query('delete from public.reports');
    await client.end();
  }
});

// ---- two places made one on the owner's word (one-place.mjs) ----

const KELP = { type: 'node', id: 5, ...MALTA, tags: { name: 'Kelp Divers', amenity: 'dive_centre' } };
const kelp = centreResult({ facts: [centreFact('website', 'https://kelp.example/')], sites: [centreSite('Kelpstone')] });
/** A reef's point and outline, a third place nearby, and a centre whose page names the first. */
const twins = (told = {}) => ({
  elements: [1, 2, 3].map((n) => element(n, north(MALTA, 80 * n), { name: `Kelpstone ${n}` })).concat(KELP),
  results: [result(), result({ key: 'osm:node/2' })],
  centres: [kelp],
  places: [{ id: 'p1', name: 'Kelpstone', status: 'linked', link: { key: 'osm:node/1' }, named_by: [{ centre: kelp.key, name: 'Kelpstone' }] }],
  answers: { ...answers(), ...told },
});
const oneIsTwo = { onePlace: new Map([['one', { key: 'osm:node/1', into: 'osm:node/2', answer: 'yes', at: '2027-01-05T10:00:00.000Z' }]]) };
/** The plan of `inputs` over the database, with ids the database takes. */
const overDb = async (client, inputs) => decide({ regions: [], others: [], ...inputs }, await readState(client), uuidv7).plan;
const idsBy = async (client) =>
  Object.fromEntries((await client.query("select source_id, place_id from public.catalogue_provenance where source = 'osm'")).rows.map((row) => [row.source_id, row.place_id]));

test('two places the owner says are one are merged as the admin would, with all that hangs on them', integration, async () => {
  const client = await freshCatalogue();
  const userId = uuidv7();
  try {
    await applyImport(client, await overDb(client, twins()), noRegions);
    const { 'node/1': one, 'node/2': two, 'node/3': three, 'node/5': centre } = await idsBy(client);
    // The third was merged into the first by the admin, a person says that the centre goes to it as well, and a
    // diver has their own version of the first.
    await client.query('select public.merge_place($1, $2, $3)', ['site', three, one]);
    const other = uuidv7();
    await client.query("insert into public.dive_centers (id, name, status, approved_at, approved_via) values ($1, 'By hand', 'active', now(), 'admin')", [other]);
    await client.query('select public.set_center_site($1, $2, true)', [other, one]);
    await client.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
    await client.query(`insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values ($1, $2, 'site', '{"description": "mine"}', '{}', '2020-01-01')`, [one, userId]);

    const plan = await overDb(client, twins(oneIsTwo));
    assert.deepEqual(plan.merges.map(({ id, into }) => [id, into]), [[one, two]]);
    const began = (await client.query('select clock_timestamp() as now')).rows[0].now;
    const written = await applyImport(client, plan, noRegions);
    assert.equal(written.merges, 1);

    const { rows: places } = await client.query('select id, status, merged_into, updated_at from public.dive_sites order by name');
    assert.deepEqual(places.map(({ id, status, merged_into: into }) => [id, status, into]), [[one, 'merged', two], [two, 'active', null], [three, 'merged', two]]);
    const stamps = new Map(places.map((row) => [row.id, row.updated_at]));
    for (const id of [one, three]) assert.ok(stamps.get(id) > began, 'stamped at the end');
    const { rows: links } = await client.query('select center_id, site_id, origin from public.center_site_links order by origin');
    assert.deepEqual(links, [{ center_id: other, site_id: two, origin: 'person' }, { center_id: centre, site_id: two, origin: 'research' }]);
    const { rows: centers } = await client.query('select id, site_ids, updated_at from public.dive_centers');
    for (const { site_ids: sites, updated_at: at } of centers) assert.ok(sites.length === 1 && sites[0] === two && at >= stamps.get(one), 'its list is made anew and stamped at the end');
    const { rows: versions } = await client.query('select id, fields, deleted_at is null as live, updated_at from public.place_versions');
    assert.deepEqual(versions.map(({ id, fields, live }) => [id, fields, live]).sort((a, b) => a[2] - b[2]), [[one, {}, false], [two, { description: 'mine' }, true]]);
    for (const { updated_at: at } of versions) assert.ok(at >= stamps.get(one), 'the versions too');

    const again = await overDb(client, twins(oneIsTwo));
    quiet(again);
    assert.deepEqual([again.links.upserts, again.links.deletes], [[], []]);
  } finally {
    await client.query('delete from public.place_versions');
    await client.end();
  }
});

test('one that stays and is new goes in before anything is merged into it', integration, async () => {
  const client = await freshCatalogue();
  try {
    const first = { ...twins(), elements: twins().elements.filter(({ id }) => id !== 2) };
    await applyImport(client, await overDb(client, first), noRegions);
    await applyImport(client, await overDb(client, twins(oneIsTwo)), noRegions);
    const { 'node/1': one, 'node/2': two } = await idsBy(client);
    const { rows } = await client.query('select merged_into from public.dive_sites where id = $1', [one]);
    assert.equal(rows[0].merged_into, two);
    quiet(await overDb(client, twins(oneIsTwo)));
  } finally {
    await client.end();
  }
});

test('a place somebody changed since the run read it is not merged: the run is refused whole', integration, async () => {
  const client = await freshCatalogue();
  try {
    for (const change of [
      (one) => ['update public.dive_sites set max_depth_m = 77, updated_at = now() where id = $1', [one]],
      (one, two, three) => ['select public.merge_place($1, $2, $3)', ['site', one, three]],
      (one, two) => ["update public.dive_sites set status = 'hidden', updated_at = now() where id = $1", [two]],
    ]) {
      await client.query('truncate public.dive_sites, public.dive_centers, public.catalogue_provenance cascade');
      await applyImport(client, await overDb(client, twins()), noRegions);
      const { 'node/1': one, 'node/2': two, 'node/3': three } = await idsBy(client);
      const plan = await overDb(client, twins(oneIsTwo));
      const before = await client.query(...change(one, two, three)).then(() => client.query('select id, status, merged_into from public.dive_sites order by name'));
      await assert.rejects(applyImport(client, plan, noRegions), /changed since this run read it/);
      assert.deepEqual((await client.query('select id, status, merged_into from public.dive_sites order by name')).rows, before.rows);
    }
  } finally {
    await client.end();
  }
});

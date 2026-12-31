// The catalogue scripts' one door to the database (#76 step 3): how they connect, what they read,
// and how a plan is written.
//
// CONNECTING. The connection string is the owner's and never in this repository: `PONOR_DATABASE_URL`,
// from an env file outside it (scripts/catalogue/README.md). Supabase's direct host is IPv6-only on the
// free tier, so it is the dashboard's *Session pooler* string. A remote host is reached over TLS
// verified against the project's CA certificate (`PONOR_DATABASE_CA`), so a network in between cannot
// pose as the database; the URL is taken apart rather than handed to `pg` whole, because `pg` lets an
// `sslmode` in the URL override the TLS settings given beside it. No message here repeats the URL or
// anything in it.
//
// WRITING. Everything is read and decided before the transaction opens, and the transaction is a
// handful of statements, each handing its rows over as one JSON parameter (`jsonb_to_recordset`) — no
// parameter limit, no round trip per row. A phone's pull reads up to a minute behind its own clock
// (file 4), so an `updated_at` that only became visible more than a minute after it was taken could be
// skipped for good. A first load uploads megabytes, which a slow connection can take minutes over, so
// the stamps phones read are taken last: once everything is written, one statement per pulled table
// stamps every row the run wrote with `clock_timestamp()`, and the transaction is rolled back if more
// than 30 seconds pass between that stamp and sending the commit. The commit's own round trip comes on
// top of that, which the 30 seconds leave well inside the pull's minute. That includes the divers'
// versions of a place the run changed (#55): the database's own trigger folds a value the place now
// holds out of each, stamped with the transaction's start, so they are stamped again with the rest.
import { readFileSync } from 'node:fs';

import { NOT_A_SOURCE, fieldsOf } from './fields.mjs';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export const MAX_WRITE_MS = 30_000;
const CHUNK = 500;

/** `pg`'s client settings from the environment. Throws a sentence that names the variable, never its value. */
export const connectionConfig = (env) => {
  const raw = env.PONOR_DATABASE_URL;
  if (raw === undefined || raw.trim() === '') throw new Error('PONOR_DATABASE_URL is not set');
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('PONOR_DATABASE_URL is not a postgres:// URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error('PONOR_DATABASE_URL is not a postgres:// URL');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let user;
  let password;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    throw new Error('PONOR_DATABASE_URL has a malformed %-escape in its user name or password');
  }
  const config = {
    host,
    port: url.port === '' ? 5432 : Number(url.port),
    user,
    password,
    database: url.pathname.replace(/^\//, '') || 'postgres',
  };
  if (LOCAL_HOSTS.has(host)) return { ...config, ssl: false };
  if (env.PONOR_DATABASE_CA === undefined || env.PONOR_DATABASE_CA.trim() === '') {
    throw new Error(
      "PONOR_DATABASE_CA is not set: download the project's CA certificate (Database settings → SSL) and name the file there",
    );
  }
  let ca;
  try {
    ca = readFileSync(env.PONOR_DATABASE_CA.trim(), 'utf8');
  } catch {
    throw new Error('PONOR_DATABASE_CA names no readable file');
  }
  return { ...config, ssl: { rejectUnauthorized: true, ca } };
};

// ---- the column types each table's rows travel in ------------------------------------------------

const SITE_TYPES = {
  name: 'text',
  country: 'text',
  description: 'text',
  alt_names: 'jsonb',
  min_depth_m: 'double precision',
  max_depth_m: 'double precision',
  entry: 'jsonb',
  site_types: 'jsonb',
  suitable_for: 'text',
  water_body: 'text',
  altitude_m: 'double precision',
  wreck_name: 'text',
  wreck_sunk_year: 'integer',
  research: 'text',
  notice: 'text',
  region_id: 'uuid',
  source: 'text',
  status: 'text',
};

const CENTRE_TYPES = {
  name: 'text',
  country: 'text',
  description: 'text',
  website: 'text',
  phone: 'text',
  email: 'text',
  address: 'text',
  opening_hours: 'text',
  services: 'jsonb',
  agencies: 'jsonb',
  source: 'text',
  status: 'text',
};

const TYPES = { dive_sites: SITE_TYPES, dive_centers: CENTRE_TYPES };

/**
 * `dive_site_details`' columns, the ones the import reads back and the ones it writes: a key of
 * `detailsRow` missing here is never written, so every run would see the row as changed.
 */
export const DETAIL_TYPES = {
  history: 'jsonb',
  highlights: 'jsonb',
  hazards: 'jsonb',
  visibility_min_m: 'double precision',
  visibility_max_m: 'double precision',
  current: 'text',
  best_months: 'jsonb',
  water_temp_min_c: 'double precision',
  water_temp_max_c: 'double precision',
  variants: 'jsonb',
  source_level: 'jsonb',
  notice_text: 'jsonb',
  sources: 'jsonb',
  field_sources: 'jsonb',
  researched_at: 'timestamptz',
  research_version: 'integer',
};

const FACT_TYPES = {
  site_id: 'uuid',
  field: 'text',
  value: 'jsonb',
  source: 'jsonb',
  evidence: 'text',
  evidence_check: 'text',
  research_version: 'integer',
  researched_at: 'timestamptz',
  fact_key: 'text',
  scope: 'text',
  published: 'jsonb',
  unpublished_because: 'text',
};

const NOTE_TYPES = { site_id: 'uuid', kind: 'text', note: 'text', research_version: 'integer', researched_at: 'timestamptz' };

const recordset = (types) =>
  `jsonb_to_recordset($1::jsonb) as r(${Object.entries(types)
    .map(([column, type]) => `${column} ${type}`)
    .join(', ')})`;

const POINT = `case when r.lat is null then null
  else extensions.st_setsrid(extensions.st_makepoint(r.lon, r.lat), 4326)::extensions.geography end`;

/** A place's import-owned values as one JSON record: the point travels as `lat`/`lon`. */
const placeRecord = (id, values) => {
  const { location, ...rest } = values;
  return { id, ...rest, lat: location?.latitude ?? null, lon: location?.longitude ?? null };
};

const chunks = (rows) => {
  const out = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
};

// ---- reading -------------------------------------------------------------------------------------

/**
 * What the import and the reset decide from: provenance, every imported place, the research stamps and
 * details of imported sites, the regions and which of them places point at, and the admin's open
 * *Research first* marks. `ownIds` are places no provenance row may name yet: the ones divers added that
 * research has a result for (#148), and every id of the list of other sources, which nobody else may have
 * (#236). What an imported place was merged into is read too, a diver's own place as well: a dive centre goes
 * on to it. `links` are the sites dive centres go to, with who says so (#196).
 */
export const readState = async (client, ownIds = []) => {
  const provenance = new Map(
    (await client.query('select source, source_id, place_table, place_id, last_values from public.catalogue_provenance')).rows.map(
      (row) => [`${row.source}:${row.source_id}`, row],
    ),
  );

  const places = new Map();
  for (const table of ['dive_sites', 'dive_centers']) {
    const columns = Object.keys(TYPES[table]);
    const { rows } = await client.query(
      `select id, ${columns.join(', ')},
              extensions.st_y(location::extensions.geometry) as lat,
              extensions.st_x(location::extensions.geometry) as lon,
              merged_into, deleted_at, updated_at::text as read_at,
              approved_at is not null as approved,
              (approved_at is null or approved_via is null or rejected_at is not null or rejection_note is not null) as unreviewed
         from public.${table}
        where id in (select place_id from public.catalogue_provenance where place_table = $1) or id = any($2::uuid[])
           or id in (select merged_into from public.${table} where merged_into is not null)`,
      [table, table === 'dive_sites' ? ownIds : []],
    );
    for (const row of rows) {
      const values = Object.fromEntries(fieldsOf(table).filter((f) => f !== 'location').map((f) => [f, row[f]]));
      values.location = row.lat === null ? null : { latitude: row.lat, longitude: row.lon };
      // `readAt` is `updated_at` as Postgres spells it, microseconds and all, so a write can check the
      // row is still the one this run read (a JS Date would drop the microseconds).
      const { merged_into, deleted_at, approved, unreviewed, read_at: readAt } = row;
      places.set(row.id, { table, values, merged_into, deleted_at, approved, unreviewed, readAt });
    }
  }

  const layersMeta = new Map(
    (
      // The research pass stored for each site, as one pair of stamps: its facts' when it has any (they
      // are always replaced whole), else its newest research note's. Taken field by field across facts
      // and notes the two could come from different passes — a closed note of a later pass, a result
      // restored from git — and never match a result again, so the site would reload on every run.
      // `clearable`: whether a reload has anything to clear — a fact, or a research note still open (a
      // closed note is the admin's and stays).
      await client.query(`select distinct on (site_id) site_id, researched_at, research_version,
              exists (select 1 from public.dive_site_facts as f where f.site_id = stamped.site_id)
              or exists (select 1 from public.dive_site_review_notes as n
                          where n.site_id = stamped.site_id and n.research_version is not null and n.status = 'open')
                as clearable
        from (select site_id, researched_at, research_version, 0 as source_rank from public.dive_site_facts
              union all
              select site_id, researched_at, research_version, 1 from public.dive_site_review_notes
               where research_version is not null) as stamped
       order by site_id, source_rank, researched_at desc nulls last, research_version desc nulls last`)
    ).rows.map((row) => [
      row.site_id,
      { researched_at: row.researched_at, research_version: row.research_version, clearable: row.clearable },
    ]),
  );

  const details = new Map(
    (await client.query(`select site_id, ${Object.keys(DETAIL_TYPES).join(', ')} from public.dive_site_details`)).rows.map(
      ({ site_id: siteId, ...row }) => [siteId, row],
    ),
  );

  const regions = new Map(
    (await client.query('select id, name, countries, deleted_at from public.dive_regions')).rows.map(({ id, ...row }) => [id, row]),
  );
  const regionRefs = new Set(
    (await client.query('select distinct region_id from public.dive_sites where region_id is not null')).rows.map((row) => row.region_id),
  );
  // The regions places without provenance point at (only the admin sets one), for `regionRefsAfter`.
  const foreignRegionRefs = new Set(
    (
      await client.query(`select distinct region_id from public.dive_sites
        where region_id is not null and deleted_at is null and status is distinct from 'merged'
          and id not in (select place_id from public.catalogue_provenance where place_table = 'dive_sites')`)
    ).rows.map((row) => row.region_id),
  );

  // By their own ids, so the write closes the marks this run read and not one set since. A mark is the
  // admin's note, so it has no research stamp (file 13).
  const marks = new Map();
  const { rows: open } = await client.query(
    "select id, site_id from public.dive_site_review_notes where kind = 'research' and status = 'open' and research_version is null",
  );
  for (const { id, site_id: siteId } of open) marks.set(siteId, [...(marks.get(siteId) ?? []), id]);

  const { rows: links } = await client.query('select center_id, site_id, origin, removed_at, evidence from public.center_site_links');

  return { provenance, places, layersMeta, details, regions, regionRefs, foreignRegionRefs, marks, links };
};

/** Whether the project says it is a test project (supabase/README.md, *Marking a project as a test project*). */
export const isTestProject = async (client) => {
  const { rows } = await client.query("select to_regclass('public.ponor_test_project') is not null as marked");
  if (!rows[0].marked) return false;
  const { rows: marks } = await client.query('select exists (select 1 from public.ponor_test_project) as marked');
  return marks[0].marked;
};

// ---- writing -------------------------------------------------------------------------------------

/**
 * Runs `write(run, stamp)` in one transaction. `run(sql, rows)` sends `rows` (when given) as one JSON
 * parameter; `stamp(table, ids, writtenHere)` sets `updated_at` on those rows of a pulled table, and
 * is called last. With `writtenHere`, only on the ones this transaction wrote (stamped at or after its
 * start, `now()`): `place_versions`, whose `id` is a place's and whose rows a trigger writes, not the
 * run. Sends the commit only if the first stamp is still under 30 seconds old, and returns what `write`
 * returned with `ms`, how long the whole write took. A connection lost after the commit was sent throws
 * an error marked `outcomeUnknown`: the commit may have landed.
 */
export const inTransaction = async (client, write) => {
  const started = Date.now();
  let firstStamp = null;
  const run = (sql, param) => client.query(sql, param === undefined ? [] : [param]);
  const stamp = async (table, ids, writtenHere = false) => {
    if (ids.length === 0) return;
    if (firstStamp === null) firstStamp = Date.now();
    await run(
      `update public.${table} set updated_at = clock_timestamp()
        where id in (select value::uuid from jsonb_array_elements_text($1::jsonb))${writtenHere ? ' and updated_at >= now()' : ''}`,
      JSON.stringify(ids),
    );
  };
  let commitSent = false;
  await client.query('begin');
  try {
    await client.query("set local statement_timeout = '120s'");
    const out = await write(run, stamp);
    if (firstStamp !== null && Date.now() - firstStamp > MAX_WRITE_MS) {
      throw new Error('more than 30 s passed between the final stamp and the commit, so nothing was written: run it again');
    }
    commitSent = true;
    await client.query('commit');
    return { ...out, ms: Date.now() - started };
  } catch (error) {
    // A commit that went out and got no answer may have landed: say so, rather than "nothing was written".
    if (commitSent) {
      throw Object.assign(
        new Error('the connection failed while the commit was on its way, so whether it was written is unknown: a dry run shows what the catalogue holds now'),
        { outcomeUnknown: true, cause: error },
      );
    }
    // The original error is the one to report, even when the rollback fails too (a dead connection
    // rolls the transaction back on the server anyway).
    await client.query('rollback').catch(() => {});
    throw error;
  }
};

const insertPlaces = (table, rows) => {
  const columns = Object.keys(TYPES[table]);
  return [
    `insert into public.${table} (id, location, ${columns.join(', ')}, created_by, created_at, updated_at, approved_at, approved_via)
     select r.id, ${POINT}, ${columns.map((c) => `r.${c}`).join(', ')}, null, clock_timestamp(), clock_timestamp(), clock_timestamp(), 'import'
       from ${recordset({ id: 'uuid', lat: 'double precision', lon: 'double precision', ...TYPES[table] })}`,
    rows,
  ];
};

export const CHANGED_SINCE_READ =
  'the catalogue changed since this run read it (an edit, or another import), so nothing was written: run it again';

/**
 * Writes whole import-owned rows, each only if it still carries the `updated_at` the run read (`read_at`).
 * An edit made between the read and the write — the admin in Studio, another import — would otherwise
 * be overwritten by a value decided without it, so a row that moved refuses the whole run instead.
 * `extra` adds `, column = …` assignments (the reset's).
 */
const updatePlaces = async (run, table, rows, extra = '') => {
  const columns = Object.keys(TYPES[table]);
  for (const chunk of chunks(rows)) {
    const { rowCount } = await run(
      `update public.${table} as t
          set location = ${POINT}, ${columns.map((c) => `${c} = r.${c}`).join(', ')}${extra}, updated_at = clock_timestamp()
         from ${recordset({ id: 'uuid', read_at: 'text', lat: 'double precision', lon: 'double precision', ...TYPES[table] })}
        where t.id = r.id and t.updated_at = r.read_at::timestamptz`,
      JSON.stringify(chunk),
    );
    if (rowCount !== chunk.length) throw new Error(CHANGED_SINCE_READ);
  }
};

/** A planned update or restore as the record `updatePlaces` sends. */
const updateRecord = (row) => ({ ...placeRecord(row.id, row.values), read_at: row.readAt ?? null });

const QUEUES = [
  ['dive_sites', 'site_edits', 'site_id'],
  ['dive_centers', 'center_edits', 'center_id'],
];

/**
 * The run's suggestions (plan.mjs) into the review queue (#54): one row per place, nobody's
 * (`suggested_by` null), `origin` `import`, the place's source key as its note, open. No phone pulls
 * these tables, so they take no part in the stamps.
 */
const insertSuggestions = async (run, suggestions) => {
  for (const [table, queue, column] of QUEUES) {
    const rows = suggestions
      .filter((suggestion) => suggestion.table === table)
      .map((suggestion) => ({ place_id: suggestion.placeId, fields: suggestion.fields, note: suggestion.sourceKey }));
    for (const chunk of chunks(rows)) {
      await run(
        `insert into public.${queue} (${column}, suggested_by, fields, note, origin)
         select r.place_id, null, r.fields, r.note, 'import'
           from ${recordset({ place_id: 'uuid', fields: 'jsonb', note: 'text' })}`,
        JSON.stringify(chunk),
      );
    }
  }
};

const LINK = { center_id: 'uuid', site_id: 'uuid' };

/**
 * Research's links between dive centres and sites (links.mjs), and then the lists of the centres they are of,
 * by the one function that makes them (file 17). Returns the centres whose list changed, to be stamped. A link a
 * person has decided since the run read it refuses the run, as a place edited since does.
 */
const writeLinks = async (run, { upserts, deletes, centers }) => {
  if (centers.length === 0) return [];
  const written = async (sql, rows) => {
    for (const chunk of chunks(rows)) if ((await run(sql, JSON.stringify(chunk))).rowCount !== chunk.length) throw new Error(CHANGED_SINCE_READ);
  };
  await written(
    `insert into public.center_site_links as l (center_id, site_id, origin, evidence, created_at, updated_at)
     select r.center_id, r.site_id, 'research', r.evidence, clock_timestamp(), clock_timestamp()
       from ${recordset({ ...LINK, evidence: 'jsonb' })}
     on conflict (center_id, site_id) do update set evidence = excluded.evidence, updated_at = clock_timestamp()
      where l.origin = 'research'`,
    upserts,
  );
  await written(
    `delete from public.center_site_links as l using ${recordset(LINK)}
      where l.center_id = r.center_id and l.site_id = r.site_id and l.origin = 'research'`,
    deletes,
  );
  return refreshLists(run, centers);
};

const refreshLists = async (run, centers) =>
  (await run('select id from public.refresh_center_sites(array(select value::uuid from jsonb_array_elements_text($1::jsonb))) as changed (id)', JSON.stringify(centers))).rows.map(({ id }) => id);

const PAIR = { id: 'uuid', stays: 'uuid', read_at: 'text' };

/**
 * The places the owner says are one (one-place.mjs), merged by the one function that does it (`merge_place`, file
 * 10): dives, divers' versions, reports and links go along. Those merged into one that goes now go first, since
 * it takes no chain, as the admin's own merge does (file 12). Returns the sites it wrote and the centres it may
 * have. A place somebody changed since the run read it refuses the run, and so does one to stay that is not shown.
 */
const writeMerges = async (run, merges) => {
  if (merges.length === 0) return { sites: [], centers: [] };
  const rows = JSON.stringify(merges.map(({ id, into, readAt }) => ({ id, stays: into, read_at: readAt ?? null })));
  const ready = await run(
    `select t.id from ${recordset(PAIR)} join public.dive_sites as t on t.id = r.id join public.dive_sites as s on s.id = r.stays
      where t.updated_at = r.read_at::timestamptz and s.status = 'active' and s.deleted_at is null
        for update`,
    rows,
  );
  if (ready.rowCount !== merges.length) throw new Error(CHANGED_SINCE_READ);
  const along = await run(
    `select t.id, public.merge_place('site', t.id, r.stays) from ${recordset(PAIR)} join public.dive_sites as t on t.merged_into = r.id`,
    rows,
  );
  await run(`select public.merge_place('site', r.id, r.stays) from ${recordset(PAIR)}`, rows);
  const centers = await run(`select distinct l.center_id from ${recordset(PAIR)} join public.center_site_links as l on l.site_id = r.stays`, rows);
  return { sites: [...along.rows, ...merges].map(({ id }) => id), centers: centers.rows.map((row) => row.center_id) };
};

const NO_LINKS = { upserts: [], deletes: [], centers: [] };

/** Writes an import plan (plan.mjs) and a region plan (regions.mjs). Returns what it wrote. */
export const applyImport = async (client, plan, regionPlan) => {
  const links = plan.links ?? NO_LINKS;
  const merges = plan.merges ?? [];
  const nothing =
    plan.inserts.length + plan.updates.length + plan.provenance.length + plan.forgets.length + plan.layers.length + plan.suggestions.length + links.centers.length + merges.length === 0 &&
    regionPlan.upserts.length + regionPlan.retire.length === 0;
  if (nothing) return { inserted: 0, updated: 0, provenance: 0, layers: 0, suggestions: 0, regions: 0, marks: 0, links: 0, merges: 0, ms: 0 };

  return inTransaction(client, async (run, stamp) => {
    // Regions first: a site may point at a region this run brings.
    if (regionPlan.upserts.length > 0) {
      await run(
        `insert into public.dive_regions (id, name, countries, created_at, updated_at)
         select r.id, r.name, r.countries, clock_timestamp(), clock_timestamp()
           from ${recordset({ id: 'uuid', name: 'text', countries: 'jsonb' })}
         on conflict (id) do update
            set name = excluded.name, countries = excluded.countries, deleted_at = null, updated_at = clock_timestamp()`,
        JSON.stringify(regionPlan.upserts),
      );
    }
    if (regionPlan.retire.length > 0) {
      await run(
        `update public.dive_regions set deleted_at = clock_timestamp(), updated_at = clock_timestamp()
          where id in (select value::uuid from jsonb_array_elements_text($1::jsonb))`,
        JSON.stringify(regionPlan.retire),
      );
    }

    for (const table of ['dive_sites', 'dive_centers']) {
      const inserts = plan.inserts.filter((row) => row.table === table).map((row) => placeRecord(row.id, row.values));
      for (const chunk of chunks(inserts)) await run(...insertPlaces(table, JSON.stringify(chunk)));
      await updatePlaces(run, table, plan.updates.filter((row) => row.table === table).map(updateRecord));
    }
    // After the places, which a suggestion on a new one points at; in the transaction, so a run refused
    // whole files none.
    await insertSuggestions(run, plan.suggestions);

    // The row of a source a place is not from after all (#236), before its right one is written.
    if (plan.forgets.length > 0) {
      await run(
        "delete from public.catalogue_provenance where source || ':' || source_id in (select value from jsonb_array_elements_text($1::jsonb))",
        JSON.stringify(plan.forgets),
      );
    }

    // A key never moves to another place. A row this run would point elsewhere means the catalogue
    // changed after this run read it — another import, most likely — and the whole run is refused,
    // rather than leaving a second copy of a place that no provenance row would ever name again.
    for (const chunk of chunks(plan.provenance)) {
      const { rowCount } = await run(
        `insert into public.catalogue_provenance (source, source_id, place_table, place_id, last_values, created_at, updated_at)
         select r.source, r.source_id, r.place_table, r.place_id, r.last_values, clock_timestamp(), clock_timestamp()
           from ${recordset({ source: 'text', source_id: 'text', place_table: 'text', place_id: 'uuid', last_values: 'jsonb' })}
         on conflict (source, source_id) do update
            set last_values = excluded.last_values, updated_at = clock_timestamp()
          where catalogue_provenance.place_id = excluded.place_id
            and catalogue_provenance.place_table = excluded.place_table`,
        JSON.stringify(chunk),
      );
      if (rowCount !== chunk.length) {
        throw new Error(CHANGED_SINCE_READ);
      }
    }

    const details = plan.layers.filter((layer) => layer.details !== null).map((layer) => ({ site_id: layer.siteId, ...layer.details }));
    const detailColumns = Object.keys(DETAIL_TYPES);
    for (const chunk of chunks(details)) {
      await run(
        `insert into public.dive_site_details (site_id, ${detailColumns.join(', ')}, created_at, updated_at)
         select r.site_id, ${detailColumns.map((c) => `r.${c}`).join(', ')}, clock_timestamp(), clock_timestamp()
           from ${recordset({ site_id: 'uuid', ...DETAIL_TYPES })}
         on conflict (site_id) do update
            set ${detailColumns.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = clock_timestamp()`,
        JSON.stringify(chunk),
      );
    }

    const reloaded = plan.layers.filter((layer) => layer.facts !== null);
    if (reloaded.length > 0) {
      const sites = JSON.stringify(reloaded.map((layer) => layer.siteId));
      await run('delete from public.dive_site_facts where site_id in (select value::uuid from jsonb_array_elements_text($1::jsonb))', sites);
      // Research's own notes that are still open; the admin's notes and every closed one stay.
      await run(
        `delete from public.dive_site_review_notes
          where site_id in (select value::uuid from jsonb_array_elements_text($1::jsonb))
            and research_version is not null and status = 'open'`,
        sites,
      );
      const facts = reloaded.flatMap((layer) => layer.facts.map((fact) => ({ site_id: layer.siteId, ...fact })));
      for (const chunk of chunks(facts)) {
        await run(
          `insert into public.dive_site_facts (${Object.keys(FACT_TYPES).join(', ')}, created_at, updated_at)
           select ${Object.keys(FACT_TYPES).map((c) => `r.${c}`).join(', ')}, clock_timestamp(), clock_timestamp()
             from ${recordset(FACT_TYPES)}`,
          JSON.stringify(chunk),
        );
      }
      const notes = reloaded.flatMap((layer) => layer.notes.map((note) => ({ site_id: layer.siteId, ...note })));
      for (const chunk of chunks(notes)) {
        await run(
          `insert into public.dive_site_review_notes (${Object.keys(NOTE_TYPES).join(', ')}, created_at, updated_at)
           select ${Object.keys(NOTE_TYPES).map((c) => `r.${c}`).join(', ')}, clock_timestamp(), clock_timestamp()
             from ${recordset(NOTE_TYPES)}`,
          JSON.stringify(chunk),
        );
      }
    }

    // With the layers that answer them: a run refused whole leaves the marks open.
    if (plan.marks.length > 0) {
      await run(
        `update public.dive_site_review_notes set status = 'resolved', updated_at = clock_timestamp()
          where status = 'open' and id in (select value::uuid from jsonb_array_elements_text($1::jsonb))`,
        JSON.stringify(plan.marks),
      );
    }

    const relisted = await writeLinks(run, links);
    // After the links, which are planned for the catalogue as the merges leave it: what is left to go along with a
    // place is a person's.
    const gone = await writeMerges(run, merges);

    // Last: the stamps phones pull by (see the header).
    await stamp('dive_regions', [...regionPlan.upserts.map((region) => region.id), ...regionPlan.retire]);
    for (const table of ['dive_sites', 'dive_centers']) {
      const written = [...plan.inserts, ...plan.updates].filter((row) => row.table === table).map((row) => row.id);
      await stamp(table, [...new Set([...written, ...(table === 'dive_centers' ? relisted : gone.sites)])]);
    }
    await stamp('dive_centers', gone.centers, true);
    // …and the divers' versions the run's updates folded (file 11's trigger, see the header) or its merges moved.
    await stamp('place_versions', [...new Set([...plan.updates.map((row) => row.id), ...gone.sites, ...merges.map(({ into }) => into)])], true);

    return {
      inserted: plan.inserts.length,
      updated: plan.updates.length,
      provenance: plan.provenance.length,
      layers: plan.layers.length,
      suggestions: plan.suggestions.length,
      regions: regionPlan.upserts.length + regionPlan.retire.length,
      marks: plan.marks.length,
      links: links.upserts.length + links.deletes.length,
      merges: merges.length,
    };
  });
};


// ---- the reset -----------------------------------------------------------------------------------

export const NOT_A_TEST_PROJECT =
  'This project is not marked as a test project, and the reset runs only on one that is. Nothing was changed.';

const IMPORTED = `select place_id from public.catalogue_provenance where source not in (${NOT_A_SOURCE.map((word) => `'${word}'`).join(', ')})`;
const IMPORTED_SITES = `${IMPORTED} and place_table = 'dive_sites'`;
const IMPORTED_CENTERS = `${IMPORTED} and place_table = 'dive_centers'`;
// A version's id is a site's or a centre's id, so the imported places are both sets.
const IMPORTED_PLACES = `${IMPORTED_SITES} union ${IMPORTED_CENTERS}`;
// A report (#57) names its place by kind and id, with no foreign key: the server's words for a kind.
const IMPORTED_REPORTS = `(kind = 'site' and target_id in (${IMPORTED_SITES})) or (kind = 'centre' and target_id in (${IMPORTED_CENTERS}))`;

// A link is of two places, and test state when either is imported (#196).
const IMPORTED_LINKS = `center_id in (${IMPORTED_CENTERS}) or site_id in (${IMPORTED_SITES})`;

/** The test state the reset clears on imported sites, counted (what a dry run reports). */
export const countResetRows = async (client) => {
  const { rows } = await client.query(`select
      (select count(*) from public.site_edits where site_id in (${IMPORTED_SITES}))
    + (select count(*) from public.center_edits where center_id in (${IMPORTED_CENTERS}))
    + (select count(*) from public.site_duplicate_suspicions
        where site_id in (${IMPORTED_SITES}) or candidate_id in (${IMPORTED_SITES}))
    + (select count(*) from public.reports where ${IMPORTED_REPORTS}) as queue_rows,
      (select count(*) from public.dive_site_facts where site_id in (${IMPORTED_SITES}))
    + (select count(*) from public.dive_site_review_notes where site_id in (${IMPORTED_SITES})) as research_rows,
      (select count(*) from public.center_site_links where ${IMPORTED_LINKS}) as link_rows,
      (select count(*) from public.place_versions
        where deleted_at is null and id in (${IMPORTED_PLACES})) as version_rows`);
  return {
    queueRows: Number(rows[0].queue_rows),
    researchRows: Number(rows[0].research_rows),
    versionRows: Number(rows[0].version_rows),
    linkRows: Number(rows[0].link_rows),
  };
};

/**
 * Writes a reset plan (reset.mjs): imported places back to their sources' last values, un-merged,
 * un-deleted, approved (a place put back into review or turned down is public again, its note gone);
 * the review queues' rows on imported places (suggestions, duplicate suspicions and, since #57, reports,
 * whatever their state), divers' versions of imported places (tombstoned) and research's server-only rows of imported
 * sites deleted (server-only, never on a phone). Refuses inside the transaction when the project is
 * not marked. The links of dive centres to sites go too, a person's as well, and the lists made from them (#196).
 * Divers' own places, dives, the rich detail and the regions are not touched.
 */
export const applyReset = async (client, plan) =>
  inTransaction(client, async (run, stamp) => {
    if (!(await isTestProject(client))) throw new Error(NOT_A_TEST_PROJECT);
    for (const table of ['dive_sites', 'dive_centers']) {
      await updatePlaces(
        run,
        table,
        plan.restores.filter((row) => row.table === table).map(updateRecord),
        ', merged_into = null, deleted_at = null, approved_at = coalesce(t.approved_at, clock_timestamp()), approved_via = coalesce(t.approved_via, \'import\'), rejected_at = null, rejection_note = null',
      );
    }
    const counted = async (sql) => (await run(sql)).rowCount;
    const queueRows =
      (await counted(`delete from public.site_edits where site_id in (${IMPORTED_SITES})`)) +
      (await counted(`delete from public.center_edits where center_id in (${IMPORTED_CENTERS})`)) +
      (await counted(
        `delete from public.site_duplicate_suspicions
          where (site_id in (${IMPORTED_SITES}) or candidate_id in (${IMPORTED_SITES}))`,
      )) +
      (await counted(`delete from public.reports where ${IMPORTED_REPORTS}`));
    // Divers' versions of imported places are test state too: emptied and tombstoned (so a phone drops
    // them on its next pull), after the suggestion deletes above, whose trigger clears marks on them.
    const tombstoned = await run(
      `update public.place_versions
          set fields = '{}', waiting = '{}', deleted_at = clock_timestamp(), updated_at = clock_timestamp()
        where deleted_at is null and id in (${IMPORTED_PLACES})
        returning id`,
    );
    const versionRows = tombstoned.rowCount;
    const researchRows =
      (await counted(`delete from public.dive_site_facts where site_id in (${IMPORTED_SITES})`)) +
      (await counted(`delete from public.dive_site_review_notes where site_id in (${IMPORTED_SITES})`));
    const unlinked = await run(`delete from public.center_site_links where ${IMPORTED_LINKS} returning center_id`);
    const relisted = await refreshLists(run, [...new Set(unlinked.rows.map((row) => row.center_id))]);
    for (const table of ['dive_sites', 'dive_centers']) {
      const restored = plan.restores.filter((row) => row.table === table).map((row) => row.id);
      await stamp(table, [...new Set([...restored, ...(table === 'dive_centers' ? relisted : [])])]);
    }
    // Last, the versions: the ones tombstoned above, and the ones a restore folded (file 11's trigger)
    // before them, stamped again with the places (see the header).
    const versionIds = new Set([...tombstoned.rows.map((row) => row.id), ...plan.restores.map((row) => row.id)]);
    await stamp('place_versions', [...versionIds], true);
    return { restored: plan.restores.length, queueRows, researchRows, versionRows, linkRows: unlinked.rowCount };
  });

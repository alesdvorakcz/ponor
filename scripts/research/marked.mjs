// The sites the admin marks *Research first* (#148). The mark is a note on the site in the app's
// database, so each batch reads the open ones when it starts and puts those sites before the queue.
// They are kept in work/marked.jsonl, written whole each time, so a mark taken back takes its site out.
// A batch at work on that site has its entry in its claim (state.mjs).
//
// Only the id, name and position of a marked place leave the server; who added it does not.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { connectionConfig } from '../catalogue/db.mjs';
import { repoPaths } from './paths.mjs';
import { MARKED_TIER, MAX_FAILURES, requireQueue } from './state.mjs';

const TIMEOUT_MS = 10_000;

/**
 * The environment with the database settings in it: the ones set there, else those of the env file the
 * import is run with (scripts/catalogue/README.md). A batch starts from Claude Code, where nobody
 * passes --env-file. Nothing here prints them.
 */
export function databaseEnv(env) {
  if (env.PONOR_DATABASE_URL !== undefined) return env;
  try {
    return { ...env, ...parseEnv(readFileSync(path.join(env.HOME ?? '', '.config', 'ponor', 'catalogue.env'), 'utf8')) };
  } catch {
    return env;
  }
}

/** The open marks, the oldest first: on a public site or one in review, as `admin_mark_research` allows. */
export async function readMarks(client) {
  const { rows } = await client.query(`
    select s.id, s.name, m.marked_at, d.researched_at as loaded_at, o.source_id as osm_id,
           extensions.st_y(s.location::extensions.geometry) as lat, extensions.st_x(s.location::extensions.geometry) as lon
    from (
      select n.site_id, max(n.created_at) as marked_at
      from public.dive_site_review_notes n
      where n.kind = 'research' and n.status = 'open' and n.research_version is null
      group by n.site_id
    ) m
    join public.dive_sites s on s.id = m.site_id
    left join public.dive_site_details d on d.site_id = s.id
    left join lateral (
      select p.source_id from public.catalogue_provenance p
      where p.source = 'osm' and p.place_table = 'dive_sites' and p.place_id = s.id
      order by p.source_id limit 1
    ) o on true
    where s.deleted_at is null and s.status in ('active', 'pending')
    order by m.marked_at, s.id`);
  return rows;
}

const iso = (value) => (value === null || value === undefined ? null : new Date(value).toISOString());

/** Queue entries for these marks. A place with no name or no position cannot be researched, and is only counted. */
export function markedEntries(rows) {
  const whole = rows.filter((row) => row.lat !== null && row.lon !== null && (row.name ?? '').trim() !== '');
  const entries = whole.map((row) => ({
    // A place from OpenStreetMap keeps its key, so its tags are read and its result replaces the last one.
    key: row.osm_id === null ? `site:${row.id}` : `osm:${row.osm_id}`,
    name: row.name,
    lat: row.lat,
    lon: row.lon,
    kind: 'site',
    tier: MARKED_TIER,
    from_dive_links: false,
    tags: {},
    marked_at: iso(row.marked_at),
    loaded_at: iso(row.loaded_at),
  }));
  return { entries, incomplete: rows.length - whole.length };
}

async function readFromServer() {
  let config;
  try {
    config = connectionConfig(databaseEnv(process.env));
  } catch (error) {
    throw Object.assign(error, { isSetting: true });
  }
  const { default: pg } = await import('pg');
  const client = new pg.Client({ ...config, connectionTimeoutMillis: TIMEOUT_MS, query_timeout: TIMEOUT_MS });
  // A connection lost between two queries is an event of its own, which would end the process.
  client.on('error', () => {});
  try {
    await client.connect();
    return await readMarks(client);
  } finally {
    await client.end().catch(() => {});
  }
}

// `pg` puts the user and the host into its messages, and this line ends up in a batch's summary. Only
// connectionConfig's own sentences are written to give nothing away.
const problemOf = (error) => (error.isSetting ? error.message : error.code ? `error ${error.code}` : 'the database did not answer');

/**
 * Writes the marked sites as the server has them now. When it cannot be asked, the list read last
 * stands: research goes on without the server, as it always could. Returns `{ incomplete }`, or
 * `{ problem }` in a sentence that names no secret. Writes nothing into a folder that holds no queue.
 */
export async function refreshMarks({ repo, read = readFromServer }) {
  requireQueue(repo);
  const { work, marked } = repoPaths(repo);
  let rows;
  try {
    rows = await read();
  } catch (error) {
    return { problem: problemOf(error) };
  }
  const { entries, incomplete } = markedEntries(rows);
  mkdirSync(work, { recursive: true });
  const temp = `${marked}.${process.pid}.tmp`;
  writeFileSync(temp, entries.map((entry) => JSON.stringify(entry) + '\n').join(''));
  renameSync(temp, marked);
  return { incomplete };
}

/** What a batch's summary says of the marked sites, or null when there is nothing to say. */
export function markedNote(state, { problem, incomplete = 0 }) {
  const entries = state.queue.filter((entry) => entry.tier === MARKED_TIER);
  const total = entries.length + incomplete;
  const waiting = entries.filter((entry) => state.done.has(entry.key)).length;
  const failed = entries.filter((entry) => !state.done.has(entry.key) && (state.failures.get(entry.key) ?? 0) >= MAX_FAILURES).length;
  const parts = [
    [waiting, waiting === 1 ? 'waits for the import' : 'wait for the import'],
    [failed, `failed twice and ${failed === 1 ? 'is' : 'are'} skipped`],
    [incomplete, `${incomplete === 1 ? 'has' : 'have'} no name or no position`],
  ].filter(([n]) => n > 0).map(([n, words]) => `${n} ${words}`);
  const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  if (problem !== undefined) return `The sites marked Research first could not be read: ${problem}. The list read last stands: ${total}${detail}.`;
  return total === 0 ? null : `Marked Research first: ${total}${detail}.`;
}

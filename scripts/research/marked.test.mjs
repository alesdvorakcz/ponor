// The sites the admin marks *Research first* (#148). The database part needs the catalogue tests'
// throwaway Postgres (scripts/catalogue/README.md, *Tests*) and is skipped without it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DB, freshCatalogue, integration } from '../catalogue/testing-db.mjs';
import { databaseEnv, markedEntries, markedNote, readMarks, refreshMarks } from './marked.mjs';
import { SITE_KEY } from './paths.mjs';
import { claimNext, findEntry, pickNext, readQueue, readState, recordFailure } from './state.mjs';

const NOW = new Date('2026-12-23T12:00:00Z');
const later = (hours) => new Date(NOW.getTime() + hours * 3600_000);
const ID = '019ad000-0000-7000-8000-000000000001';
const OTHER = '019ad000-0000-7000-8000-000000000002';
const queued = (n, over = {}) => ({
  key: `osm:node/${n}`, name: `Site ${n}`, lat: 1, lon: 2, kind: 'site', tier: 2, from_dive_links: false, tags: { name: `Site ${n}`, depth: '20' }, ...over,
});
const row = (over = {}) => ({ id: ID, name: 'Blue Hole', lat: 43.5, lon: 16.4, osm_id: null, marked_at: new Date('2026-12-22T08:00:00Z'), loaded_at: null, ...over });
const keys = (list) => list.map((entry) => entry.key);

/** A research repo with this queue, and `marked` as the last list read from the server. */
const withRepo = async (queue, marked, run) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'research-marked-'));
  try {
    writeFileSync(path.join(repo, 'queue.jsonl'), queue.map((entry) => JSON.stringify(entry) + '\n').join(''));
    mkdirSync(path.join(repo, 'work'));
    mkdirSync(path.join(repo, 'sites'));
    if (marked !== null) await refreshMarks({ repo, read: async () => marked });
    return await run(repo);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
};
const finished = (repo, file, researchedAt) =>
  writeFileSync(path.join(repo, 'sites', `${file}.json`), JSON.stringify({ researched_at: researchedAt }));

test('a marked site is keyed by its OSM element, or by our own id when it has none', () => {
  const { entries, incomplete } = markedEntries([
    row(),
    row({ id: OTHER, osm_id: 'way/7', loaded_at: new Date('2026-12-01T00:00:00Z') }),
    row({ id: '019ad000-0000-7000-8000-000000000003', lat: null, lon: null }),
    // `dive_sites.name` may be null, and a pick with no name is none the workflow can use.
    row({ id: '019ad000-0000-7000-8000-000000000004', name: null }),
    row({ id: '019ad000-0000-7000-8000-000000000005', name: ' ' }),
  ]);
  assert.deepEqual(keys(entries), [`site:${ID}`, 'osm:way/7']);
  for (const { key } of entries) assert.match(key, SITE_KEY);
  assert.equal(entries[1].loaded_at, '2026-12-01T00:00:00.000Z');
  assert.equal(incomplete, 3);
  // Only what a researcher needs to find the place leaves the server.
  assert.deepEqual(entries[0], {
    key: `site:${ID}`, name: 'Blue Hole', lat: 43.5, lon: 16.4, kind: 'site', tier: 0, from_dive_links: false, tags: {}, marked_at: '2026-12-22T08:00:00.000Z', loaded_at: null,
  });
});

test('marked sites go before every tier, and one from OpenStreetMap keeps its tags and is not queued twice', () =>
  withRepo([queued(1, { tier: 1 }), queued(2, { from_dive_links: true })], [row({ osm_id: 'node/2', name: 'Renamed here' }), row({ id: OTHER })], (repo) => {
    const queue = readQueue(repo);
    assert.deepEqual(keys(queue), ['osm:node/2', `site:${OTHER}`, 'osm:node/1']);
    // OpenStreetMap's name and tags, as a rerun reads them, at the pin the place has now.
    assert.deepEqual(
      { name: queue[0].name, lat: queue[0].lat, tier: queue[0].tier, tags: queue[0].tags, from_dive_links: queue[0].from_dive_links },
      { name: 'Site 2', lat: 43.5, tier: 0, tags: queued(2).tags, from_dive_links: true },
    );
    assert.equal(findEntry(repo, `site:${OTHER}`).name, 'Blue Hole');
    assert.equal(findEntry(repo, 'osm:node/2').lat, 43.5);
    assert.equal(findEntry(repo, 'osm:node/9'), null);
    assert.deepEqual(pickNext(readState(repo), { count: 1, now: NOW })[0], {
      key: 'osm:node/2', file: 'osm_node_2', stage: 'research', name: 'Site 2', lat: 43.5, lon: 16.4, tier: 0, kind: 'site', from_dive_links: true, tags: queued(2).tags,
    });
  }));

test('a result answers the mark until the import has loaded it; a mark still open after that asks again', async () => {
  const stamp = '2026-12-20T10:00:00.000Z';
  const picks = (loadedAt) =>
    withRepo([queued(1)], [row({ loaded_at: loadedAt })], (repo) => {
      finished(repo, `site_${ID}`, stamp);
      return keys(pickNext(readState(repo), { count: 5, now: NOW }));
    });
  assert.deepEqual(await picks(null), ['osm:node/1'], 'finished, waiting for the import');
  assert.deepEqual(await picks(new Date('2026-12-01T00:00:00Z')), ['osm:node/1'], 'an older pass is what is loaded');
  assert.deepEqual(await picks(new Date(stamp)), [`site:${ID}`, 'osm:node/1'], 'loaded, and marked again');
  // The same moment spelled without its milliseconds.
  await withRepo([queued(1)], [row({ loaded_at: new Date(stamp) })], (repo) => {
    finished(repo, `site_${ID}`, '2026-12-20T10:00:00Z');
    assert.deepEqual(keys(pickNext(readState(repo), { count: 5, now: NOW })), [`site:${ID}`, 'osm:node/1']);
  });
});

test('a mark removed takes the site out of the queue, but not from under the batch that claimed it', () =>
  withRepo([queued(1), queued(2)], [row(), row({ id: OTHER, osm_id: 'node/2' })], async (repo) => {
    const state = readState(repo);
    // Another batch reads the marks between this one's read and its claim.
    await refreshMarks({ repo, read: async () => [] });
    assert.deepEqual(keys(claimNext(repo, state, { count: 2, now: NOW })), [`site:${ID}`, 'osm:node/2']);
    assert.deepEqual(keys(readQueue(repo)), ['osm:node/1', 'osm:node/2']);
    assert.deepEqual(findEntry(repo, `site:${ID}`), {
      key: `site:${ID}`, name: 'Blue Hole', lat: 43.5, lon: 16.4, tier: 0, kind: 'site', from_dive_links: false, tags: {},
    });
    assert.equal(findEntry(repo, 'osm:node/2').lat, 43.5, 'the pin it was handed, not the queue’s');
    const released = run('release.mjs', [`site:${ID}`], repo);
    assert.equal(released.code, 0, released.stderr);
    assert.equal(findEntry(repo, `site:${ID}`), null, 'done with, it is nobody’s');
  }));

test('a folder with no queue in it is refused before anything is written there', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'research-marked-'));
  try {
    await assert.rejects(refreshMarks({ repo, read: async () => [row()] }), /queue\.jsonl is missing/);
    assert.equal(existsSync(path.join(repo, 'work')), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('marks that cannot be read leave the last list standing, and the reason names no secret', () =>
  withRepo([queued(1)], [row()], async (repo) => {
    const refused = Object.assign(new Error('password authentication failed for user "postgres.someref"'), { code: '28P01' });
    const { problem } = await refreshMarks({ repo, read: async () => Promise.reject(refused) });
    assert.match(problem, /28P01/);
    assert.doesNotMatch(problem, /someref|password/);
    // One with no code may name the host or the user as well.
    const unnamed = await refreshMarks({ repo, read: async () => Promise.reject(new Error('timeout reaching db.someref.example')) });
    assert.equal(unnamed.problem, 'the database did not answer');
    assert.deepEqual(keys(readQueue(repo)), [`site:${ID}`, 'osm:node/1']);
    assert.match(markedNote(readState(repo), { problem }), /could not be read.*28P01.*The list read last stands: 1/);
  }));

test('the note says how many are marked, and why one is not researched', () =>
  withRepo([queued(1)], [row(), row({ id: OTHER }), row({ id: '019ad000-0000-7000-8000-000000000003' })], (repo) => {
    finished(repo, `site_${ID}`, '2026-12-20T10:00:00.000Z');
    for (let i = 0; i < 2; i++) recordFailure(repo, `site:${OTHER}`, 'no pages', NOW);
    const note = markedNote(readState(repo), { incomplete: 1 });
    assert.equal(note, 'Marked Research first: 4 (1 waits for the import, 1 failed twice and is skipped, 1 has no name or no position).');
  }));

test('a site that failed twice before it was marked is tried again', () =>
  withRepo([queued(1), queued(2)], [row({ osm_id: 'node/2' })], (repo) => {
    for (const n of [1, 2]) for (const at of [-100, -99]) recordFailure(repo, `osm:node/${n}`, 'no pages', later(at));
    assert.deepEqual(keys(pickNext(readState(repo), { count: 5, now: NOW })), ['osm:node/2']);
  }));

test('nothing marked, nothing to say', () =>
  withRepo([queued(1)], [], (repo) => {
    assert.equal(markedNote(readState(repo), { incomplete: 0 }), null);
  }));

test('the settings come from the environment, else from the import’s env file', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'research-home-'));
  try {
    assert.equal(databaseEnv({ HOME: home }).PONOR_DATABASE_URL, undefined);
    mkdirSync(path.join(home, '.config', 'ponor'), { recursive: true });
    writeFileSync(path.join(home, '.config', 'ponor', 'catalogue.env'), 'PONOR_DATABASE_URL=postgres://a@localhost/file\nPONOR_DATABASE_CA=/ca.crt\n');
    assert.deepEqual(
      [databaseEnv({ HOME: home }).PONOR_DATABASE_URL, databaseEnv({ HOME: home }).PONOR_DATABASE_CA],
      ['postgres://a@localhost/file', '/ca.crt'],
    );
    assert.equal(databaseEnv({ HOME: home, PONOR_DATABASE_URL: 'postgres://a@localhost/env' }).PONOR_DATABASE_URL, 'postgres://a@localhost/env');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// ---- the commands, as the workflow calls them -------------------------------------------------------

/** `HOME` is the repo itself, so no test ever finds the owner's settings and connects with them. */
const run = (script, args, repo, env = {}) => {
  const own = { ...process.env, HOME: repo, PONOR_RESEARCH_DIR: repo };
  delete own.PONOR_DATABASE_URL;
  try {
    const stdout = execFileSync('node', [path.join(import.meta.dirname, script), ...args], {
      env: { ...own, ...env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.status, stdout: error.stdout, stderr: error.stderr };
  }
};

test('next.mjs with no settings still runs a batch, and says the marks were not read', () =>
  withRepo([queued(1)], [row()], (repo) => {
    const { code, stdout, stderr } = run('next.mjs', ['--count', '2'], repo);
    assert.equal(code, 0, stderr);
    const out = JSON.parse(stdout);
    assert.deepEqual(keys(out.sites), [`site:${ID}`, 'osm:node/1']);
    assert.match(out.marked, /PONOR_DATABASE_URL is not set/);
  }));

test('a marked site goes through the check, the finish and the release by its own key', () =>
  withRepo([queued(1)], [row()], (repo) => {
    const key = `site:${ID}`;
    const work = (kind) => path.join(repo, 'work', `site_${ID}.${kind}.json`);
    assert.equal(JSON.parse(run('release.mjs', [key], repo).stdout).key, key);
    writeFileSync(work('draft'), JSON.stringify({
      key, identity_note: 'Two pages describe a cave at this pin.', review_notes: [], effort: { searches: 1, pages_read: 0, pages_unreadable: 0 }, sources: [], facts: [],
    }));
    const checked = JSON.parse(run('check.mjs', [key], repo).stdout);
    assert.equal(checked.verdict, 'unclear', JSON.stringify(checked));
    writeFileSync(work('texts'), JSON.stringify({}));
    const done = JSON.parse(run('finish.mjs', [key], repo).stdout);
    assert.equal(done.verdict, 'unclear', JSON.stringify(done));
    const result = JSON.parse(readFileSync(path.join(repo, 'sites', `site_${ID}.json`), 'utf8'));
    assert.deepEqual(result.osm, { id: null, name: 'Blue Hole', lat: 43.5, lon: 16.4, tags: {} });
    assert.equal(existsSync(work('draft')), false);
  }));

// ---- the server ---------------------------------------------------------------------------------------

test('readMarks: open marks of the admin on sites in review or public, the oldest first', integration, async () => {
  const client = await freshCatalogue();
  try {
    const site = async (n, columns, mark = {}) => {
      const id = `019ad000-0000-7000-8000-0000000000${n}`;
      const all = { id, name: `Site ${n}`, status: 'active', approved_at: '2026-12-01', ...columns };
      const names = Object.keys(all);
      await client.query(
        `insert into public.dive_sites (${names.join(', ')}, location) values (${names.map((_, i) => `$${i + 1}`).join(', ')}, extensions.st_setsrid(extensions.st_makepoint(16.4, 43.5), 4326)::extensions.geography)`,
        Object.values(all),
      );
      const note = { kind: 'research', note: 'Research first', status: 'open', research_version: null, created_at: `2026-12-${n}`, ...mark };
      await client.query(
        'insert into public.dive_site_review_notes (site_id, kind, note, status, research_version, created_at) values ($1, $2, $3, $4, $5, $6)',
        [id, note.kind, note.note, note.status, note.research_version, note.created_at],
      );
      return id;
    };
    const publicOne = await site(20, {});
    const inReview = await site(11, { status: 'pending', approved_at: null });
    // Researched and loaded once already: that provenance is ours, no element of OpenStreetMap's.
    await client.query("insert into public.catalogue_provenance (source, source_id, place_table, place_id) values ('research', $1::text, 'dive_sites', $1::uuid)", [inReview]);
    await site(12, { status: 'private', approved_at: null });
    await site(13, { status: 'hidden' });
    await site(14, { deleted_at: '2026-12-02' });
    await site(15, {}, { status: 'resolved' });
    await site(16, {}, { kind: 'position' });
    await site(17, {}, { research_version: 1 });
    await site(18, { status: 'merged' });
    await client.query("insert into public.catalogue_provenance (source, source_id, place_table, place_id) values ('osm', 'node/5', 'dive_sites', $1), ('research', 'node/5', 'dive_sites', $1)", [publicOne]);
    await client.query("insert into public.dive_site_details (site_id, researched_at) values ($1, '2026-12-05T10:00:00.123Z')", [publicOne]);

    const rows = await readMarks(client);
    assert.deepEqual(
      rows.map((r) => [r.id, r.osm_id, r.loaded_at?.toISOString() ?? null, r.lat, r.lon]),
      [[inReview, null, null, 43.5, 16.4], [publicOne, 'node/5', '2026-12-05T10:00:00.123Z', 43.5, 16.4]],
    );

    await withRepo([queued(5)], null, (repo) => {
      const out = JSON.parse(run('next.mjs', ['--count', '3'], repo, { PONOR_DATABASE_URL: DB }).stdout);
      assert.deepEqual(keys(out.sites), [`site:${inReview}`, 'osm:node/5']);
      assert.equal(out.marked, 'Marked Research first: 2.');
    });
  } finally {
    await client.end();
  }
});

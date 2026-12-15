import { eq, getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import fs from 'node:fs';
import path from 'node:path';

import {
  applyPulledDiveSites,
  createDiveCenter,
  createDiveSite,
  getDiveCenter,
  getDiveSite,
  listDiveCenters,
  listDiveSites,
  pendingDiveSites,
  setPlaceSharing,
  wipeDiveCenters,
  wipeDiveSites,
} from '../db/catalogue';
import {
  createCertification,
  listCertifications,
  softDeleteCertification,
} from '../db/certifications';
import { onLocalWrite, stampLocalWrite, type PushableTable, type PushPage } from '../db/dirty';
import { getDiveSamples, putDiveSamples } from '../db/diveSamples';
import { createDive, getDive, listDives, pendingDives, softDeleteDive, updateDive } from '../db/dives';
import { createGearItem, listGearItems, softDeleteGearItem } from '../db/gearItems';
import { getOwnVersion, saveOwnChanges } from '../db/placeVersions';
import * as localSchema from '../db/schema';
import {
  certifications,
  diveCenters,
  diveSamples,
  diveSites,
  dives,
  gearItems,
  placeVersions,
  type DiveSample,
} from '../db/schema';
import {
  getGuestCataloguePosition,
  getGuestCatalogueWatermark,
  getLastPulledAt,
  getPullPosition,
  recordGuestCataloguePosition,
  recordGuestCataloguePull,
  recordPull,
  recordPullPosition,
} from '../db/syncState';
import { readSuspended, readTrusted, setTrusted, suspendedQuery, trustedQuery } from '../db/settings';
import { queuedReports, queueReport } from '../db/reportQueue';
import { dropQueuedSuggestion, queueSuggestion, queuedSuggestions } from '../db/suggestionQueue';
import { createTestDb, type TestDb } from '../db/testDb';
import { groupDivesByPlace } from '../domain/mapSites';
import type { Dive } from '../domain/types';
import {
  fakeSupabaseClient,
  FakeSyncServer,
  type ProtocolClient,
  SERVER_TABLES,
  wireColumnsOf,
  type ServerTable,
  type WireRow,
} from '../testing/fakeSyncServer';
import { createLocalLogbook } from './localLogbook';
import {
  countUnsyncedRows,
  fetchStanding,
  fromWireRow,
  PULL_CATALOGUE_RPC,
  PULL_PAGE_SIZE,
  PULL_RPC,
  PUSH_PAGE_ROWS,
  PUSH_PART_BYTES,
  PUSH_PART_SITES,
  PUSH_RPC,
  pullCatalogue,
  pullChanges,
  PULLED_ONLY_TABLES,
  pushPendingRows,
  SYNCED_TABLES,
  syncNow,
  toWireRow,
  tombstonePersonalRows,
  wireTableName,
} from './sync';
import { PULL_ONLY_TABLES, readMigrations } from '../testing/migrationSql';

/**
 * **DESIGN.md §7's push/pull loop, on the client — and what has and has not been proved.**
 *
 * **No round trip has ever been performed from this repository.** There are no credentials for
 * the owner's Supabase project here, none were sought, and none may exist in a public repo.
 * Every test below drives `src/testing/fakeSyncServer.ts`, a hand-written model of
 * `supabase/migrations/20260902090300_sync_rpcs.sql`, against a **real** in-memory SQLite
 * database with the real migrations applied. So: the client is executed, the SQL is not, and
 * what this file proves is *the client is right against a server that behaves the way that
 * file says it does*. The first person to sign in is the first to find out whether it does.
 *
 * The fake takes its column lists from the **Postgres migrations**, not from
 * `src/db/schema.ts`. That is deliberate and it is the difference between a check and a mirror:
 * the client's own wire mapping is derived from the Drizzle schema, so a fake reading the same
 * source would agree with it by construction and could never catch the mapping losing a column.
 *
 * ── Every failure aimed at here is silent ─────────────────────────────────────────────────
 *
 * Nothing in this protocol throws when it goes wrong. A flag cleared against the wrong clock is
 * every row re-pushed for ever, or a dive stranded on one phone; a watermark the client
 * invented is a row that is skipped on every future pull, permanently; a pulled row that
 * arrived dirty pushes itself back and never stops; a timestamp respelled decides conflicts by
 * string order between two spellings of one instant. None of them raises, none shows on a
 * screen, and none is visible in a diff — which is why this file exercises rather than reads.
 */

let db: TestDb;
let server: FakeSyncServer;
let client: ProtocolClient;

beforeEach(() => {
  db = createTestDb();
  server = new FakeSyncServer();
  client = fakeSupabaseClient(server) as unknown as ProtocolClient;
});

/** Long enough for `new Date().toISOString()` to move — the repositories' own `tick`. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The first page of a push set, big enough for any test here that reads one directly. */
const FIRST_PAGE: PushPage = { after: null, size: 100 };

/** What a pull asks for before it has a place to go on from (#76). */
const firstPage = (lastPulledAt: string | null) => ({
  last_pulled_at: lastPulledAt,
  page_size: PULL_PAGE_SIZE,
  page_after: null,
});

/** The flag as the column holds it, read past every repository that might mask it. */
async function isDirty(table: PushableTable, id: string): Promise<boolean> {
  const rows = await db.select({ dirty: table.dirty }).from(table).where(eqId(table, id));
  const row = rows.at(0);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row.dirty === true;
}

function eqId(table: PushableTable, id: string) {
  return eq(table.id, id);
}

/** The stored row, whole, past the tombstone filter every read applies. */
async function storedRow(table: PushableTable, id: string): Promise<Record<string, unknown>> {
  const rows = await db.select().from(table).where(eqId(table, id));
  const row = rows.at(0);
  if (row === undefined) throw new Error(`no row ${id}`);
  return row as Record<string, unknown>;
}

/**
 * The columns a real row cannot be null in, with a value each.
 *
 * Spelled out rather than derived from the parsed `not null` flags, and the reason is worth
 * one line: a derived default would have to invent a value per *type*, and inventing
 * `'logged'` for a `dive_status` is exactly the kind of guess that makes a fixture agree with
 * the code by accident. These are the values §6 actually gives those columns.
 */
const NOT_NULL_DEFAULTS: Record<string, WireRow> = {
  dives: { status: 'logged', date: '2026-08-16', tanks: [], gear: [], features: [] },
  certifications: { never_expires: false },
  gear_items: {},
  place_versions: { kind: 'site', fields: {}, waiting: {} },
  profiles: {},
  dive_sites: { status: 'active', entry: [], site_types: [], alt_names: [] },
  dive_centers: { status: 'active', services: [], agencies: [] },
  dive_regions: { countries: [] },
};

/** A whole wire row for a table, every column present, built from the Postgres column list. */
function wireRow(table: string, overrides: WireRow): WireRow {
  const row: WireRow = {};
  const columns = wireColumnsOf(table);
  // Floored: an empty column list would make every fixture `{}` and every assertion on one
  // vacuous — and `fromWireRow` would then be handed nothing to be missing.
  expect(columns.length).toBeGreaterThan(4);
  for (const column of columns) row[column] = null;
  return {
    ...row,
    created_at: '2026-09-02T09:00:00.000Z',
    updated_at: '2026-09-02T09:00:00.000Z',
    ...NOT_NULL_DEFAULTS[table],
    ...overrides,
  };
}

describe('the wire shape, against the server’s own column lists (§6, §7)', () => {
  /**
   * The mapping is derived from the Drizzle schema; this is the other source. If the two ever
   * disagree, a column is being stored on the device and never sent — which fails no gate, no
   * lint and no screen, and which the diver discovers on their second phone.
   */
  it('sends exactly the columns the server has, and no others', async () => {
    const dive = await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    const sent = Object.keys(toWireRow(dives, dive)).sort();

    // `user_id` is the server's and the device has no such column at all (§7.4); `dirty` is the
    // device's and the server has no such column at all. Everything else must match.
    const expected = wireColumnsOf('dives')
      .filter((column) => column !== 'user_id')
      .sort();

    expect(sent.length).toBeGreaterThan(35);
    expect(sent).toEqual(expected);
  });

  it('sends the community tables as the pair, not as a point (§6)', async () => {
    const site = await createDiveSite(db, { name: 'Blue Hole', latitude: 1.5, longitude: 2.5 }, 'pending');
    const sent = Object.keys(toWireRow(diveSites, site));

    expect(sent).toContain('latitude');
    expect(sent).toContain('longitude');
    // `public.sync_site` removes it in both directions; SQLite has no point type to put it in.
    expect(sent).not.toContain('location');
  });

  /**
   * `sync_reject_unknown_keys` refuses a key the table has no column for, and a push call is one
   * transaction — so a `dirty` in the payload is not untidy, it is the diver's entire sync
   * failing on every attempt for as long as the build lasts.
   */
  it('never carries the dirty flag in either direction', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    expect(Object.keys(toWireRow(dives, dive))).not.toContain('dirty');

    const back = fromWireRow(dives, wireRow('dives', { id: 'd1', updated_at: 'x', dirty: true }));
    expect(Object.keys(back)).not.toContain('dirty');
  });

  it('refuses a response row that is missing a column rather than storing a partial one', () => {
    const complete = wireRow('dives', { id: 'd1', date: '2026-08-16' });
    expect(() => fromWireRow(dives, complete)).not.toThrow();

    const { max_depth_m: _dropped, ...missing } = complete;
    expect(() => fromWireRow(dives, missing)).toThrow(/max_depth_m/);
  });

  /** The other direction of the same asymmetry: a field this build cannot store is a feature it
   * does not have, and the server still holds it. Dropping it must not fail the sync. */
  it('drops a key it has no column for rather than failing on a newer server', () => {
    const row = wireRow('dives', { id: 'd1', a_column_from_the_future: 42 });
    expect(() => fromWireRow(dives, row)).not.toThrow();
    expect(Object.keys(fromWireRow(dives, row))).not.toContain('a_column_from_the_future');
  });

  /**
   * §7.2's comparison is a *string* comparison, and `iso_z` exists so both sides spell an
   * instant alike. Anything that parsed and re-rendered a timestamp on the way in would look
   * like a tidy-up and would silently decide conflicts between two spellings.
   */
  it('copies a timestamp through byte for byte, in whatever spelling it arrived in', () => {
    const canonical = '2026-09-02T09:00:00.000Z';
    const postgresStyle = '2026-09-02 09:00:00+00';

    for (const stamp of [canonical, postgresStyle]) {
      const row = fromWireRow(dives, wireRow('dives', { id: 'd1', updated_at: stamp, created_at: stamp }));
      expect(row.updatedAt).toBe(stamp);
      expect(row.createdAt).toBe(stamp);
    }
  });

  it('names each table the way the RPCs do', () => {
    expect([dives, certifications, gearItems, diveSites, diveCenters].map(wireTableName)).toEqual([
      'dives',
      'certifications',
      'gear_items',
      'dive_sites',
      'dive_centers',
    ]);
  });
});

describe('push (§7.1)', () => {
  it('makes no call at all when nothing is dirty', async () => {
    expect(await pushPendingRows(db, client)).toBe(0);
    expect(server.calls).toEqual([]);
  });

  it('sends every dirty row across the tables it carries in one call', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createCertification(db, { agency: 'PADI', course: 'Rescue Diver' });
    await createGearItem(db, { name: 'Apeks MTX', type: 'regulator' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    expect(await pushPendingRows(db, client)).toBe(4);

    const pushes = server.calls.filter((call) => call.rpc === PUSH_RPC);
    expect(pushes.length).toBe(1);
    const changes = pushes[0]?.args.changes as Record<string, unknown[]>;
    expect(Object.keys(changes).sort()).toEqual([
      'certifications',
      'dive_sites',
      'dives',
      'gear_items',
    ]);
    expect(server.rows('dives').length).toBe(1);
    expect(server.rows('certifications').length).toBe(1);
    expect(server.rows('gear_items').length).toBe(1);
    expect(server.rows('dive_sites').length).toBe(1);
  });

  /**
   * **The one that makes the whole loop terminate.** The server restamps `updated_at`, so a
   * client that cleared its flags against the canonical row would match nothing — every row
   * re-pushed on every cycle, for ever, with nothing raised anywhere. The flag comes off
   * against the clock the row was *read* at.
   */
  it('clears the flag of every row the server took', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    const site = await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    await pushPendingRows(db, client);

    expect(await isDirty(dives, dive.id)).toBe(false);
    expect(await isDirty(diveSites, site.id)).toBe(false);
    expect(await pendingDives(db, FIRST_PAGE)).toEqual([]);
  });

  /**
   * The canonical rows a push returns are written back, which converges this device's clock on
   * the server's and leaves the next pull's overlap window nothing to do. Since #54 a row whose
   * flag the push just cleared takes the answer **whatever the clocks say** (`applyPushedRows`):
   * the answer is the server's row after this push. So it holds here, where the fake's clock is
   * behind this machine's and the answer is the older of the two — the case a pull would decline.
   */
  it('takes the server’s stamp for the rows it pushed, so the next pull has nothing to do', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });

    await pushPendingRows(db, client);

    const stored = await storedRow(dives, dive.id);
    expect(stored.updatedAt).toBe(server.row('dives', dive.id)?.updated_at);
    expect(String(stored.updatedAt) < dive.updatedAt).toBe(true);
    expect(await isDirty(dives, dive.id)).toBe(false);
  });

  /**
   * **An edited legacy plan ends as `logged`, on the server and here** (#40, in place of PR #97's
   * "keeps a planned dive planned", whose premise #40 removed). Nothing in this build reads
   * `status` and `updateDive` writes `'logged'`, but an older build on the diver's other phone
   * still reads it. Since #91 the server lays a push over the row it holds, so a push that left
   * the column out would keep `'planned'` there — and hand it back here in the canonical row, over
   * the `'logged'` the edit wrote. So the push carries the stored column (`pendingDives`).
   *
   * The canonical row is applied here whatever the clocks say (as in "takes the server's stamp"
   * above), and a legacy row arrives the way one does: pulled.
   */
  it('ends a legacy plan on the server and on the device when the dive is edited (#40)', async () => {
    server.seed('dives', wireRow('dives', { id: 'legacy', status: 'planned', date: '2026-08-16' }));
    await pullChanges(db, client);
    expect((await storedRow(dives, 'legacy')).status).toBe('planned');

    await updateDive(db, 'legacy', { notes: 'boat at 8' });
    expect(await pushPendingRows(db, client)).toBe(1);

    expect(server.row('dives', 'legacy')?.status).toBe('logged');
    expect((await storedRow(dives, 'legacy')).status).toBe('logged');
    expect((await storedRow(dives, 'legacy')).updatedAt).toBe(server.row('dives', 'legacy')?.updated_at);
  });

  /** The other half: a legacy plan nobody touched is not a pending row, so nothing rewrites it. */
  it('leaves a legacy plan nobody edited as it is stored, on both sides (#40)', async () => {
    server.seed('dives', wireRow('dives', { id: 'legacy', status: 'planned', date: '2026-08-16' }));
    await pullChanges(db, client);

    expect(await pushPendingRows(db, client)).toBe(0);
    expect(server.calls.filter((call) => call.rpc === PUSH_RPC)).toEqual([]);
    expect(server.row('dives', 'legacy')?.status).toBe('planned');
    expect((await storedRow(dives, 'legacy')).status).toBe('planned');
  });

  /**
   * §2.5 orders same-day untimed dives by `created_at`, so a push that let it move would
   * silently reorder a diver's day — on the other device, days later.
   */
  it('never lets created_at move', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });

    await pushPendingRows(db, client);
    await tick();
    await updateDive(db, dive.id, { notes: 'thermocline at 14 m' });
    await pushPendingRows(db, client);

    expect((await storedRow(dives, dive.id)).createdAt).toBe(dive.createdAt);
    expect(server.row('dives', dive.id)?.created_at).toBe(dive.createdAt);
  });

  /**
   * **The edit made while the push was in flight.** `clearDirtyFlags` keeps the flag, and
   * `applyPushedRows` refuses to write the server's echo over it — so the diver keeps both the
   * edit and the thing that will send it. Either half missing loses the edit silently.
   */
  it('keeps the flag and the edit on a row edited mid-push', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });

    // The edit lands between the payload being read and the response being applied, which is
    // what a real second or two of network looks like from the database's side.
    const push = pushPendingRows(db, client);
    await tick();
    await updateDive(db, dive.id, { notes: 'thermocline at 14 m' });
    await push;

    expect(await isDirty(dives, dive.id)).toBe(true);
    expect((await getDive(db, dive.id))?.notes).toBe('thermocline at 14 m');
  });

  /** A row the response does not mention was not stored, whatever else happened. Its flag is
   * the only thing that will ever send it again. */
  it('keeps the flag on a row the response did not acknowledge', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    const forgetful = {
      rpc: async (rpc: string, args: Record<string, unknown>) => {
        const answer = (await server.call(rpc, args)) as { data: Record<string, unknown> };
        return { data: { ...answer.data, changes: { dives: [] } }, error: null };
      },
    } as unknown as ProtocolClient;

    expect(await pushPendingRows(db, forgetful)).toBe(0);
    expect(await isDirty(dives, dive.id)).toBe(true);
  });

  /** §7 propagates a deletion as a row: a tombstone that stayed on the phone is a dive the
   * diver's other device goes on showing them for ever. */
  it('carries a tombstone up like any other row', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await pushPendingRows(db, client);
    await tick();
    await softDeleteDive(db, dive.id);

    await pushPendingRows(db, client);

    expect(server.row('dives', dive.id)?.deleted_at).not.toBeNull();
  });

  it('throws on a refusal and leaves every flag exactly where it was (§1)', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    server.refusal = { message: 'permission denied for table dives', code: '42501' };

    await expect(pushPendingRows(db, client)).rejects.toThrow(/push_changes/);
    expect(await isDirty(dives, dive.id)).toBe(true);
    expect((await getDive(db, dive.id))?.date).toBe('2026-08-16');
  });

  /**
   * `cloud/auth.ts`'s rule, one module over: no message this app throws or renders is built out
   * of what a server wrote. A PostgREST error can echo the row that produced it, and §9's
   * Sentry will one day be turning these into breadcrumbs.
   */
  it('does not put the server’s own text in the error it throws', async () => {
    await createDive(db, { date: '2026-08-16', notes: 'the diver’s private note' });
    server.refusal = { message: 'failing row contains (the diver’s private note)', code: '23514' };

    await expect(pushPendingRows(db, client)).rejects.toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('private note') }) as Error,
    );
  });
});

/**
 * **#114: a push bigger than one call.** Two things stopped it. Clearing the flags of 998 or more
 * rows of one table threw on the phone after the server had stored them, so every sync sent the same
 * rows again and never pulled. And the server's time grows faster than the request: measured on the
 * project, 4.5 MB of dives and profiles took 8.7 s, past the 8 s a signed-in call may take. So a
 * push goes up in parts, each cleared and applied before the next is sent.
 */
describe('a push too big for one call (#114)', () => {
  /** The fake's client, with something to do before its n-th call (1 is the first). */
  function clientWith(before: (n: number) => Promise<void>): ProtocolClient {
    const inner = fakeSupabaseClient(server);
    let n = 0;
    return {
      ...inner,
      rpc: async (name: string, args: Record<string, unknown>) => {
        n += 1;
        await before(n);
        return inner.rpc(name, args);
      },
    } as unknown as ProtocolClient;
  }

  /** Thousands of rows through a real database and the fake take longer than Jest's 5 s. */
  const MANY_ROWS_MS = 60_000;

  const pushes = () => server.calls.filter((call) => call.rpc === PUSH_RPC);
  const changesOf = (args: Record<string, unknown>) => args.changes as Record<string, { id: string }[]>;
  /** Each row a part carries, as `table:id` — a profile has its dive's id. */
  const idsIn = (args: Record<string, unknown>) =>
    Object.entries(changesOf(args)).flatMap(([table, rows]) => rows.map((row) => `${table}:${row.id}`));
  /** What a part carries, counted the way the limit is: each row's own JSON, in bytes as it travels. */
  const bytesIn = (args: Record<string, unknown>) =>
    Object.values(changesOf(args))
      .flat()
      .reduce((sum, row) => sum + Buffer.byteLength(JSON.stringify(row), 'utf8'), 0);

  async function manyDives(count: number): Promise<Dive[]> {
    const made: Dive[] = [];
    for (let n = 0; n < count; n++) made.push(await createDive(db, { date: '2026-08-16' }));
    return made;
  }

  /** A profile of `samples` points, one a second: about 25 characters of JSON each. */
  const profile = (samples: number): DiveSample[] =>
    Array.from({ length: samples }, (_, t): DiveSample => [t, 18.25 + (t % 9) / 10, 23.4, 200 - t / 100]);

  it('clears every flag of 3,000 dives and goes on to the pull', async () => {
    await manyDives(3000);

    const report = await syncNow(db, client);

    expect(report.pushed).toBe(3000);
    expect(await countUnsyncedRows(db)).toBe(0);
    expect(server.rows('dives').length).toBe(3000);
    expect(pushes().length).toBeGreaterThan(1);
    expect(server.calls.at(-1)?.rpc).toBe(PULL_RPC);
  }, MANY_ROWS_MS);

  it('keeps the flag and the edit on a dive edited while its part is in the air', async () => {
    const made = await manyDives(3000);
    const first = made[0];
    const last = made.at(-1);
    if (first === undefined || last === undefined) throw new Error('no dives');

    const pushed = await pushPendingRows(
      db,
      clientWith(async (n) => {
        if (n !== 1) return;
        await tick();
        await updateDive(db, first.id, { notes: 'edited mid-push' });
        await updateDive(db, last.id, { notes: 'edited before it was read' });
      }),
    );

    // The first dive went up in the first part, as it was read before the edit.
    expect(idsIn(pushes()[0]?.args ?? {})).toContain(`dives:${first.id}`);
    // The server took all of them; the edited one keeps its flag all the same.
    expect(pushed).toBe(3000);
    expect(await isDirty(dives, first.id)).toBe(true);
    expect((await getDive(db, first.id))?.notes).toBe('edited mid-push');
    expect(await countUnsyncedRows(db)).toBe(1);
    // The last had not been read yet, so it went up later in the same push, edit and all.
    expect(await isDirty(dives, last.id)).toBe(false);
    expect(server.rows('dives').find((row) => row.id === last.id)?.notes).toBe('edited before it was read');
  }, MANY_ROWS_MS);

  it('sends no part over the limit, and every row exactly once', async () => {
    // Thirty hour-long profiles at one sample a second: about 2.7 MB.
    for (let n = 0; n < 30; n++) {
      const dive = await createDive(db, { date: '2026-08-16' });
      await putDiveSamples(db, dive.id, profile(3600));
    }

    expect(await pushPendingRows(db, client)).toBe(60);

    expect(pushes().length).toBeGreaterThan(2);
    for (const call of pushes()) expect(bytesIn(call.args)).toBeLessThanOrEqual(PUSH_PART_BYTES);
    const sent = pushes().flatMap((call) => idsIn(call.args));
    expect(sent.length).toBe(60);
    expect(new Set(sent).size).toBe(60);
    expect(await countUnsyncedRows(db)).toBe(0);
  }, MANY_ROWS_MS);

  it('sends a row bigger than a part on its own, and goes on after it', async () => {
    const before = await createDive(db, { date: '2026-08-16' });
    const huge = await createDive(db, { date: '2026-08-17' });
    await putDiveSamples(db, huge.id, profile(50_000));
    // Sites go after profiles, so this one comes after the huge row.
    const after = await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    expect(await pushPendingRows(db, client)).toBe(4);

    const parts = pushes().map((call) => idsIn(call.args));
    expect(parts).toEqual([
      [`dives:${before.id}`, `dives:${huge.id}`],
      [`dive_samples:${huge.id}`],
      [`dive_sites:${after.id}`],
    ]);
    expect(changesOf(pushes()[1]?.args ?? {}).dive_samples?.length).toBe(1);
    expect(bytesIn(pushes()[1]?.args ?? {})).toBeGreaterThan(PUSH_PART_BYTES);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('counts a part in bytes, so text in another script does not make it bigger than the limit', async () => {
    // Three hundred dives whose notes are 3,000 characters of a script three bytes a character, and a
    // fish four: under a million characters in all, about 2.7 MB as they travel.
    for (let n = 0; n < 300; n++) {
      await createDive(db, { date: '2026-08-16', notes: `${'水'.repeat(3000)}🐠` });
    }

    expect(await pushPendingRows(db, client)).toBe(300);

    expect(pushes().length).toBeGreaterThan(2);
    for (const call of pushes()) expect(bytesIn(call.args)).toBeLessThanOrEqual(PUSH_PART_BYTES);
    expect(await countUnsyncedRows(db)).toBe(0);
  }, MANY_ROWS_MS);

  it(`sends at most ${PUSH_PART_SITES} sites in one call`, async () => {
    // A site that arrives is checked for duplicates one by one, so sites cost the server by number:
    // 200 new sites took it 10.7 s.
    for (let n = 0; n < 120; n++) await createDiveSite(db, { name: `Site ${n}` }, 'pending');

    expect(await pushPendingRows(db, client)).toBe(120);

    expect(pushes().map((call) => changesOf(call.args).dive_sites?.length)).toEqual([50, 50, 20]);
  });

  it('keeps what earlier parts stored when a later one is refused, and sends only the rest next time', async () => {
    await manyDives(3000);
    const refusing = clientWith(async (n) => {
      if (n === 2) server.refusal = { message: 'canceling statement due to statement timeout', code: '57014' };
    });

    await expect(pushPendingRows(db, refusing)).rejects.toThrow(/push_changes/);

    const first = (changesOf(pushes()[0]?.args ?? {}).dives ?? []).map((row) => row.id);
    expect(first.length).toBeGreaterThan(0);
    for (const id of first.slice(0, 5)) expect(await isDirty(dives, id)).toBe(false);
    expect(await countUnsyncedRows(db)).toBe(3000 - first.length);

    expect(await pushPendingRows(db, client)).toBe(3000 - first.length);
    expect(await countUnsyncedRows(db)).toBe(0);
    expect(server.rows('dives').length).toBe(3000);
  }, MANY_ROWS_MS);

  it('gives way after the part in hand when asked to stop, and leaves the rest flagged', async () => {
    // Sites go up at most 50 a call, so 120 are three parts.
    for (let n = 0; n < 120; n++) await createDiveSite(db, { name: `Site ${n}` }, 'pending');

    expect(await pushPendingRows(db, client, () => true)).toBe(50);

    expect(pushes().length).toBe(1);
    expect(await countUnsyncedRows(db)).toBe(70);
    expect(await pushPendingRows(db, client)).toBe(70);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('does not go on to the pull when the cycle is asked to stop after its push', async () => {
    for (let n = 0; n < 120; n++) await createDiveSite(db, { name: `Site ${n}` }, 'pending');

    const report = await syncNow(db, client, () => true);

    expect(report).toEqual({ pushed: 50, pulled: 0 });
    expect(server.calls.map((call) => call.rpc)).toEqual([PUSH_RPC]);
  });

  describe('read a page at a time', () => {
    afterEach(() => jest.restoreAllMocks());

    it('has read no more than the first part and one page when the first part goes', async () => {
      await manyDives(3000);
      let read = 0;
      for (const synced of SYNCED_TABLES) {
        const pending = synced.pending;
        jest.spyOn(synced, 'pending').mockImplementation(async (database, page) => {
          const rows = await pending(database, page);
          read += rows.length;
          return rows;
        });
      }
      const readBefore: number[] = [];

      const pushed = await pushPendingRows(
        db,
        clientWith(async () => {
          readBefore.push(read);
        }),
      );

      expect(pushed).toBe(3000);
      // Not the whole push set: what the first call carries, and at most a page it had begun on.
      const first = idsIn(pushes()[0]?.args ?? {}).length;
      expect(first).toBeLessThan(3000);
      expect(readBefore[0]).toBeLessThanOrEqual(first + PUSH_PAGE_ROWS);
      // And every row read once.
      expect(read).toBe(3000);
    }, MANY_ROWS_MS);

    it('does not send a row again in the same push when the server leaves it out of its answer', async () => {
      const made = await manyDives(3000);
      const left = made[0];
      if (left === undefined) throw new Error('no dives');
      const leaving = {
        rpc: async (rpc: string, args: Record<string, unknown>) => {
          const answer = (await server.call(rpc, args)) as { data: { changes: Record<string, { id: string }[]> } };
          const changes = answer.data.changes;
          const dives_ = (changes.dives ?? []).filter((row) => row.id !== left.id);
          return { data: { ...answer.data, changes: { ...changes, dives: dives_ } }, error: null };
        },
      } as unknown as ProtocolClient;

      expect(await pushPendingRows(db, leaving)).toBe(2999);

      const sent = pushes().flatMap((call) => idsIn(call.args));
      expect(sent.length).toBe(3000);
      expect(new Set(sent).size).toBe(3000);
      // Unacknowledged, so still owed — the next push's to send.
      expect(await isDirty(dives, left.id)).toBe(true);
      expect(await countUnsyncedRows(db)).toBe(1);
    }, MANY_ROWS_MS);

    it('leaves a row written behind where the push has read flagged for the next push', async () => {
      const early = await createDive(db, { date: '2026-08-15' });
      // Thirty hour-long profiles at a sample a second: several parts of profiles.
      for (let n = 0; n < 30; n++) {
        const dive = await createDive(db, { date: '2026-08-16' });
        await putDiveSamples(db, dive.id, profile(3600));
      }

      // Before the second call the push is reading profiles, past the earliest dive's id.
      const pushed = await pushPendingRows(
        db,
        clientWith(async (n) => {
          if (n === 2) await putDiveSamples(db, early.id, profile(60));
        }),
      );

      expect(pushed).toBe(61);
      expect(pushes().flatMap((call) => idsIn(call.args))).not.toContain(`dive_samples:${early.id}`);
      expect(await isDirty(diveSamples, early.id)).toBe(true);

      await pushPendingRows(db, client);
      expect(idsIn(pushes().at(-1)?.args ?? {})).toContain(`dive_samples:${early.id}`);
      expect(await countUnsyncedRows(db)).toBe(0);
    }, MANY_ROWS_MS);

    /** What a row of the table needs beyond `wireRow`'s defaults to be stored at all. */
    const STORABLE: Record<string, WireRow> = { dive_samples: { series: [] }, place_versions: { kind: 'site', fields: {} } };

    it.each(SYNCED_TABLES.map((synced) => [wireTableName(synced.table), synced] as const))(
      '%s reads its rows still owed a page at a time, in id order, from past where the last page ended',
      async (name, synced) => {
        // Stored out of their id order, as rows pulled from another device are, so the table's own
        // order is no guide: a reader that left the order out would start its first page at p-c.
        const stored = ['p-c', 'p-a', 'p-b'];
        await synced.apply(
          db,
          stored.map((id) => fromWireRow(synced.table, wireRow(name, { ...STORABLE[name], id }))),
        );
        await db.update(synced.table).set({ dirty: true } as Record<string, unknown>);
        const idOf = (row: object) => (row as { id: string }).id;

        const first = (await synced.pending(db, { after: null, size: 2 })).map(idOf);
        const rest = (await synced.pending(db, { after: first.at(-1) ?? null, size: 2 })).map(idOf);

        expect(first).toEqual(['p-a', 'p-b']);
        expect(rest).toEqual(['p-c']);
      },
    );
  });
});

describe('pull (§7.2, §7.3)', () => {
  it('asks for everything the first time, and from the stored watermark after that', async () => {
    await pullChanges(db, client);
    expect(server.calls.at(-1)?.args).toEqual(firstPage(null));

    const stored = await getLastPulledAt(db);
    await pullChanges(db, client);
    expect(server.calls.at(-1)?.args).toEqual(firstPage(stored));
  });

  /**
   * **§7.3, and the one failure in this protocol with no repair.** The watermark is whatever
   * the response said — never the phone's clock, never a rounded copy, and never "corrected"
   * for the minute the server deliberately holds it behind itself (M2b). A watermark ahead of
   * what was delivered skips those rows on every future pull, on that device, for ever.
   */
  it('stores the watermark the server sent, byte for byte, and not a clock of its own', async () => {
    const before = Date.now();
    await pullChanges(db, client);
    const after = Date.now();

    const pull = server.calls.at(-1);
    expect(pull?.rpc).toBe(PULL_RPC);
    const stored = await getLastPulledAt(db);

    // The fake's clock is 2026, this machine's is not — so a watermark taken from `Date.now()`
    // cannot pass here by coincidence.
    expect(stored).toBe(server.rows('dives').length >= 0 ? stored : null);
    expect(stored).toMatch(/^2026-09-02T/);
    expect(Date.parse(stored ?? '')).toBeLessThan(before);
    expect(Date.parse(stored ?? '')).toBeLessThan(after);

    // And it is the early one, a minute behind the server's own clock, rather than `server_time`.
    expect(Date.parse(stored ?? '')).toBe(Date.parse(server.now()) - 60_000);
  });

  it('refuses a response with no watermark and leaves the last good one in place', async () => {
    await recordPull(db, '2026-09-01T00:00:00.000Z');
    const mute = {
      rpc: async (rpc: string, args: Record<string, unknown>) => {
        const answer = (await server.call(rpc, args)) as { data: Record<string, unknown> };
        const { last_pulled_at: _gone, ...rest } = answer.data;
        return { data: rest, error: null };
      },
    } as unknown as ProtocolClient;

    await expect(pullChanges(db, mute)).rejects.toThrow(/watermark/);
    expect(await getLastPulledAt(db)).toBe('2026-09-01T00:00:00.000Z');
  });

  /** The watermark moves only after the rows are down. The other order trades a free
   * repetition — §7 makes the upsert idempotent — for a permanent hole. */
  it('writes the rows before it advances the watermark', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1', date: '2026-08-16' }));
    const broken = {
      rpc: async (rpc: string, args: Record<string, unknown>) => {
        const answer = (await server.call(rpc, args)) as { data: Record<string, unknown> };
        const changes = answer.data.changes as Record<string, WireRow[]>;
        // A row with no id: refused by the client, after the envelope and before the watermark.
        return { data: { ...answer.data, changes: { ...changes, dives: [{ ...changes.dives?.[0], id: null }] } }, error: null };
      },
    } as unknown as ProtocolClient;

    await expect(pullChanges(db, broken)).rejects.toThrow();
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('writes what came down, clean, so it is not pushed straight back', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1', date: '2026-08-16', max_depth_m: 18 }));

    expect(await pullChanges(db, client)).toBe(1);

    expect(await isDirty(dives, 'd1')).toBe(false);
    expect(await pendingDives(db, FIRST_PAGE)).toEqual([]);
    expect((await listDives(db)).map((dive) => dive.id)).toEqual(['d1']);
  });

  /** §6 hard-deletes nothing: the tombstone lands in the column and `liveRows` is what removes
   * the row from the logbook. Deleting it outright would throw away the fact of the deletion. */
  it('removes a tombstoned row from the logbook while keeping the tombstone', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1', date: '2026-08-16' }));
    await pullChanges(db, client);
    server.tick();
    server.seed('dives', wireRow('dives', { id: 'd1', date: '2026-08-16', updated_at: server.now(), deleted_at: server.now() }));

    await pullChanges(db, client);

    expect(await listDives(db)).toEqual([]);
    expect((await storedRow(dives, 'd1')).deletedAt).not.toBeNull();
  });

  /**
   * `pull_changes` returns six tables and this device has five. A server that grows a table
   * must not break a device that has not grown it.
   *
   * **`certifications` was on this list until M3b and has left it**, which is the whole of that
   * task: the row below used to be *ignored* and is now stored, so this case is `profiles`
   * alone. `dives_before` is the only field of one a device reads and §6 keeps it in the local
   * `settings` table, so there is nothing here for a profile row to land in.
   */
  it('ignores the one table this device still has no room for', async () => {
    server.seed('profiles', wireRow('profiles', { id: 'p1', dives_before: 247 }));

    await expect(pullChanges(db, client)).resolves.toBe(0);
    // And the ignoring is specific rather than general: a certifications row in the SAME
    // response is taken, so this case cannot pass because the pull did nothing at all.
    server.seed('certifications', wireRow('certifications', { id: 'c1', agency: 'SSI' }));
    await recordPull(db, '2020-01-01T00:00:00.000Z');
    await expect(pullChanges(db, client)).resolves.toBe(1);
  });

  it('takes the whole catalogue and the wallet, not only the dives', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1', date: '2026-08-16' }));
    server.seed('certifications', wireRow('certifications', { id: 'k1', course: 'Rescue Diver' }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 's1', name: 'Blue Hole', status: 'active' }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'c1', name: 'Emperor', status: 'active' }));

    expect(await pullChanges(db, client)).toBe(4);
    expect((await listCertifications(db)).map((card) => card.course)).toEqual(['Rescue Diver']);
    expect((await listDiveSites(db)).map((site) => site.name)).toEqual(['Blue Hole']);
  });

  it('stores the regions a pull delivers, and never pushes one (#91)', async () => {
    server.seed('dive_regions', wireRow('dive_regions', { id: 'r1', name: 'Red Sea', countries: ['EG'] }));
    expect(await pullChanges(db, client)).toBe(1);
    expect((await db.select().from(localSchema.diveRegions)).map((row) => [row.name, row.countries])).toEqual([
      ['Red Sea', ['EG']],
    ]);

    // A site created here goes up; the region list, which no phone writes, never does.
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    expect(await pushPendingRows(db, client)).toBe(1);
    const sent = server.calls.filter((call) => call.rpc === PUSH_RPC).flatMap((call) => Object.keys(call.args.changes as object));
    expect(sent).toContain('dive_sites');
    expect(sent).not.toContain('dive_regions');
  });

  it('preserves created_at as the server sent it (§2.5)', async () => {
    server.seed(
      'dives',
      wireRow('dives', { id: 'd1', date: '2026-08-16', created_at: '2020-01-01T00:00:00.000Z' }),
    );

    await pullChanges(db, client);

    expect((await storedRow(dives, 'd1')).createdAt).toBe('2020-01-01T00:00:00.000Z');
  });
});

describe('a row this device still owes the server (§7.2, M2g)', () => {
  /**
   * **The rule.** `push_changes` restamps `updated_at` with the *server's* clock, so the
   * server's echo of a row can carry a later timestamp than an edit made on this phone after
   * the push went out — purely because phones run behind. A pure timestamp comparison then
   * hands the echo the win, and the diver's unsent edit is gone along with the flag that would
   * have sent it. There is no second author in that story; it is one device losing to itself.
   */
  it('is never overwritten by the server, however new the server’s copy looks', async () => {
    const dive = await createDive(db, { date: '2026-08-16', notes: 'as pushed' });
    await pushPendingRows(db, client);
    await tick();
    await updateDive(db, dive.id, { notes: 'edited offline, not yet sent' });

    // The server's copy, stamped a century ahead — the extreme form of a phone running behind.
    server.seed('dives', { ...(server.row('dives', dive.id) ?? {}), notes: 'as pushed', updated_at: '2099-01-01T00:00:00.000Z' });
    server.refusal = { message: 'no network', code: '08006' };
    await expect(pushPendingRows(db, client)).rejects.toThrow();
    await pullChanges(db, client);

    expect((await getDive(db, dive.id))?.notes).toBe('edited offline, not yet sent');
    expect(await isDirty(dives, dive.id)).toBe(true);
  });

  /**
   * **The consequence, written down rather than left emergent.** A row that stays dirty stops
   * receiving server updates entirely, and stays that way for as long as the push keeps
   * failing. That is the same state as being offline, and it is the right trade — the
   * alternative loses an edit that exists nowhere else — but it is a real divergence and it
   * should cost a deliberate edit to give up. If you are here because you want to relax the
   * clean check, this is what you are giving up: an edit made on the boat, silently replaced by
   * an older copy of itself.
   */
  it('stays diverged for as long as it cannot be pushed, and converges the moment it can', async () => {
    const dive = await createDive(db, { date: '2026-08-16', notes: 'mine' });
    await pushPendingRows(db, client);
    await tick();
    await updateDive(db, dive.id, { notes: 'edited offline' });

    // Three pulls with the server holding something else, while the push is impossible.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      server.tick();
      server.seed('dives', { ...(server.row('dives', dive.id) ?? {}), notes: 'the other phone', updated_at: server.now() });
      await pullChanges(db, client);
      expect((await getDive(db, dive.id))?.notes).toBe('edited offline');
      expect(await isDirty(dives, dive.id)).toBe(true);
    }

    // And the moment it can go up, the divergence ends — this device's edit wins at the server,
    // which is where §7 puts that decision.
    await pushPendingRows(db, client);
    expect(await isDirty(dives, dive.id)).toBe(false);
    expect(server.row('dives', dive.id)?.notes).toBe('edited offline');
  });

  /**
   * The other half, and it is a separate guard rather than a corollary: on a **clean** row §7's
   * plain whole-row last-write-wins is untouched. Dropping the clean check and dropping the
   * timestamp check must each fail something, or one of the two is decoration.
   */
  it('leaves plain last-write-wins alone on a row that owes nothing', async () => {
    // The watermark is wound back before each pull so that every seeded row is delivered —
    // otherwise the row stamped in the past would simply not be sent, and this would be a test
    // of the fake's `where` clause rather than of the client's comparison.
    const pullEverything = async () => {
      await recordPull(db, '2020-01-01T00:00:00.000Z');
      await pullChanges(db, client);
    };

    server.seed('dives', wireRow('dives', { id: 'd1', notes: 'older', updated_at: '2026-01-01T00:00:00.000Z' }));
    await pullEverything();
    expect((await getDive(db, 'd1'))?.notes).toBe('older');
    expect(await isDirty(dives, 'd1')).toBe(false);

    // Newer wins, on a row that owes nothing — §7's whole-row last-write-wins, untouched.
    server.seed('dives', wireRow('dives', { id: 'd1', notes: 'newer', updated_at: '2026-06-01T00:00:00.000Z' }));
    await pullEverything();
    expect((await getDive(db, 'd1'))?.notes).toBe('newer');

    // And older still loses, although the row is clean and the clean check would not stop it.
    server.seed('dives', wireRow('dives', { id: 'd1', notes: 'stale echo', updated_at: '2026-03-01T00:00:00.000Z' }));
    await pullEverything();
    expect((await getDive(db, 'd1'))?.notes).toBe('newer');
  });
});

describe('a whole cycle (§4.1, §7)', () => {
  it('pushes before it pulls', async () => {
    await createDive(db, { date: '2026-08-16' });

    await syncNow(db, client);

    expect(server.calls.map((call) => call.rpc)).toEqual([PUSH_RPC, 'my_standing', PULL_RPC]);
  });

  /** #54: the queue goes after the push (a place the push just made public can take it) and before the
   * standing and the pull. */
  it('a queued suggestion goes with the next sync and leaves the queue', async () => {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await createDive(db, { date: '2026-08-16' });
    const id = await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: { name: 'Kotelna 2' }, note: null });

    await syncNow(db, client);

    expect(server.calls.map((call) => call.rpc)).toEqual([PUSH_RPC, 'suggest_site_edit', 'my_standing', PULL_RPC]);
    expect(server.edits('site').map((edit) => edit.id)).toEqual([id]);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  it('a retryable failure of the queue keeps it, fails the cycle and never reaches the pull', async () => {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: { name: 'Kotelna 2' }, note: null });
    // Nothing is waiting to go up, so the one refused call is the suggestion's.
    server.refusal = { message: 'fetch failed' };

    await expect(syncNow(db, client)).rejects.toThrow();

    expect(server.calls.map((call) => call.rpc)).toEqual(['suggest_site_edit']);
    expect(await queuedSuggestions(db)).toHaveLength(1);
  });

  /** Review Focus 5, through the cycle. */
  it('a suggestion on a since-hidden place is dropped, the next is filed and the cycle succeeds', async () => {
    server.seed('dive_sites', { id: 'gone', name: 'Lom', status: 'hidden', created_by: 'someone-else', approved_at: '2026-09-01T00:00:00.000Z' });
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await queueSuggestion(db, { kind: 'site', placeId: 'gone', fields: { name: 'x' }, note: null });
    await tick();
    const good = await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: { name: 'y' }, note: null });

    await expect(syncNow(db, client)).resolves.toMatchObject({ pushed: 0 });

    expect(server.edits('site').map((edit) => edit.id)).toEqual([good]);
    expect(await queuedSuggestions(db)).toEqual([]);
  });

  /** #54: the New place form and the share sheet say whether a place goes public on sync or is
   * checked first, so the phone keeps the server's answer. */
  it('syncNow stores the standing', async () => {
    await syncNow(db, client);
    expect(readTrusted(await trustedQuery(db))).toBe(false);

    server.trusted.add(server.uid);
    await syncNow(db, client);
    expect(readTrusted(await trustedQuery(db))).toBe(true);

    server.trusted.delete(server.uid);
    await syncNow(db, client);
    expect(readTrusted(await trustedQuery(db))).toBe(false);
  });

  /** #57: the standing says whether the diver is suspended too; an old server says only `trusted`. */
  it('fetchStanding reads suspended; absent or not a boolean is false', async () => {
    const answering = (data: unknown) => ({ rpc: async () => ({ data, error: null }) }) as unknown as ProtocolClient;
    await expect(fetchStanding(answering({ trusted: true, suspended: true }))).resolves.toEqual({ trusted: true, suspended: true });
    await expect(fetchStanding(answering({ trusted: false }))).resolves.toEqual({ trusted: false, suspended: false });
    await expect(fetchStanding(answering({ trusted: true, suspended: 'yes' }))).resolves.toEqual({ trusted: true, suspended: false });
    await expect(fetchStanding(answering({ suspended: true }))).resolves.toBeNull();
    await expect(fetchStanding(answering({ trusted: 1 }))).resolves.toBeNull();
  });

  it('syncNow stores a suspension, and clears it', async () => {
    const suspending = { rpc: async (rpc: string, args: Record<string, unknown>) =>
      rpc === 'my_standing' ? { data: { trusted: true, suspended: true }, error: null } : client.rpc(rpc, args) } as unknown as ProtocolClient;
    await syncNow(db, suspending);
    expect(readSuspended(await suspendedQuery(db))).toBe(true);
    expect(readTrusted(await trustedQuery(db))).toBe(true);

    await syncNow(db, client);
    expect(readSuspended(await suspendedQuery(db))).toBe(false);
  });

  it('syncNow succeeds when report_place is missing, and keeps the report', async () => {
    await queueReport(db, { kind: 'site', placeId: 'a-public-site', reason: 'spam', note: null });
    const unpasted = { rpc: async (rpc: string, args: Record<string, unknown>) =>
      rpc === 'report_place'
        ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
        : client.rpc(rpc, args) } as unknown as ProtocolClient;

    await expect(syncNow(db, unpasted)).resolves.toEqual({ pushed: 0, pulled: 0 });

    expect(await queuedReports(db)).toHaveLength(1);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('a failed standing call keeps the last answer and does not fail the cycle', async () => {
    await setTrusted(db, true);
    server.seed('dives', wireRow('dives', { id: 'from-the-tablet', date: '2026-08-15' }));
    // Nothing is waiting to go up, so the one refused call is the standing's.
    server.refusal = { message: 'fetch failed' };

    await expect(syncNow(db, client)).resolves.toEqual({ pushed: 0, pulled: 1 });

    expect(server.calls.map((call) => call.rpc)).toEqual(['my_standing', PULL_RPC]);
    expect(readTrusted(await trustedQuery(db))).toBe(true);
  });

  /**
   * **The loop that would never stop.** A row that came down and was written dirty would go up
   * on the next cycle, be restamped, come down again, and repeat — for ever, on a diver's data
   * allowance, resolving conflicts by whichever device echoed last. A second cycle that pushes
   * nothing is the whole of what "the loop terminates" means.
   */
  it('settles: a second cycle with nothing new pushes and writes nothing', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    server.seed('dives', wireRow('dives', { id: 'from-the-tablet', date: '2026-08-15' }));

    const first = await syncNow(db, client);
    expect(first.pushed).toBe(2);

    const second = await syncNow(db, client);
    expect(second).toEqual({ pushed: 0, pulled: 0 });
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('leaves the logbook usable and the flags intact when the server is unreachable (§1)', async () => {
    const dive = await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    server.refusal = { message: 'fetch failed' };

    await expect(syncNow(db, client)).rejects.toThrow();

    expect((await listDives(db)).map((row) => row.id)).toEqual([dive.id]);
    expect(await isDirty(dives, dive.id)).toBe(true);
    expect(await getLastPulledAt(db)).toBeNull();
    // And a later cycle picks it up where it was, rather than needing a repair.
    // `pulled: 0` is the settled answer, not a miss: the push already wrote the server's
    // canonical row locally, so the overlap window's re-read of it is a no-op.
    await expect(syncNow(db, client)).resolves.toEqual({ pushed: 1, pulled: 0 });
  });

  it('carries a site created on the boat up, and the catalogue down, in one cycle', async () => {
    await createDiveSite(db, { name: 'Shark Point', latitude: 27.85, longitude: 34.31 }, 'pending');
    server.seed('dive_sites', wireRow('dive_sites', { id: 's-community', name: 'Blue Hole', status: 'active' }));

    await syncNow(db, client);

    expect((await listDiveSites(db)).map((site) => site.name).sort()).toEqual(['Blue Hole', 'Shark Point']);
    expect(await pendingDiveSites(db, FIRST_PAGE)).toEqual([]);
    // The pair travelled and came back as the pair (§6), not as a point and not swapped.
    expect(server.rows('dive_sites').find((row) => row.name === 'Shark Point')).toMatchObject({
      latitude: 27.85,
      longitude: 34.31,
    });
  });
});

describe('what this device still owes (§7.4’s gate)', () => {
  it('counts every table, so one owing table is not hidden by the empty ones', async () => {
    expect(await countUnsyncedRows(db)).toBe(0);

    await createCertification(db, { agency: 'PADI' });
    expect(await countUnsyncedRows(db)).toBe(1);

    await createGearItem(db, { name: 'Apeks MTX' });
    expect(await countUnsyncedRows(db)).toBe(2);

    await createDive(db, { date: '2026-08-16' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    expect(await countUnsyncedRows(db)).toBe(4);

    await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: {}, note: 'Closed' });
    expect(await countUnsyncedRows(db)).toBe(5);
    await dropQueuedSuggestion(db, (await queuedSuggestions(db))[0]?.id ?? '');

    await pushPendingRows(db, client);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('counts a tombstone, because a deletion has to reach the server too', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await pushPendingRows(db, client);
    await tick();
    await softDeleteDive(db, dive.id);

    expect(await countUnsyncedRows(db)).toBe(1);
  });
});

describe('§7.4’s start over: which rows are the diver’s (M3j)', () => {
  /**
   * **The exclusion, read off the protocol's own list rather than off a list here.**
   *
   * §7.4: "Community rows are not included in either start-over or deletion: a site or centre
   * the diver contributed belongs to everyone who has dived it." That is a fact about *which
   * tables*, and the way to get it wrong quietly is to keep it somewhere other than where the
   * tables are named — a further synced table would then simply not appear in either list and
   * every count would agree with itself.
   *
   * `tombstoneAll` is a **required** field on each entry, so a table joining the protocol has
   * to say which kind it is before it compiles; this is the other half, asserting that the two
   * community tables are the only ones excused and that the list is not empty.
   */
  it('excuses the two community tables and no others', () => {
    const excused = SYNCED_TABLES.filter((synced) => synced.tombstoneAll === null).map((synced) =>
      wireTableName(synced.table),
    );
    const swept = SYNCED_TABLES.filter((synced) => synced.tombstoneAll !== null).map((synced) =>
      wireTableName(synced.table),
    );

    expect(excused.sort()).toEqual(['dive_centers', 'dive_sites']);
    expect(swept.sort()).toEqual(['certifications', 'dive_samples', 'dives', 'gear_items', 'place_versions']);
    // Floored, because two empty lists are equal — the failure this file already records once.
    expect(SYNCED_TABLES.length).toBe(7);
  });

  it('tombstones every personal row and no community one', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await createCertification(db, { agency: 'PADI' });
    const kit = await createGearItem(db, { name: 'Apeks MTX', type: 'regulator' });
    // A profile is one dive's (§6), so it is swept exactly as the dive it belongs to is.
    await putDiveSamples(db, dive.id, [[0, 1.27, 27.7, 188.9]]);
    const site = await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    const centre = await createDiveCenter(db, { name: 'Emperor' }, 'pending');
    await saveOwnChanges(db, 'site', site.id, { name: 'Blue Hole 2' }, site);

    expect(await tombstonePersonalRows(db)).toBe(5);

    expect(await listDives(db)).toEqual([]);
    expect(await listCertifications(db)).toEqual([]);
    expect(await listGearItems(db)).toEqual([]);
    expect((await db.select().from(gearItems)).find((row) => row.id === kit.id)?.deletedAt).not.toBeNull();
    expect(await getDiveSamples(db, dive.id)).toBeNull();
    // Start over takes the diver's own versions of places too (#55): the row stays, as a tombstone.
    expect(await getOwnVersion(db, site.id)).toBeNull();
    expect((await db.select().from(placeVersions))[0]?.deletedAt).not.toBeNull();
    // The row is still there, carrying the deletion — this is a tombstone, not a delete, and
    // the row IS the deletion (§7.2). Read past the repository, which hides it.
    expect(await getDive(db, dive.id)).toBeNull();
    expect((await db.select().from(dives)).length).toBe(1);
    expect((await db.select().from(dives))[0]?.deletedAt).not.toBeNull();
    expect((await db.select().from(diveSamples))[0]?.deletedAt).not.toBeNull();
    // And the two the community owns are untouched, live and unstamped.
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual([site.id]);
    expect((await listDiveCenters(db)).map((row) => row.id)).toEqual([centre.id]);
    expect((await db.select().from(diveSites))[0]?.deletedAt).toBeNull();
    expect((await db.select().from(diveCenters))[0]?.deletedAt).toBeNull();
  });

  /**
   * **The tombstones are dirty, or the deletion never leaves the phone** — which would make
   * start over a local hide that the next pull silently undoes, on every device including this
   * one.
   */
  it('leaves every tombstone it writes owed to the server', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    await createCertification(db, { agency: 'PADI' });
    await createGearItem(db, { name: 'Apeks MTX' });
    await putDiveSamples(db, dive.id, [[0, 1.27, 27.7, 188.9]]);
    await pushPendingRows(db, client);
    expect(await countUnsyncedRows(db)).toBe(0);

    await tombstonePersonalRows(db);

    expect(await countUnsyncedRows(db)).toBe(4);
  });

  /**
   * **A row that is already tombstoned is left exactly as it was.** Re-stamping it would advance
   * `updated_at` on a row nothing changed — which §6 forbids and §7's last-write-wins punishes:
   * this device would then win the conflict against a genuine edit made on the diver's other
   * phone, purely by having started over.
   *
   * The `liveRows` filter is the whole of that, and this is the case that fails without it.
   */
  it('does not re-stamp a dive the diver had already deleted', async () => {
    const kept = await createDive(db, { date: '2026-08-16' });
    const already = await createDive(db, { date: '2026-08-17' });
    await softDeleteDive(db, already.id);
    const before = (await db.select().from(dives).where(eqId(dives, already.id)))[0];

    expect(await tombstonePersonalRows(db)).toBe(1);

    const after = (await db.select().from(dives).where(eqId(dives, already.id)))[0];
    expect(after?.updatedAt).toBe(before?.updatedAt);
    expect(after?.deletedAt).toBe(before?.deletedAt);
    // …and the live one really was taken, so the count above is not passing by doing nothing.
    expect((await db.select().from(dives).where(eqId(dives, kept.id)))[0]?.deletedAt).not.toBeNull();
  });

  /**
   * **One act, one instant: every row a start over tombstones carries the same stamp, because
   * that is what it is** — and the version of this case that shipped with M3j could not tell.
   *
   * It asserted exactly this and passed against code that read the clock **once per table**,
   * because three reads a few microseconds apart nearly always land in the same millisecond.
   * It failed once, under full-suite load, and looked like flakiness. It was not: a start over
   * really could write the dive and certification tombstones of one tap at two
   * different instants.
   *
   * **So the clock is replaced by one that never repeats itself**, and under it "all equal" is
   * only reachable by reading it once. Not `jest.useFakeTimers`, for two separate reasons: a
   * frozen clock makes the *broken* code pass too, which is the failure being fixed rather than
   * a test of it; and §10 records a fake-timer test in this repo that **hung** rather than
   * failed when mutated, because the fake clock also faked the runner's own timeout. This
   * double touches `new Date()` and nothing else — no timers, so nothing to hang on.
   *
   * **Two positive controls, and the first of them is the one that matters.** A harness that
   * silently failed to install would hand this case the real clock back and it would pass by
   * luck again, exactly as its predecessor did — so every stamp is checked to *begin with the
   * double's own fixed second*, which no real clock can produce and no lucky run can fake.
   * (Mutation-checked: deleting the install line leaves the "one moment" assertion green and is
   * caught by this one alone.) The second control is that the three rows created inside the same
   * window carry three *different* `created_at` values, which is what proves the double moves
   * rather than freezing — the failure mode `jest.setSystemTime` would have had.
   *
   * Which tables a start over sweeps is the sibling case's question, not this one's; this one
   * needs the personal tables present so that a wrapper stamping itself instead of using
   * the act's stamp shows up as a second instant.
   */
  it('stamps every row it takes with the one moment, on a clock that never repeats', async () => {
    const clock = neverRepeatingClock();
    try {
      await createDive(db, { date: '2026-08-16' });
      await createDive(db, { date: '2026-08-17' });
      await createCertification(db, { agency: 'PADI' });

      await tombstonePersonalRows(db);
    } finally {
      clock.restore();
    }

    // Read past every repository: `listDives` and its siblings hide a tombstoned row, and the
    // row IS the deletion here.
    const clockColumns = (table: typeof dives | typeof certifications) =>
      db.select({ born: table.createdAt, at: table.updatedAt, gone: table.deletedAt }).from(table);
    const rows = [
      ...(await clockColumns(dives)),
      ...(await clockColumns(certifications)),
    ];

    // Floored: three rows across the personal tables, or the sets below are sets of
    // nothing and agree with anything.
    expect(rows.length).toBe(3);
    // Control 1 — every stamp came from the double. The real clock cannot produce this second,
    // so a harness that failed to install fails here rather than passing the case below.
    for (const row of rows) {
      for (const stamp of [row.born, row.at, row.gone]) {
        expect(stamp).toEqual(expect.stringContaining(clock.second));
      }
    }
    // Control 2 — and the double moves. Three separate writes, three separate instants; a frozen
    // clock would make the assertion below true for the wrong reason.
    expect(new Set(rows.map((row) => row.born)).size).toBe(3);
    // The property. Both columns the tombstone stamps, across both tables: one instant.
    expect(new Set(rows.flatMap((row) => [row.at, row.gone])).size).toBe(1);
  });
});

/**
 * A clock whose every reading is later than the last, installed over `new Date()`.
 *
 * The one thing a test of "these writes are one act" needs and cannot get from the real clock:
 * two reads of that one usually agree, so a test built on it passes whether the code reads it
 * once or five times. Here they never agree, so equal stamps mean one read and nothing else.
 *
 * Deliberately narrow. It subclasses the real `Date`, so every other use of it — a date parsed
 * from a string, `Date.now`, anything better-sqlite3 or Drizzle does — behaves exactly as
 * before; only the no-argument constructor, which is the app's single way of asking what time
 * it is (`stampLocalWrite`, db/dirty.ts), is answered from the counter. Nothing else is faked,
 * and no timer is touched.
 *
 * `second` is the caller's proof that the double is the thing that answered: every reading
 * falls inside one fixed second, and it is a second **long past** rather than a plausible one
 * so that no real clock can ever spell it. A test that only checked "the stamps agree with
 * each other" would go green again the day this helper stopped being installed, which is the
 * exact failure the case above exists because of.
 */
function neverRepeatingClock(): { readonly restore: () => void; readonly second: string } {
  const RealDate = global.Date;
  const start = RealDate.UTC(1994, 6, 3, 9, 0, 0);
  let reading = 0;

  class NeverRepeatingDate extends RealDate {
    constructor(...args: readonly unknown[]) {
      if (args.length === 0) {
        super(start + reading);
        reading += 1;
      } else {
        super(...(args as ConstructorParameters<typeof RealDate>));
      }
    }
  }

  global.Date = NeverRepeatingDate as unknown as DateConstructor;
  return {
    restore: () => {
      global.Date = RealDate;
    },
    // Every reading is `start` plus a few milliseconds, so they share this prefix — and the
    // readings would have to number a thousand before that stopped being true.
    second: new RealDate(start).toISOString().slice(0, 'YYYY-MM-DDTHH:MM:SS.'.length - 1),
  };
}

describe('the module has no clock of its own', () => {
  /**
   * A property of the text, not of any one call, and that is why it is asserted against the
   * source. Both timestamps in this protocol are the **server's** — `updated_at` (§7.1, the
   * server stamps it) and `last_pulled_at` (§7.3, "never the phone's clock — divers change
   * time zones constantly") — so a `new Date()` in this file is either a watermark the client
   * invented or a timestamp it respelled, and both are silent.
   *
   * **`tombstonePersonalRows`' `stampLocalWrite()` is not an exception to that and the
   * distinction is the whole rule.** It is not a protocol timestamp at all — it is a *local
   * write's* stamp, of the kind every save in the app takes, and it comes from `db/dirty.ts`,
   * which owns reading a clock for a row and is the only thing in the app that does. What this
   * file must never do is invent or respell one of the two timestamps above, and calling the
   * single owner is the opposite of both.
   */
  it('contains no Date, no now(), and no toISOString anywhere in it', () => {
    const source = fs.readFileSync(path.join(__dirname, 'sync.ts'), 'utf8');

    // Floored and positively controlled: a sweep over a file that failed to load, or over the
    // wrong file, would pass with nothing in it.
    expect(source.length).toBeGreaterThan(4000);
    expect(source).toContain('last_pulled_at');
    expect(source).toContain('pushPendingRows');

    const code = source
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');
    expect(code).not.toMatch(/new Date\b/);
    expect(code).not.toMatch(/Date\.now\b/);
    expect(code).not.toMatch(/toISOString\b/);
  });

  /** And the same for the seam that drives it: `cloud/localLogbook.ts` decides what a sign-out
   * erases, and a timestamp has no business in that decision either. */
  it('holds for the local-logbook seam too', () => {
    const source = fs.readFileSync(path.join(__dirname, 'localLogbook.ts'), 'utf8');
    expect(source.length).toBeGreaterThan(4000);
    expect(source).toContain('countUnsyncedRows');

    const code = source
      .split('\n')
      .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
      .join('\n');
    expect(code).not.toMatch(/new Date\b/);
    expect(code).not.toMatch(/Date\.now\b/);
  });
});

describe('the tables the loop covers', () => {
  /**
   * **Read out of `src/db/schema.ts` rather than listed here, and until M3b it was not.**
   *
   * This case's docblock said "floored against the schema rather than against a number typed
   * here" and its first line was `const flagged = [dives, diveSites,
   * diveCenters]` — the four tables `SYNCED_TABLES` already held, typed out. So it proved that
   * those four carry a flag, which nothing disputes, and said **nothing at all** about the
   * table it claimed to be guarding against: a fifth flagged table added to the schema and
   * left out of the protocol would be absent from both sides of every assertion in it and
   * would pass. That is this project's signature defect — a sweep that names the collection it
   * claims to iterate and does not — and it is why the extraction below reads the module.
   *
   * A table written on the device and never sent fails nothing else: no error, no lint, no
   * screen. The diver finds out on their second phone.
   */
  it('pulls every table both sides have that carries no flag, and names it as the parity checks do (#91)', () => {
    // The other half of the loop: a table §7 pulls and never pushes is on both sides with no flag
    // (`dive_regions`). Read out of `schema.ts` and the migrations rather than listed, so a second
    // pull-only table added to both schemas and left out of `PULLED_ONLY_TABLES` fails here instead
    // of being skipped by every pull. And the phone's list must be the parity checks' list, which the
    // fake server reads too: three names for one fact, held to one answer.
    const serverTables = new Set(readMigrations().tables.map((table) => table.name));
    const pulledOnly = (Object.values(localSchema) as unknown[])
      .filter((value): value is SQLiteTable => is(value, SQLiteTable))
      .filter((table) => !('dirty' in getTableColumns(table)))
      .map(getTableName)
      .filter((name) => serverTables.has(name))
      .sort();

    expect(PULLED_ONLY_TABLES.map((entry) => wireTableName(entry.table)).sort()).toEqual(pulledOnly);
    expect(Object.keys(PULL_ONLY_TABLES).sort()).toEqual(pulledOnly);
    // Floored, because two empty lists are equal.
    expect(pulledOnly).toEqual(['dive_regions']);
  });

  it('covers every table in the schema that carries a flag, and nothing else', async () => {
    // Every Drizzle table `schema.ts` declares, found by type, then narrowed to the ones
    // carrying §7.1's flag — the same two-step `src/db/schemaParity.test.ts` uses, and
    // deliberately not a list.
    const flagged = (Object.values(localSchema) as unknown[])
      .filter((value): value is PushableTable => is(value, SQLiteTable))
      .filter((table) => 'dirty' in getTableColumns(table))
      .map(getTableName)
      .sort();

    // Both directions and exact. A flagged table missing from the protocol never syncs; a
    // protocol entry for a table with no flag could never produce a push set at all.
    expect(SYNCED_TABLES.map((synced) => wireTableName(synced.table)).sort()).toEqual(flagged);
    // Floored, because two empty lists are equal — and an extractor that matched nothing is
    // exactly how the version this replaced managed to assert nothing while looking finished.
    expect(flagged.length).toBe(7);

    const dive = await createDive(db, { date: '2026-08-16' });
    await createCertification(db, { agency: 'PADI' });
    await createGearItem(db, { name: 'Apeks MTX' });
    await putDiveSamples(db, dive.id, [[0, 1.27, 27.7, 188.9]]);
    const place = await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    await createDiveCenter(db, { name: 'Emperor' }, 'pending');
    await saveOwnChanges(db, 'site', place.id, { name: 'Blue Hole 2' }, place);

    expect(await countUnsyncedRows(db)).toBe(7);
    await pushPendingRows(db, client);
    expect(await countUnsyncedRows(db)).toBe(0);
    // The rows really reached the server, table by table — and the tables are the extracted
    // list, so a table added to the schema and to `SYNCED_TABLES` but never seeded above would
    // fail here rather than being quietly skipped.
    expect(flagged.length).toBe(SERVER_TABLES.filter((table) => flagged.includes(table)).length);
    for (const table of flagged) {
      expect(`${table}: ${String(server.rows(table as ServerTable).length)}`).toBe(`${table}: 1`);
    }
  });
});

/**
 * **§6's certification wallet on the wire (M3b), column by column.**
 *
 * `SYNCED_TABLES` naming the table is what the block above checks, and it is not the same
 * claim as the columns arriving: a push whose payload lost `card_number`, or a pull that
 * landed `issued_on` in `expiresOn`, would satisfy every count in this file. Both directions
 * are asserted over values that are all different from each other, so a swapped pair cannot
 * pass.
 */
describe('a certification’s own columns (§6, M3b)', () => {
  const card = {
    agency: 'SSI',
    course: 'Advanced Adventurer',
    cardNumber: '1234567',
    issuedOn: '2019-06-01',
    expiresOn: '2029-06-01',
  };

  it('sends exactly the columns the server has, and no others', async () => {
    const stored = await createCertification(db, card);
    const sent = Object.keys(toWireRow(certifications, stored)).sort();

    // The other source: the Postgres migration's own column list. `user_id` is the server's
    // and the device has no such column (§7.4); `dirty` is the device's and the server has no
    // such column (§7.1). Everything else must match.
    const expected = wireColumnsOf('certifications')
      .filter((column) => column !== 'user_id')
      .sort();

    expect(sent.length).toBeGreaterThan(8);
    expect(sent).toEqual(expected);
  });

  it('carries every value up under its own snake_case name', async () => {
    const stored = await createCertification(db, card);

    await pushPendingRows(db, client);

    expect(server.row('certifications', stored.id)).toMatchObject({
      agency: 'SSI',
      course: 'Advanced Adventurer',
      card_number: '1234567',
      issued_on: '2019-06-01',
      expires_on: '2029-06-01',
      deleted_at: null,
    });
    expect(await isDirty(certifications, stored.id)).toBe(false);
  });

  it('lands every value from a pull in the property it belongs to', async () => {
    server.seed(
      'certifications',
      wireRow('certifications', {
        id: 'k1',
        agency: 'CMAS',
        course: 'Two Star Diver',
        card_number: '7654321',
        issued_on: '2011-02-03',
        expires_on: '2031-02-03',
      }),
    );

    expect(await pullChanges(db, client)).toBe(1);

    const [pulled] = await listCertifications(db);
    expect(pulled).toMatchObject({
      id: 'k1',
      agency: 'CMAS',
      course: 'Two Star Diver',
      cardNumber: '7654321',
      issuedOn: '2011-02-03',
      expiresOn: '2031-02-03',
      dirty: false,
    });
  });

  /** #144: *Doesn't expire* is a value, and it has to reach the diver's other phone as one. */
  it('carries a card that does not expire up as never_expires', async () => {
    const stored = await createCertification(db, { course: 'Advanced Open Water', neverExpires: true });

    await pushPendingRows(db, client);

    expect(server.row('certifications', stored.id)).toMatchObject({ never_expires: true, expires_on: null });
  });

  it('lands a pulled never_expires in neverExpires', async () => {
    server.seed('certifications', wireRow('certifications', { id: 'k2', course: 'Advanced Open Water', never_expires: true }));

    expect(await pullChanges(db, client)).toBe(1);

    expect((await listCertifications(db))[0]).toMatchObject({ id: 'k2', neverExpires: true, expiresOn: null });
  });

  /** A card the server kept from before #144 has the column's default, and reads *Not set*. */
  it('pulls a card kept from before #144 as not marked', async () => {
    server.seed('certifications', wireRow('certifications', { id: 'k3', course: 'Rescue Diver', never_expires: false }));

    expect(await pullChanges(db, client)).toBe(1);

    expect((await listCertifications(db))[0]).toMatchObject({ id: 'k3', neverExpires: false, expiresOn: null });
  });

  /** §7 propagates a deletion as a row: a card deleted on this phone has to reach the other
   * one, or a certification the diver threw away goes on standing in their wallet there. */
  it('carries a tombstoned card up like any other row', async () => {
    const stored = await createCertification(db, card);
    await pushPendingRows(db, client);
    await tick();
    await softDeleteCertification(db, stored.id);

    await pushPendingRows(db, client);

    expect(server.row('certifications', stored.id)?.deleted_at).not.toBeNull();
    expect(await listCertifications(db)).toEqual([]);
  });

  /** And a tombstone arriving the other way takes the card off this device's wallet while the
   * fact of the deletion stays in the column (§6 hard-deletes nothing). */
  it('removes a tombstoned card from the wallet while keeping the tombstone', async () => {
    server.seed('certifications', wireRow('certifications', { id: 'k1', agency: 'PADI' }));
    await pullChanges(db, client);
    expect(await listCertifications(db)).toHaveLength(1);

    server.tick();
    server.seed(
      'certifications',
      wireRow('certifications', {
        id: 'k1',
        agency: 'PADI',
        updated_at: server.now(),
        deleted_at: server.now(),
      }),
    );
    await pullChanges(db, client);

    expect(await listCertifications(db)).toEqual([]);
    expect((await storedRow(certifications, 'k1')).deletedAt).not.toBeNull();
  });
});

/**
 * **A gear item on the wire (#58), column by column** — as a certification's block above does,
 * for the same reason: `SYNCED_TABLES` naming the table is not the same claim as its columns
 * arriving, and every value here differs from the others so a swapped pair cannot pass.
 */
describe('a gear item’s own columns (#58)', () => {
  const item = { name: 'Apeks MTX', type: 'regulator', retiredAt: '2026-10-01T08:00:00.000Z' };

  it('sends exactly the columns the server has, and no others', async () => {
    const stored = await createGearItem(db, item);
    const sent = Object.keys(toWireRow(gearItems, stored)).sort();
    const expected = wireColumnsOf('gear_items')
      .filter((column) => column !== 'user_id')
      .sort();

    expect(sent.length).toBeGreaterThan(6);
    expect(sent).toEqual(expected);
  });

  it('carries every value up under its own snake_case name and clears the flag', async () => {
    const stored = await createGearItem(db, item);

    await pushPendingRows(db, client);

    expect(server.row('gear_items', stored.id)).toMatchObject({
      name: 'Apeks MTX',
      type: 'regulator',
      retired_at: '2026-10-01T08:00:00.000Z',
      deleted_at: null,
    });
    expect(await isDirty(gearItems, stored.id)).toBe(false);
  });

  it('lands every value from a pull in the property it belongs to', async () => {
    server.seed(
      'gear_items',
      wireRow('gear_items', {
        id: 'g1',
        name: 'Hollis F1',
        type: 'bcd',
        retired_at: '2026-11-02T09:00:00.000Z',
      }),
    );

    expect(await pullChanges(db, client)).toBe(1);

    const [pulled] = await listGearItems(db);
    expect(pulled).toMatchObject({
      id: 'g1',
      name: 'Hollis F1',
      type: 'bcd',
      retiredAt: '2026-11-02T09:00:00.000Z',
      dirty: false,
    });
  });

  it('carries a tombstoned item up and takes one down, keeping the tombstone', async () => {
    const stored = await createGearItem(db, item);
    await pushPendingRows(db, client);
    await tick();
    await softDeleteGearItem(db, stored.id);

    await pushPendingRows(db, client);

    expect(server.row('gear_items', stored.id)?.deleted_at).not.toBeNull();
    expect(await listGearItems(db)).toEqual([]);

    server.seed('gear_items', wireRow('gear_items', { id: 'g2', name: 'Fins' }));
    await pullChanges(db, client);
    expect(await listGearItems(db)).toHaveLength(1);
    server.tick();
    server.seed(
      'gear_items',
      wireRow('gear_items', { id: 'g2', name: 'Fins', updated_at: server.now(), deleted_at: server.now() }),
    );
    await pullChanges(db, client);
    expect(await listGearItems(db)).toEqual([]);
    expect((await storedRow(gearItems, 'g2')).deletedAt).not.toBeNull();
  });
});

describe('a diver’s own version of a place on the wire (#55)', () => {
  const OTHERS = 'someone-else';

  async function publicSite() {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: OTHERS });
    await pullChanges(db, client);
    const site = (await listDiveSites(db)).find((row) => row.id === 'public-site');
    if (site === undefined) throw new Error('the public site did not arrive');
    return site;
  }

  it('a version saved offline pushes, and its answer clears the flag', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    expect(await isDirty(placeVersions, site.id)).toBe(true);

    await pushPendingRows(db, client);

    expect(server.row('place_versions', site.id)).toMatchObject({
      id: site.id,
      user_id: server.uid,
      kind: 'site',
      fields: { name: 'Kotelna 2' },
      waiting: {},
    });
    expect(await isDirty(placeVersions, site.id)).toBe(false);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('keeps only the keys the kind may suggest, and never takes waiting from the push', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await db
      .update(placeVersions)
      .set({ fields: { name: 'Kotelna 2', status: 'removed' }, waiting: { name: 'forged' } } as never)
      .where(eq(placeVersions.id, site.id));

    await pushPendingRows(db, client);

    const stored = server.row('place_versions', site.id);
    expect(stored?.fields).toEqual({ name: 'Kotelna 2' });
    expect(stored?.waiting).toEqual({});
  });

  it('a pulled version replaces a clean local row and never a dirty one', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    server.tick();
    server.seed('place_versions', wireRow('place_versions', {
      id: site.id, user_id: server.uid, fields: { name: 'From the other phone' }, updated_at: server.now(),
    }));

    await pullChanges(db, client);
    expect((await getOwnVersion(db, site.id))?.fields).toEqual({ name: 'From the other phone' });
    expect(await isDirty(placeVersions, site.id)).toBe(false);

    // Dirty here: the pull must leave it, and the push then carries it up.
    await tick();
    await saveOwnChanges(db, 'site', site.id, { name: 'Edited here' }, site);
    server.tick();
    server.seed('place_versions', wireRow('place_versions', {
      id: site.id, user_id: server.uid, fields: { name: 'Older elsewhere' }, updated_at: server.now(),
    }));
    await pullChanges(db, client);
    expect((await getOwnVersion(db, site.id))?.fields).toEqual({ name: 'Edited here' });
    expect(await isDirty(placeVersions, site.id)).toBe(true);
  });

  it('another diver’s version never reaches the phone', async () => {
    server.seed('place_versions', wireRow('place_versions', { id: 'p1', user_id: OTHERS, fields: { name: 'Theirs' } }));
    expect(await pullChanges(db, client)).toBe(0);
    expect(await db.select().from(placeVersions)).toEqual([]);
  });

  it('two divers hold a version of one place under the key (owner, id)', async () => {
    server.seed('place_versions', wireRow('place_versions', { id: 'p1', user_id: OTHERS, fields: { name: 'Theirs' } }));
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Mine' }, site);
    server.seed('place_versions', wireRow('place_versions', { id: site.id, user_id: OTHERS, fields: { name: 'Theirs' } }));
    await pushPendingRows(db, client);

    expect(server.rows('place_versions').filter((row) => row.id === site.id)).toHaveLength(2);
    expect(server.row('place_versions', site.id)?.fields).toEqual({ name: 'Mine' });
  });

  it('waiting comes back from the server after a queued suggestion is sent', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2', description: 'Mine' }, site);
    const id = await queueSuggestion(db, { kind: 'site', placeId: site.id, fields: { name: 'Kotelna 2' }, note: null });

    await syncNow(db, client);

    expect((await getOwnVersion(db, site.id))?.waiting).toEqual({ name: id });
    expect(await isDirty(placeVersions, site.id)).toBe(false);
  });

  it('changing a waiting field drops its mark on the next push, and only its own', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2', description: 'Mine' }, site);
    await queueSuggestion(db, { kind: 'site', placeId: site.id, fields: { name: 'Kotelna 2', description: 'Mine' }, note: null });
    await syncNow(db, client);
    expect(Object.keys((await getOwnVersion(db, site.id))?.waiting ?? {}).sort()).toEqual(['description', 'name']);

    await tick();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 3' }, site);
    await syncNow(db, client);

    expect(Object.keys((await getOwnVersion(db, site.id))?.waiting ?? {})).toEqual(['description']);
  });

  // File 11's fold at write (the final review of #55): a version saved against the place as it was, pushed
  // after the place came to hold the same value, is stored without it — and the answer brings that back.
  it('a value the place now holds is not stored, and the answer takes it off the phone too', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2', description: 'Mine' }, site);
    server.tick();
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna 2', status: 'active', created_by: OTHERS });

    await pushPendingRows(db, client);

    expect(server.row('place_versions', site.id)?.fields).toEqual({ description: 'Mine' });
    expect((await getOwnVersion(db, site.id))?.fields).toEqual({ description: 'Mine' });
    expect(await isDirty(placeVersions, site.id)).toBe(false);

    // Every value the place's own: the server keeps a tombstone, and so does the phone.
    await tick();
    await saveOwnChanges(db, 'site', site.id, { description: 'Mine 2' }, site);
    server.tick();
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna 2', description: 'Mine 2', status: 'active', created_by: OTHERS });
    await pushPendingRows(db, client);

    expect(server.row('place_versions', site.id)?.deleted_at).not.toBeNull();
    expect(await getOwnVersion(db, site.id)).toBeNull();
  });

  it('the pull brings a place down before the version read over it (#55)', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    server.tick();
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna 3', status: 'active', created_by: OTHERS });

    const first = (await client.rpc('pull_changes', { last_pulled_at: null, page_size: 1 })) as {
      data: { changes: Record<string, unknown[]> };
    };
    expect(first.data.changes.dive_sites).toHaveLength(1);
    expect(first.data.changes.place_versions ?? []).toHaveLength(0);
  });

  it('a version emptied here goes up as a tombstone', async () => {
    const site = await publicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    await tick();
    await saveOwnChanges(db, 'site', site.id, { name: site.name }, site);

    await pushPendingRows(db, client);

    expect(server.row('place_versions', site.id)?.deleted_at).not.toBeNull();
    expect(await getOwnVersion(db, site.id)).toBeNull();
  });
});

describe('a site’s and a centre’s #31 facts (§6)', () => {
  it('carries a site’s and a centre’s #31 facts to the server and back', async () => {
    const site = await createDiveSite(db, {
      name: 'Vrak Teti',
      latitude: 43.05,
      longitude: 16.18,
      entry: ['shore', 'boat'],
      siteTypes: ['wreck'],
      suitableFor: 'advanced',
      altNames: ['Teti wreck'],
      description: 'A steamer on the southern spur.',
      wreckName: 'Teti',
      wreckSunkYear: 1930,
      altitudeM: 313,
    }, 'pending');
    const centre = await createDiveCenter(db, {
      name: 'Nautica Vis',
      latitude: 43.06,
      longitude: 16.19,
      address: 'Otok Vis, Kut 12',
      phone: '+385 21 555 0123',
      email: 'dive@nautica-vis.example',
      openingHours: 'Daily 8–18',
      services: ['air'],
      agencies: ['padi', 'other'],
      description: 'Boat dives to the wrecks off the island.',
    }, 'pending');

    await pushPendingRows(db, client);

    // As arrays and a number on the server, not as the strings SQLite keeps them in.
    expect(server.row('dive_sites', site.id)).toMatchObject({
      entry: ['shore', 'boat'],
      site_types: ['wreck'],
      alt_names: ['Teti wreck'],
      wreck_sunk_year: 1930,
      altitude_m: 313,
    });
    expect(server.row('dive_centers', centre.id)).toMatchObject({
      services: ['air'],
      agencies: ['padi', 'other'],
      address: 'Otok Vis, Kut 12',
    });

    // The second phone: nothing local, everything from a pull.
    await wipeDiveSites(db);
    await wipeDiveCenters(db);
    expect(await getDiveSite(db, site.id)).toBeNull();
    await pullChanges(db, client);

    // Every column back as it went up, bar the three the server authors.
    const { updatedAt: _siteClock, createdBy: _siteAuthor, dirty: _siteFlag, ...siteSent } = site;
    const { updatedAt: _centreClock, createdBy: _centreAuthor, dirty: _centreFlag, ...centreSent } = centre;
    expect(await getDiveSite(db, site.id)).toMatchObject(siteSent);
    expect(await getDiveCenter(db, centre.id)).toMatchObject(centreSent);
  });

  it('stores a community row the server holds without its sets with empty ones', async () => {
    // A row an admin wrote in Studio, or one older than #31: the server holds the column
    // default `'[]'`, never a null, and the device's NOT NULL column takes it as it came.
    server.seed('dive_sites', { id: 's9', name: 'Blue Hole', status: 'active' });

    await pullChanges(db, client);

    expect(await getDiveSite(db, 's9')).toMatchObject({ entry: [], siteTypes: [], altNames: [] });
  });
});

/**
 * **A pushed place's status is a wish, and the server's answer is what the phone keeps** (#54).
 * File 10's trigger decides it, and the fake decides it with `reviewStatusOf`, its copy of that
 * trigger; `supabase/tests/review.sql` runs the same cases against Postgres.
 */
describe('what a pushed place becomes (#54)', () => {
  // The fake's clock is behind this machine's, so each answer here is older than the row it
  // answers: the phone takes it because its push just cleared that row's flag (`applyPushedRows`).
  it("a trusted diver's new site comes back active", async () => {
    server.trusted.add(server.uid);
    const site = await createDiveSite(db, { name: 'Shark Point', latitude: 27.85, longitude: 34.31 }, 'pending');

    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)).toMatchObject({
      status: 'active',
      approved_at: server.now(),
      approved_via: 'trusted',
    });
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'active', dirty: false });
  });

  it("an untrusted diver's new site comes back in review", async () => {
    const site = await createDiveSite(db, { name: 'Shark Point', latitude: 27.85, longitude: 34.31 }, 'pending');

    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)).toMatchObject({ status: 'pending', approved_at: null, approved_via: null });
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'pending', dirty: false });
  });

  it("a guest's first push keeps private places private and shares a legacy active one", async () => {
    // Review Focus 1: one place made on a build ≤ 16 (stored `active`), two made on this one
    // (`private`), a dive at each, all going up at the first sign-in.
    // `createDiveSite` takes only this build's two wishes, so the legacy row is set as that build
    // wrote it: `active`, and dirty, since a guest never pushes.
    const legacy = await createDiveSite(db, { name: 'Legacy', latitude: 45.1, longitude: 14.2 }, 'pending');
    await db.update(diveSites).set({ status: 'active' }).where(eq(diveSites.id, legacy.id));
    const kept = await createDiveSite(db, { name: 'Kept', latitude: 45.2, longitude: 14.3 }, 'private');
    const unpinned = await createDiveSite(db, { name: 'Unpinned' }, 'private');
    const places = [legacy, kept, unpinned];
    const logged = await Promise.all(
      places.map((site, index) => createDive(db, { date: `2026-11-0${index + 1}`, siteId: site.id, siteName: site.name })),
    );

    await pushPendingRows(db, client);

    // What went up is what each build stored: the legacy place's `active`, read as a share.
    const sent = server.calls.filter((call) => call.rpc === PUSH_RPC).flatMap((call) => (call.args.changes as Record<string, WireRow[]>).dive_sites ?? []);
    expect(places.map((site) => sent.find((row) => row.id === site.id)?.status)).toEqual(['active', 'private', 'private']);
    expect(places.map((site) => server.row('dive_sites', site.id)?.status)).toEqual(['pending', 'private', 'private']);
    expect(logged.map((dive) => server.row('dives', dive.id)?.site_id)).toEqual(places.map((site) => site.id));
    for (const [index, site] of places.entries()) {
      expect(await storedRow(diveSites, site.id)).toMatchObject({ status: ['pending', 'private', 'private'][index], dirty: false });
    }
    expect((await listDives(db)).map((dive) => dive.siteId).sort()).toEqual(places.map((site) => site.id).sort());
  });

  it("a place made and deleted before its first push goes up private, a trusted diver's too", async () => {
    // A deletion is never a share: the tombstone's last wish is not read.
    server.trusted.add(server.uid);
    const site = await createDiveSite(db, { name: 'Gone', latitude: 45.1, longitude: 14.2 }, 'pending');
    await db.update(diveSites).set({ deletedAt: '2026-12-07T10:00:00.000Z' }).where(eq(diveSites.id, site.id));

    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)).toMatchObject({ status: 'private', approved_at: null, approved_via: null });
  });

  it('the answer for a position removed in review reads private', async () => {
    // Review Focus 4: the creator clears the position of their place in review. The server keeps a
    // place nobody can find on a map to its creator, and the phone writes that answer over its own
    // newer row.
    const site = await createDiveSite(db, { name: 'Vela Draga', latitude: 45.1, longitude: 14.2 }, 'pending');
    await pushPendingRows(db, client);
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'pending', dirty: false });

    await db.update(diveSites).set({ latitude: null, longitude: null, ...stampLocalWrite() }).where(eq(diveSites.id, site.id));
    const edited = await storedRow(diveSites, site.id);
    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)?.status).toBe('private');
    expect(String(server.row('dive_sites', site.id)?.updated_at) < String(edited.updatedAt)).toBe(true);
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'private', latitude: null, dirty: false });
  });

  it('an edit made offline while the admin rejected the place comes back not added, with the note', async () => {
    // PR #127's review: the phone pushes before it pulls, so its edit still says `pending`. Without
    // the rejection on the row that share is stale, and the place stays as the admin left it.
    const site = await createDiveSite(db, { name: 'Vela Draga', latitude: 45.1, longitude: 14.2 }, 'pending');
    await pushPendingRows(db, client);
    const rejected = server.now();
    server.seed('dive_sites', { ...server.row('dive_sites', site.id), status: 'private', rejected_at: rejected, rejection_note: 'Wrong lake', updated_at: rejected });

    await db.update(diveSites).set({ name: 'Vela Draga Bay', ...stampLocalWrite() }).where(eq(diveSites.id, site.id));
    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)).toMatchObject({ name: 'Vela Draga Bay', status: 'private', rejection_note: 'Wrong lake' });
    expect(await storedRow(diveSites, site.id)).toMatchObject({
      name: 'Vela Draga Bay',
      status: 'private',
      rejectedAt: rejected,
      rejectionNote: 'Wrong lake',
      dirty: false,
    });
  });

  it('a share of a rejected place from a phone that has pulled the rejection goes back to review', async () => {
    const site = await createDiveSite(db, { name: 'Vela Draga', latitude: 45.1, longitude: 14.2 }, 'pending');
    await pushPendingRows(db, client);
    // Later than the phone's own write, which this machine's clock stamped, so the pull takes it.
    const rejected = new Date(Date.parse(String((await storedRow(diveSites, site.id)).updatedAt)) + 60_000).toISOString();
    server.seed('dive_sites', { ...server.row('dive_sites', site.id), status: 'private', rejected_at: rejected, rejection_note: 'Wrong lake', updated_at: rejected });
    await pullChanges(db, client);
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'private', rejectedAt: rejected });

    await setPlaceSharing(db, 'site', site.id, 'pending');
    await pushPendingRows(db, client);

    expect(server.row('dive_sites', site.id)).toMatchObject({ status: 'pending', rejected_at: rejected, approved_at: null });
    expect(await storedRow(diveSites, site.id)).toMatchObject({ status: 'pending', dirty: false });
  });

  it('answers my_standing with whether the caller is trusted, and nothing else', async () => {
    expect(await client.rpc('my_standing')).toEqual({ data: { trusted: false }, error: null });
    server.trusted.add(server.uid);
    expect(await client.rpc('my_standing')).toEqual({ data: { trusted: true }, error: null });
  });
});

/**
 * **A place the push may not change is never a failed push** (#54). A place held public takes the
 * push's changes as a `late edit` suggestion and comes back as the server holds it; one the diver
 * may not see is left out of the answer. The fake does what file 4 does, which
 * `supabase/tests/review.sql` runs against Postgres.
 */
describe('a place the push may not change (#54)', () => {
  const someoneElse = '22222222-2222-7222-8222-222222222222';
  const edit = (id: string, change: Record<string, unknown>) =>
    db.update(diveSites).set({ ...change, ...stampLocalWrite() }).where(eq(diveSites.id, id));

  it("a late edit comes back as the server's row and clears", async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'approved', name: 'Vela Draga', created_by: server.uid, latitude: 45.1, longitude: 14.2 }));
    await pullChanges(db, client);
    await edit('approved', { name: 'Vela Draga Jug', description: 'A wall' });
    const held = { ...server.row('dive_sites', 'approved') };

    expect(await pushPendingRows(db, client)).toBe(1);

    expect(server.row('dive_sites', 'approved')).toEqual(held);
    expect(server.edits('site')).toEqual([
      expect.objectContaining({
        target: 'approved',
        suggested_by: server.uid,
        fields: { name: 'Vela Draga Jug', description: 'A wall' },
        note: null,
        origin: 'late edit',
      }),
    ]);
    expect(await storedRow(diveSites, 'approved')).toMatchObject({ name: 'Vela Draga', description: null, dirty: false });
    // Nothing is owed any more, so the next sync files nothing twice.
    expect(await pushPendingRows(db, client)).toBe(0);
    expect(server.edits('site')).toHaveLength(1);
  });

  it('a centre held public does the same, and a status-only change files nothing', async () => {
    server.seed('dive_centers', wireRow('dive_centers', { id: 'emperor', name: 'Emperor', created_by: someoneElse }));
    await pullChanges(db, client);
    await db.update(diveCenters).set({ phone: '+20 1', ...stampLocalWrite() }).where(eq(diveCenters.id, 'emperor'));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'public', name: 'Shark Point', created_by: someoneElse }));
    await pullChanges(db, client);
    await edit('public', { status: 'private' });

    expect(await pushPendingRows(db, client)).toBe(2);

    expect(server.edits('center')).toEqual([expect.objectContaining({ target: 'emperor', fields: { phone: '+20 1' }, origin: 'late edit' })]);
    expect(server.edits('site')).toEqual([]);
    expect(await storedRow(diveCenters, 'emperor')).toMatchObject({ phone: null, dirty: false });
    expect(await storedRow(diveSites, 'public')).toMatchObject({ status: 'active', dirty: false });
  });

  it('a late edit that clears a position files nothing for it', async () => {
    // A suggestion may move a public place but never remove its position: the creator cleared it
    // offline while the place waited, and the admin approved it meanwhile.
    server.seed('dive_sites', wireRow('dive_sites', { id: 'approved', name: 'Duboka', created_by: server.uid, latitude: 45.8, longitude: 14.8 }));
    await pullChanges(db, client);
    await edit('approved', { latitude: null, longitude: null });

    expect(await pushPendingRows(db, client)).toBe(1);
    expect(server.edits('site')).toEqual([]);
    expect(await storedRow(diveSites, 'approved')).toMatchObject({ latitude: 45.8, longitude: 14.8, dirty: false });

    await edit('approved', { name: 'Duboka Jug', latitude: null, longitude: null });
    await pushPendingRows(db, client);
    expect(server.edits('site')).toEqual([expect.objectContaining({ target: 'approved', fields: { name: 'Duboka Jug' } })]);
  });

  it('an own place the owner set active without approving it takes a late edit, and the push succeeds', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'by-hand', name: 'Rucno', created_by: server.uid, latitude: 45.9, longitude: 14.9 }));
    await pullChanges(db, client);
    const held = server.row('dive_sites', 'by-hand');
    if (held === undefined) throw new Error('no row by-hand');
    held.approved_at = null; // the owner's hand edit: `active`, never approved
    await edit('by-hand', { name: 'Rucno Jug' });

    expect(await pushPendingRows(db, client)).toBe(1);

    expect(server.edits('site')).toEqual([expect.objectContaining({ target: 'by-hand', fields: { name: 'Rucno Jug' } })]);
    expect(server.row('dive_sites', 'by-hand')).toMatchObject({ name: 'Rucno', status: 'active', approved_at: null });
    expect(await storedRow(diveSites, 'by-hand')).toMatchObject({ name: 'Rucno', status: 'active', dirty: false });
  });

  it('one push with a late edit, a new place, a forged id and a tombstone succeeds', async () => {
    // Review Focus 2.
    server.seed('dive_sites', wireRow('dive_sites', { id: 'edited', name: 'Plava Grota', created_by: someoneElse }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'gone', name: 'Siva Grota', created_by: someoneElse }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'forged', name: 'Mala Draga', status: 'private', created_by: someoneElse }));
    await pullChanges(db, client);
    await edit('edited', { name: 'Plava Grota Sjever' });
    await edit('gone', { name: 'Siva Grota Stara', deletedAt: new Date().toISOString() });
    const fresh = await createDiveSite(db, { name: 'Nova Uvala', latitude: 45.6, longitude: 14.6 }, 'pending');
    await db.update(diveSites).set({ status: 'private' }).where(eq(diveSites.id, fresh.id));
    const taken = await createDiveSite(db, { name: 'Taken' }, 'pending');
    await db.update(diveSites).set({ id: 'forged' }).where(eq(diveSites.id, taken.id));

    expect(await pushPendingRows(db, client)).toBe(3);

    expect(server.edits('site')).toEqual([expect.objectContaining({ target: 'edited', fields: { name: 'Plava Grota Sjever' } })]);
    expect(server.row('dive_sites', 'forged')).toMatchObject({ name: 'Mala Draga', status: 'private', created_by: someoneElse });
    expect(server.row('dive_sites', 'gone')).toMatchObject({ name: 'Siva Grota', deleted_at: null });
    expect(server.row('dive_sites', fresh.id)).toMatchObject({ status: 'private', created_by: server.uid });
    expect(await isDirty(diveSites, 'forged')).toBe(true);
    expect(await storedRow(diveSites, 'edited')).toMatchObject({ name: 'Plava Grota', dirty: false });
    expect(await storedRow(diveSites, 'gone')).toMatchObject({ name: 'Siva Grota', deletedAt: null, dirty: false });
    expect(await storedRow(diveSites, fresh.id)).toMatchObject({ status: 'private', dirty: false });
  });
});

/**
 * **Who sees a place** (#54): one that has never been public (`approved_at` null) reaches its
 * creator and nobody else, as file 3's SELECT policies say; `supabase/tests/review.sql` runs the
 * same cases against Postgres.
 */
describe('who sees a place (#54)', () => {
  const someoneElse = '22222222-2222-7222-8222-222222222222';
  /** Every row the phone holds, whatever its status: the lists themselves offer only some. */
  const held = async (table: typeof diveSites | typeof diveCenters) =>
    (await db.select({ id: table.id }).from(table)).map((row) => row.id).sort();

  it("another diver's pull does not bring a place in review", async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'their-review', name: 'Their Reef', status: 'pending', created_by: someoneElse }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'their-kept', name: 'Their Cove', status: 'private', created_by: someoneElse }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'public', name: 'Shark Point', created_by: someoneElse }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'mine', name: 'Our Reef', status: 'pending', created_by: server.uid }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'their-centre', name: 'Their Dive', status: 'pending', created_by: someoneElse }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'emperor', name: 'Emperor', created_by: someoneElse }));

    await pullChanges(db, client);

    expect(await held(diveSites)).toEqual(['mine', 'public']);
    expect(await held(diveCenters)).toEqual(['emperor']);
  });

  it("a guest's download brings only the places that are public", async () => {
    const guest = fakeSupabaseClient(server, { session: null }) as unknown as ProtocolClient;
    server.seed('dive_sites', wireRow('dive_sites', { id: 'in-review', name: 'Their Reef', status: 'pending', created_by: server.uid }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'public', name: 'Shark Point' }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'kept', name: 'Their Dive', status: 'private', created_by: server.uid }));

    await pullCatalogue(db, guest);

    expect(await held(diveSites)).toEqual(['public']);
    expect(await held(diveCenters)).toEqual([]);
  });

  it('no place reaches a phone with its approval stamps: a pull, a guest download, a push answer', async () => {
    // `approved_via` would tell every phone which divers are trusted; `sync_site` keeps both stamps
    // on the server. `rejected_at` goes: the creator's phone needs it while the place is not public,
    // and the approval clears it (§10).
    server.seed('dive_sites', wireRow('dive_sites', { id: 'trusted', name: 'Shark Point', created_by: someoneElse, approved_via: 'trusted' }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'mine', name: 'Our Reef', created_by: server.uid, approved_via: 'review' }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'emperor', name: 'Emperor', created_by: someoneElse, approved_via: 'import' }));
    const guest = fakeSupabaseClient(server, { session: null }) as unknown as ProtocolClient;

    const pulled = (await client.rpc(PULL_RPC, {})).data as { changes: Record<string, WireRow[]> };
    const downloaded = (await guest.rpc(PULL_CATALOGUE_RPC, {})).data as { changes: Record<string, WireRow[]> };
    const answered = (await client.rpc(PUSH_RPC, { changes: { dive_sites: [{ id: 'mine', name: 'Our Reef Late' }] } })).data as {
      changes: Record<string, WireRow[]>;
    };

    const places = [pulled, downloaded, answered].flatMap((answer) => [...(answer.changes.dive_sites ?? []), ...(answer.changes.dive_centers ?? [])]);
    expect(places.length).toBe(7);
    for (const row of places) {
      expect(Object.keys(row)).not.toContain('approved_at');
      expect(Object.keys(row)).not.toContain('approved_via');
      expect(Object.keys(row)).toContain('rejected_at');
    }
    // Stored on the server all the same, and still what holds the late edit back.
    expect(server.row('dive_sites', 'mine')).toMatchObject({ name: 'Our Reef', approved_via: 'review' });
    expect(answered.changes.dive_sites?.[0]).toMatchObject({ id: 'mine', name: 'Our Reef', rejected_at: null });
  });
});

/**
 * **§5's merge, reaching the dives that pointed at the folded row** (M2r).
 *
 * `pull_changes` has delivered `merged` rows since M2b — on purpose, because "which rows a
 * diver is SHOWN is the client's question" — and until now nothing on the device acted on one.
 * The dive kept pointing at a row every catalogue read filters out: its `site_name` snapshot
 * still read correctly, so nothing looked broken, while the dive was not grouped with the
 * survivor's dives on the Map (§3) and §2.1's defaults had nothing to prefill from. **The
 * failure was silent and looked like data that had simply never been linked**, which is why
 * every test here asserts on a row or on a grouping rather than on a call.
 */
describe('a merge arriving in a pull (§5, M2r)', () => {
  /** A merged catalogue row as an admin in Studio leaves it, at the server's current clock. */
  const folding = (from: string, into: string) =>
    server.seed(
      'dive_sites',
      wireRow('dive_sites', {
        id: from,
        name: 'Blue Hole',
        status: 'merged',
        merged_into: into,
        updated_at: server.now(),
      }),
    );

  it('moves the dive onto the survivor and leaves the name the diver recorded', async () => {
    const dive = await createDive(db, {
      date: '2026-08-16',
      siteId: 'folded',
      siteName: 'Blue Hole',
    });
    await syncNow(db, client);

    server.tick(10_000);
    folding('folded', 'survivor');
    server.seed('dive_sites', wireRow('dive_sites', { id: 'survivor', name: 'Blue Hole (Gozo)', updated_at: server.now() }));

    await syncNow(db, client);

    const after = await getDive(db, dive.id);
    expect(after?.siteId).toBe('survivor');
    // §6's snapshot is history and a merge is not a reason to rewrite what a diver typed, so
    // the dive still reads "Blue Hole" everywhere `diveSiteLabel` reads it.
    expect(after?.siteName).toBe('Blue Hole');
  });

  it('groups the two sites’ dives under one marker afterwards, which is the point of it', async () => {
    // The §3 half, end to end and through the real grouping function. Before the repair these
    // are two markers a few metres apart, one of them badged for a site nothing will show. Each
    // mark stands on its site's own position (#39), so both rows have one.
    server.seed('dive_sites', wireRow('dive_sites', { id: 'folded', name: 'Blue Hole', latitude: 36.05, longitude: 14.19 }));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'survivor', name: 'Blue Hole (Gozo)', latitude: 36.0501, longitude: 14.1902 }));
    const atFolded = await createDive(db, { date: '2026-08-16', siteId: 'folded', siteName: 'Blue Hole' });
    const atSurvivor = await createDive(db, { date: '2026-08-17', siteId: 'survivor', siteName: 'Blue Hole (Gozo)' });
    await syncNow(db, client);
    expect(groupDivesByPlace(await listDives(db), await listDiveSites(db))).toHaveLength(2);

    server.tick(10_000);
    folding('folded', 'survivor');
    await syncNow(db, client);

    const places = groupDivesByPlace(await listDives(db), await listDiveSites(db));
    expect(places).toHaveLength(1);
    expect(places[0]?.key).toBe('site:survivor');
    expect(places[0]?.dives.map((row) => row.id).sort()).toEqual([atFolded.id, atSurvivor.id].sort());
  });

  it('wins over the server’s own copy of the dive delivered in the same pull', async () => {
    // The ordering that decides whether this works at all. `applyChanges` writes dives BEFORE
    // the catalogue (SYNCED_TABLES' order), so a repair run inside the change set — or before
    // it — would be overwritten by the server's stale `site_id` on the one cycle where a dive
    // and the merge that concerns it arrive together, silently.
    //
    // A server whose clock is **ahead of this machine's**, which is the only way to make its
    // copy of a dive win at all: `createDive` stamps with the local clock, §7.2's comparison is
    // a plain string comparison, and the fake's default instant is in the past.
    server = new FakeSyncServer({ startAt: '2030-01-01T00:00:00.000Z' });
    client = fakeSupabaseClient(server) as unknown as ProtocolClient;

    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    await syncNow(db, client);

    server.tick(10_000);
    folding('folded', 'survivor');
    server.seed('dives', wireRow('dives', {
      id: dive.id, date: '2026-08-16', site_id: 'folded', max_depth_m: 31, updated_at: server.now(),
    }));

    await syncNow(db, client);

    const after = await getDive(db, dive.id);
    // The server's edit landed…
    expect(after?.maxDepthM).toBe(31);
    // …and the repair landed on top of it, rather than under it.
    expect(after?.siteId).toBe('survivor');
    expect(await isDirty(dives, dive.id)).toBe(true);
  });

  it('pushes the rewrite, then settles — it does not find the same work every cycle', async () => {
    // §7's other half. The rewrite deliberately makes the dive dirty (M2g's rule then protects
    // it from the server's stale copy), so it must go up and the loop must stop. A repair that
    // rewrote unconditionally would restamp `updated_at` on every cycle for ever.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    await syncNow(db, client);

    server.tick(10_000);
    folding('folded', 'survivor');
    await syncNow(db, client);
    expect(await countUnsyncedRows(db)).toBe(1);

    const second = await syncNow(db, client);
    expect(second.pushed).toBe(1);
    expect(server.row('dives', dive.id)?.site_id).toBe('survivor');
    expect(await countUnsyncedRows(db)).toBe(0);

    const third = await syncNow(db, client);
    expect(third).toEqual({ pushed: 0, pulled: 0 });
    expect((await getDive(db, dive.id))?.siteId).toBe('survivor');
  });

  it('follows a chain that arrived over two separate pulls', async () => {
    // A merged into B this month, B merged into C the next. Each pull sees one hop; the dive
    // has to end at C, and a device that stopped at B would be pointing at a row nothing shows
    // — the original defect, one step along.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'a' });
    await syncNow(db, client);

    server.tick(10_000);
    folding('a', 'b');
    await syncNow(db, client);
    expect((await getDive(db, dive.id))?.siteId).toBe('b');

    server.tick(10_000);
    folding('b', 'c');
    await syncNow(db, client);
    expect((await getDive(db, dive.id))?.siteId).toBe('c');
  });

  it('follows a whole chain that arrives in one pull', async () => {
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'a' });
    await syncNow(db, client);

    server.tick(10_000);
    folding('a', 'b');
    folding('b', 'c');
    await syncNow(db, client);

    expect((await getDive(db, dive.id))?.siteId).toBe('c');
  });

  it('moves nobody on a circular merge, and finishes the pull all the same (§1)', async () => {
    // The data is a server's and this repository does not own it. An undefended walk HANGS
    // rather than failing, so what this asserts is that the cycle completes at all: the dive
    // keeps its pointer, the watermark moves, and the next cycle is ordinary.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'a' });
    await syncNow(db, client);
    const settled = await storedRow(dives, dive.id);

    server.tick(10_000);
    folding('a', 'b');
    folding('b', 'a');
    folding('itself', 'itself');
    await syncNow(db, client);

    expect((await getDive(db, dive.id))?.siteId).toBe('a');
    // Untouched, not merely unmoved: no clock advanced and no flag was set over a decision the
    // app declined to make.
    expect(await storedRow(dives, dive.id)).toEqual(settled);
    expect(await getLastPulledAt(db)).toMatch(/^2026-09-02T/);
    await expect(syncNow(db, client)).resolves.toEqual({ pushed: 0, pulled: 0 });
  });

  it('leaves a dive alone when the catalogue row was hidden rather than merged', async () => {
    // The third status, end to end. `hidden` names no survivor — there is nowhere to send the
    // dive — so the pointer and the snapshot both stand and `pickable` keeps the row off every
    // picker, which is the whole of what the diver sees.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'bad-entry', siteName: 'Blue Hole' });
    await syncNow(db, client);

    server.tick(10_000);
    server.seed('dive_sites', wireRow('dive_sites', {
      id: 'bad-entry', name: 'Blue Hole', status: 'hidden', merged_into: 'somewhere', updated_at: server.now(),
    }));
    await syncNow(db, client);

    expect((await getDive(db, dive.id))?.siteId).toBe('bad-entry');
    expect((await getDive(db, dive.id))?.siteName).toBe('Blue Hole');
    expect(await listDiveSites(db)).toEqual([]);
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('follows a merged centre too, because §5 merges a site or a centre in one breath', async () => {
    const dive = await createDive(db, {
      date: '2026-08-16', centerId: 'folded-shop', centerName: 'Aquarius',
    });
    await syncNow(db, client);

    server.tick(10_000);
    server.seed('dive_centers', wireRow('dive_centers', {
      id: 'folded-shop', name: 'Aquarius', status: 'merged', merged_into: 'shop', updated_at: server.now(),
    }));
    await syncNow(db, client);

    const after = await getDive(db, dive.id);
    expect(after?.centerId).toBe('shop');
    expect(after?.centerName).toBe('Aquarius');
  });

  it('repairs on a later pull, not only on the one that carried the merge', async () => {
    // The self-healing half, and the case is real: the app is killed, or the write fails,
    // between the change set landing and the repair running. The merge is then in the
    // catalogue and no dive has followed it, and a one-shot repair keyed on what arrived in
    // this response would have had its one chance — silently, for ever. So the merged rows are
    // written here the way an interrupted pull would have left them, and an ordinary later
    // cycle that delivers nothing new is what has to finish the job.
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded' });
    await applyPulledDiveSites(db, [
      {
        id: 'folded', name: 'Blue Hole', country: null, latitude: null, longitude: null,
        salinity: null, waterBody: null, entry: [], maxDepthM: null,
        siteTypes: [], suitableFor: null, altNames: [], description: null, wreckName: null,
        wreckSunkYear: null, regionId: null, minDepthM: null, research: null, notice: null, source: null, rejectedAt: null, rejectionNote: null, altitudeM: null, createdBy: null,
        status: 'merged', mergedInto: 'survivor',
        createdAt: '2026-09-02T09:00:00.000Z', updatedAt: '2026-09-02T09:00:00.000Z',
        deletedAt: null,
      },
    ]);
    expect((await getDive(db, dive.id))?.siteId).toBe('folded');

    await syncNow(db, client);

    expect((await getDive(db, dive.id))?.siteId).toBe('survivor');
  });

  it('costs a device that has never seen a merge nothing at all', async () => {
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'a', centerId: 'b' });
    await syncNow(db, client);
    const settled = await storedRow(dives, dive.id);

    server.tick(10_000);
    server.seed('dive_sites', wireRow('dive_sites', { id: 'a', name: 'Blue Hole', updated_at: server.now() }));
    await syncNow(db, client);

    expect(await storedRow(dives, dive.id)).toEqual(settled);
    expect(await countUnsyncedRows(db)).toBe(0);
  });
});

/**
 * **A dive deleted on another device takes its profile with it here** (#9, PR #70's review).
 *
 * `softDeleteDive` tombstones a profile on the device that deletes the dive, so the ordinary
 * case arrives as two tombstones and needs nothing more. The other cases need the sweep after
 * the pull (`tombstoneSamplesOfDeletedDives`): a profile this device wrote after the dive was
 * deleted elsewhere (the import's completion of a profile that failed to save), and a live
 * profile an older build left beside a deleted dive. Without it the server keeps a live profile
 * for a dive nobody has: never drawn, but on every device and in §8's export.
 */
describe('a dive deleted on another device, and its profile here (#9)', () => {
  const series: DiveSample[] = [[0, 1.27, 27.7, 188.9]];
  const seriesRow = (overrides: WireRow) => wireRow('dive_samples', { series, ...overrides });

  it('deletes a profile written here after the dive was deleted elsewhere, and carries that up', async () => {
    // This device has the dive and never had its profile. Another device deletes the dive, and
    // before this one hears, the import's completion writes the profile here.
    server.seed('dives', wireRow('dives', { id: 'd1' }));
    await syncNow(db, client);
    server.tick();
    server.seed('dives', wireRow('dives', { id: 'd1', updated_at: server.now(), deleted_at: server.now() }));
    await putDiveSamples(db, 'd1', series);

    await syncNow(db, client);

    // The push went first and took the live profile up; the pull brought the dive's tombstone,
    // and the sweep after it deleted the profile and owes that to the server.
    expect((await storedRow(diveSamples, 'd1')).deletedAt).not.toBeNull();
    expect(await isDirty(diveSamples, 'd1')).toBe(true);

    await syncNow(db, client);

    expect(server.row('dive_samples', 'd1')?.deleted_at).not.toBeNull();
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('takes an ordinary remote delete as it arrives: no write of its own, nothing owed back', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1' }));
    server.seed('dive_samples', seriesRow({ id: 'd1' }));
    await syncNow(db, client);
    expect(await getDiveSamples(db, 'd1')).not.toBeNull();

    server.tick();
    const deletedAt = server.now();
    server.seed('dives', wireRow('dives', { id: 'd1', updated_at: deletedAt, deleted_at: deletedAt }));
    server.seed('dive_samples', seriesRow({ id: 'd1', updated_at: deletedAt, deleted_at: deletedAt }));
    const heard: number[] = [];
    const stop = onLocalWrite(() => heard.push(1));
    try {
      await syncNow(db, client);
    } finally {
      stop();
    }

    // The profile's tombstone is the server's own, not one stamped here, and nothing is owed:
    // the sweep runs after every table is applied, so it finds nothing left to delete.
    expect((await storedRow(diveSamples, 'd1')).updatedAt).toBe(deletedAt);
    expect(await countUnsyncedRows(db)).toBe(0);
    expect(heard).toEqual([]);
  });

  it('deletes a profile an older build left live beside a deleted dive, here and on the server', async () => {
    server.seed('dives', wireRow('dives', { id: 'd1', deleted_at: '2026-09-02T09:00:00.000Z' }));
    server.seed('dive_samples', seriesRow({ id: 'd1' }));

    await syncNow(db, client);

    expect(await getDiveSamples(db, 'd1')).toBeNull();
    expect(await isDirty(diveSamples, 'd1')).toBe(true);

    await syncNow(db, client);

    expect(server.row('dive_samples', 'd1')?.deleted_at).not.toBeNull();
    expect(await countUnsyncedRows(db)).toBe(0);
  });
});

/**
 * **A guest's catalogue download (#28).** A phone with no account reads the community catalogue
 * through `pull_catalogue`: the three catalogue tables and nothing else, under a watermark of its
 * own that the account's first pull never sees.
 */
describe("pullCatalogue — a guest's download (#28)", () => {
  let guest: ProtocolClient;

  beforeEach(() => {
    guest = fakeSupabaseClient(server, { session: null }) as unknown as ProtocolClient;
  });

  const catalogueCalls = () => server.calls.filter((call) => call.rpc === PULL_CATALOGUE_RPC);

  it('downloads the community sites, centres and regions, clean, from nothing', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'shark-point', name: 'Shark Point' }));
    server.seed('dive_centers', wireRow('dive_centers', { id: 'emperor', name: 'Emperor' }));
    server.seed('dive_regions', wireRow('dive_regions', { id: 'red-sea', name: 'Red Sea', countries: ['EG'] }));

    const written = await pullCatalogue(db, guest);

    expect(catalogueCalls().map((call) => call.args)).toEqual([firstPage(null)]);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
    expect((await listDiveCenters(db)).map((row) => row.id)).toEqual(['emperor']);
    expect((await db.select().from(localSchema.diveRegions)).map((row) => row.id)).toEqual(['red-sea']);
    expect(await isDirty(diveSites, 'shark-point')).toBe(false);
    expect(await isDirty(diveCenters, 'emperor')).toBe(false);
    expect(written).toBe(3);
    // It asks for nothing a guest has not got, and moves nothing of the account's.
    expect(server.calls.map((call) => call.rpc)).toEqual([PULL_CATALOGUE_RPC]);
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('asks from its own watermark the next time, and never from the account’s', async () => {
    await recordPull(db, '2099-01-01T00:00:00.000Z');
    await pullCatalogue(db, guest);
    const first = await getGuestCatalogueWatermark(db);
    expect(first).not.toBeNull();

    await pullCatalogue(db, guest);

    expect(catalogueCalls().map((call) => call.args)).toEqual([firstPage(null), firstPage(first)]);
    expect(await getLastPulledAt(db)).toBe('2099-01-01T00:00:00.000Z');
  });

  it('writes the catalogue tables alone, whatever else an answer carries', async () => {
    const answering = {
      rpc: async () => ({
        data: {
          server_time: '2026-09-02T09:01:00.000Z',
          last_pulled_at: '2026-09-02T09:00:00.000Z',
          next: null,
          changes: {
            dives: [wireRow('dives', { id: 'not-mine', date: '2026-08-16' })],
            dive_sites: [wireRow('dive_sites', { id: 'shark-point', name: 'Shark Point' })],
          },
        },
        error: null,
      }),
      auth: { getSession: async () => ({ data: { session: null } }) },
    } as unknown as ProtocolClient;

    await pullCatalogue(db, answering);

    expect(await listDives(db)).toEqual([]);
    expect((await listDiveSites(db)).map((row) => row.id)).toEqual(['shark-point']);
    expect(await getGuestCatalogueWatermark(db)).toBe('2026-09-02T09:00:00.000Z');
  });

  it('moves a guest’s dive onto the survivor of a merge it delivers (§5, M2r)', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'folded', name: 'Blue Hole' }));
    await pullCatalogue(db, guest);
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded', siteName: 'Blue Hole' });

    server.tick(120_000);
    server.seed(
      'dive_sites',
      wireRow('dive_sites', { id: 'folded', name: 'Blue Hole', status: 'merged', merged_into: 'survivor', updated_at: server.now() }),
    );
    server.seed('dive_sites', wireRow('dive_sites', { id: 'survivor', name: 'Blue Hole (Gozo)', updated_at: server.now() }));
    await pullCatalogue(db, guest);

    expect((await getDive(db, dive.id))?.siteId).toBe('survivor');
  });

  it('leaves the rows and its watermark where they were when the server refuses', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'shark-point', name: 'Shark Point' }));
    server.refusal = { message: 'offline', code: 'PGRST000' };

    await expect(pullCatalogue(db, guest)).rejects.toThrow();

    expect(await listDiveSites(db)).toEqual([]);
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
  });

  /**
   * Review Focus 1: a guest signs in while a download is still on its way. The download lands after
   * the sign-in's adoption; the account's first pull must still start from nothing, and nothing
   * either download wrote may go up as this diver's.
   */
  it('cannot reach the account’s first pull or push, even when it lands after the sign-in', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'shark-point', name: 'Shark Point' }));
    await pullCatalogue(db, guest);
    const own = await createDiveSite(db, { name: 'Our Reef' }, 'pending');

    const logbook = createLocalLogbook({ db, client: () => client, exclusive: (work) => work() });
    if (!logbook.wired) throw new Error('the seam under test is not wired');
    expect((await logbook.claim({ id: server.uid, email: null })).kind).toBe('adopted');
    server.tick(120_000);
    server.seed('dive_sites', wireRow('dive_sites', { id: 'ras-mohammed', name: 'Ras Mohammed', updated_at: server.now() }));
    await pullCatalogue(db, guest);
    server.calls.length = 0;

    await syncNow(db, client);

    const pull = server.calls.find((call) => call.rpc === PULL_RPC);
    expect(pull?.args).toEqual(firstPage(null));
    const push = server.calls.find((call) => call.rpc === PUSH_RPC);
    const pushed = ((push?.args.changes ?? {}) as Record<string, { id: string }[] | undefined>).dive_sites ?? [];
    expect(pushed.map((row) => row.id)).toEqual([own.id]);
  });
});

/**
 * **A pull comes in pages (#76).** The community catalogue is thousands of places, so a phone asks
 * for a page at a time, and a download can stop between two of them — the signal goes, the app is
 * closed — and be carried on later. Both pulls share the loop, so both are driven through every case.
 */
describe.each([
  {
    name: 'a diver’s pull',
    rpc: PULL_RPC,
    pull: pullChanges,
    session: 'signedIn' as const,
    position: getPullPosition,
    recordPosition: recordPullPosition,
    watermark: getLastPulledAt,
    recordWatermark: recordPull,
  },
  {
    name: 'a guest’s download',
    rpc: PULL_CATALOGUE_RPC,
    pull: pullCatalogue,
    session: null,
    position: getGuestCataloguePosition,
    recordPosition: recordGuestCataloguePosition,
    watermark: getGuestCatalogueWatermark,
    recordWatermark: recordGuestCataloguePull,
  },
])('$name, in pages (#76)', ({ rpc, pull, session, position, recordPosition, watermark, recordWatermark }) => {
  const STAMP = '2026-09-01T00:00:00.000Z';

  /** 1,250 places, most of them stamped alike: two full pages and a half. */
  function seedCatalogue(): void {
    for (let n = 0; n < 700; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: STAMP }));
    }
    for (let n = 0; n < 550; n += 1) {
      server.seed('dive_centers', wireRow('dive_centers', { id: `c-${n}`, name: `Centre ${n}`, updated_at: STAMP }));
    }
  }

  /** The fake's client, with something to do before its n-th call (1 is the first). */
  function clientWith(before: (n: number) => void = () => undefined): ProtocolClient {
    const inner = fakeSupabaseClient(server, { session });
    let n = 0;
    return {
      ...inner,
      rpc: async (name: string, args: Record<string, unknown>) => {
        n += 1;
        before(n);
        return inner.rpc(name, args);
      },
    } as unknown as ProtocolClient;
  }

  const asked = () => server.calls.map((call) => call.args);
  const placesHere = async () =>
    (await db.select().from(diveSites)).length + (await db.select().from(diveCenters)).length;

  it('brings 1,250 places in three pages, each place once, and then asks what changed meanwhile', async () => {
    seedCatalogue();

    expect(await pull(db, clientWith())).toBe(1_250);

    expect(await placesHere()).toBe(1_250);
    expect(server.calls.map((call) => call.rpc)).toEqual([rpc, rpc, rpc, rpc]);
    expect(asked()[0]).toEqual(firstPage(null));
    expect(asked().every((args) => args.page_size === PULL_PAGE_SIZE)).toBe(true);
    const places = asked().map((args) => args.page_after);
    expect(places).toEqual([null, expect.any(String), expect.any(String), null]);
    expect(places[1]).not.toBe(places[2]);
  });

  it('asks an ordinary sync in one call', async () => {
    server.seed('dive_sites', wireRow('dive_sites', { id: 'one', name: 'One' }));
    await pull(db, clientWith());
    expect(server.calls).toHaveLength(1);
  });

  it('asks for one more page when the last one was exactly full, and ends there', async () => {
    for (let n = 0; n < PULL_PAGE_SIZE; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `s-${n}`, name: `Site ${n}`, updated_at: STAMP }));
    }
    expect(await pull(db, clientWith())).toBe(PULL_PAGE_SIZE);
    expect(asked().map((args) => args.page_after)).toEqual([null, expect.any(String), null]);
    expect(await position(db)).toBeNull();
  });

  it('asks again from the watermark of the first page, and keeps the one that answer brings', async () => {
    seedCatalogue();
    const before = Date.parse(server.now());
    /** A watermark is a minute behind its call, and the fake's clock moves a second on every one. */
    const watermarkOfCall = (n: number) => new Date(before + n * 1_000 - 60_000).toISOString();
    await pull(db, clientWith());

    expect(asked().at(-1)).toEqual(firstPage(watermarkOfCall(1)));
    expect(await watermark(db)).toBe(watermarkOfCall(4));
    expect(await position(db)).toBeNull();
  });

  it('downloads nothing again the second time', async () => {
    seedCatalogue();
    await pull(db, clientWith());
    const reached = await watermark(db);
    server.calls.length = 0;

    expect(await pull(db, clientWith())).toBe(0);
    expect(reached).not.toBeNull();
    expect(asked()).toEqual([firstPage(reached)]);
  });

  it('carries on from where it stopped, and keeps what had already landed', async () => {
    seedCatalogue();
    const cut = clientWith((n) => {
      if (n === 2) server.refusal = { message: 'the signal went', code: 'PGRST000' };
    });

    await expect(pull(db, cut)).rejects.toThrow(rpc);
    expect(await placesHere()).toBe(PULL_PAGE_SIZE);
    expect(await watermark(db)).toBeNull();
    const stopped = await position(db);
    expect(stopped).not.toBeNull();

    server.calls.length = 0;
    expect(await pull(db, clientWith())).toBe(1_250 - PULL_PAGE_SIZE);
    expect(asked().map((args) => args.page_after)).toEqual([stopped, expect.any(String), null]);
    expect(await placesHere()).toBe(1_250);
    expect(await position(db)).toBeNull();
  });

  it('asks again for a page it could not write, instead of going past it', async () => {
    seedCatalogue();
    let page = 0;
    const broken = answering((data) => {
      page += 1;
      if (page !== 2) return;
      const sites = (data.changes as Record<string, Record<string, unknown>[]>).dive_sites;
      delete sites?.[0]?.name;
    });
    await expect(pull(db, broken)).rejects.toThrow(/name/);

    await pull(db, clientWith());
    expect(await placesHere()).toBe(1_250);
  });

  it('brings what changed between the stop and the carrying on, in the pull that carries on', async () => {
    seedCatalogue();
    const began = server.now();
    const cut = clientWith((n) => {
      if (n === 3) server.refusal = { message: 'the signal went', code: 'PGRST000' };
    });
    await expect(pull(db, cut)).rejects.toThrow();

    // A week later. The download had reached the centres, so a site that changed in that week is
    // behind it: only asking again, from a watermark taken on the first page, brings the site.
    server.tick(7 * 24 * 3_600_000);
    const inBetween = new Date(Date.parse(began) + 3_600_000).toISOString();
    server.seed('dive_sites', wireRow('dive_sites', { id: 's-0', name: 'Renamed', updated_at: inBetween }));
    server.calls.length = 0;
    await pull(db, clientWith());

    expect((await listDiveSites(db)).find((row) => row.id === 's-0')?.name).toBe('Renamed');
    expect(asked().at(-1)?.page_after).toBeNull();
  });

  it('keeps what the carried-on download reached when asking again fails', async () => {
    seedCatalogue();
    const cut = clientWith((n) => {
      if (n === 3) server.refusal = { message: 'the signal went', code: 'PGRST000' };
    });
    await expect(pull(db, cut)).rejects.toThrow();

    const cutAgain = clientWith((n) => {
      if (n === 2) server.refusal = { message: 'the signal went', code: 'PGRST000' };
    });
    await expect(pull(db, cutAgain)).rejects.toThrow(rpc);
    expect(await placesHere()).toBe(1_250);
    expect(await watermark(db)).not.toBeNull();
    expect(await position(db)).toBeNull();
  });

  it('brings a place that changed while the pages came down, in the same pull', async () => {
    seedCatalogue();
    const changing = clientWith((n) => {
      if (n !== 3) return;
      server.seed('dive_sites', wireRow('dive_sites', { id: 's-1', name: 'Renamed', updated_at: server.now() }));
    });
    await pull(db, changing);
    expect((await listDiveSites(db)).find((row) => row.id === 's-1')?.name).toBe('Renamed');
  });

  it('starts over, in the same pull, from a stored place the server does not accept', async () => {
    seedCatalogue();
    await recordPosition(db, 'a place from a server of another version');

    expect(await pull(db, clientWith())).toBe(1_250);

    expect(asked()[0]?.page_after).toBe('a place from a server of another version');
    expect(asked()[1]).toEqual(firstPage(null));
    expect(await position(db)).toBeNull();
    expect(await watermark(db)).not.toBeNull();
  });

  it('starts over from nothing, not from a finished pull the refused place may not belong with', async () => {
    seedCatalogue();
    await recordWatermark(db, '2026-09-02T00:00:00.000Z');
    await recordPosition(db, 'a place of somebody else');

    // Cut off right after the refusal: the retry must not find the old watermark either.
    const cut = clientWith((n) => {
      if (n === 2) server.refusal = { message: 'the signal went', code: 'PGRST000' };
    });
    await expect(pull(db, cut)).rejects.toThrow(rpc);
    expect(await watermark(db)).toBeNull();
    expect(await position(db)).toBeNull();

    expect(await pull(db, clientWith())).toBe(1_250);
  });

  it('keeps the stored place and the watermark when the call fails for any other reason', async () => {
    seedCatalogue();
    await recordWatermark(db, '2026-09-02T00:00:00.000Z');
    await recordPosition(db, 'a place');
    for (const refusal of [
      { message: 'timeout', code: '57014' },
      { message: 'no session', code: '28000' },
      { message: 'not allowed', code: '42501' },
      { message: 'no function', code: 'PGRST202' },
      { message: 'offline' },
    ]) {
      server.refusal = refusal;
      await expect(pull(db, clientWith())).rejects.toThrow(rpc);
      expect(await position(db)).toBe('a place');
      expect(await watermark(db)).toBe('2026-09-02T00:00:00.000Z');
    }
    expect(server.calls).toHaveLength(5);
  });

  it('gives up, rather than starting over for ever, when the first page itself is refused', async () => {
    await recordPosition(db, 'a place');
    const always = {
      rpc: jest.fn(async () => ({ data: null, error: { message: 'bad', code: '22023' } })),
    };
    await expect(pull(db, always as unknown as ProtocolClient)).rejects.toThrow(rpc);
    expect(always.rpc).toHaveBeenCalledTimes(2);
  });

  /** The fake's answers, each changed on its way back. */
  function answering(change: (data: Record<string, unknown>) => void): ProtocolClient {
    const inner = clientWith();
    return {
      ...inner,
      rpc: async (name: string, args: Record<string, unknown>) => {
        const answer = (await inner.rpc(name, args)) as unknown as { data: Record<string, unknown> };
        change(answer.data);
        return answer;
      },
    } as unknown as ProtocolClient;
  }

  it('refuses an answer that does not say whether there is more', async () => {
    seedCatalogue();
    await expect(pull(db, answering((data) => delete data.next))).rejects.toThrow(/next/);
    expect(await watermark(db)).toBeNull();
    expect(await position(db)).toBeNull();
  });

  it('refuses a page that leads back to itself', async () => {
    seedCatalogue();
    let first: unknown;
    const looping = answering((data) => {
      first ??= data.next;
      data.next = first;
    });
    await expect(pull(db, looping)).rejects.toThrow(/same page/);
    expect(server.calls).toHaveLength(2);
    expect(await watermark(db)).toBeNull();
  });

  it('refuses a last page with no watermark', async () => {
    seedCatalogue();
    await expect(pull(db, answering((data) => delete data.last_pulled_at))).rejects.toThrow(/watermark/);
    expect(await watermark(db)).toBeNull();
  });

  it('follows a merge whose two halves came in different pages', async () => {
    const dive = await createDive(db, { date: '2026-08-16', siteId: 'folded', siteName: 'Blue Hole' });
    // The merged row is in the first page and the place it leads to is in the second.
    server.seed(
      'dive_sites',
      wireRow('dive_sites', { id: 'folded', name: 'Blue Hole', status: 'merged', merged_into: 'z-survivor', updated_at: STAMP }),
    );
    for (let n = 0; n < PULL_PAGE_SIZE; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `g-${n}`, name: `Site ${n}`, updated_at: STAMP }));
    }
    server.seed('dive_sites', wireRow('dive_sites', { id: 'z-survivor', name: 'Blue Hole (Gozo)', updated_at: STAMP }));

    await pull(db, clientWith());

    expect((await getDive(db, dive.id))?.siteId).toBe('z-survivor');
  });
});

describe('whose unfinished download it is (#76)', () => {
  it('starts over for another account, so none of their older dives are skipped', async () => {
    // The first account finished a pull once, so its watermark is on the phone too.
    await pullChanges(db, client);
    expect(await getLastPulledAt(db)).not.toBeNull();
    server.tick(24 * 3_600_000);
    const later = server.now();
    for (let n = 0; n < PULL_PAGE_SIZE + 1; n += 1) {
      server.seed('dives', wireRow('dives', { id: `d-${n}`, updated_at: later }));
    }
    const cut = new Error('the app was closed');
    const inner = fakeSupabaseClient(server);
    let n = 0;
    const closing = {
      ...inner,
      rpc: async (name: string, args: Record<string, unknown>) => {
        n += 1;
        if (n === 2) throw cut;
        return inner.rpc(name, args);
      },
    } as unknown as ProtocolClient;
    await expect(pullChanges(db, closing)).rejects.toThrow('the app was closed');

    server.uid = '22222222-2222-7222-8222-222222222222';
    server.seed('dives', wireRow('dives', { id: 'a-first', updated_at: '2020-01-01T00:00:00.000Z' }));
    await pullChanges(db, client);

    expect((await getDive(db, 'a-first'))?.id).toBe('a-first');
  });

  it('never carries a guest’s download on as a diver’s', async () => {
    await recordGuestCataloguePosition(db, 'where the guest got to');
    await pullChanges(db, client);
    expect(server.calls.map((call) => call.args.page_after)).toEqual([null]);
    expect(await getGuestCataloguePosition(db)).toBe('where the guest got to');
  });
});

/**
 * **A merge must not move an old copy of a dive (#76, review of PR #111).** The dives are in the first
 * page and the places in later ones, so a merge can be in an answer that is newer than the dive beside
 * it. Moving the dive marks it as changed here, and then the newer copy would be refused and the old
 * one sent back over it — on this phone and on the server.
 */
describe('a merge that is newer than the dives beside it (#76)', () => {
  const STAMP = '2026-09-01T00:00:00.000Z';
  const merged = (stamp: string) =>
    wireRow('dive_sites', { id: 'a-folded', name: 'Blue Hole', status: 'merged', merged_into: 'z-survivor', updated_at: stamp });
  const dive = (notes: string, stamp: string) =>
    wireRow('dives', { id: 'd1', site_id: 'a-folded', site_name: 'Blue Hole', notes, updated_at: stamp });

  /** One dive at a place, and places enough for two pages: the dive and that place are on the first. */
  function seedLogbook(): void {
    server.seed('dives', dive('old', STAMP));
    server.seed('dive_sites', wireRow('dive_sites', { id: 'a-folded', name: 'Blue Hole', updated_at: STAMP }));
    for (let n = 0; n < PULL_PAGE_SIZE + 50; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `g-${n}`, name: `Site ${n}`, updated_at: STAMP }));
    }
    server.seed('dive_sites', wireRow('dive_sites', { id: 'z-survivor', name: 'Blue Hole (Gozo)', updated_at: STAMP }));
  }

  /** On another device the dive gets new notes, and an admin merges its place. */
  function elsewhere(): void {
    server.seed('dives', dive('new', server.now()));
    server.seed('dive_sites', merged(server.now()));
  }

  /** The fake's client, with something to do before its n-th pull (1 is the first). */
  function clientWith(before: (n: number) => void): ProtocolClient {
    const inner = fakeSupabaseClient(server);
    let n = 0;
    return {
      ...inner,
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === PULL_RPC) before((n += 1));
        return inner.rpc(name, args);
      },
    } as unknown as ProtocolClient;
  }

  const closedBeforePage = (page: number) =>
    clientWith((n) => {
      if (n === page) throw new Error('the app was closed');
    });

  async function expectTheNewDiveEverywhere(): Promise<void> {
    expect(await getDive(db, 'd1')).toMatchObject({ notes: 'new', siteId: 'z-survivor' });
    expect(server.row('dives', 'd1')).toMatchObject({ notes: 'new', site_id: 'z-survivor' });
  }

  it('keeps the newer dive when a carried-on download brings the merge first', async () => {
    seedLogbook();
    await expect(syncNow(db, closedBeforePage(2))).rejects.toThrow('the app was closed');
    server.tick(24 * 3_600_000);
    elsewhere();
    server.tick(120_000);

    await syncNow(db, client);
    await syncNow(db, client);

    await expectTheNewDiveEverywhere();
  });

  it('keeps the newer dive when both changed between two pages of one download', async () => {
    seedLogbook();
    const slow = clientWith((n) => {
      if (n !== 2) return;
      server.tick(3_600_000);
      elsewhere();
      server.tick(120_000);
    });

    await syncNow(db, slow);
    await syncNow(db, client);

    await expectTheNewDiveEverywhere();
  });

  it('moves nothing while asking again takes pages too, and follows the merge on the next pull', async () => {
    seedLogbook();
    await expect(syncNow(db, closedBeforePage(2))).rejects.toThrow('the app was closed');
    server.tick(24 * 3_600_000);
    server.seed('dive_sites', merged(server.now()));
    // A load in between: what is asked again for is two pages as well, and the dive changes after the
    // first of them.
    for (let n = 0; n < PULL_PAGE_SIZE + 50; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `n-${n}`, name: `New ${n}`, updated_at: server.now() }));
    }
    const later = clientWith((n) => {
      if (n !== 3) return;
      server.tick(3_600_000);
      server.seed('dives', dive('new', server.now()));
      server.tick(120_000);
    });

    await syncNow(db, later);
    expect(await pendingDives(db, FIRST_PAGE)).toEqual([]);

    await syncNow(db, client);
    await syncNow(db, client);
    await expectTheNewDiveEverywhere();
  });

  it('asks again only once, however many pages the second answer takes', async () => {
    seedLogbook();
    const everything = clientWith(() => undefined);
    // Everything was changed within the last minute, so every answer brings all of it again.
    for (let n = 0; n < PULL_PAGE_SIZE + 50; n += 1) {
      server.seed('dive_sites', wireRow('dive_sites', { id: `g-${n}`, name: `Site ${n}`, updated_at: server.now() }));
    }
    await syncNow(db, everything);
    expect(server.calls.filter((call) => call.rpc === PULL_RPC).map((call) => call.args.page_after)).toEqual([
      null,
      expect.any(String),
      null,
      expect.any(String),
    ]);
  });
});

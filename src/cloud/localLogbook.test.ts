import { eq, getTableName } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';

import {
  applyPulledDiveSites,
  createDiveCenter,
  createDiveSite,
  listDiveCenters,
  listDiveSites,
  pendingDiveCenters,
  pendingDiveSites,
  type PulledSite,
} from '../db/catalogue';
import type { PushableTable, PushPage } from '../db/dirty';
import { createCertification, listCertifications } from '../db/certifications';
import { createDive, listDives, softDeleteDive } from '../db/dives';
import { createGearItem, listGearItems } from '../db/gearItems';
import { getOwnVersion, saveOwnChanges } from '../db/placeVersions';
import {
  certifications,
  diveCenters,
  diveRegions,
  diveSites,
  dives,
  gearItems,
  placeVersions,
  settings,
} from '../db/schema';
import {
  forgetPull,
  getLastPulledAt,
  getLogbookOwner,
  recordLogbookOwner,
  recordPull,
  recordStartOverOwed,
} from '../db/syncState';
import { queuedReports, queueReport } from '../db/reportQueue';
import { countQueuedSuggestions, queueSuggestion } from '../db/suggestionQueue';
import {
  divesBeforeQuery,
  readDivesBefore,
  readOpenFormGroups,
  readTrusted,
  readUnitSystem,
  openFormGroupsQuery,
  setDivesBefore,
  setOpenFormGroups,
  setTrusted,
  setUnitSystem,
  trustedQuery,
  unitSystemQuery,
} from '../db/settings';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeRequest, fakeSupabaseClient, FakeSyncServer, type ProtocolClient } from '../testing/fakeSyncServer';
import { accountChanged, deleteAccount, deleteAccountFailed, startOver, startOverUnpushed } from './auth';
import { createLocalLogbook, localLogbook, type LocalLogbook } from './localLogbook';
import { countUnsyncedRows, fromWireRow, pullChanges, pushPendingRows, syncNow } from './sync';

/** The first page of a push set, big enough for any test here that reads one directly. */
const FIRST_PAGE: PushPage = { after: null, size: 100 };

/**
 * **§7.4's two effects of an account on a device: the adoption, and the erase that is "the one
 * destructive action in v1".**
 *
 * **No round trip has ever been performed from this repository** — see `cloud/sync.test.ts` for
 * what that means and what these tests therefore do and do not prove. The database here is
 * real; the server is `src/testing/fakeSyncServer.ts`.
 *
 * The failure this file exists for is not silent, it is loud and permanent: a wipe that ran on
 * a device holding rows the account has never received is a diver's logbook destroyed, under a
 * confirmation dialog that had just promised the opposite. Everything below is aimed at the one
 * rule that prevents it — **sign-out pushes first, and refuses if anything is still dirty** —
 * and, as much, at the rule being a *check* rather than a promise: the refusal is decided by
 * counting flags in SQLite, never by believing what the push said about itself.
 */

let db: TestDb;
let server: FakeSyncServer;
let client: ProtocolClient;

beforeEach(() => {
  db = createTestDb();
  server = new FakeSyncServer();
  client = fakeSupabaseClient(server) as unknown as ProtocolClient;
});

/**
 * The seam over the real database and the fake server.
 *
 * `exclusive` is §7.5's engine lock (`cloud/syncEngine.ts`'s `runExclusive`), and the default
 * here is a pass-through that **records that it was entered** — so every wipe below is running
 * inside it, and one test can say so out loud rather than every test assuming it. `over.hold`
 * replaces it with a lock that never grants, which is how "the erase waits for the lock" is
 * proved rather than read.
 */
let lockedRuns: number;

beforeEach(() => {
  lockedRuns = 0;
});

function seam(over: { client?: ProtocolClient | null; hold?: boolean } = {}): LocalLogbook {
  const backend = 'client' in over ? over.client ?? null : client;
  return createLocalLogbook({
    db,
    client: () => backend,
    exclusive: (work) => {
      lockedRuns += 1;
      if (over.hold === true) return new Promise<never>(() => {});
      return work();
    },
  });
}

function wired(logbook: LocalLogbook) {
  if (!logbook.wired) throw new Error('the seam under test is not wired');
  return logbook;
}

async function flags(table: PushableTable): Promise<boolean[]> {
  const rows = await db.select({ dirty: table.dirty }).from(table);
  return rows.map((row) => row.dirty === true);
}

async function clocks(table: PushableTable): Promise<unknown[]> {
  const rows = await db.select({ updatedAt: table.updatedAt }).from(table);
  return rows.map((row) => row.updatedAt);
}

/**
 * A device with something of every kind on it, **all of it already sent** — which is what makes
 * it a fair starting point for a wipe: the interesting refusals below each add exactly one thing
 * the server has not seen, so the count they refuse over can only be that one thing.
 */
async function aSyncedLogbook() {
  const dive = await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
  const card = await createCertification(db, { agency: 'PADI', course: 'Rescue Diver' });
  const kit = await createGearItem(db, { name: 'Apeks MTX', type: 'regulator' });
  const site = await createDiveSite(db, { name: 'Blue Hole', latitude: 36.05, longitude: 14.19 }, 'pending');
  const centre = await createDiveCenter(db, { name: 'Emperor', latitude: 27.25, longitude: 33.82 }, 'pending');
  await saveOwnChanges(db, 'site', site.id, { name: 'Blue Hole 2' }, site);
  await pushPendingRows(db, client);
  expect(await countUnsyncedRows(db)).toBe(0);

  await setUnitSystem(db, 'imperial');
  await setOpenFormGroups(db, { conditions: true });
  await setDivesBefore(db, 247);
  await recordPull(db, '2026-09-02T08:59:00.000Z');
  return { dive, card, kit, site, centre };
}

/**
 * §7.4's adoption as a guest's first sign-in reaches it since #115: the claim, on a logbook that no
 * account has named or downloaded — so the account's watermark a fixture recorded goes first.
 */
async function adopt(): Promise<number> {
  await forgetPull(db);
  const outcome = await wired(seam()).claim({ id: 'user-a', email: 'jana@example.com' });
  if (outcome.kind !== 'adopted') throw new Error(`expected an adoption, got ${outcome.kind}`);
  return outcome.dives;
}

/** Every table §7.4's erase visits, read from `SYNCED_TABLES` rather than listed — so a table
 * added to the protocol and left out of `adopt` or `wipe` fails here rather than being one
 * more thing a signed-out phone quietly keeps. */
const SYNCED = [dives, certifications, gearItems, placeVersions, diveSites, diveCenters];

describe('adopt — §7.4’s "every local row is marked dirty and pushed"', () => {
  /**
   * Since #115 the claim adopts only a guest's logbook, and a guest's personal rows are flagged from
   * the moment they are written — so a clean one is a row the server has seen, and a logbook that
   * holds one came through an account, whether or not its watermark is still there (`forgetPull`
   * deletes it when the server refuses a stored position, #76). Adopting it would mark rows the
   * account has already, and push them over newer edits (review of PR #128).
   */
  it('takes a logbook whose rows went through an account for that account’s, watermark or none (#115)', async () => {
    await aSyncedLogbook();
    await forgetPull(db);

    expect(await wired(seam()).claim({ id: 'user-a', email: 'jana@example.com' })).toEqual({ kind: 'same' });

    for (const table of SYNCED) {
      expect(`${getTableName(table)}: ${JSON.stringify(await flags(table))}`).toBe(`${getTableName(table)}: [false]`);
    }
    // Floored, so a `SYNCED` that lost its members could not make the loop above pass by
    // having nothing to iterate.
    expect(SYNCED.length).toBe(6);
  });

  /**
   * **#28's failing-first test.** A guest's phone now holds the community catalogue — downloaded,
   * found by a live search, or offered by *Did you mean* — beside the places the guest created. The
   * first sign-in must send the guest's own places and nothing else: a community place pushed back
   * would be this diver claiming it, and `push_changes` (one transaction) refuses an update to a
   * place somebody else created, so every sync after it would fail.
   */
  it('leaves the community catalogue clean, so a sign-in pushes only the guest\'s own places (#28)', async () => {
    // Two community places reach the phone the two ways the server sends them: a pull…
    server.seed('dive_sites', { id: '0193f0a0-0000-7000-8000-00000000c001', name: 'Shark Point' });
    server.seed('dive_centers', { id: '0193f0a0-0000-7000-8000-00000000c002', name: 'Emperor' });
    await pullChanges(db, client);
    // …and a search answer (`cloud/searchCatalogue.ts` writes these through the same reader).
    const searched = server.seed('dive_sites', { id: '0193f0a0-0000-7000-8000-00000000c003', name: 'Ras Mohammed' });
    await applyPulledDiveSites(db, [fromWireRow(diveSites, searched) as unknown as PulledSite]);
    // The guest's own two, created on the phone.
    const ownSite = await createDiveSite(db, { name: 'Our Reef' }, 'pending');
    const ownCentre = await createDiveCenter(db, { name: 'Our Shop' }, 'pending');
    expect((await listDiveSites(db)).length).toBe(3);

    await adopt();

    expect((await pendingDiveSites(db, FIRST_PAGE)).map((row) => row.id)).toEqual([ownSite.id]);
    expect((await pendingDiveCenters(db, FIRST_PAGE)).map((row) => row.id)).toEqual([ownCentre.id]);

    // And what actually goes up at the first sync is exactly those two.
    server.calls.length = 0;
    await pushPendingRows(db, client);
    const push = server.calls.find((call) => call.rpc === 'push_changes');
    const changes = (push?.args.changes ?? {}) as Record<string, { id: string }[] | undefined>;
    expect((changes.dive_sites ?? []).map((row) => row.id)).toEqual([ownSite.id]);
    expect((changes.dive_centers ?? []).map((row) => row.id)).toEqual([ownCentre.id]);
  });

  /**
   * §7.4: "Nothing on the client changes at sign-in but the dirty flags." Advancing
   * `updated_at` here would be this device claiming a write it did not make, and §6's
   * last-write-wins would then let a sign-in beat a real edit made on the diver's other phone a
   * moment earlier — silently, and on every row at once.
   */
  it('moves no clock at all', async () => {
    // A guest's logbook, which is the one a sign-in adopts (#115): something of every kind, unsent.
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    await createCertification(db, { agency: 'PADI', course: 'Rescue Diver' });
    await createGearItem(db, { name: 'Apeks MTX', type: 'regulator' });
    await createDiveSite(db, { name: 'Blue Hole', latitude: 36.05, longitude: 14.19 }, 'pending');
    await createDiveCenter(db, { name: 'Emperor', latitude: 27.25, longitude: 33.82 }, 'pending');
    const before = {
      dives: await clocks(dives),
      cards: await clocks(certifications),
      gear: await clocks(gearItems),
      sites: await clocks(diveSites),
      centres: await clocks(diveCenters),
    };
    expect(before.dives.length).toBe(1);

    await adopt();

    expect(await clocks(dives)).toEqual(before.dives);
    expect(await clocks(certifications)).toEqual(before.cards);
    expect(await clocks(gearItems)).toEqual(before.gear);
    expect(await clocks(diveSites)).toEqual(before.sites);
    expect(await clocks(diveCenters)).toEqual(before.centres);
  });

  /**
   * §7.4's sentence is "4 dives from this phone were added to your logbook", and a diver counts
   * dives they can see. The flagging and the count deliberately disagree: a deleted dive travels
   * as a row (its tombstone has to reach the account) and is not something the diver added.
   */
  it('counts the dives a diver would count, and flags more rows than it counts', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDive(db, { date: '2026-08-17' });
    const deleted = await createDive(db, { date: '2026-08-18' });
    await softDeleteDive(db, deleted.id);
    await createCertification(db, { agency: 'PADI' });
    await createGearItem(db, { name: 'Apeks MTX' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    expect(await adopt()).toBe(2);

    // …and the tombstone is flagged all the same, or the deletion never leaves the phone.
    expect((await flags(dives)).filter(Boolean).length).toBe(3);
    expect(await flags(certifications)).toEqual([true]);
    expect(await flags(gearItems)).toEqual([true]);
    expect(await flags(diveSites)).toEqual([true]);
  });

  it('says nothing on a fresh phone rather than saying nought', async () => {
    expect(await adopt()).toBe(0);
  });
});

describe('claim — #115’s comparison, held under the engine’s lock', () => {
  it('takes the sync engine’s lock, once, around the whole of itself', async () => {
    expect(lockedRuns).toBe(0);
    await wired(seam()).claim({ id: 'user-a', email: null });
    expect(lockedRuns).toBe(1);
  });

  it('looks at nothing and erases nothing while the lock is held elsewhere', async () => {
    await createDive(db, { date: '2026-08-16' });
    let settled = false;
    void wired(seam({ hold: true }))
      .claim({ id: 'user-a', email: null })
      .then(() => {
        settled = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(settled).toBe(false);
    expect(await getLogbookOwner(db)).toBeNull();
    expect((await listDives(db)).length).toBe(1);
  });
});

/** #55: the diver's own versions of public places travel with the logbook, so each act that handles the
 * logbook handles them. */
describe('the diver’s own versions of places (#55)', () => {
  const ACCOUNT = '11111111-1111-7111-8111-111111111111';

  async function aPublicSite() {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await pullChanges(db, client);
    const site = (await listDiveSites(db)).find((row) => row.id === 'public-site');
    if (site === undefined) throw new Error('the public site did not arrive');
    return site;
  }

  it('start over tombstones versions, and the server holds the deletion', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    expect(server.row('place_versions', site.id)?.deleted_at).toBeNull();

    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: true });

    expect(server.row('place_versions', site.id)?.deleted_at).not.toBeNull();
    expect(server.row('place_versions', site.id)?.fields).toEqual({ name: 'Kotelna 2' });
    expect(await db.select().from(placeVersions)).toEqual([]);
  });

  it('sign-out erases them, and refuses while one is owed and cannot be sent', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    server.refusal = { message: 'fetch failed' };

    expect(await wired(seam()).wipe()).toEqual({ done: false, pending: 1 });
    expect(await getOwnVersion(db, site.id)).not.toBeNull();

    expect(await wired(seam()).wipe()).toEqual({ done: true });
    expect(server.row('place_versions', site.id)?.fields).toEqual({ name: 'Kotelna 2' });
    expect(await db.select().from(placeVersions)).toEqual([]);
  });

  it('the ungated erase takes them too, without pushing', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    server.calls.length = 0;

    await wired(seam()).erase();

    expect(server.calls).toEqual([]);
    expect(await db.select().from(placeVersions)).toEqual([]);
  });

  it('account deletion takes the diver’s versions with it', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    server.seed('place_versions', {
      id: site.id, user_id: 'someone-else', kind: 'site', fields: { name: 'Theirs' }, waiting: {},
    });

    await deleteAccount(client, seam(), server.uid);

    expect(server.rows('place_versions').map((row) => row.user_id)).toEqual(['someone-else']);
  });

  it('a guest’s version is adopted at sign-in without moving its clock', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    const before = await clocks(placeVersions);

    await adopt();

    expect(await flags(placeVersions)).toEqual([true]);
    expect(await clocks(placeVersions)).toEqual(before);
  });

  /** #115's rule for a logbook nobody named: a clean personal row came through an account, and a
   * version is one (`cloud/claim.ts`' `PERSONAL_TABLES`), so the sign-in marks nothing. */
  it('a clean version says the logbook came through an account, so a sign-in adopts nothing (#115)', async () => {
    const site = await aPublicSite();
    await saveOwnChanges(db, 'site', site.id, { name: 'Kotelna 2' }, site);
    await pushPendingRows(db, client);
    await forgetPull(db);
    expect(await flags(placeVersions)).toEqual([false]);

    expect(await wired(seam()).claim({ id: 'user-a', email: 'jana@example.com' })).toEqual({ kind: 'same' });

    expect(await flags(placeVersions)).toEqual([false]);
  });

  it('a guest’s versions are adopted at sign-in and replace the account’s version of the same place', async () => {
    const site = await aPublicSite();
    // The account already holds a version of this place, from another phone.
    server.seed('place_versions', {
      id: site.id, user_id: ACCOUNT, kind: 'site', fields: { description: 'From the account' }, waiting: {},
    });
    await saveOwnChanges(db, 'site', site.id, { name: 'Guest name' }, site);

    await adopt();
    expect(await flags(placeVersions)).toEqual([true]);
    await pushPendingRows(db, client);

    expect(server.rows('place_versions').filter((row) => row.id === site.id)).toHaveLength(1);
    expect(server.row('place_versions', site.id)?.fields).toEqual({ name: 'Guest name' });
    expect(await flags(placeVersions)).toEqual([false]);
  });
});

describe('wipe — §7.4’s erase, and the rule that gates it', () => {
  it('pushes what this device owes before it looks at anything', async () => {
    await createDive(db, { date: '2026-08-16' });
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(server.calls.map((call) => call.rpc)).toEqual(['push_changes']);
    expect(server.rows('dives').length).toBe(1);
    expect(server.rows('dive_sites').length).toBe(1);
    expect(await listDives(db)).toEqual([]);
  });

  /** #54: a suggestion waiting on the phone is something the server has not got, so it counts as owed. */
  it('sends a waiting suggestion before it counts, and erases once it is filed', async () => {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: { name: 'Kotelna 2' }, note: null });

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(server.edits('site')).toHaveLength(1);
    expect(await countQueuedSuggestions(db)).toBe(0);
  });

  it('sign-out refuses while one waits and cannot be sent', async () => {
    server.seed('dive_sites', { id: 'public-site', name: 'Kotelna', status: 'active', created_by: 'someone-else' });
    await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: { name: 'Kotelna 2' }, note: null });
    server.refusal = { message: 'fetch failed' };

    expect(await wired(seam()).wipe()).toEqual({ done: false, pending: 1 });

    expect(await countQueuedSuggestions(db)).toBe(1);
  });

  /** #57: a report is the diver's word about someone else's text, not part of their logbook. */
  it('sign-out is not held by a queued report that cannot be sent', async () => {
    await queueReport(db, { kind: 'site', placeId: 'public-site', reason: 'spam', note: null });
    server.refusal = { message: 'fetch failed' };

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(await queuedReports(db)).toEqual([]);
  });

  it('sign-out sends a queued report first, when it can', async () => {
    await queueReport(db, { kind: 'site', placeId: 'public-site', reason: 'spam', note: null });

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(server.calls.map((call) => call.rpc)).toContain('report_place');
  });

  it('a queued report is not counted as unsynced', async () => {
    await queueReport(db, { kind: 'site', placeId: 'public-site', reason: 'spam', note: null });
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('the erase empties the queue with the rest', async () => {
    await queueSuggestion(db, { kind: 'site', placeId: 'public-site', fields: {}, note: 'x' });

    await wired(seam()).erase();

    expect(await countQueuedSuggestions(db)).toBe(0);
  });

  /**
   * **The whole rule, in the case it exists for.** A diver on a boat: the push cannot happen,
   * the dive has reached nobody, and the dialog in front of this control promised the logbook
   * would come back on the next sign-in. It refuses, and nothing is touched.
   */
  it('refuses, and erases nothing at all, when the push could not happen', async () => {
    const { dive } = await aSyncedLogbook();
    await createDive(db, { date: '2026-08-19', notes: 'logged on the boat' });
    server.refusal = { message: 'fetch failed' };

    expect(await wired(seam()).wipe()).toEqual({ done: false, pending: 1 });

    expect((await listDives(db)).length).toBe(2);
    expect((await listDives(db)).map((row) => row.id)).toContain(dive.id);
    expect((await listCertifications(db)).length).toBe(1);
    expect((await listGearItems(db)).length).toBe(1);
    expect((await listDiveSites(db)).length).toBe(1);
    expect((await listDiveCenters(db)).length).toBe(1);
    expect(await getLastPulledAt(db)).toBe('2026-09-02T08:59:00.000Z');
    expect(readDivesBefore(await divesBeforeQuery(db))).toBe(247);
  });

  /**
   * **The refusal is a check, not a promise.** This push *succeeds* — no error, no throw — and
   * simply stores nothing, which is what a server silently dropping a row looks like from here.
   * A wipe gated on "did the push report success" erases the logbook; a wipe gated on the flags
   * themselves refuses. That difference is the reason `countUnsyncedRows` reads the database.
   */
  it('refuses even when the push said it worked, because it counts the rows and not the answer', async () => {
    await createDive(db, { date: '2026-08-16' });
    let asked = 0;
    const forgetful = {
      ...client,
      rpc: () =>
        fakeRequest(async () => {
          asked += 1;
          return { data: { server_time: server.now(), changes: {} }, error: null };
        }),
    } as unknown as ProtocolClient;

    expect(await wired(seam({ client: forgetful })).wipe()).toEqual({ done: false, pending: 1 });
    expect(asked).toBe(1);
    expect((await listDives(db)).length).toBe(1);
  });

  /**
   * **The push is for the account the logbook belongs to, whoever is signed in by then** (#186). In a
   * browser another tab can sign somebody else in (#173). Sent for them, the dive would be stored as
   * theirs, its flag cleared, and the erase let through.
   */
  it('sends nothing for another account that has signed in meanwhile, and refuses', async () => {
    await aSyncedLogbook();
    await recordLogbookOwner(db, { id: server.uid, email: null });
    await createDive(db, { date: '2026-08-19' });
    const before = server.calls.length;
    server.uid = '22222222-2222-7222-8222-222222222222';

    expect(await wired(seam()).wipe()).toEqual({ done: false, pending: 1 });

    expect(server.calls.slice(before)).toEqual([]);
    expect((await listDives(db)).length).toBe(2);
  });

  /** A sign-in whose claim failed leaves a logbook with no name on it, and its diver can still leave. */
  it('sends a logbook nobody has claimed yet to the account that is signed in', async () => {
    const dive = await createDive(db, { date: '2026-08-16' });
    expect(await getLogbookOwner(db)).toBeNull();

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(server.row('dives', dive.id)?.user_id).toBe(server.uid);
  });

  /** A build with no backend cannot push, so it cannot have sent anything — and the check reads
   * exactly the same, which is the point of it being a count rather than a conversation. */
  it('refuses on a build with no backend at all, rather than assuming there was nothing to send', async () => {
    await createDive(db, { date: '2026-08-16' });

    expect(await wired(seam({ client: null })).wipe()).toEqual({ done: false, pending: 1 });
    expect((await listDives(db)).length).toBe(1);
  });

  it('erases every synced table and the watermark', async () => {
    await aSyncedLogbook();

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(await listDives(db)).toEqual([]);
    // §8 counts a card number as personal data on the server (M3b), so a signed-out phone
    // holding one is exactly the state §7.4's erase exists to prevent.
    expect(await listCertifications(db)).toEqual([]);
    expect(await listGearItems(db)).toEqual([]);
    expect(await listDiveSites(db)).toEqual([]);
    expect(await listDiveCenters(db)).toEqual([]);
    // Read past every repository as well, so a wipe that emptied only the LIVE rows — leaving
    // a tombstone behind for the next account to push — could not pass on the reads above.
    for (const table of SYNCED) {
      expect(`${getTableName(table)}: ${String((await db.select().from(table)).length)}`).toBe(
        `${getTableName(table)}: 0`,
      );
    }
    // §7.4, and M2d recorded this as the one that is not optional: a watermark from the account
    // that left makes the next account's first pull start from a moment it has never seen, and
    // everything older is skipped on that device for ever.
    expect(await getLastPulledAt(db)).toBeNull();
  });

  /**
   * §7.4: "`settings` **stays** — units, locale and the form-group memory are things this diver
   * set on this device and re-asking would be hostile — with `dives_before` the one exception,
   * because §6 syncs it to the profile and leaving it would hand the next account a wrong
   * pre-Ponor number that shifts every dive number after it (§2.5)."
   */
  it('keeps what the diver set on this device, and takes only dives_before', async () => {
    await aSyncedLogbook();

    await wired(seam()).wipe();

    expect(readUnitSystem(await unitSystemQuery(db))).toBe('imperial');
    expect(readOpenFormGroups(await openFormGroupsQuery(db))).toEqual({ conditions: true });
    expect(readDivesBefore(await divesBeforeQuery(db))).toBeNull();
    // And it is a keyed delete rather than a cleared table: two keys survive, one goes.
    expect((await db.select().from(settings)).length).toBe(2);
    expect(await db.select().from(settings).where(eq(settings.key, 'dives_before'))).toEqual([]);
  });

  /** #54: a standing belongs to the account, so the next sign-in starts from "not trusted". */
  it('signing out forgets it', async () => {
    await aSyncedLogbook();
    await setTrusted(db, true);

    await wired(seam()).wipe();

    expect(readTrusted(await trustedQuery(db))).toBe(false);
    expect(await db.select().from(settings).where(eq(settings.key, 'trusted'))).toEqual([]);
  });

  /**
   * The catalogue is the least obvious of the four tables (§7.4) and the reason is a
   * correctness one rather than tidiness: `adopt` flags **every** row of these tables, so a
   * pulled site left behind by one diver is a site the next diver's first push claims
   * authorship of.
   */
  it('takes the community catalogue with it, pulled rows included', async () => {
    // A row that arrived by pull rather than being created here — the case §7.4 calls the least
    // obvious of the four tables, and the one a reader is most likely to want to keep.
    server.seed('dive_sites', { id: 's-community', name: 'Blue Hole', status: 'active' });
    server.seed('dive_centers', { id: 'c-community', name: 'Emperor', status: 'active' });
    await pullChanges(db, client);
    expect((await listDiveSites(db)).length).toBe(1);
    expect((await listDiveCenters(db)).length).toBe(1);
    expect(await countUnsyncedRows(db)).toBe(0);

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(await listDiveSites(db)).toEqual([]);
    expect(await listDiveCenters(db)).toEqual([]);
  });

  it('takes the region list with it, as it takes the catalogue (#91)', async () => {
    server.seed('dive_regions', { id: 'r1', name: 'Red Sea', countries: ['EG'] });
    await pullChanges(db, client);
    expect(await db.select().from(diveRegions)).toHaveLength(1);

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(await db.select().from(diveRegions)).toEqual([]);
  });

  it('is happy to wipe a device that never had anything on it', async () => {
    expect(await wired(seam()).wipe()).toEqual({ done: true });
    expect(await listDives(db)).toEqual([]);
  });

  /**
   * **The erase runs inside §7.5's engine lock, and every wipe above proves it by running at
   * all** — the `exclusive` those seams are built with counts its entries, and if `wipe` stopped
   * going through it that count would be zero while everything else still passed.
   *
   * The reason it has to is M2h's, not M2g's: until triggers existed, nothing in the running app
   * could sync while a diver was signing out. Now a foreground, a save window or a retry can
   * land mid-erase, and the one that lands between the delete and `auth.signOut()` puts the
   * whole logbook back on a device that is leaving the account — §7.4's "the only way a second
   * account could ever see them", produced by the feature meant to keep the logbook safe.
   */
  it('takes the sync engine’s lock, once, around the whole of itself', async () => {
    await createDive(db, { date: '2026-08-16' });

    expect(lockedRuns).toBe(0);
    expect(await wired(seam()).wipe()).toEqual({ done: true });
    expect(lockedRuns).toBe(1);
  });

  /**
   * **And it is genuinely *inside* the lock rather than merely beside it.** The lock here never
   * grants, so a wipe that had taken it would do nothing whatever; one that had not would push
   * and erase regardless, and this is the only way to tell those apart from outside.
   *
   * The push is checked as well as the erase, because the whole of the wipe is what has to be
   * held: a cycle overlapping the push is the double-push the engine exists to prevent, and one
   * overlapping the count would have the gate read flags a concurrent push was clearing.
   */
  it('does nothing at all — not even the push — while the lock is held elsewhere', async () => {
    await createDive(db, { date: '2026-08-16' });

    let settled = false;
    void wired(seam({ hold: true }))
      .wipe()
      .then(() => {
        settled = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(settled).toBe(false);
    expect(server.calls).toEqual([]);
    expect((await listDives(db)).length).toBe(1);
  });
});

describe('startOver — §7.4’s "wipes this device AND the account’s data"', () => {
  /**
   * **The assertion this whole describe exists for, and the one an empty logbook could never
   * make**: the account's copy of the dive comes back carrying a `deleted_at`.
   *
   * §7.4 decides the mechanism and states the failure it is avoiding — "a hard delete on the
   * server leaves a second device holding rows it believes are unsynced, and its next push puts
   * the whole logbook back. A tombstone is the only form of deletion §7 can carry to a device
   * that was not there." So what has to be true is not "the phone is empty", which a local
   * delete achieves on its own; it is that **the deletion reached the server as a row**.
   *
   * Read off the fake server rather than off the local database, deliberately. Everything local
   * is erased by the last step, so a local assertion here can only ever say the erase ran.
   */
  it('sends a tombstone for every personal row before it erases anything', async () => {
    await aSyncedLogbook();

    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: true });

    for (const table of ['dives', 'certifications', 'gear_items'] as const) {
      const rows = server.rows(table);
      expect(`${table}: ${String(rows.length)}`).toBe(`${table}: 1`);
      expect(`${table}: ${String(rows[0]?.deleted_at)}`).not.toBe(`${table}: null`);
    }
    // …and the device is empty afterwards, tombstones included: the hard delete is the last
    // step and it runs over the rows the push has just had acknowledged.
    for (const table of SYNCED) {
      expect(`${getTableName(table)}: ${String((await db.select().from(table)).length)}`).toBe(
        `${getTableName(table)}: 0`,
      );
    }
  });

  /**
   * **§7.4 and §5: "community rows are not included."** A site or centre the diver contributed
   * belongs to everyone who has dived it, and other divers' dives point at it — `delete_account`
   * severs authorship for the same reason, and start over does the same by leaving the row alone.
   *
   * Asserted on the server's copy, which is the only place the distinction survives: the local
   * catalogue is erased either way, so a device-side check would pass over a start over that had
   * tombstoned the whole community catalogue and pushed it.
   */
  it('leaves the sites and centres this diver contributed standing on the server', async () => {
    await aSyncedLogbook();

    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: true });

    for (const table of ['dive_sites', 'dive_centers'] as const) {
      const rows = server.rows(table);
      expect(`${table}: ${String(rows.length)}`).toBe(`${table}: 1`);
      expect(`${table}: ${String(rows[0]?.deleted_at)}`).toBe(`${table}: null`);
    }
  });

  /**
   * **The wipe cannot come first, stated as the failure it produces.** A start over that erased
   * locally before the tombstones had gone up would destroy the very rows that carry the
   * deletion — so the account would keep a full logbook and the next pull would hand it back.
   *
   * The test is what the *account* holds afterwards, because that is where the two orders
   * differ: both leave this device empty.
   */
  it('leaves nothing live in the account, which is what an erase-first order would have', async () => {
    const { dive } = await aSyncedLogbook();
    // A second device's view of the same account: everything the server would deliver to a
    // phone that was not here when this happened.
    expect(server.row('dives', dive.id)?.deleted_at).toBeNull();

    await wired(seam()).startOver({ id: server.uid, email: server.email });

    expect(server.row('dives', dive.id)?.deleted_at).not.toBeNull();
  });

  /**
   * **The gate, in the case it exists for**, and it is the same gate sign-out takes: a diver
   * whose tombstones cannot be sent. What is refused is the *hard delete* — and what stands is
   * the deletion itself, written, flagged, and hidden from every read.
   *
   * That is not a half-finished erase, it is §7.2's own rule ("a tombstone is applied, not
   * deleted — deleting it would throw away the fact of the deletion") applied to the one case
   * where the fact has nowhere to go yet.
   */
  it('refuses the erase when the tombstones could not be sent, and keeps them', async () => {
    const { dive } = await aSyncedLogbook();
    server.refusal = { message: 'fetch failed' };

    // Four tombstones, and the server's half of the act (#194), which was the call refused.
    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: false, pending: 5 });

    // The rows are still here — so the deletion can still be delivered.
    expect((await db.select().from(dives)).length).toBe(1);
    // …tombstoned, so the diver sees what they asked for…
    expect(await listDives(db)).toEqual([]);
    expect(await listCertifications(db)).toEqual([]);
    expect(await listGearItems(db)).toEqual([]);
    // …and flagged, so the next cycle finishes the job.
    expect(await flags(dives)).toEqual([true]);
    expect(await flags(gearItems)).toEqual([true]);
    expect(await flags(placeVersions)).toEqual([true]);
    expect(await countUnsyncedRows(db)).toBe(5);
    // The account still holds the dive, live: nothing was delivered.
    expect(server.row('dives', dive.id)?.deleted_at).toBeNull();
    // And the community rows were never tombstoned in the first place.
    expect((await listDiveSites(db)).length).toBe(1);
    expect((await listDiveCenters(db)).length).toBe(1);
  });

  /**
   * **The refusal is a check, not a promise** — `wipe`'s own case, repeated here because it is
   * the one that catches a gate wired to the pusher's own report. This push *succeeds*: no
   * error, no throw, and it stores nothing, which is what a server silently dropping a row looks
   * like from here. A start over gated on "did the push say it worked" erases the logbook off
   * this phone while the account keeps every dive.
   */
  it('refuses even when the push said it worked, because it counts the rows and not the answer', async () => {
    await createDive(db, { date: '2026-08-16' });
    let asked = 0;
    const forgetful = {
      ...client,
      rpc: () =>
        fakeRequest(async () => {
          asked += 1;
          return { data: { server_time: server.now(), changes: {} }, error: null };
        }),
    } as unknown as ProtocolClient;

    expect(await wired(seam({ client: forgetful })).startOver({ id: server.uid, email: server.email })).toEqual({ done: false, pending: 1 });
    // `start_over` (#194), then the push that stored nothing.
    expect(asked).toBe(2);
    expect((await db.select().from(dives)).length).toBe(1);
  });

  /** A build with no backend cannot deliver a tombstone to anybody, so the erase is refused for
   * the same reason and by the same count. */
  it('refuses on a build with no backend at all', async () => {
    await createDive(db, { date: '2026-08-16' });

    // The dive, and the server's half of the act (#194).
    expect(await wired(seam({ client: null })).startOver({ id: server.uid, email: server.email })).toEqual({ done: false, pending: 2 });
    expect((await db.select().from(dives)).length).toBe(1);
  });

  /**
   * **A site the diver created on the boat blocks a start over**, exactly as it blocks a
   * sign-out, and for the same reason: the erase is a hard delete and that row exists nowhere
   * else. The exclusion above is about **tombstoning** a community row, never about erasing one
   * the server has not seen.
   */
  it('refuses over an unsent community row, which it never tombstoned', async () => {
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    server.refusal = { message: 'fetch failed' };

    // The site, and the server's half of the act (#194), which was the call refused.
    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: false, pending: 2 });

    // Still there, and still LIVE: the refusal is about sending it, not about deleting it.
    expect((await listDiveSites(db)).length).toBe(1);
  });

  /**
   * **The tombstones are inside the lock, not merely the push and the erase.** Held elsewhere,
   * nothing happens at all — and "nothing" has to include the tombstones, because a cycle
   * landing between them and the push would push them itself and clear their flags against a
   * clock this call is about to compare, leaving the gate reading zero for work it never saw.
   */
  it('does nothing at all — not even the tombstones — while the lock is held elsewhere', async () => {
    await createDive(db, { date: '2026-08-16' });

    let settled = false;
    void wired(seam({ hold: true }))
      .startOver({ id: server.uid, email: server.email })
      .then(() => {
        settled = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(settled).toBe(false);
    expect(server.calls).toEqual([]);
    expect((await listDives(db)).length).toBe(1);
    expect((await db.select({ deletedAt: dives.deletedAt }).from(dives))[0]?.deletedAt).toBeNull();
  });

  it('takes the sync engine’s lock, once, around the whole of itself', async () => {
    await createDive(db, { date: '2026-08-16' });

    expect(lockedRuns).toBe(0);
    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: true });
    expect(lockedRuns).toBe(1);
  });

  /**
   * **Written down as the weak test it is.** A start over on an empty device says `done` and
   * proves nothing whatever about tombstones reaching a server — there were none to send. It is
   * here because the state is real (a diver who starts over twice) and must not throw, and it is
   * labelled so nobody reads it as evidence for the case above it.
   */
  it('is happy to start over on a device with nothing on it, which proves nothing else', async () => {
    expect(await wired(seam()).startOver({ id: server.uid, email: server.email })).toEqual({ done: true });
    expect(server.rows('dives')).toEqual([]);
  });
});

/**
 * **#194: what the account holds and this device does not.** A first download that has not finished,
 * or a dive another device sent since this one last synced. The device can tombstone only the rows it
 * has, so the server's `start_over` tombstones the rest — every personal row of the account, there.
 */
describe('start over and the dives this device has not downloaded (#194)', () => {
  const diver = () => ({ id: server.uid, email: server.email });

  /** No signal: every call fails the way a fetch with no network does. */
  const offline = () =>
    ({
      ...client,
      rpc: () => fakeRequest(async () => ({ data: null, error: { message: 'fetch failed' } })),
    }) as unknown as ProtocolClient;

  const live = (table: 'dives' | 'certifications' | 'gear_items' | 'place_versions' | 'dive_samples') =>
    server.rows(table).filter((row) => row.deleted_at === null);

  it('deletes the dives in the account that the first download has not brought yet', async () => {
    server.seed('dives', { id: 'not-down-yet-1', date: '2026-08-01' });
    server.seed('dives', { id: 'not-down-yet-2', date: '2026-08-02' });

    expect(await wired(seam()).startOver(diver())).toEqual({ done: true });

    expect(live('dives')).toEqual([]);
    // The next sync starts from nothing, and brings nothing live back.
    await syncNow(db, client);
    expect(await listDives(db)).toEqual([]);
  });

  it('deletes a dive another device sent after this one last synced', async () => {
    await aSyncedLogbook();
    server.seed('dives', { id: 'from-the-other-phone', date: '2026-08-20' });

    expect(await wired(seam()).startOver(diver())).toEqual({ done: true });

    expect(live('dives')).toEqual([]);
    expect(live('certifications')).toEqual([]);
    expect(live('gear_items')).toEqual([]);
    expect(live('place_versions')).toEqual([]);
  });

  it('with no signal, empties the device and does not say the account is empty', async () => {
    server.seed('dives', { id: 'not-down-yet', date: '2026-08-01' });

    // Nothing is on the device, so nothing but the deletion itself is owed.
    expect(await wired(seam({ client: offline() })).startOver(diver())).toEqual({ done: false, pending: 1 });
    expect(await countUnsyncedRows(db)).toBe(1);
    expect(live('dives')).toHaveLength(1);
  });

  it('owes the deletion to the next sync, which deletes what the device never had', async () => {
    await aSyncedLogbook();
    server.seed('dives', { id: 'from-the-other-phone', date: '2026-08-20' });
    await wired(seam({ client: offline() })).startOver(diver());
    expect(await listDives(db)).toEqual([]);

    await syncNow(db, client);

    expect(live('dives')).toEqual([]);
    expect(await countUnsyncedRows(db)).toBe(0);
    expect(await listDives(db)).toEqual([]);
  });

  // The deletion goes up before the push, so a dive logged after the press is not in what it deletes.
  it('keeps a dive logged on this device after a start over that waited for signal', async () => {
    await aSyncedLogbook();
    await wired(seam({ client: offline() })).startOver(diver());
    const after = await createDive(db, { date: '2026-08-21', notes: 'logged after starting over' });
    const before = server.calls.length;

    await syncNow(db, client);

    expect(server.calls.slice(before, before + 2).map((call) => call.rpc)).toEqual(['start_over', 'push_changes']);
    expect(live('dives').map((row) => row.id)).toEqual([after.id]);
    expect((await listDives(db)).map((dive) => dive.id)).toEqual([after.id]);
  });

  it('sends nothing else while the deletion it owes is refused', async () => {
    await wired(seam({ client: offline() })).startOver(diver());
    await createDive(db, { date: '2026-08-21' });
    const before = server.calls.length;
    server.refusal = { message: 'fetch failed' };

    await expect(syncNow(db, client)).rejects.toThrow('start_over');

    expect(server.calls.slice(before).map((call) => call.rpc)).toEqual(['start_over']);
    expect(server.rows('dives')).toEqual([]);
    expect(await countUnsyncedRows(db)).toBe(2);
  });

  it('is sent once: a second cycle does not delete again', async () => {
    await wired(seam({ client: offline() })).startOver(diver());
    await syncNow(db, client);
    const later = await createDive(db, { date: '2026-08-22' });

    await syncNow(db, client);

    expect(server.calls.filter((call) => call.rpc === 'start_over')).toHaveLength(1);
    expect(live('dives').map((row) => row.id)).toEqual([later.id]);
  });

  it('is sent before a sign-out erases the device', async () => {
    server.seed('dives', { id: 'not-down-yet', date: '2026-08-01' });
    await wired(seam({ client: offline() })).startOver(diver());

    expect(await wired(seam()).wipe()).toEqual({ done: true });

    expect(live('dives')).toEqual([]);
  });

  it('is sent only while the logbook is still the account’s that started over', async () => {
    await recordStartOverOwed(db, '33333333-3333-7333-8333-333333333333');
    await recordLogbookOwner(db, diver());

    await syncNow(db, client);

    expect(server.calls.map((call) => call.rpc)).not.toContain('start_over');
  });

  it('goes with an erase, so the next account is never sent it', async () => {
    await wired(seam({ client: offline() })).startOver(diver());

    await wired(seam()).erase();

    expect(await countUnsyncedRows(db)).toBe(0);
    await syncNow(db, client);
    expect(server.calls.map((call) => call.rpc)).not.toContain('start_over');
  });
});

describe('erase — the ungated one, for §8’s account deletion (M3j)', () => {
  /**
   * **It does not push, and that is the point of it existing.** The rows it is about have just
   * been deleted server-side; a push would upload a logbook to a server that has already
   * destroyed it, fail, and — through the gate — leave the whole thing on a phone whose account
   * no longer exists. `server.calls` being empty is the assertion.
   */
  it('erases without pushing, counting or refusing', async () => {
    await createDive(db, { date: '2026-08-16', notes: 'never sent' });
    await createCertification(db, { agency: 'PADI' });
    await createGearItem(db, { name: 'Apeks MTX' });
    expect(await countUnsyncedRows(db)).toBe(3);

    await wired(seam()).erase();

    expect(server.calls).toEqual([]);
    for (const table of SYNCED) {
      expect(`${getTableName(table)}: ${String((await db.select().from(table)).length)}`).toBe(
        `${getTableName(table)}: 0`,
      );
    }
  });

  /** The same erase §7.4 describes, so the same things stay: units and the form-group memory
   * are this diver's, and `dives_before` goes because it is a fact about the person. */
  it('leaves the settings the diver set on this device, and takes dives_before', async () => {
    await aSyncedLogbook();

    await wired(seam()).erase();

    expect(readUnitSystem(await unitSystemQuery(db))).toBe('imperial');
    expect(readOpenFormGroups(await openFormGroupsQuery(db))).toEqual({ conditions: true });
    expect(readDivesBefore(await divesBeforeQuery(db))).toBeNull();
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('takes the sync engine’s lock, so no cycle can land inside it', async () => {
    expect(lockedRuns).toBe(0);
    await wired(seam()).erase();
    expect(lockedRuns).toBe(1);
  });
});

/**
 * **§8's account deletion, end to end against the fake — and no account has ever been deleted
 * from this repository.**
 *
 * There are no credentials for the owner's project here and his own logbook is on it. What runs
 * below is `cloud/auth.ts`'s sequence over a real SQLite database and
 * `src/testing/fakeSyncServer.ts`, which models `delete_account` as **its foreign keys** rather
 * than as its body — which is what the migration itself says the policy is. What that proves is
 * exactly and only that the client does the right thing against a server behaving as the SQL
 * describes. Whether Postgres will let the function delete from `auth.users` at all is the one
 * statement the migration names as unverifiable from here.
 */
describe('deleteAccount against the fake server (§8, M3j)', () => {
  it('takes the diver’s own rows and leaves the community’s, unowned', async () => {
    const { site, centre } = await aSyncedLogbook();

    await expect(deleteAccount(client, seam(), server.uid)).resolves.toEqual({
      kind: 'deleted',
      sitesKept: 1,
      centresKept: 1,
    });

    // Gone from the account: the tables whose foreign keys cascade.
    for (const table of ['dives', 'certifications', 'gear_items'] as const) {
      expect(`${table}: ${String(server.rows(table).length)}`).toBe(`${table}: 0`);
    }
    // Standing in the account, with authorship severed — §5's "editable by nobody through the
    // app, including the same person signing up again".
    expect(server.row('dive_sites', site.id)?.created_by).toBeNull();
    expect(server.row('dive_centers', centre.id)?.created_by).toBeNull();
    // And gone from the device, tombstones and catalogue included.
    for (const table of SYNCED) {
      expect(`${getTableName(table)}: ${String((await db.select().from(table)).length)}`).toBe(
        `${getTableName(table)}: 0`,
      );
    }
  });

  /**
   * **Nothing is pushed on the way out.** The only call the server sees is the deletion itself —
   * so a diver's whole logbook is not uploaded to a server that is about to destroy it, and the
   * gate that would have refused the erase over a failed push never runs.
   */
  it('makes one call and it is the deletion', async () => {
    await aSyncedLogbook();
    await createDive(db, { date: '2026-08-19', notes: 'never sent' });
    // From here on, because `aSyncedLogbook` pushes its own set up.
    const before = server.calls.length;

    await deleteAccount(client, seam(), server.uid);

    expect(server.calls.slice(before).map((call) => call.rpc)).toEqual(['delete_account']);
    // No arguments at all (M2c): "there is no parameter through which another diver's account
    // could be named".
    expect(server.calls.slice(before)[0]?.args).toEqual({});
  });

  /** The offline case: the account is untouched and so is the device. */
  it('leaves everything alone when the call cannot be made', async () => {
    const { dive } = await aSyncedLogbook();
    server.refusal = { message: 'fetch failed' };

    await expect(deleteAccount(client, seam(), server.uid)).resolves.toEqual({
      kind: 'failed',
      message: deleteAccountFailed(),
      accountGone: false,
    });

    expect((await listDives(db)).map((row) => row.id)).toEqual([dive.id]);
    expect(server.rows('dives').length).toBe(1);
  });
});

/**
 * **The account in the dialog is the only one these acts may touch.** *Delete account* and *Start over*
 * wait for an answer, and somebody else can sign in under the question: on a phone a mail's link does it
 * below the dialog, in a browser another tab does (#173). `delete_account` takes no argument and deletes
 * whoever's token comes with it, and the sweep marks whatever logbook is on the device.
 */
describe('an answer that comes after somebody else has signed in (#189)', () => {
  const JANA = { id: '11111111-1111-7111-8111-111111111111', email: 'jana@example.com' };
  const PETR = { id: '22222222-2222-7222-8222-222222222222', email: 'petr@example.com' };

  beforeEach(() => {
    server.uid = JANA.id;
    server.email = JANA.email;
  });

  const petrSignsIn = () => {
    server.uid = PETR.id;
    server.email = PETR.email;
  };

  it('deletes nobody’s account, and leaves the device and the new session alone', async () => {
    await aSyncedLogbook();
    await recordLogbookOwner(db, JANA);
    server.seed('dives', { id: 'petrs', user_id: PETR.id, date: '2025-05-01' });
    const before = server.calls.length;
    petrSignsIn();

    await expect(deleteAccount(client, seam(), JANA.id)).resolves.toEqual({ kind: 'failed', message: accountChanged(), accountGone: false });

    expect(server.calls.slice(before)).toEqual([]);
    expect(server.rows('dives')).toHaveLength(2);
    expect(await listDives(db)).toHaveLength(1);
    expect(server.signOuts).toBe(0);
  });

  it('deletes nothing when nobody is signed in any more', async () => {
    await aSyncedLogbook();
    const before = server.calls.length;
    await client.auth.signOut();

    await expect(deleteAccount(client, seam(), JANA.id)).resolves.toEqual({ kind: 'failed', message: accountChanged(), accountGone: false });

    expect(server.calls.slice(before)).toEqual([]);
    expect(await listDives(db)).toHaveLength(1);
  });

  it('takes a renewed token of the same account', async () => {
    await aSyncedLogbook();
    server.renewals += 1;

    expect((await deleteAccount(client, seam(), JANA.id)).kind).toBe('deleted');

    expect(server.rows('dives')).toEqual([]);
    expect(await listDives(db)).toEqual([]);
  });

  // Petr deletes his own account before a cycle has compared it with the logbook here (#115).
  it('does not erase another account’s logbook with the account that was deleted', async () => {
    await aSyncedLogbook();
    await recordLogbookOwner(db, JANA);
    await createDive(db, { date: '2026-08-19', notes: 'never sent' });
    petrSignsIn();

    expect((await deleteAccount(client, seam(), PETR.id)).kind).toBe('deleted');

    expect(await listDives(db)).toHaveLength(2);
    expect(await getLogbookOwner(db)).toEqual(JANA);
    expect(server.signOuts).toBe(1);
  });

  it('does not end the session of somebody who signed in while the account was being deleted', async () => {
    await aSyncedLogbook();
    const slow = {
      ...client,
      rpc: (name: string, args?: Record<string, unknown>) =>
        fakeRequest(async (authorization) => {
          const answer = await server.callAs(authorization ?? '', name, args);
          petrSignsIn();
          return answer;
        }),
    } as unknown as ProtocolClient;

    expect((await deleteAccount(slow, seam(), JANA.id)).kind).toBe('deleted');

    expect(await listDives(db)).toEqual([]);
    expect(server.signOuts).toBe(0);
  });

  it('starts nobody else’s logbook over', async () => {
    const dive = await createDive(db, { date: '2025-05-01' });
    petrSignsIn();
    await recordLogbookOwner(db, PETR);
    await pushPendingRows(db, client);
    const before = server.calls.length;

    await expect(startOver(seam(), JANA)).resolves.toEqual({ ok: false, message: accountChanged() });

    expect((await listDives(db)).map((row) => row.id)).toEqual([dive.id]);
    expect(await countUnsyncedRows(db)).toBe(0);
    expect(server.calls.slice(before)).toEqual([]);
  });

  // A diver at sea gets the same: the deletion is written down here, and goes up for that account.
  it('still starts its own logbook over on the device, and sends nothing for the one signed in', async () => {
    await aSyncedLogbook();
    await recordLogbookOwner(db, JANA);
    const before = server.calls.length;
    petrSignsIn();

    await expect(startOver(seam(), JANA)).resolves.toEqual({ ok: false, message: startOverUnpushed() });

    expect(await listDives(db)).toEqual([]);
    expect(server.calls.slice(before)).toEqual([]);
  });

  // Her sign-in's claim failed, or she has started over once and no cycle has run since: the phone names
  // no owner, and the account in the dialog is the only one that says whose the deletions are.
  it('keeps a logbook nobody has claimed for the account that was asked', async () => {
    await createDive(db, { date: '2026-08-19', notes: 'never sent' });
    await createDiveSite(db, { name: 'Janas reef' }, 'pending');
    expect(await getLogbookOwner(db)).toBeNull();
    petrSignsIn();

    await expect(startOver(seam(), JANA)).resolves.toEqual({ ok: false, message: startOverUnpushed() });

    expect(await listDives(db)).toEqual([]);
    expect(server.calls).toEqual([]);
    // And they stay hers when his sign-in, or a cycle, compares him with the phone (#115).
    // The dive, the site, and the deletion her account still owes (#194).
    expect(await wired(seam()).claim(PETR)).toEqual({ kind: 'refused', previous: JANA, pending: 3 });
  });
});

describe('the seam the app actually ships', () => {
  /**
   * M2e shipped `{ wired: false }` and said in as many words that the wipe "cannot land before
   * §7.1's push exists". It exists, and the ordering constraint has been replaced by the
   * runtime rule the tests above are about. This pins that the app is on the wired arm — every
   * behaviour in `auth.ts` that depends on it is a claim about the app only while this holds.
   */
  it('is wired', () => {
    expect(localLogbook.wired).toBe(true);
  });

  /**
   * **And it is wired to §7.5's engine, not to a pass-through.**
   *
   * Every wipe above runs against a lock this file supplies, which proves the *rule* and says
   * nothing about the *app*: a singleton built with `exclusive: (work) => work()` passes all of
   * them and leaves a diver's sign-out open to the cycle that pulls their logbook back onto the
   * device they are leaving. The singleton cannot be exercised here — it holds the app's real
   * database, which is a native module under Jest — so this reads the wiring off the source, the
   * same way `syncTriggers.test.tsx` reads the app root's one line.
   */
  it('takes its lock from the app’s one sync engine', () => {
    const source = fs.readFileSync(path.join(__dirname, 'localLogbook.ts'), 'utf8');

    expect(source).toContain("import { syncEngine } from './syncEngine'");
    expect(source).toContain('exclusive: (work) => syncEngine.runExclusive(work)');
  });
});

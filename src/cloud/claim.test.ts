import { eq, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import { createCertification } from '../db/certifications';
import { putDiveSamples } from '../db/diveSamples';
import { createDive, listDives, updateDive } from '../db/dives';
import { createGearItem } from '../db/gearItems';
import {
  dismissImportNotice,
  importNotice,
  leaveImportNotice,
  logbookChanges,
  type ImportReport,
} from '../db/importNotice';
import * as schema from '../db/schema';
import { diveCenters, diveRegions, dives, diveSites, placeVersions, syncState } from '../db/schema';
import {
  getDivesBefore,
  keepServerNames,
  profileNamesQuery,
  readProfileNames,
  setDivesBefore,
  setSuspended,
  setTrusted,
  setUnitSystem,
} from '../db/settings';
import { queueSuggestion } from '../db/suggestionQueue';
import * as suggestions from '../db/suggestionQueue';
import {
  forgetPull,
  getLastPulledAt,
  getLogbookOwner,
  recordGuestCataloguePull,
  recordLogbookOwner,
  recordPull,
} from '../db/syncState';
import { createTestDb, type TestDb } from '../db/testDb';
import { fakeSupabaseClient, FakeSyncServer, type ProtocolClient } from '../testing/fakeSyncServer';
import { claimLogbook, eraseLocalLogbook } from './claim';
import { aboutToReport, reviewReported, reviewToReport } from './reviewReports';
import { queueReport } from '../db/reportQueue';
import { countUnsyncedRows, pullChanges, pushPendingRows, syncNow } from './sync';

/**
 * **#115: whose logbook the phone keeps, and what an account arriving does about it.**
 *
 * The three rows of the issue's table, and a guest's first sign-in, each against the real
 * database and the fake server — `FakeSyncServer.uid` is whose session the phone holds, so "another
 * account signs in" is a test setting it. No round trip with the owner's project is made here
 * (`cloud/sync.test.ts` says what that means).
 */

const JANA = { id: '11111111-1111-7111-8111-111111111111', email: 'jana@example.com' };
const PETR = { id: '22222222-2222-7222-8222-222222222222', email: 'petr@example.com' };

let db: TestDb;
let server: FakeSyncServer;
let client: ProtocolClient;

beforeEach(() => {
  db = createTestDb();
  server = new FakeSyncServer();
  client = fakeSupabaseClient(server) as unknown as ProtocolClient;
});

function signedInAs(account: { id: string }) {
  server.uid = account.id;
}

async function flags(): Promise<boolean[]> {
  const rows = await db.select({ dirty: dives.dirty }).from(dives);
  return rows.map((row) => row.dirty === true);
}

/** Jana's logbook as a phone holds it after a sync: two dives, sent, pulled, hers. */
async function janasSyncedLogbook() {
  signedInAs(JANA);
  await claimLogbook(db, JANA, 'signIn');
  const first = await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
  const second = await createDive(db, { date: '2026-08-17', maxDepthM: 24 });
  await syncNow(db, client);
  expect(await countUnsyncedRows(db)).toBe(0);
  expect(await getLastPulledAt(db)).not.toBeNull();
  return { first, second };
}

describe('a guest’s first sign-in', () => {
  it('adopts every dive on the phone, counts them, and records whose they now are', async () => {
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    await createDive(db, { date: '2026-08-17', maxDepthM: 24 });
    await createCertification(db, { agency: 'PADI', course: 'Rescue Diver' });

    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'adopted', dives: 2 });
    expect(await flags()).toEqual([true, true]);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });

  it('says nothing on an empty phone, and still records the owner', async () => {
    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'adopted', dives: 0 });
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });
});

describe('the same account again (the issue’s third row)', () => {
  it('marks nothing, so an old copy here cannot overwrite a newer edit made elsewhere', async () => {
    const { first } = await janasSyncedLogbook();
    // Jana edits the dive on her other phone; this phone's sign-in lapsed in the meantime.
    server.tick();
    const otherPhone = createTestDb();
    await pullChanges(otherPhone, client);
    await updateDive(otherPhone, first.id, { date: '2026-08-16', maxDepthM: 30 });
    await pushPendingRows(otherPhone, client);

    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'same' });
    expect(await flags()).toEqual([false, false]);
    await syncNow(db, client);
    expect((await listDives(db)).find((dive) => dive.id === first.id)?.maxDepthM).toBe(30);
  });

  it('leaves what was really unsent flagged, and sends only that', async () => {
    const { second } = await janasSyncedLogbook();
    await updateDive(db, second.id, { date: '2026-08-17', maxDepthM: 26 });
    const callsBefore = server.calls.length;

    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'same' });
    expect(await countUnsyncedRows(db)).toBe(1);
    await pushPendingRows(db, client);
    const pushed = server.calls.slice(callsBefore).filter((call) => call.rpc === 'push_changes');
    expect(pushed).toHaveLength(1);
    const sent = JSON.stringify(pushed.at(0)?.args);
    expect(sent).toContain(second.id);
    expect(sent).not.toContain((await listDives(db)).find((d) => d.id !== second.id)!.id);
  });

  it("is not held by a queued report (#57)", async () => {
    await janasSyncedLogbook();
    await queueReport(db, { kind: 'site', placeId: 'a-public-site', reason: 'spam', note: null });
    signedInAs(PETR);

    expect((await claimLogbook(db, PETR, 'signIn')).kind).not.toBe('refused');
    expect(await countUnsyncedRows(db)).toBe(0);
  });

  it('takes a new address from the session, and keeps the old one when the session gives none', async () => {
    await claimLogbook(db, JANA, 'signIn');
    await claimLogbook(db, { id: JANA.id, email: 'jana@new.example.com' }, 'cycle');
    expect(await getLogbookOwner(db)).toEqual({ id: JANA.id, email: 'jana@new.example.com' });
    await claimLogbook(db, { id: JANA.id, email: null }, 'cycle');
    expect(await getLogbookOwner(db)).toEqual({ id: JANA.id, email: 'jana@new.example.com' });
  });
});

describe('another account, with something not sent (the issue’s first row)', () => {
  it('refuses, and changes nothing at all: dives, flags, owner and watermark stay', async () => {
    await janasSyncedLogbook();
    await createDive(db, { date: '2026-08-18', maxDepthM: 12 });
    const watermark = await getLastPulledAt(db);
    signedInAs(PETR);

    expect(await claimLogbook(db, PETR, 'signIn')).toEqual({ kind: 'refused', previous: JANA, pending: 1 });
    expect(await listDives(db)).toHaveLength(3);
    expect(await countUnsyncedRows(db)).toBe(1);
    expect(await getLogbookOwner(db)).toEqual(JANA);
    expect(await getLastPulledAt(db)).toBe(watermark);
  });

  it('refuses from a sync cycle too', async () => {
    await janasSyncedLogbook();
    await createDive(db, { date: '2026-08-18', maxDepthM: 12 });
    expect((await claimLogbook(db, PETR, 'cycle')).kind).toBe('refused');
  });
});

describe('another account, with everything sent (the issue’s second row)', () => {
  it('erases the first logbook and the watermark with it, so the new account receives all of its own', async () => {
    // Petr logged a dive long ago, on another phone — older than Jana's last download here.
    signedInAs(PETR);
    const petrsPhone = createTestDb();
    const petrsDive = await createDive(petrsPhone, { date: '2025-05-01', maxDepthM: 9 });
    await pushPendingRows(petrsPhone, client);
    server.tick(60 * 60 * 1000);
    await janasSyncedLogbook();
    signedInAs(PETR);

    await keepServerNames(db, { username: 'jana.d', name: 'Jana' });
    expect(await claimLogbook(db, PETR, 'signIn')).toEqual({ kind: 'replaced', previous: JANA });
    // #147: who Jana is to others is not Petr's.
    expect(readProfileNames(await profileNamesQuery(db))).toEqual({ username: null, name: null, namePending: false });
    expect(await listDives(db)).toEqual([]);
    expect(await getLastPulledAt(db)).toBeNull();
    expect(await getLogbookOwner(db)).toEqual(PETR);

    await pullChanges(db, client);
    expect((await listDives(db)).map((dive) => dive.id)).toEqual([petrsDive.id]);
  });

  it('does the same from a sync cycle', async () => {
    await janasSyncedLogbook();
    expect(await claimLogbook(db, PETR, 'cycle')).toEqual({ kind: 'replaced', previous: JANA });
    expect(await listDives(db)).toEqual([]);
  });
});

describe('a phone an older build kept for an account it did not name', () => {
  async function anUnnamedLogbook() {
    await janasSyncedLogbook();
    // What a build before #115 left: the logbook and the watermark, and no owner.
    await db.delete(syncState).where(eq(syncState.id, 'account'));
    expect(await getLogbookOwner(db)).toBeNull();
  }

  it('is claimed by the session it next syncs with, marking nothing', async () => {
    await anUnnamedLogbook();
    expect(await claimLogbook(db, JANA, 'cycle')).toEqual({ kind: 'same' });
    expect(await flags()).toEqual([false, false]);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });

  it('is claimed by the first account that signs in, marking nothing', async () => {
    await anUnnamedLogbook();
    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'same' });
    expect(await flags()).toEqual([false, false]);
  });

  /**
   * Review of PR #128: `forgetPull` forgets the watermark when the server refuses a stored position
   * (#76), and a session that lapsed on an older build before the next pull finished leaves an
   * account's rows with no watermark and no owner. The rows the server has seen still say whose
   * kind of logbook it is: adopting it would mark all of them.
   */
  it('is told from a guest’s by the rows the server has seen when its watermark is gone too', async () => {
    await anUnnamedLogbook();
    await forgetPull(db);
    expect(await getLastPulledAt(db)).toBeNull();

    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'same' });
    expect(await flags()).toEqual([false, false]);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });
});

describe('a guest’s logbook met by a sync cycle before the sign-in claimed it', () => {
  it('records the owner and marks nothing — a guest’s own rows are flagged already', async () => {
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    expect(await claimLogbook(db, JANA, 'cycle')).toEqual({ kind: 'same' });
    expect(await flags()).toEqual([true]);
    expect(await getLogbookOwner(db)).toEqual(JANA);
  });
});

describe('the erase', () => {
  it('takes what was reported with it (#43): the next diver must not read that a report of theirs went', async () => {
    aboutToReport({ id: 'r1', name: 'Luca', username: null }, 'Teti');
    reviewReported('r1');
    await eraseLocalLogbook(db);
    expect(reviewToReport('r1')).toBeNull();
  });

  it('forgets the owner with the rest of sync_state', async () => {
    await recordLogbookOwner(db, JANA);
    await recordPull(db, '2026-09-02T08:59:00.000Z');
    await eraseLocalLogbook(db);
    expect(await getLogbookOwner(db)).toBeNull();
    expect(await getLastPulledAt(db)).toBeNull();
  });
  /** #147: who the diver is to others is the account's, so every erase takes it but start over's, whose
   * account goes on. */
  it('forgets the username and the name, unless it is told the account goes on', async () => {
    await keepServerNames(db, { username: 'jana.d', name: 'Jana' });
    await eraseLocalLogbook(db, { keepNames: true });
    expect(readProfileNames(await profileNamesQuery(db))).toEqual({ username: 'jana.d', name: 'Jana', namePending: false });
    await eraseLocalLogbook(db);
    expect(readProfileNames(await profileNamesQuery(db))).toEqual({ username: null, name: null, namePending: false });
  });
});

/**
 * **An erase takes the whole logbook or none of it** (#214). It is some fifteen statements, and one of
 * them can fail, or the app can be closed between two. The dives used to go first and the watermark ninth:
 * stopped in between, the phone had no dives and a watermark saying it had them all, and no sync ever
 * brought them back.
 *
 * Every statement an erase runs is made to fail in turn, read off the erase itself, so one added later is
 * tried without anybody listing it. A write that got out of the transaction shows here too: it would be
 * gone from a database that is otherwise as it was.
 */
describe('an erase that stops part way', () => {
  const STAMP = '2026-09-02T08:59:00.000Z';
  const PULLED = { createdAt: STAMP, updatedAt: STAMP, dirty: false };

  /** The statement to fail, counted from the first one the erase runs. */
  let failAt = Number.POSITIVE_INFINITY;
  let ran = 0;
  /** Off while the phone is filled and read, so that only the erase is counted. */
  let erasing = false;

  /** A signed-in diver's phone with something in every table an erase empties, and in the settings it keeps. */
  async function aFullPhone(): Promise<TestDb> {
    const phone = createTestDb({
      onStatement: () => {
        if (!erasing) return;
        ran += 1;
        if (ran === failAt) throw new Error('disk I/O error');
      },
    });
    const dive = await createDive(phone, { date: '2026-08-16', maxDepthM: 18 });
    await putDiveSamples(phone, dive.id, [[0, 0, null, null], [60, 18, null, null]]);
    await createCertification(phone, { agency: 'PADI', course: 'Rescue Diver' });
    await createGearItem(phone, { name: 'Wing' });
    for (const table of [diveSites, diveCenters]) {
      await phone.insert(table).values([
        { id: 'imported', name: 'Blue Hole', source: 'osm', ...PULLED },
        { id: 'petrs', name: 'Shark Point', createdBy: PETR.id, ...PULLED },
        { id: 'kept', name: 'My secret reef', status: 'private', createdBy: JANA.id, ...PULLED },
        { id: 'in-review', name: 'New wreck', status: 'pending', createdBy: JANA.id, ...PULLED },
        // Made up, so that only its flag can tell: a place made here has no source.
        { id: 'not-sent', name: 'Made on the boat', source: 'osm', ...PULLED, dirty: true },
        // Sent, its flag cleared, and the server's answer, which names its creator, not written. A build
        // before #54 made its places `active`, so that one still reads as public.
        { id: 'answer-lost', name: 'My other reef', status: 'private', ...PULLED },
        { id: 'answer-lost-old', name: 'My first reef', ...PULLED },
      ]);
    }
    await phone.insert(diveRegions).values({ id: 'region', name: 'Red Sea', countries: ['EG'], createdAt: STAMP, updatedAt: STAMP });
    await phone.insert(placeVersions).values({ id: 'imported', kind: 'site', fields: { name: 'The Hole' }, ...PULLED });
    await queueSuggestion(phone, { kind: 'site', placeId: 'imported', fields: { name: 'The Hole' }, note: null });
    await queueReport(phone, { kind: 'site', placeId: 'imported', reason: 'spam', note: null });
    await recordLogbookOwner(phone, JANA);
    await recordPull(phone, STAMP);
    await recordGuestCataloguePull(phone, STAMP);
    await setDivesBefore(phone, 40);
    await setTrusted(phone, true);
    await setSuspended(phone, true);
    await keepServerNames(phone, { username: 'jana.d', name: 'Jana' });
    await setUnitSystem(phone, 'imperial');
    return phone;
  }

  /** Every table that holds a row, with its rows. */
  async function held(phone: TestDb): Promise<Record<string, unknown[]>> {
    const rows: Record<string, unknown[]> = {};
    for (const table of Object.values(schema)) {
      if (!is(table, SQLiteTable)) continue;
      const found = await phone.select().from(table);
      if (found.length > 0) rows[getTableName(table)] = found;
    }
    return rows;
  }

  /** Erases the phone with its nth statement failing, and says whether the caller heard of it. */
  async function eraseFailingAt(phone: TestDb, statement: number): Promise<'erased' | 'failed'> {
    ran = 0;
    failAt = statement;
    erasing = true;
    try {
      await eraseLocalLogbook(phone);
      return 'erased';
    } catch {
      return 'failed';
    } finally {
      erasing = false;
    }
  }

  /** The places everybody has: all that may be left when the erase stops after the logbook has gone. */
  const PUBLIC = ['imported', 'petrs'];

  /** What a phone keeps through an erase: what the diver set on it. */
  const KEPT = { settings: [{ key: 'units', value: 'imperial' }] };

  it('either leaves everything as it was, or leaves nothing but the community’s places', async () => {
    const outcomes: ('erased' | 'failed')[] = [];
    expect(await eraseFailingAt(await aFullPhone(), Number.POSITIVE_INFINITY)).toBe('erased');
    const statements = ran;

    for (let statement = 1; statement <= statements; statement += 1) {
      const phone = await aFullPhone();
      const before = await held(phone);
      // Every table but the research cache, which is public and stays (#91): nothing here passes for want of a row.
      expect(Object.keys(before)).toHaveLength(Object.values(schema).filter((table) => is(table, SQLiteTable)).length - 1);

      const outcome = await eraseFailingAt(phone, statement);
      outcomes.push(outcome);
      const left = await held(phone);
      if (outcome === 'failed') {
        expect({ statement, left }).toEqual({ statement, left: before });
      } else {
        const { dive_sites: sites = [], dive_centers: centres = [], dive_regions: regions = [], ...rest } = left;
        expect({ statement, rest }).toEqual({ statement, rest: KEPT });
        const ids = (places: unknown[]) => places.map((place) => (place as { id: string }).id);
        // Sites, centres and regions go in that order after the logbook: what the failed one and those after it kept.
        const after = statements - statement;
        expect({ statement, sites: ids(sites) }).toEqual({ statement, sites: after === 2 ? PUBLIC : [] });
        expect({ statement, centres: ids(centres) }).toEqual({ statement, centres: after >= 1 ? PUBLIC : [] });
        expect(regions).toHaveLength(1);
      }

      // And asked again, it empties the phone.
      expect(await eraseFailingAt(phone, Number.POSITIVE_INFINITY)).toBe('erased');
      expect(await held(phone)).toEqual(KEPT);
    }
    // The logbook, then the three tables of the community's catalogue.
    expect(outcomes.slice(-3)).toEqual(['erased', 'erased', 'erased']);
    expect(outcomes.slice(0, -3).every((outcome) => outcome === 'failed')).toBe(true);
    expect(outcomes.length).toBeGreaterThanOrEqual(15);
  });

  it('is asked for again by the next account to sign in, and leaves it nothing', async () => {
    await janasSyncedLogbook();
    await setDivesBefore(db, 40);
    const spied = jest.spyOn(suggestions, 'wipeQueuedSuggestions').mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });
    signedInAs(PETR);
    await expect(claimLogbook(db, PETR, 'signIn')).rejects.toThrow('disk I/O error');
    spied.mockRestore();
    expect(await getLogbookOwner(db)).toEqual(JANA);
    expect(await listDives(db)).toHaveLength(2);

    expect(await claimLogbook(db, PETR, 'cycle')).toEqual({ kind: 'replaced', previous: JANA });
    expect(await listDives(db)).toEqual([]);
    expect(await getDivesBefore(db)).toBe(0);
  });

  it('keeps what an import left on the Dives list, since the logbook it is about is still here', async () => {
    const report: ImportReport = { kind: 'done', outcome: { imported: 3, alreadyThere: 0, failed: [] } };
    const phone = await aFullPhone();
    leaveImportNotice(report);
    expect(await eraseFailingAt(phone, 1)).toBe('failed');
    expect(importNotice()).toEqual(report);
    dismissImportNotice();
  });
});

/**
 * **What an import left on the Dives list goes with the logbook it was about** (#163, review of PR #201).
 * Every act that empties this phone's logbook does it here — a sign-out, a start over, a deletion, the
 * #115 way out — and so does a sign-in that replaces another account's logbook, whose notice then says
 * that logbook was removed: an import's "3 imported" must not stand under it. An import still on its way
 * leaves nothing afterwards either.
 */
describe('what an import left on the Dives list', () => {
  const IMPORTED: ImportReport = { kind: 'done', outcome: { imported: 3, alreadyThere: 0, failed: [] } };

  afterEach(() => {
    dismissImportNotice();
  });

  it('goes with the erase, and an import still on its way leaves nothing', async () => {
    leaveImportNotice(IMPORTED);
    const since = logbookChanges();
    await eraseLocalLogbook(db);
    expect(importNotice()).toBeNull();
    leaveImportNotice(IMPORTED, since);
    expect(importNotice()).toBeNull();
  });

  it.each(['signIn', 'cycle'] as const)('goes when a sign-in replaces another account’s logbook (%s)', async (mode) => {
    await janasSyncedLogbook();
    leaveImportNotice(IMPORTED);
    expect(await claimLogbook(db, PETR, mode)).toEqual({ kind: 'replaced', previous: JANA });
    expect(importNotice()).toBeNull();
  });

  // A guest's imported dives go into the account (§7.4), so the notice is still true.
  it('stays when a sign-in adopts a guest’s logbook', async () => {
    await createDive(db, { date: '2026-08-16', maxDepthM: 18 });
    leaveImportNotice(IMPORTED);
    expect(await claimLogbook(db, JANA, 'signIn')).toEqual({ kind: 'adopted', dives: 1 });
    expect(importNotice()).toEqual(IMPORTED);
  });
});

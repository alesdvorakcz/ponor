import { sql } from 'drizzle-orm';

import { syncState } from './schema';
import {
  downloadFinishedQuery,
  forgetGuestCataloguePull,
  forgetLastPulledAt,
  forgetPull,
  getGuestCataloguePosition,
  getGuestCatalogueWatermark,
  getLastPulledAt,
  getLogbookOwner,
  getPullPosition,
  hasAccountDownload,
  lastPulledAtQuery,
  logbookOwnerQuery,
  readDownloadFinished,
  readLastPulledAt,
  readLogbookOwner,
  recordLogbookOwner,
  recordGuestCataloguePosition,
  recordGuestCataloguePull,
  recordPull,
  recordPullPosition,
} from './syncState';
import { createTestDb, type TestDb } from './testDb';

/**
 * §7.3's watermark: "`last_pulled_at` comes from the server's response, never the phone's
 * clock — divers change time zones constantly."
 *
 * Two failures are worth defending against and only one of them is survivable. A watermark
 * that is **lost** costs one full pull, which §7 makes free because the upsert is idempotent.
 * A watermark that is **invented** — a local clock, a normalised spelling, a plausible
 * fallback — skips every row the server changed inside the gap, on that device, permanently,
 * with nothing raised. So everything here degrades toward "pull everything" and nothing here
 * manufactures a value.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

describe('the watermark', () => {
  it('is absent on a device that has never pulled', async () => {
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('comes back exactly as the server sent it', async () => {
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(await getLastPulledAt(db)).toBe('2026-09-02T09:00:00.000Z');
  });

  it('is stored unread — nothing here parses it, normalises it or invents one', async () => {
    // A spelling this build does not recognise is still the server's answer, and the only
    // authority on what it means is the server that issued it. A client that "corrected" it —
    // or refused it — would stop syncing rather than lose an hour of overlap.
    await recordPull(db, 'whatever the server said');
    expect(await getLastPulledAt(db)).toBe('whatever the server said');
  });

  it('keeps one row, so a second pull moves the watermark rather than adding one', async () => {
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    await recordPull(db, '2026-09-02T10:00:00.000Z');

    expect(await getLastPulledAt(db)).toBe('2026-09-02T10:00:00.000Z');
    const rows = await db.select().from(syncState);
    expect(rows).toHaveLength(1);
  });

  it('refuses an empty watermark rather than storing a second way to say "never"', async () => {
    // An empty string and an absent row are the same fact, and storing the first would make
    // `readLastPulledAt` answer one question two ways — §6's own reason for `tanks` being NOT
    // NULL. A server that returned nothing is a bug worth hearing about, not one to record.
    await expect(recordPull(db, '')).rejects.toThrow(/refusing to store an empty one/);
    await expect(recordPull(db, '   ')).rejects.toThrow(/refusing to store an empty one/);
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('reads through the same query a live screen would', async () => {
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(readLastPulledAt(await lastPulledAtQuery(db))).toBe('2026-09-02T09:00:00.000Z');
  });
});

describe('what an unreadable row degrades to (db/settings.ts draws the same line)', () => {
  it('reads a null column as never pulled', async () => {
    await db.insert(syncState).values({ id: 'sync_state', lastPulledAt: null });
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('reads a blank column as never pulled', async () => {
    await db.run(sql`insert into sync_state (id, last_pulled_at) values ('sync_state', '   ')`);
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('ignores a row that is not the one row this table has', async () => {
    // The id is what makes "one row" true at runtime. A reader taking whatever came first
    // would answer differently depending on SQLite's storage order the moment a second row
    // existed — and a watermark from the wrong row is the invented kind.
    await db.run(sql`insert into sync_state (id, last_pulled_at) values ('other', '2099-01-01T00:00:00.000Z')`);
    expect(await getLastPulledAt(db)).toBeNull();

    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(await getLastPulledAt(db)).toBe('2026-09-02T09:00:00.000Z');
  });

  it('never throws on rows a live query might hand it', () => {
    // `useLiveQuery`'s `.data` is `unknown[]`, and a screen composing this during a render must
    // degrade rather than crash — `db/settings.ts`'s readers take the same shape for the same
    // reason.
    expect(readLastPulledAt([])).toBeNull();
    expect(readLastPulledAt([null])).toBeNull();
    expect(readLastPulledAt(['not a row'])).toBeNull();
    expect(readLastPulledAt([{}])).toBeNull();
    expect(readLastPulledAt([{ lastPulledAt: 42 }])).toBeNull();
    expect(readLastPulledAt(undefined as unknown as unknown[])).toBeNull();
  });
});

/**
 * **A guest's catalogue download keeps a watermark of its own (#28)**, and the two never meet. If
 * the guest's moved the account's, a guest who downloaded the catalogue at 10:00 and then signed in
 * would ask `pull_changes` for "everything since 10:00" — and every dive of that account older than
 * that would be skipped on this device, for ever.
 */
describe("the guest catalogue's watermark (#28)", () => {
  it('is absent on a device that has never downloaded the catalogue', async () => {
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
  });

  it('comes back exactly as the server sent it, and leaves the account watermark alone', async () => {
    await recordGuestCataloguePull(db, '2026-09-02T09:00:00.000Z');

    expect(await getGuestCatalogueWatermark(db)).toBe('2026-09-02T09:00:00.000Z');
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('is left alone by the account watermark, in the other direction too', async () => {
    await recordGuestCataloguePull(db, '2026-09-02T09:00:00.000Z');
    await recordPull(db, '2026-09-02T11:00:00.000Z');
    await recordGuestCataloguePull(db, '2026-09-02T10:00:00.000Z');

    expect(await getLastPulledAt(db)).toBe('2026-09-02T11:00:00.000Z');
    expect(await getGuestCatalogueWatermark(db)).toBe('2026-09-02T10:00:00.000Z');
    expect(await db.select().from(syncState)).toHaveLength(2);
  });

  it('refuses an empty watermark, as the account one does', async () => {
    await expect(recordGuestCataloguePull(db, '   ')).rejects.toThrow(/refusing to store an empty one/);
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
  });

  it('goes with the account watermark at sign-out, so the next guest download starts from scratch', async () => {
    await recordPull(db, '2026-09-02T11:00:00.000Z');
    await recordGuestCataloguePull(db, '2026-09-02T10:00:00.000Z');

    await forgetLastPulledAt(db);

    expect(await getLastPulledAt(db)).toBeNull();
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
    expect(await db.select().from(syncState)).toHaveLength(0);
  });
});

/**
 * **Where an unfinished download got to (#76).** A pull is many pages now, and a phone can lose its
 * signal or be closed between two of them. The position is the server's own words, kept beside the
 * watermark it belongs to and gone the moment that watermark is recorded.
 */
describe('the position of an unfinished download (#76)', () => {
  const POSITION = '{"at":"2026-09-02T09:00:00.123456+00:00","id":"a-1","table":"dive_sites"}';

  it('is absent until a download is under way', async () => {
    expect(await getPullPosition(db)).toBeNull();
    expect(await getGuestCataloguePosition(db)).toBeNull();
  });

  it('comes back byte for byte, the server’s spacing included', async () => {
    const spaced = ` ${POSITION} `;
    await recordPullPosition(db, spaced);
    expect(await getPullPosition(db)).toBe(spaced);
  });

  it('is kept with no watermark, and is not one', async () => {
    // A first download has pages to go before it has any watermark. If a position made the phone
    // look like it had pulled, the rest of the download would be skipped for ever.
    await recordPullPosition(db, POSITION);
    expect(await getLastPulledAt(db)).toBeNull();
  });

  it('leaves the watermark of the last finished pull where it was', async () => {
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    await recordPullPosition(db, POSITION);
    expect(await getLastPulledAt(db)).toBe('2026-09-02T09:00:00.000Z');
    expect(await getPullPosition(db)).toBe(POSITION);
  });

  it('moves with each page rather than adding a row', async () => {
    await recordPullPosition(db, POSITION);
    await recordPullPosition(db, 'the next page');
    expect(await getPullPosition(db)).toBe('the next page');
    expect(await db.select().from(syncState)).toHaveLength(1);
  });

  it('is gone once the download finishes, in the write that records the watermark', async () => {
    await recordPullPosition(db, POSITION);
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(await getPullPosition(db)).toBeNull();

    await recordGuestCataloguePosition(db, POSITION);
    await recordGuestCataloguePull(db, '2026-09-02T09:00:00.000Z');
    expect(await getGuestCataloguePosition(db)).toBeNull();
  });

  it('can be forgotten with the watermark beside it, and leaves the other download alone', async () => {
    const seedBoth = async () => {
      await recordPull(db, '2026-09-02T09:00:00.000Z');
      await recordPullPosition(db, POSITION);
      await recordGuestCataloguePull(db, '2026-09-02T10:00:00.000Z');
      await recordGuestCataloguePosition(db, 'the guest');
    };
    const held = async () => [
      await getLastPulledAt(db),
      await getPullPosition(db),
      await getGuestCatalogueWatermark(db),
      await getGuestCataloguePosition(db),
    ];

    await seedBoth();
    await forgetPull(db);
    expect(await held()).toEqual([null, null, '2026-09-02T10:00:00.000Z', 'the guest']);

    await seedBoth();
    await forgetGuestCataloguePull(db);
    expect(await held()).toEqual(['2026-09-02T09:00:00.000Z', POSITION, null, null]);
  });

  it('belongs to one download: the guest’s and the account’s never meet', async () => {
    await recordGuestCataloguePosition(db, POSITION);
    expect(await getPullPosition(db)).toBeNull();

    await recordPullPosition(db, 'the account');
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(await getGuestCataloguePosition(db)).toBe(POSITION);
    expect(await getGuestCatalogueWatermark(db)).toBeNull();
  });

  it('goes at sign-out, because it belongs to the account that left', async () => {
    await recordPullPosition(db, POSITION);
    await recordGuestCataloguePosition(db, POSITION);
    await forgetLastPulledAt(db);
    expect(await getPullPosition(db)).toBeNull();
    expect(await getGuestCataloguePosition(db)).toBeNull();
  });

  it('reads a blank one as none', async () => {
    await db.run(sql`insert into sync_state (id, position) values ('sync_state', '   ')`);
    expect(await getPullPosition(db)).toBeNull();
  });
});

describe('whose logbook this phone keeps (#115)', () => {
  it('is nobody’s on a phone that no account has claimed', async () => {
    expect(await getLogbookOwner(db)).toBeNull();
  });

  it('comes back as the session reported it, the address included', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: 'jana@example.com' });
    expect(await getLogbookOwner(db)).toEqual({ id: 'user-a', email: 'jana@example.com' });
  });

  it('keeps an account with no address, and says so rather than inventing one', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: null });
    expect(await getLogbookOwner(db)).toEqual({ id: 'user-a', email: null });
  });

  it('keeps one row, so a second account replaces the first rather than standing beside it', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: 'jana@example.com' });
    await recordLogbookOwner(db, { id: 'user-b', email: 'petr@example.com' });
    expect(await getLogbookOwner(db)).toEqual({ id: 'user-b', email: 'petr@example.com' });
    const rows = await db.select().from(syncState);
    expect(rows.filter((row) => row.userId !== null)).toHaveLength(1);
  });

  it('is a row of its own: the watermarks and positions never touch it, nor it them', async () => {
    await recordPull(db, '2026-09-02T08:59:00.000Z');
    await recordGuestCataloguePull(db, '2026-09-01T08:00:00.000Z');
    await recordLogbookOwner(db, { id: 'user-a', email: 'jana@example.com' });
    await recordPullPosition(db, 'page-2');
    // A refused position forgets the account's download (#76); the owner is not part of it.
    await forgetPull(db);
    expect(await getLogbookOwner(db)).toEqual({ id: 'user-a', email: 'jana@example.com' });
    expect(await getLastPulledAt(db)).toBeNull();
    expect(await getGuestCatalogueWatermark(db)).toBe('2026-09-01T08:00:00.000Z');
  });

  it('goes with every erase, so a signed-out phone is nobody’s', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: 'jana@example.com' });
    await forgetLastPulledAt(db);
    expect(await getLogbookOwner(db)).toBeNull();
  });

  it('refuses an account with no id rather than storing a second way to say "nobody"', async () => {
    await expect(recordLogbookOwner(db, { id: '  ', email: 'jana@example.com' })).rejects.toThrow(/no id/);
    expect(await getLogbookOwner(db)).toBeNull();
  });

  it('reads a blank address as none', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: '  ' });
    expect(await getLogbookOwner(db)).toEqual({ id: 'user-a', email: null });
  });

  it('reads through the same query a live screen would', async () => {
    await recordLogbookOwner(db, { id: 'user-a', email: 'jana@example.com' });
    expect(readLogbookOwner(await logbookOwnerQuery(db))).toEqual({ id: 'user-a', email: 'jana@example.com' });
  });

  it('never throws on rows a live query might hand it', () => {
    expect(readLogbookOwner([])).toBeNull();
    expect(readLogbookOwner([null])).toBeNull();
    expect(readLogbookOwner([{ userId: 42 }])).toBeNull();
    expect(readLogbookOwner('nonsense' as unknown as unknown[])).toBeNull();
  });
});

describe('whether the account ever downloaded here (#115)', () => {
  it('is no on a phone that never pulled as an account', async () => {
    await recordGuestCataloguePull(db, '2026-09-01T08:00:00.000Z');
    expect(await hasAccountDownload(db)).toBe(false);
  });

  it('is yes once a pull finished, and yes while one is under way', async () => {
    await recordPullPosition(db, 'page-2');
    expect(await hasAccountDownload(db)).toBe(true);
    await recordPull(db, '2026-09-02T08:59:00.000Z');
    expect(await hasAccountDownload(db)).toBe(true);
  });

  it('is no again after an erase', async () => {
    await recordPull(db, '2026-09-02T08:59:00.000Z');
    await forgetLastPulledAt(db);
    expect(await hasAccountDownload(db)).toBe(false);
  });
});

/** **Whether a whole catalogue ever came down** (#158): what tells an empty map from one still filling. */
describe('a finished download', () => {
  const finished = async () => readDownloadFinished(await downloadFinishedQuery(db));

  it('is not there on a new device, nor while the first one is part way', async () => {
    expect(await finished()).toBe(false);
    await recordGuestCataloguePosition(db, 'page-2');
    await recordPullPosition(db, 'page-3');
    expect(await finished()).toBe(false);
  });

  it('is a guest’s or an account’s', async () => {
    await recordGuestCataloguePull(db, '2026-09-02T09:00:00.000Z');
    expect(await finished()).toBe(true);
    await forgetLastPulledAt(db);
    expect(await finished()).toBe(false);
    await recordPull(db, '2026-09-02T09:00:00.000Z');
    expect(await finished()).toBe(true);
  });

  it('is not the row that says whose logbook this is', async () => {
    await recordLogbookOwner(db, { id: 'jana', email: 'jana@example.com' });
    expect(await finished()).toBe(false);
  });
});

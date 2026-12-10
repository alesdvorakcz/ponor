import { onLocalWrite } from './dirty';
import { dropQueuedReport, queueReport, queuedReports, wipeQueuedReports } from './reportQueue';
import { queuedReports as table } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * **Reports waiting on the phone (#57).** *Send report* writes one row here and the sync sends it after
 * its push. Local only, like the suggestion queue: no flag, no clock, no tombstone.
 */

let db: TestDb;
beforeEach(() => {
  db = createTestDb();
});

const report = { kind: 'site', placeId: 'site-1', reason: 'spam', note: 'An advert' } as const;

describe('queueReport', () => {
  it('queues a report', async () => {
    const id = await queueReport(db, report);

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const rows = await queuedReports(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, kind: 'site', placeId: 'site-1', reason: 'spam', note: 'An advert' });
    expect(Number.isNaN(Date.parse(rows[0]?.createdAt ?? ''))).toBe(false);
  });

  it('a second report for the same place replaces the first', async () => {
    await queueReport(db, report);
    const id = await queueReport(db, { kind: 'site', placeId: 'site-1', reason: 'personal', note: null });

    const rows = await queuedReports(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, reason: 'personal', note: null });
  });

  it('a report that fails to queue keeps the one already waiting for the place', async () => {
    const first = await queueReport(db, report);
    const insert = jest.spyOn(db, 'insert').mockImplementationOnce(() => {
      throw new Error('database or disk is full');
    });

    await expect(queueReport(db, { kind: 'site', placeId: 'site-1', reason: 'personal', note: null })).rejects.toThrow(
      'database or disk is full',
    );
    insert.mockRestore();

    const rows = await queuedReports(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first, reason: 'spam', note: 'An advert' });
  });

  it('keeps a site and a centre of the same id apart', async () => {
    await queueReport(db, report);
    await queueReport(db, { ...report, kind: 'center' });
    expect(await queuedReports(db)).toHaveLength(2);
  });

  it('announces the write', async () => {
    const seen = jest.fn();
    const off = onLocalWrite(seen);
    await queueReport(db, report);
    off();
    expect(seen).toHaveBeenCalled();
  });
});

describe('queuedReports', () => {
  it('reads oldest first', async () => {
    const a = await queueReport(db, { ...report, placeId: 'a' });
    const b = await queueReport(db, { ...report, placeId: 'b' });
    expect((await queuedReports(db)).map((row) => row.id)).toEqual([a, b]);
  });

  it('reads a reason this build does not know as other, and skips an unknown kind', async () => {
    const stamp = '2026-12-10T09:00:00.000Z';
    await db.insert(table).values([
      { id: 'r1', kind: 'site', placeId: 'a', reason: 'harassment', note: null, createdAt: stamp },
      { id: 'r2', kind: 'wreck', placeId: 'b', reason: 'spam', note: null, createdAt: stamp },
    ]);
    const rows = await queuedReports(db);
    expect(rows.map((row) => [row.id, row.reason])).toEqual([['r1', 'other']]);
  });
});

describe('dropQueuedReport and wipeQueuedReports', () => {
  it('drops one', async () => {
    const a = await queueReport(db, { ...report, placeId: 'a' });
    const b = await queueReport(db, { ...report, placeId: 'b' });
    await dropQueuedReport(db, a);
    expect((await queuedReports(db)).map((row) => row.id)).toEqual([b]);
  });

  it('wipes all', async () => {
    await queueReport(db, { ...report, placeId: 'a' });
    await queueReport(db, { ...report, placeId: 'b' });
    await wipeQueuedReports(db);
    expect(await queuedReports(db)).toEqual([]);
  });
});

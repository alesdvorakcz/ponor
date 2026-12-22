import { csvExport, jsonExport } from '../domain/dataExport';
import { createCertification } from './certifications';
import { readExportSource } from './exportSource';
import { roomBeingMade } from './makeRoom';
import { diveCenters, dives, diveSamples, diveSites } from './schema';
import { recordLogbookOwner, recordPull } from './syncState';
import { createTestDb, type TestDb } from './testDb';

/**
 * **What the export asks of a browser's database** (#141): a logbook too long for one read exports
 * whole, and no read of it starts at a moment Safari cannot answer one.
 *
 * Both are `readAll.web.ts`'s to give, and what is checked here is that every read the export is made
 * of goes through it. Jest resolves `./readAll` to the phone's, so the browser's is put in its place.
 */
jest.mock('./readAll', () => jest.requireActual('./readAll.web'));
jest.mock('./makeRoom', () => ({ ...jest.requireActual('./makeRoom'), roomBeingMade: jest.fn(() => null) }));
const mockRoomBeingMade = roomBeingMade as jest.Mock;

const stamp = '2026-09-01T08:00:00.000Z';
const local = { createdAt: stamp, updatedAt: stamp, dirty: true };
const pulled = { createdAt: stamp, updatedAt: stamp, dirty: false };

/**
 * There a synchronous read hands back at most 1 MiB (DESIGN.md §9), about 1,700 dives. The ceiling is
 * put on the database itself, so a read that went round `readAll` would meet it too.
 */
describe('past what one read can return', () => {
  const CEILING = 1_048_572;

  /** Refuses any answer longer than a browser can return, in expo-sqlite's words. */
  function putCeilingOn(db: TestDb): void {
    const client = db.$client;
    const prepare = client.prepare.bind(client);
    client.prepare = ((source: string) => {
      const statement = prepare(source);
      const all = statement.all.bind(statement);
      statement.all = (...params: unknown[]) => {
        const rows = all(...params);
        const size = JSON.stringify(rows).length;
        if (size <= CEILING) return rows;
        throw new Error(`The synchronous result is ${size} bytes, which is more than the ${CEILING} bytes that synchronous calls can return on web.`);
      };
      return statement;
    }) as typeof client.prepare;
  }

  const DIVES = 4_000;
  /** Every tenth dive has a profile, an hour at one reading in ten seconds. */
  const WITH_PROFILE = 10;
  /** Everybody's sites, and as many centres. The diver's own one of each comes after them all. */
  const PLACES = 3_000;

  const id = (i: number) => `dive-${String(i).padStart(5, '0')}`;

  it('carries every dive, every profile and the diver’s own places', async () => {
    const db = createTestDb();
    const series = Array.from({ length: 360 }, (_, i): [number, number, number, null] => [i * 10, 18.25, 24.5, null]);
    db.transaction((tx) => {
      for (let i = 0; i < DIVES; i++) {
        const day = new Date(Date.UTC(2010, 0, 1 + i)).toISOString().slice(0, 10);
        tx.insert(dives).values({ id: id(i), date: day, siteName: `Invented reef ${i}`, notes: 'n'.repeat(120), ...local }).run();
        if (i % WITH_PROFILE === 0) tx.insert(diveSamples).values({ id: id(i), series, ...local }).run();
      }
      for (const table of [diveSites, diveCenters]) {
        for (let i = 0; i < PLACES; i++) {
          tx.insert(table).values({ id: `place-${i}`, name: `A place ${i}`, description: 'd'.repeat(200), createdBy: 'somebody', ...pulled }).run();
        }
        tx.insert(table).values({ id: 'place-own', name: 'Z, the diver’s own', createdBy: 'diver', ...pulled }).run();
      }
    });
    await createCertification(db, { agency: 'SSI', course: 'Open Water' });
    await recordLogbookOwner(db, { id: 'diver', email: null });
    await recordPull(db, stamp);
    // Without this the test proves nothing about a table one read could have returned.
    for (const table of [dives, diveSamples, diveSites, diveCenters]) {
      expect(JSON.stringify(db.select().from(table).all()).length).toBeGreaterThan(CEILING);
    }
    putCeilingOn(db);

    const source = await readExportSource(db, true);

    const everyDive = Array.from({ length: DIVES }, (_, i) => id(i));
    const json = JSON.parse(jsonExport(source).text) as Record<'dives' | 'diveSites' | 'diveCenters' | 'certifications', { id: string }[]> & {
      diveSamples: { id: string; series: unknown[] }[];
    };
    expect(json.dives.map((dive) => dive.id).sort()).toEqual(everyDive);
    expect(json.diveSamples.map((row) => row.id).sort()).toEqual(everyDive.filter((_, i) => i % WITH_PROFILE === 0));
    expect(json.diveSamples.every((row) => row.series.length === series.length)).toBe(true);
    expect(json.diveSites.map((site) => site.id)).toEqual(['place-own']);
    expect(json.diveCenters.map((center) => center.id)).toEqual(['place-own']);
    expect(json.certifications).toHaveLength(1);
    const sites = new Set(csvExport(source, 'metric').text.match(/Invented reef \d+/gu));
    expect(sites.size).toBe(DIVES);
  });
});

/**
 * While the worker takes room for a pull or an import (`makeRoom.web.ts`), a synchronous read would
 * leave Safari frozen for 15 s and the export failed. `readAll.web.test.ts` has the wait; this has that
 * **every** read of the export asks first, in the same go as it reads. So it also catches a table read
 * some other way whose rows a test could never make long enough.
 */
it('asks whether room is being made before every read', async () => {
  let asked = false;
  const read: string[] = [];
  const unasked: string[] = [];
  const db = createTestDb({
    onStatement: (sql) => {
      (asked ? read : unasked).push(sql);
      asked = false;
    },
  });
  await recordLogbookOwner(db, { id: 'diver', email: null });
  await recordPull(db, stamp);
  unasked.length = 0;
  mockRoomBeingMade.mockImplementation(() => {
    asked = true;
    return null;
  });

  await readExportSource(db, true);

  expect(unasked).toEqual([]);
  // The nine lists, whose logbook it is, and whether all of it is here.
  expect(read.length).toBeGreaterThanOrEqual(11);
});

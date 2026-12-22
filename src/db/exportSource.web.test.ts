import { csvExport, jsonExport } from '../domain/dataExport';
import { createCertification } from './certifications';
import { readExportSource } from './exportSource';
import { dives, diveSamples } from './schema';
import { createTestDb, type TestDb } from './testDb';

/**
 * **A logbook too long for one read exports whole in a browser** (#141).
 *
 * There a synchronous read hands back at most 1 MiB (DESIGN.md §9), about 1,700 dives, and the
 * export reads every dive and every profile. `readAll.web.ts` pages them; what is checked here is
 * that every table the export is made of is read through it. Jest resolves `./readAll` to the
 * phone's, so the browser's is put in its place, and the ceiling is put on the database itself: a
 * read that went round `readAll` would meet it too.
 */
jest.mock('./readAll', () => jest.requireActual('./readAll.web'));

const CEILING = 1_048_572;

/** Refuses any answer longer than a browser can return, in expo-sqlite's words, and counts them. */
function putCeilingOn(db: TestDb): { refused: number } {
  const met = { refused: 0 };
  const client = db.$client;
  const prepare = client.prepare.bind(client);
  client.prepare = ((source: string) => {
    const statement = prepare(source);
    const all = statement.all.bind(statement);
    statement.all = (...params: unknown[]) => {
      const rows = all(...params);
      const size = JSON.stringify(rows).length;
      if (size <= CEILING) return rows;
      met.refused += 1;
      throw new Error(`The synchronous result is ${size} bytes, which is more than the ${CEILING} bytes that synchronous calls can return on web.`);
    };
    return statement;
  }) as typeof client.prepare;
  return met;
}

const DIVES = 4_000;
/** Every tenth dive has a profile, an hour at one reading in ten seconds. */
const WITH_PROFILE = 10;

const id = (i: number) => `dive-${String(i).padStart(5, '0')}`;

it('carries every dive and every profile, past what one read can return', async () => {
  const db = createTestDb();
  const stamp = '2026-09-01T08:00:00.000Z';
  const series = Array.from({ length: 360 }, (_, i): [number, number, number, null] => [i * 10, 18.25, 24.5, null]);
  db.transaction((tx) => {
    for (let i = 0; i < DIVES; i++) {
      const day = new Date(Date.UTC(2010, 0, 1 + i)).toISOString().slice(0, 10);
      tx.insert(dives).values({ id: id(i), date: day, siteName: `Invented reef ${i}`, notes: 'n'.repeat(120), createdAt: stamp, updatedAt: stamp, dirty: true }).run();
      if (i % WITH_PROFILE === 0) tx.insert(diveSamples).values({ id: id(i), series, createdAt: stamp, updatedAt: stamp, dirty: true }).run();
    }
  });
  await createCertification(db, { agency: 'SSI', course: 'Open Water' });
  const ceiling = putCeilingOn(db);

  const source = await readExportSource(db, null);

  // Met by the dives and by the profiles: without that this proves nothing.
  expect(ceiling.refused).toBeGreaterThan(1);
  const everyDive = Array.from({ length: DIVES }, (_, i) => id(i));
  const json = JSON.parse(jsonExport(source).text) as { dives: { id: string }[]; diveSamples: { id: string; series: unknown[] }[]; certifications: unknown[] };
  expect(json.dives.map((dive) => dive.id).sort()).toEqual(everyDive);
  expect(json.diveSamples.map((row) => row.id).sort()).toEqual(everyDive.filter((_, i) => i % WITH_PROFILE === 0));
  expect(json.diveSamples.every((row) => row.series.length === series.length)).toBe(true);
  expect(json.certifications).toHaveLength(1);
  const sites = new Set(csvExport(source, 'metric').text.match(/Invented reef \d+/gu));
  expect(sites.size).toBe(DIVES);
});

import { act, renderHook } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';

import { createDiveSite } from './catalogue';
import { diveCenters, diveSites } from './schema';
import { createTestDb, type TestDb } from './testDb';
import { LIVE_READ_WINDOW_MS, useLiveQuery } from './useLiveQuery';

/**
 * **A live read, at most once per window (#76).** SQLite tells the app about every row it changes, and
 * a catalogue download changes thousands. Reading the whole list again for each of them would freeze
 * the screen for tens of seconds, so the first change is read at once and the rest are read together.
 *
 * Real queries over a real database; only the change listener is the test's own, because the native
 * module that has one cannot run here.
 */

type Change = { tableName: string };
const mockListeners = new Set<(change: Change) => void>();
jest.mock('expo-sqlite', () => ({
  ...jest.requireActual('expo-sqlite'),
  addDatabaseChangeListener: (listener: (change: Change) => void) => {
    mockListeners.add(listener);
    return { remove: () => mockListeners.delete(listener) };
  },
}));

let db: TestDb;
let reads: number;

beforeEach(() => {
  jest.useFakeTimers();
  mockListeners.clear();
  reads = 0;
  db = createTestDb({
    onStatement: (sql) => {
      if (sql.startsWith('select')) reads += 1;
    },
  });
});

afterEach(() => jest.useRealTimers());

const names = (data: { name: string | null }[]) => data.map((row) => row.name);

/** What SQLite says after a write: one call per changed row. */
async function changed(tableName: string, rows = 1): Promise<void> {
  await act(async () => {
    for (let n = 0; n < rows; n += 1) for (const listener of [...mockListeners]) listener({ tableName });
  });
}

const advance = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

/** A read that ends when the test says so — for what a real, instant one cannot show. */
function heldQuery() {
  const held: { resolve: (rows: unknown[]) => void; reject: (error: Error) => void }[] = [];
  const query = {
    config: { table: diveSites },
    then: (ok: (rows: unknown[]) => unknown, bad: (error: Error) => unknown) =>
      new Promise<unknown[]>((resolve, reject) => held.push({ resolve, reject })).then(ok, bad),
  };
  return { query: query as unknown as ReturnType<typeof sitesOf>, held };
}

const sitesOf = (on: TestDb) => on.select().from(diveSites).orderBy(diveSites.name);

describe('a live read (#76)', () => {
  it('reads once when it appears, and says when it did', async () => {
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    reads = 0;

    const { result } = await renderHook(() => useLiveQuery(sitesOf(db)));
    await act(async () => undefined);

    expect(names(result.current.data)).toEqual(['Blue Hole']);
    expect(result.current.updatedAt).toBeInstanceOf(Date);
    expect(result.current.error).toBeUndefined();
    expect(reads).toBe(1);
  });

  it('shows the first change at once — a saved dive does not wait', async () => {
    const { result } = await renderHook(() => useLiveQuery(sitesOf(db)));
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    await changed('dive_sites');

    expect(names(result.current.data)).toEqual(['Blue Hole']);
  });

  it('reads 500 changes as two: the first, and the rest together', async () => {
    const { result } = await renderHook(() => useLiveQuery(sitesOf(db)));
    reads = 0;

    await changed('dive_sites', 500);
    expect(reads).toBe(1);

    await createDiveSite(db, { name: 'The last of them' }, 'pending');
    reads = 0;
    await advance(LIVE_READ_WINDOW_MS);
    expect(reads).toBe(1);
    expect(names(result.current.data)).toEqual(['The last of them']);

    // Nothing more came, so nothing more is read — not even when the window after it ends.
    await advance(10 * LIVE_READ_WINDOW_MS);
    expect(reads).toBe(1);
  });

  it('reads no more than once a window while changes keep coming', async () => {
    await renderHook(() => useLiveQuery(sitesOf(db)));
    reads = 0;

    for (let n = 0; n < 50; n += 1) {
      await changed('dive_sites', 20);
      await advance(LIVE_READ_WINDOW_MS / 10);
    }

    // Five windows' worth of changes: the first at once, then one per window.
    expect(reads).toBeGreaterThanOrEqual(5);
    expect(reads).toBeLessThanOrEqual(7);
  });

  it('shows a change at once again after a quiet window', async () => {
    await renderHook(() => useLiveQuery(sitesOf(db)));
    await changed('dive_sites');
    await advance(LIVE_READ_WINDOW_MS);
    reads = 0;

    await changed('dive_sites');
    expect(reads).toBe(1);
  });

  it('does not read for another table', async () => {
    await renderHook(() => useLiveQuery(sitesOf(db)));
    reads = 0;
    await changed('dive_centers', 500);
    await advance(LIVE_READ_WINDOW_MS);
    expect(reads).toBe(0);
  });

  it('stops listening and waiting when it goes away', async () => {
    const { unmount } = await renderHook(() => useLiveQuery(sitesOf(db)));
    await changed('dive_sites', 2);
    reads = 0;

    await act(async () => unmount());
    expect(mockListeners.size).toBe(0);
    await advance(LIVE_READ_WINDOW_MS);
    expect(reads).toBe(0);
  });

  it('follows its deps: the new query, and no timer left from the old one', async () => {
    await createDiveSite(db, { name: 'Blue Hole' }, 'pending');
    await createDiveSite(db, { name: 'Shark Point' }, 'pending');
    const { result, rerender } = await renderHook(
      ({ name }: { name: string }) => useLiveQuery(db.select().from(diveSites).where(eq(diveSites.name, name)), [name]),
      { initialProps: { name: 'Blue Hole' } },
    );
    await changed('dive_sites', 2);

    await rerender({ name: 'Shark Point' });

    expect(names(result.current.data)).toEqual(['Shark Point']);
    expect(mockListeners.size).toBe(1);
    // The old query had a change waiting for its window to end.
    reads = 0;
    await advance(LIVE_READ_WINDOW_MS);
    expect(reads).toBe(0);
  });

  it('watches the table its query reads', async () => {
    await renderHook(() => useLiveQuery(db.select().from(diveCenters)));
    reads = 0;
    await changed('dive_centers');
    expect(reads).toBe(1);
  });

  it('keeps the newest answer when an older read ends after it', async () => {
    const { query, held } = heldQuery();
    const { result } = await renderHook(() => useLiveQuery(query));
    await changed('dive_sites');
    expect(held).toHaveLength(2);

    await act(async () => held[1]?.resolve([{ name: 'newer' }]));
    await act(async () => held[0]?.resolve([{ name: 'older' }]));
    expect(names(result.current.data)).toEqual(['newer']);
  });

  it('shows an answer even while a newer read is on its way', async () => {
    const { query, held } = heldQuery();
    const { result } = await renderHook(() => useLiveQuery(query));
    await changed('dive_sites');
    await act(async () => held[0]?.resolve([{ name: 'first' }]));
    expect(names(result.current.data)).toEqual(['first']);
  });

  it('reports a failed read, and answers again after it (`useCurrentError` tells which is current)', async () => {
    const { query, held } = heldQuery();
    const { result } = await renderHook(() => useLiveQuery(query));
    const broken = new Error('disk I/O');
    await act(async () => held[0]?.reject(broken));
    expect(result.current.error).toBe(broken);
    expect(result.current.updatedAt).toBeUndefined();

    await changed('dive_sites');
    await act(async () => held[1]?.resolve([{ name: 'back' }]));
    expect(names(result.current.data)).toEqual(['back']);
    expect(result.current.updatedAt).toBeInstanceOf(Date);
  });

  // The rows stay the old query's until the new one answers, and its end may come after the page has drawn itself for
  // the new one (#267). Only the read itself knows which query it was started for.
  it('says whether its answer is for what it is asked now', async () => {
    const { query, held } = heldQuery();
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useLiveQuery(query, [id]), { initialProps: { id: 'a' } });
    expect(result.current.answered).toBe(false);
    await act(async () => held[0]?.resolve([{ name: 'of a' }]));
    expect(result.current.answered).toBe(true);

    await rerender({ id: 'b' });
    expect(names(result.current.data)).toEqual(['of a']);
    expect(result.current.answered).toBe(false);
    await act(async () => held[1]?.reject(new Error('disk I/O')));
    expect(result.current.answered).toBe(true);
  });

  it('says so when it is handed something it cannot watch', async () => {
    const { query } = heldQuery();
    const unwatchable = { ...query, config: { table: 'a subquery' } } as unknown as typeof query;
    const { result } = await renderHook(() => useLiveQuery(unwatchable));
    expect(result.current.error?.message).toMatch(/plain table/);
    expect(result.current.answered).toBe(true);
  });
});

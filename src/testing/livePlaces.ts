import { act } from '@testing-library/react-native';
import { getTableName } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

import { createTestDb, type TestDb } from '../db/testDb';
import type { DiveCenter, DiveSite } from '../domain/types';

/**
 * **The place hooks' live reads over a real database** (#55) — what a hook's own suite needs to show
 * that it reads the diver's version, and keeps reading it: real queries on `createTestDb()`, the real
 * `useLiveQuery`, and only the change listener the test's own, because the native module that has one
 * cannot run here (`useLiveQuery.test.ts` does the same by hand).
 *
 * `jest.mock` is hoisted above every import, so a suite hands its factories this file by
 * `jest.requireActual` (the one `require` this repo's ESLint takes, and the same instance the suite
 * imports):
 *
 *   jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
 *   jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
 *
 * and opens a database per test with `openLiveDb()` (fake timers on: a change read at once opens
 * `LIVE_READ_WINDOW_MS`, and `tableChanged` steps past it).
 */

type Change = { tableName: string };
const listeners = new Set<(change: Change) => void>();
let current: TestDb | null = null;

/** `expo-sqlite` as it is, but for `addDatabaseChangeListener`, which `tableChanged` drives. */
export function expoSqliteWithChanges(): Record<string, unknown> {
  return {
    ...jest.requireActual<Record<string, unknown>>('expo-sqlite'),
    addDatabaseChangeListener: (listener: (change: Change) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
}

/** `db/client` with the test's database as `db`, read at each use so every test gets its own. */
export function clientOnTestDb(): { readonly db: TestDb } {
  return {
    get db() {
      if (current === null) throw new Error('livePlaces: openLiveDb() before the first read');
      return current;
    },
  };
}

/** A fresh database for this test, and no listener left from the last. */
export function openLiveDb(): TestDb {
  listeners.clear();
  current = createTestDb();
  return current;
}

/**
 * What SQLite says after a write to `table`, then the read window it opens, so the next change is read
 * at once too. `db/useLiveQuery` is required here rather than imported: it imports `expo-sqlite`, whose
 * mock is this file, and an import at the top would load it inside its own factory.
 */
export async function tableChanged(table: SQLiteTable): Promise<void> {
  const tableName = getTableName(table);
  await act(async () => {
    for (const listener of [...listeners]) listener({ tableName });
  });
  const { LIVE_READ_WINDOW_MS } = jest.requireActual<typeof import('../db/useLiveQuery')>('../db/useLiveQuery');
  await act(async () => jest.advanceTimersByTimeAsync(LIVE_READ_WINDOW_MS));
}

/** Lets the reads a render started land. */
export async function readsLanded(): Promise<void> {
  await act(async () => undefined);
}

/**
 * A read of `table` that answers when the test says so — for what an instant one cannot show, such as
 * a hook that has one of its two reads in hand and not the other.
 */
export function heldRead(table: SQLiteTable) {
  const waiting: { resolve: (rows: unknown[]) => void; reject: (error: Error) => void }[] = [];
  const query = {
    config: { table },
    then: (ok: (rows: unknown[]) => unknown, bad: (error: Error) => unknown) =>
      new Promise<unknown[]>((resolve, reject) => waiting.push({ resolve, reject })).then(ok, bad),
  };
  return {
    query,
    /** Answers every read waiting so far with `rows`. */
    answer: async (rows: unknown[]) => {
      await act(async () => {
        for (const read of waiting.splice(0)) read.resolve(rows);
      });
    },
    /** Fails every read waiting so far with `error`, as a read the database refused. */
    fail: async (error: Error) => {
      await act(async () => {
        for (const read of waiting.splice(0)) read.reject(error);
      });
    },
  };
}

/**
 * A public site as the phone holds it after a pull — the row `applyPulledDiveSites` takes (it sets the
 * flag itself) and the public place `saveOwnChanges` folds against.
 */
export const publicSite = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: 'site-1',
  name: 'Blue Hole',
  country: 'EG',
  latitude: 28.57,
  longitude: 34.54,
  salinity: null,
  waterBody: null,
  entry: [],
  maxDepthM: null,
  siteTypes: [],
  suitableFor: null,
  altNames: [],
  description: null,
  wreckName: null,
  wreckSunkYear: null,
  altitudeM: null,
  regionId: null,
  minDepthM: null,
  research: null,
  notice: null,
  source: null,
  pictures: [],
  rejectedAt: null,
  rejectionNote: null,
  createdBy: 'someone-else',
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

/** A public centre as the phone holds it after a pull. */
export const publicCentre = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: 'centre-1',
  name: 'Aquarius',
  country: 'EG',
  latitude: 27.85,
  longitude: 34.31,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: 'someone-else',
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

import { renderHook } from '@testing-library/react-native';

import type { DiveSite } from '../domain/types';
import { heldRead, openLiveDb, readsLanded, tableChanged } from '../testing/livePlaces';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { placeVersions } from './schema';
import type { TestDb } from './testDb';
import { useOwnVersions } from './useOwnVersions';

/**
 * **The diver's versions of public places, live, by place id** (#55) — the second read every place
 * hook makes. Real queries over a real database (`testing/livePlaces.ts`); only the change listener
 * is the test's, and `placeVersionRowsQuery` is wrapped so one test can hold its read.
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./placeVersions', () => ({
  ...jest.requireActual('./placeVersions'),
  placeVersionRowsQuery: jest.fn(jest.requireActual('./placeVersions').placeVersionRowsQuery),
}));

const mockVersionsQuery = placeVersionRowsQuery as jest.Mock;

const publicSite = { id: 'site-1', name: 'Blue Hole', latitude: 28.57, longitude: 34.54 } as unknown as DiveSite;

let db: TestDb;

beforeEach(() => {
  jest.useFakeTimers();
  db = openLiveDb();
});

afterEach(() => jest.useRealTimers());

it('keys each live version by its place', async () => {
  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite);

  const { result } = await renderHook(() => useOwnVersions());
  await readsLanded();

  expect(result.current.resolved).toBe(true);
  expect([...result.current.versions.keys()]).toEqual(['site-1']);
  expect(result.current.versions.get('site-1')).toEqual({
    id: 'site-1',
    kind: 'site',
    fields: { name: 'My Blue Hole' },
    waiting: {},
  });
});

it('reads a version written while it is mounted, and lets one go once it is tombstoned', async () => {
  const { result } = await renderHook(() => useOwnVersions());
  await readsLanded();
  expect(result.current.versions.size).toBe(0);

  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite);
  await tableChanged(placeVersions);
  expect(result.current.versions.get('site-1')?.fields).toEqual({ name: 'My Blue Hole' });

  // Back to the public name: nothing of the diver's is left, so the row is a tombstone.
  await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole' }, publicSite);
  await tableChanged(placeVersions);
  expect(result.current.versions.size).toBe(0);
});

it('is not resolved until its read has answered', async () => {
  const held = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => held.query);

  const { result } = await renderHook(() => useOwnVersions());
  await readsLanded();
  expect(result.current.resolved).toBe(false);
  expect(result.current.versions.size).toBe(0);

  await held.answer([{ id: 'site-1', kind: 'site', fields: { name: 'Mine' }, waiting: {} }]);
  expect(result.current.resolved).toBe(true);
  expect(result.current.versions.get('site-1')?.fields).toEqual({ name: 'Mine' });
});

// R12's second half: a failed read counts as answered, with no versions, so every place hook goes on and
// its places read public rather than never.
it('counts a failed read as answered, with no versions', async () => {
  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite);
  const held = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => held.query);

  const { result } = await renderHook(() => useOwnVersions());
  await readsLanded();
  expect(result.current.resolved).toBe(false);

  await held.fail(new Error('database is locked'));
  expect(result.current.resolved).toBe(true);
  expect(result.current.versions.size).toBe(0);
});

it('hands over the same map until the read answers anew', async () => {
  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite);
  const { result, rerender } = await renderHook(() => useOwnVersions());
  await readsLanded();
  const first = result.current.versions;

  await rerender({});
  expect(result.current.versions).toBe(first);
});

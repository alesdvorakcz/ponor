import { renderHook } from '@testing-library/react-native';

import { openLiveDb, publicCentre, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveCenters, diveCenterRowQuery } from './catalogue';
import { db } from './client';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { placeVersions } from './schema';
import type { TestDb } from './testDb';
import { useDiveCenter } from './useDiveCenter';
import { useLiveQuery } from './useLiveQuery';

/**
 * **One catalogue centre, live, by id** (#36) — the read the dive form's *Centre* row captions with,
 * `useDiveSite`'s twin for the other table, and since #55 the centre as the diver sees it. The first
 * half fakes `useLiveQuery` as in `useDiveSite.test.ts`: what this hook owns is which queries it
 * subscribes to, what the subscriptions depend on, and how a row or no row becomes its answer. The
 * second half runs the real reads over a real database (`testing/livePlaces.ts`).
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./useLiveQuery', () => ({ ...jest.requireActual('./useLiveQuery'), useLiveQuery: jest.fn() }));
jest.mock('./catalogue', () => ({ ...jest.requireActual('./catalogue'), diveCenterRowQuery: jest.fn() }));
jest.mock('./placeVersions', () => ({ ...jest.requireActual('./placeVersions'), placeVersionRowsQuery: jest.fn() }));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;
const mockRowQuery = diveCenterRowQuery as unknown as jest.Mock;
const mockVersionsQuery = placeVersionRowsQuery as unknown as jest.Mock;

const ANSWERED = new Date('2026-08-16T09:15:00.000Z');
const row = { id: 'c1', name: 'Aqua Divers', country: 'EG', dirty: false };

type Answer = { data?: unknown[]; updatedAt?: Date };

/** Each read answers for itself: the row query with `rowRead`, the diver's versions with `versions`. */
function stubQueries(rowRead: Answer, versions: Answer = { data: [], updatedAt: ANSWERED }) {
  mockUseLiveQuery.mockImplementation((query: unknown) => {
    const state = query === 'the versions query' ? versions : rowRead;
    return { data: state.data ?? [], error: undefined, updatedAt: state.updatedAt };
  });
}

const rowSubscriptions = () => mockUseLiveQuery.mock.calls.filter(([query]) => query === 'the one-row query');

describe('which reads it makes, and what it answers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    openLiveDb();
    mockRowQuery.mockImplementation(() => 'the one-row query');
    mockVersionsQuery.mockImplementation(() => 'the versions query');
  });

  it('subscribes to that one row, keyed on its id, and to the diver’s versions', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    await renderHook(() => useDiveCenter('c1'));
    expect(mockRowQuery).toHaveBeenCalledWith(db, 'c1');
    // The deps: without them a reused screen would go on holding the first id's row.
    expect(mockUseLiveQuery).toHaveBeenCalledWith('the one-row query', ['c1']);
    expect(mockVersionsQuery).toHaveBeenCalledWith(db);
    expect(mockUseLiveQuery).toHaveBeenCalledWith('the versions query');
  });

  it('hands the row over once both reads have answered', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveCenter('c1'))).result.current).toBe(row);
  });

  it('lays the diver’s version over the row', async () => {
    stubQueries(
      { data: [row], updatedAt: ANSWERED },
      { data: [{ id: 'c1', kind: 'center', fields: { name: 'Aqua Divers Dahab' }, waiting: {} }], updatedAt: ANSWERED },
    );
    expect((await renderHook(() => useDiveCenter('c1'))).result.current).toMatchObject({ id: 'c1', name: 'Aqua Divers Dahab' });
  });

  it('hands over no row while the diver’s versions have not been read', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED }, { data: [] });
    expect((await renderHook(() => useDiveCenter('c1'))).result.current).toBeNull();
  });

  it('reads a row this device does not hold, or has not read yet, as no centre', async () => {
    stubQueries({ data: [], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveCenter('gone'))).result.current).toBeNull();
    stubQueries({ data: [] });
    expect((await renderHook(() => useDiveCenter('gone'))).result.current).toBeNull();
  });

  // `useLiveQuery` keeps the previous id's rows until the new query returns, so right after a new
  // centre is picked the read still holds the OLD centre. That row is not an answer for the new id —
  // the row would be captioned with the shop the dive is no longer with.
  it('does not hand over a row left from the id it was asked before', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useDiveCenter(id), {
      initialProps: { id: 'c1' },
    });
    expect(result.current).toBe(row);
    await rerender({ id: 'c2' });
    expect(rowSubscriptions().at(-1)).toEqual(['the one-row query', ['c2']]);
    expect(result.current).toBeNull();
  });

  // A dive with no centre asks for nothing — even while the read still holds the row from before.
  it('reads no centre for no id', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    const { result } = await renderHook(() => useDiveCenter(null));
    expect(result.current).toBeNull();
    expect(mockRowQuery).toHaveBeenCalledWith(db, '');
  });
});

describe('over a real database (#55)', () => {
  let testDb: TestDb;

  beforeEach(async () => {
    jest.useFakeTimers();
    testDb = openLiveDb();
    mockUseLiveQuery.mockImplementation(jest.requireActual('./useLiveQuery').useLiveQuery);
    mockRowQuery.mockImplementation(jest.requireActual('./catalogue').diveCenterRowQuery);
    mockVersionsQuery.mockImplementation(jest.requireActual('./placeVersions').placeVersionRowsQuery);
    await applyPulledDiveCenters(testDb, [publicCentre()]);
  });

  afterEach(() => jest.useRealTimers());

  it('reads the diver’s name and position, a version written while mounted, and the public centre once it is tombstoned', async () => {
    await saveOwnChanges(testDb, 'center', 'centre-1', { name: 'Aquarius Dahab' }, publicCentre());
    const { result } = await renderHook(() => useDiveCenter('centre-1'));
    await readsLanded();
    expect(result.current).toMatchObject({ name: 'Aquarius Dahab', latitude: 27.85, country: 'EG' });

    await saveOwnChanges(testDb, 'center', 'centre-1', { latitude: 28.49, longitude: 34.51 }, publicCentre());
    await tableChanged(placeVersions);
    expect(result.current).toMatchObject({ name: 'Aquarius Dahab', latitude: 28.49, longitude: 34.51 });

    await saveOwnChanges(testDb, 'center', 'centre-1', { name: 'Aquarius', latitude: 27.85, longitude: 34.31 }, publicCentre());
    await tableChanged(placeVersions);
    expect(result.current).toMatchObject({ name: 'Aquarius', latitude: 27.85, longitude: 34.31 });
  });
});

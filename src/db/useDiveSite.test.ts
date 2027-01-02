import { renderHook } from '@testing-library/react-native';
import { useLayoutEffect } from 'react';

import { openLiveDb, publicSite, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveSites, diveSiteRowQuery } from './catalogue';
import { db } from './client';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { readAll } from './readAll';
import { placeVersions } from './schema';
import type { TestDb } from './testDb';
import { useDiveSite, useDiveSiteRead } from './useDiveSite';
import { useLiveQuery } from './useLiveQuery';

/**
 * **One catalogue site, live, by id** (#27's second review) — the read a dive's *Show on
 * map* decides with, and since #55 the site as the diver sees it.
 *
 * The first half fakes `useLiveQuery`, as in `useDiveSamples.test.ts`: what this hook owns is which
 * queries it subscribes to, what the subscriptions depend on, and how a row or no row becomes its
 * answer. The second half runs the real reads over a real database (`testing/livePlaces.ts`), so the
 * diver's version is shown to arrive, and to leave, while the hook is mounted.
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./useLiveQuery', () => ({ ...jest.requireActual('./useLiveQuery'), useLiveQuery: jest.fn() }));
jest.mock('./readAll', () => ({ readAll: jest.fn(jest.requireActual('./readAll').readAll) }));
jest.mock('./catalogue', () => ({ ...jest.requireActual('./catalogue'), diveSiteRowQuery: jest.fn() }));
jest.mock('./placeVersions', () => ({ ...jest.requireActual('./placeVersions'), placeVersionRowsQuery: jest.fn() }));

const mockUseLiveQuery = useLiveQuery as unknown as jest.Mock;
const mockRowQuery = diveSiteRowQuery as unknown as jest.Mock;
const mockVersionsQuery = placeVersionRowsQuery as unknown as jest.Mock;

const ANSWERED = new Date('2026-08-16T09:15:00.000Z');
const row = { id: 's1', name: 'Blue Hole', latitude: 43.0378, longitude: 16.1489 };

type Answer = { data?: unknown[]; updatedAt?: Date; error?: Error; answered?: boolean };

/** Each read answers for itself: the row query with `rowRead`, the diver's versions with `versions`. */
function stubQueries(rowRead: Answer, versions: Answer = { data: [], updatedAt: ANSWERED }) {
  mockUseLiveQuery.mockImplementation((query: unknown) => {
    const state = query === 'the versions query' ? versions : rowRead;
    const answered = state.answered ?? (state.updatedAt !== undefined || state.error !== undefined);
    return { data: state.data ?? [], error: state.error, updatedAt: state.updatedAt, answered };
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
    await renderHook(() => useDiveSite('s1'));
    expect(mockRowQuery).toHaveBeenCalledWith(db, 's1');
    // The deps: without them a reused screen would go on holding the first id's row.
    expect(mockUseLiveQuery).toHaveBeenCalledWith('the one-row query', ['s1']);
    expect(mockVersionsQuery).toHaveBeenCalledWith(db);
    expect(mockUseLiveQuery).toHaveBeenCalledWith('the versions query');
  });

  it('hands the row over once both reads have answered', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSite('s1'))).result.current).toBe(row);
  });

  it('lays the diver’s version over the row', async () => {
    stubQueries(
      { data: [row], updatedAt: ANSWERED },
      { data: [{ id: 's1', kind: 'site', fields: { name: 'My Hole', latitude: 43.1, longitude: 16.2 }, waiting: {} }], updatedAt: ANSWERED },
    );
    expect((await renderHook(() => useDiveSite('s1'))).result.current).toMatchObject({
      id: 's1',
      name: 'My Hole',
      latitude: 43.1,
      longitude: 16.2,
    });
  });

  it('hands over no row while the diver’s versions have not been read — the public name is not theirs', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED }, { data: [] });
    expect((await renderHook(() => useDiveSite('s1'))).result.current).toBeNull();
  });

  it('reads a row this device does not hold, or has not read yet, as no site', async () => {
    stubQueries({ data: [], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSite('gone'))).result.current).toBeNull();
    stubQueries({ data: [] });
    expect((await renderHook(() => useDiveSite('gone'))).result.current).toBeNull();
  });

  // #27's third review: `useLiveQuery` keeps the previous id's rows until the new query returns, so
  // right after a plan's site is edited the read still holds the OLD site. That row is not an answer
  // for the new id — the map would be pointed at the place the plan no longer goes.
  it('does not hand over a row left from the id it was asked before', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useDiveSite(id), {
      initialProps: { id: 's1' },
    });
    expect(result.current).toBe(row);
    await rerender({ id: 's2' });
    expect(rowSubscriptions().at(-1)).toEqual(['the one-row query', ['s2']]);
    expect(result.current).toBeNull();
  });

  // A dive with no site, or one that is not a plan, asks for nothing — even while the read still
  // holds the row from when it was a plan with a site.
  it('reads no site for no id', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    const { result } = await renderHook(() => useDiveSite(null));
    expect(result.current).toBeNull();
    expect(mockRowQuery).toHaveBeenCalledWith(db, '');
  });
});

// **Whether the read has answered, beside what it answered** (#161): the centre picker's map opens once,
// on the dive's site, so it must tell a site not read yet from a site that is not there. A gone site
// answers `null` and resolved, and the map moves on; one not read yet holds the map until it is.
describe('useDiveSiteRead', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    openLiveDb();
    mockRowQuery.mockImplementation(() => 'the one-row query');
    mockVersionsQuery.mockImplementation(() => 'the versions query');
  });

  it('is not resolved until the row and the diver’s versions have both answered', async () => {
    stubQueries({ data: [] }, { data: [] });
    expect((await renderHook(() => useDiveSiteRead('s1'))).result.current).toEqual({ site: null, resolved: false });
    stubQueries({ data: [row], updatedAt: ANSWERED }, { data: [] });
    expect((await renderHook(() => useDiveSiteRead('s1'))).result.current).toEqual({ site: null, resolved: false });
    stubQueries({ data: [] }, { data: [], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSiteRead('s1'))).result.current).toEqual({ site: null, resolved: false });
  });

  it('hands over the row, resolved, once both have', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSiteRead('s1'))).result.current).toEqual({ site: row, resolved: true });
  });

  it('answers a row this device does not hold as no site, resolved', async () => {
    stubQueries({ data: [], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSiteRead('gone'))).result.current).toEqual({ site: null, resolved: true });
  });

  // A failed read is an answer too (`isResolved`, db/liveQuery.ts): a page waiting on it would
  // otherwise wait for ever.
  it('answers a failed read as no site, resolved', async () => {
    stubQueries({ data: [], error: new Error('nope') });
    expect((await renderHook(() => useDiveSiteRead('s1'))).result.current).toEqual({ site: null, resolved: true });
  });

  // `useLiveQuery` keeps the previous id's answer until the new query returns, `updatedAt` with it:
  // read as resolved, the old answer would say the new site is not there.
  it('is not resolved while the answer in hand is the id before’s', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED, answered: false });
    expect((await renderHook(() => useDiveSiteRead('s2'))).result.current).toEqual({ site: null, resolved: false });
  });

  it('is what useDiveSite answers, without the flag', async () => {
    stubQueries({ data: [row], updatedAt: ANSWERED });
    expect((await renderHook(() => useDiveSite('s1'))).result.current).toBe(row);
  });
});

describe('over a real database (#55)', () => {
  let testDb: TestDb;

  beforeEach(async () => {
    jest.useFakeTimers();
    testDb = openLiveDb();
    mockUseLiveQuery.mockImplementation(jest.requireActual('./useLiveQuery').useLiveQuery);
    mockRowQuery.mockImplementation(jest.requireActual('./catalogue').diveSiteRowQuery);
    mockVersionsQuery.mockImplementation(jest.requireActual('./placeVersions').placeVersionRowsQuery);
    await applyPulledDiveSites(testDb, [publicSite()]);
  });

  afterEach(() => jest.useRealTimers());

  // #267: a dive's page asks for no site until the dive itself is read. The empty answer to that may come when the page
  // has just been drawn for the dive's site and the read for it has not begun: taken for the site's own, it said that
  // the site is not there, and the page was drawn without its picture and then moved down.
  it('never takes the answer to no id for the site’s own, however late it comes', async () => {
    let answer = (_rows: unknown[]) => {};
    (readAll as jest.Mock).mockImplementationOnce(() => ({ then: (ok: typeof answer) => void (answer = ok) }));
    const drawn: ReturnType<typeof useDiveSiteRead>[] = [];
    const { rerender } = await renderHook(
      ({ id }: { id: string | null }) => {
        const read = useDiveSiteRead(id);
        useLayoutEffect(() => void drawn.push(read));
        useLayoutEffect(() => {
          if (id !== null) answer([]);
        }, [id]);
      },
      { initialProps: { id: null as string | null } },
    );
    await readsLanded();
    await rerender({ id: 'site-1' });
    await readsLanded();
    expect(drawn.filter(({ site, resolved }) => resolved && site === null)).toEqual([]);
    expect(drawn.at(-1)).toMatchObject({ resolved: true, site: { id: 'site-1' } });
  });

  it('reads the diver’s name and position, a version written while mounted, and the public site once it is tombstoned', async () => {
    await saveOwnChanges(testDb, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite());
    const { result } = await renderHook(() => useDiveSite('site-1'));
    await readsLanded();
    expect(result.current).toMatchObject({ name: 'My Blue Hole', latitude: 28.57, country: 'EG' });

    await saveOwnChanges(testDb, 'site', 'site-1', { latitude: 28.6, longitude: 34.6 }, publicSite());
    await tableChanged(placeVersions);
    expect(result.current).toMatchObject({ name: 'My Blue Hole', latitude: 28.6, longitude: 34.6 });

    await saveOwnChanges(testDb, 'site', 'site-1', { name: 'Blue Hole', latitude: 28.57, longitude: 34.54 }, publicSite());
    await tableChanged(placeVersions);
    expect(result.current).toMatchObject({ name: 'Blue Hole', latitude: 28.57, longitude: 34.54 });
  });
});

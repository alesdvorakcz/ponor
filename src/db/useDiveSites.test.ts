import { renderHook } from '@testing-library/react-native';

import { heldRead, openLiveDb, publicSite, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveSites, diveSiteRowsQuery } from './catalogue';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { diveSites, placeVersions } from './schema';
import type { TestDb } from './testDb';
import { useDiveSites } from './useDiveSites';

/**
 * **The catalogue's sites as the diver sees them, live** (#55): each site with the diver's own
 * version laid over it, read again when either table changes. Real queries over a real database
 * (`testing/livePlaces.ts`); the two query builders are wrapped only so a test can hold one read.
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./catalogue', () => ({
  ...jest.requireActual('./catalogue'),
  diveSiteRowsQuery: jest.fn(jest.requireActual('./catalogue').diveSiteRowsQuery),
}));
jest.mock('./placeVersions', () => ({
  ...jest.requireActual('./placeVersions'),
  placeVersionRowsQuery: jest.fn(jest.requireActual('./placeVersions').placeVersionRowsQuery),
}));

const mockSitesQuery = diveSiteRowsQuery as jest.Mock;
const mockVersionsQuery = placeVersionRowsQuery as jest.Mock;

let db: TestDb;

beforeEach(async () => {
  jest.useFakeTimers();
  db = openLiveDb();
  await applyPulledDiveSites(db, [publicSite(), publicSite({ id: 'site-2', name: 'Canyon' })]);
});

afterEach(() => jest.useRealTimers());

const MOVED = { name: 'My Blue Hole', latitude: 28.5701, longitude: 34.5402 };

it('reads each site with the diver’s name and position laid over it', async () => {
  await saveOwnChanges(db, 'site', 'site-1', MOVED, publicSite());

  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();

  expect(result.current.resolved).toBe(true);
  const byId = new Map(result.current.sites.map((site) => [site.id, site]));
  expect(byId.get('site-1')).toMatchObject({ ...MOVED, country: 'EG' });
  expect(byId.get('site-2')).toMatchObject({ name: 'Canyon', latitude: 28.57 });
});

it('reads a version written while it is mounted, and the public site once that version is tombstoned', async () => {
  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();
  const nameOf = () => result.current.sites.find((site) => site.id === 'site-1')?.name;
  expect(nameOf()).toBe('Blue Hole');

  await saveOwnChanges(db, 'site', 'site-1', MOVED, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.sites.find((site) => site.id === 'site-1')).toMatchObject(MOVED);

  await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole', latitude: 28.57, longitude: 34.54 }, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.sites.find((site) => site.id === 'site-1')).toMatchObject({
    name: 'Blue Hole',
    latitude: 28.57,
    longitude: 34.54,
  });
});

it('still reads a site the pull changed under the diver’s version', async () => {
  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite());
  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();

  await applyPulledDiveSites(db, [publicSite({ country: 'JO', updatedAt: '2026-09-01T00:00:00.000Z' })]);
  await tableChanged(diveSites);

  expect(result.current.sites.find((site) => site.id === 'site-1')).toMatchObject({ name: 'My Blue Hole', country: 'JO' });
});

it('is not resolved, and offers no site, until both reads have answered', async () => {
  const versions = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => versions.query);
  await saveOwnChanges(db, 'site', 'site-1', MOVED, publicSite());
  const rows = await jest.requireActual('./placeVersions').placeVersionRowsQuery(db);

  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();
  // The sites are in hand; drawing them now would show the public name for a moment.
  expect(result.current.resolved).toBe(false);
  expect(result.current.sites).toEqual([]);

  await versions.answer(rows);
  expect(result.current.resolved).toBe(true);
  expect(result.current.sites.find((site) => site.id === 'site-1')).toMatchObject(MOVED);
});

// R12's second half: a failed versions read counts as answered, so the list goes on with the places as
// they are held — public — rather than waiting for ever; its own `error` stays its own read's.
it('reads the sites public when the versions read fails', async () => {
  const versions = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => versions.query);
  await saveOwnChanges(db, 'site', 'site-1', MOVED, publicSite());

  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();
  expect(result.current.resolved).toBe(false);

  await versions.fail(new Error('database is locked'));
  expect(result.current.resolved).toBe(true);
  expect(result.current.error).toBeUndefined();
  expect(result.current.sites.find((site) => site.id === 'site-1')).toMatchObject({
    name: 'Blue Hole',
    latitude: 28.57,
    longitude: 34.54,
  });
});

it('is not resolved while the sites read is out, with the versions in hand', async () => {
  const sites = heldRead(diveSites);
  mockSitesQuery.mockImplementationOnce(() => sites.query);

  const { result } = await renderHook(() => useDiveSites());
  await readsLanded();
  expect(result.current.resolved).toBe(false);

  await sites.answer([publicSite()]);
  expect(result.current.resolved).toBe(true);
});

it('hands over the rows as read when no site has a version, and keeps an overlaid list stable', async () => {
  const { result, rerender } = await renderHook(() => useDiveSites());
  await readsLanded();
  const plain = result.current.sites;
  await rerender({});
  expect(result.current.sites).toBe(plain);

  await saveOwnChanges(db, 'site', 'site-1', MOVED, publicSite());
  await tableChanged(placeVersions);
  const overlaid = result.current.sites;
  await rerender({});
  expect(result.current.sites).toBe(overlaid);
});

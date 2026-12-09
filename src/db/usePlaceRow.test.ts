import { renderHook } from '@testing-library/react-native';

import type { PlaceKind } from '../domain/placePicker';
import type { DiveCenter, DiveSite } from '../domain/types';
import { heldRead, openLiveDb, publicCentre, publicSite, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveCenters, applyPulledDiveSites } from './catalogue';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { placeVersions } from './schema';
import type { TestDb } from './testDb';
import { usePlaceRow } from './usePlaceRow';

/**
 * **One site or centre by id, and whether the read has answered** (#54), since #55 as the diver sees
 * it: the Suggest page opens on it (Edit opens on the place as held). Real reads over a real database
 * (`testing/livePlaces.ts`); `placeVersionRowsQuery` is wrapped so a test can hold that read.
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./placeVersions', () => ({
  ...jest.requireActual('./placeVersions'),
  placeVersionRowsQuery: jest.fn(jest.requireActual('./placeVersions').placeVersionRowsQuery),
}));

const mockVersionsQuery = placeVersionRowsQuery as jest.Mock;

let db: TestDb;

beforeEach(async () => {
  jest.useFakeTimers();
  db = openLiveDb();
  await applyPulledDiveSites(db, [publicSite(), publicSite({ id: 'merged', status: 'merged', mergedInto: 'site-1' })]);
  await applyPulledDiveCenters(db, [publicCentre()]);
});

afterEach(() => jest.useRealTimers());

it.each<[PlaceKind, string, DiveSite | DiveCenter]>([
  ['site', 'site-1', publicSite()],
  ['center', 'centre-1', publicCentre()],
])('reads a %s with the diver’s name and position laid over it', async (kind, id, publicPlace) => {
  const mine = { name: 'Mine', latitude: 1.5, longitude: 2.5 };
  await saveOwnChanges(db, kind, id, mine, publicPlace);

  const { result } = await renderHook(() => usePlaceRow(kind, id));
  await readsLanded();

  expect(result.current.resolved).toBe(true);
  expect(result.current.place).toMatchObject({ id, ...mine, country: 'EG' });
});

it('reads a version written while it is mounted, and the public place once that version is tombstoned', async () => {
  const { result } = await renderHook(() => usePlaceRow('site', 'site-1'));
  await readsLanded();
  expect(result.current.place?.name).toBe('Blue Hole');

  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.place?.name).toBe('My Blue Hole');

  await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole' }, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.place?.name).toBe('Blue Hole');
});

it('is not resolved, and holds no place, until both reads have answered', async () => {
  const versions = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => versions.query);

  const { result } = await renderHook(() => usePlaceRow('site', 'site-1'));
  await readsLanded();
  // A page that said *not found*, or showed the public name, here would be stating an answer it has not got.
  expect(result.current).toEqual({ place: null, resolved: false });

  await versions.answer([{ id: 'site-1', kind: 'site', fields: { name: 'Mine' }, waiting: {} }]);
  expect(result.current.resolved).toBe(true);
  expect(result.current.place?.name).toBe('Mine');
});

it('answers a place it may not offer as none, resolved — a version of it changes nothing', async () => {
  await saveOwnChanges(db, 'site', 'merged', { name: 'Mine' }, publicSite({ id: 'merged' }));

  const { result } = await renderHook(() => usePlaceRow('site', 'merged'));
  await readsLanded();
  expect(result.current).toEqual({ place: null, resolved: true });
});

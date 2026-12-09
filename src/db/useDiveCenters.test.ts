import { renderHook } from '@testing-library/react-native';

import { heldRead, openLiveDb, publicCentre, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveCenters } from './catalogue';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { placeVersions } from './schema';
import type { TestDb } from './testDb';
import { useDiveCenters } from './useDiveCenters';

/**
 * **The catalogue's centres as the diver sees them, live** (#55) — `useDiveSites.test.ts` for the other
 * table: each centre with the diver's version laid over it, read again when a version changes.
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
  await applyPulledDiveCenters(db, [publicCentre(), publicCentre({ id: 'centre-2', name: 'Emperor' })]);
});

afterEach(() => jest.useRealTimers());

const MOVED = { name: 'Aquarius Dahab', latitude: 28.49, longitude: 34.51 };

it('reads each centre with the diver’s name and position laid over it', async () => {
  await saveOwnChanges(db, 'center', 'centre-1', MOVED, publicCentre());

  const { result } = await renderHook(() => useDiveCenters());
  await readsLanded();

  expect(result.current.resolved).toBe(true);
  const byId = new Map(result.current.centers.map((centre) => [centre.id, centre]));
  expect(byId.get('centre-1')).toMatchObject({ ...MOVED, country: 'EG' });
  expect(byId.get('centre-2')).toMatchObject({ name: 'Emperor', latitude: 27.85 });
});

it('reads a version written while it is mounted, and the public centre once that version is tombstoned', async () => {
  const { result } = await renderHook(() => useDiveCenters());
  await readsLanded();
  const centre = () => result.current.centers.find((row) => row.id === 'centre-1');
  expect(centre()?.name).toBe('Aquarius');

  await saveOwnChanges(db, 'center', 'centre-1', MOVED, publicCentre());
  await tableChanged(placeVersions);
  expect(centre()).toMatchObject(MOVED);

  await saveOwnChanges(db, 'center', 'centre-1', { name: 'Aquarius', latitude: 27.85, longitude: 34.31 }, publicCentre());
  await tableChanged(placeVersions);
  expect(centre()).toMatchObject({ name: 'Aquarius', latitude: 27.85, longitude: 34.31 });
});

it('is not resolved, and offers no centre, until both reads have answered', async () => {
  const versions = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => versions.query);

  const { result } = await renderHook(() => useDiveCenters());
  await readsLanded();
  expect(result.current.resolved).toBe(false);
  expect(result.current.centers).toEqual([]);

  await versions.answer([{ id: 'centre-1', kind: 'center', fields: { name: 'Mine' }, waiting: {} }]);
  expect(result.current.resolved).toBe(true);
  expect(result.current.centers.find((row) => row.id === 'centre-1')?.name).toBe('Mine');
});

it('lays a site’s version over no centre, even one that shares its id', async () => {
  await saveOwnChanges(db, 'site', 'centre-1', { name: 'Not a centre' }, publicCentre());

  const { result } = await renderHook(() => useDiveCenters());
  await readsLanded();
  expect(result.current.centers.find((row) => row.id === 'centre-1')?.name).toBe('Aquarius');
});

import { renderHook, waitFor } from '@testing-library/react-native';

import type { PlaceKind } from '../domain/placePicker';
import { openLiveDb, publicCentre, publicSite, readsLanded } from '../testing/livePlaces';
import { applyPulledDiveCenters, applyPulledDiveSites } from './catalogue';
import type { TestDb } from './testDb';
import { usePlaceMissing } from './usePlaceMissing';

/** **Whether a place is not here** (#181), asked of the place itself — over a real database. */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());

let db: TestDb;
beforeEach(async () => {
  db = openLiveDb();
  await applyPulledDiveSites(db, [publicSite({ id: 'here' }), publicSite({ id: 'merged', status: 'merged' })]);
  await applyPulledDiveCenters(db, [publicCentre({ id: 'here-centre' })]);
});

interface Given {
  kind: PlaceKind;
  id: string;
  asks: boolean;
}
const show = (initialProps: Given) => renderHook(({ kind, id, asks }: Given) => usePlaceMissing(kind, id, asks), { initialProps });

it.each([
  ['site', 'gone'],
  ['site', 'merged'],
  ['center', 'gone'],
  ['center', 'here'],
] as const)('says so of a %s that is not here: %s', async (kind, id) => {
  const { result } = await show({ kind, id, asks: true });
  await waitFor(() => expect(result.current).toBe(true));
});

it.each([
  ['site', 'here'],
  ['center', 'here-centre'],
] as const)('says nothing of a %s that is here, though the list has not shown it yet', async (kind, id) => {
  const { result } = await show({ kind, id, asks: true });
  await readsLanded();
  expect(result.current).toBe(false);
});

it('says nothing until it is asked, and then of that place alone', async () => {
  const { result, rerender } = await show({ kind: 'site', id: 'gone', asks: false });
  await readsLanded();
  expect(result.current).toBe(false);
  await rerender({ kind: 'site', id: 'gone', asks: true });
  await waitFor(() => expect(result.current).toBe(true));
  await rerender({ kind: 'site', id: 'here', asks: true });
  expect(result.current).toBe(false);
  await readsLanded();
  expect(result.current).toBe(false);
});

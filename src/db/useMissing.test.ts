import { renderHook, waitFor } from '@testing-library/react-native';

import type { PlaceKind } from '../domain/placePicker';
import { openLiveDb, publicCentre, publicSite, readsLanded } from '../testing/livePlaces';
import { applyPulledDiveCenters, applyPulledDiveSites } from './catalogue';
import { createDive, softDeleteDive } from './dives';
import type { TestDb } from './testDb';
import { useMissing } from './useMissing';

/** **Whether a place or a dive is not here** (#181), asked of the one row itself — over a real database. */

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
  kind: PlaceKind | 'dive';
  id: string;
  asks: boolean;
}
const show = (initialProps: Given) => renderHook(({ kind, id, asks }: Given) => useMissing(kind, id, asks), { initialProps });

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

it('says so of a dive that is not here or was deleted, and nothing of one that is', async () => {
  const [here, deleted] = [await createDive(db, { date: '2026-05-12' }), await createDive(db, { date: '2026-05-13' })];
  await softDeleteDive(db, deleted.id);

  const { result, rerender } = await show({ kind: 'dive', id: here.id, asks: true });
  await readsLanded();
  expect(result.current).toBe(false);
  await rerender({ kind: 'dive', id: deleted.id, asks: true });
  await waitFor(() => expect(result.current).toBe(true));
  await rerender({ kind: 'dive', id: 'gone', asks: true });
  await waitFor(() => expect(result.current).toBe(true));
});

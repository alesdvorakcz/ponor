import { renderHook } from '@testing-library/react-native';

import type { PlaceKind } from '../domain/placePicker';
import type { DiveCenter, DiveSite } from '../domain/types';
import { heldRead, openLiveDb, publicCentre, publicSite, readsLanded, tableChanged } from '../testing/livePlaces';
import { applyPulledDiveCenters, applyPulledDiveSites } from './catalogue';
import { placeVersionRowsQuery, saveOwnChanges } from './placeVersions';
import { placeVersions, queuedSuggestions } from './schema';
import { queueSuggestion, queuedSuggestionRowsQuery } from './suggestionQueue';
import type { TestDb } from './testDb';
import { usePlaceVersion } from './usePlaceVersion';

/**
 * **A place as held, the diver's version of it, and which fields are theirs** (#55) — what the
 * Suggest page saves against and the place's page draws its lines from. Real reads over a real
 * database (`testing/livePlaces.ts`); the versions read and the queue read are wrapped so a test can
 * hold either.
 */

type LivePlaces = typeof import('../testing/livePlaces');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./placeVersions', () => ({
  ...jest.requireActual('./placeVersions'),
  placeVersionRowsQuery: jest.fn(jest.requireActual('./placeVersions').placeVersionRowsQuery),
}));
jest.mock('./suggestionQueue', () => ({
  ...jest.requireActual('./suggestionQueue'),
  queuedSuggestionRowsQuery: jest.fn(jest.requireActual('./suggestionQueue').queuedSuggestionRowsQuery),
}));

const mockVersionsQuery = placeVersionRowsQuery as jest.Mock;
const mockQueueQuery = queuedSuggestionRowsQuery as jest.Mock;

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
])('reads a %s as held beside the diver’s version, and which of its fields are theirs', async (kind, id, publicPlace) => {
  await saveOwnChanges(db, kind, id, { name: 'Mine', description: 'My words.', latitude: 1.5, longitude: 2.5 }, publicPlace);
  // The description went to everyone too, and still waits in the queue.
  await queueSuggestion(db, { kind, placeId: id, fields: { description: 'My words.' }, note: null });

  const { result } = await renderHook(() => usePlaceVersion(kind, id));
  await readsLanded();

  expect(result.current.resolved).toBe(true);
  // The place as held: never the overlay, so the page can say what the public value is.
  expect(result.current.publicPlace).toMatchObject({ id, name: publicPlace.name, latitude: publicPlace.latitude, description: null });
  expect(result.current.version).toEqual({
    id,
    kind,
    fields: { name: 'Mine', description: 'My words.', latitude: 1.5, longitude: 2.5 },
    waiting: {},
  });
  expect(Object.fromEntries(result.current.states)).toEqual({ name: 'yours', description: 'waiting', position: 'yours' });
});

it('has no version and no states for a place the diver left as it is', async () => {
  const { result } = await renderHook(() => usePlaceVersion('site', 'site-1'));
  await readsLanded();
  expect(result.current.resolved).toBe(true);
  expect(result.current.publicPlace?.name).toBe('Blue Hole');
  expect(result.current.version).toBeNull();
  expect(result.current.states.size).toBe(0);
});

it('reads a version and a queued suggestion written while it is mounted', async () => {
  const { result } = await renderHook(() => usePlaceVersion('site', 'site-1'));
  await readsLanded();

  await saveOwnChanges(db, 'site', 'site-1', { name: 'My Blue Hole' }, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.states.get('name')).toBe('yours');
  // Held as it was: the version is laid over nothing here.
  expect(result.current.publicPlace?.name).toBe('Blue Hole');

  await queueSuggestion(db, { kind: 'site', placeId: 'site-1', fields: { name: 'My Blue Hole' }, note: null });
  await tableChanged(queuedSuggestions);
  expect(result.current.states.get('name')).toBe('waiting');

  // Set back to the public value: the field is no longer theirs, and the version goes.
  await saveOwnChanges(db, 'site', 'site-1', { name: 'Blue Hole' }, publicSite());
  await tableChanged(placeVersions);
  expect(result.current.version).toBeNull();
  expect(result.current.states.size).toBe(0);
});

it('is not resolved, and holds nothing, until all three reads have answered', async () => {
  const versions = heldRead(placeVersions);
  mockVersionsQuery.mockImplementationOnce(() => versions.query);
  const queue = heldRead(queuedSuggestions);
  mockQueueQuery.mockImplementationOnce(() => queue.query);

  const { result } = await renderHook(() => usePlaceVersion('site', 'site-1'));
  await readsLanded();
  // A page that drew the public value as the diver's here would be stating an answer it has not got.
  expect(result.current).toMatchObject({ version: null, publicPlace: null, resolved: false });
  expect(result.current.states.size).toBe(0);

  await versions.answer([{ id: 'site-1', kind: 'site', fields: { name: 'Mine' }, waiting: {} }]);
  expect(result.current.resolved).toBe(false);
  expect(result.current.publicPlace).toBeNull();

  await queue.answer([{ id: 'q1', kind: 'site', placeId: 'site-1', fields: '{"name":"Mine"}', note: null, createdAt: '2026-12-09T00:00:00.000Z' }]);
  expect(result.current.resolved).toBe(true);
  expect(result.current.publicPlace?.name).toBe('Blue Hole');
  expect(result.current.states.get('name')).toBe('waiting');
});

it('answers a place it may not offer as none, resolved — a version of it is nobody’s line', async () => {
  await saveOwnChanges(db, 'site', 'merged', { name: 'Mine' }, publicSite({ id: 'merged' }));

  const { result } = await renderHook(() => usePlaceVersion('site', 'merged'));
  await readsLanded();
  expect(result.current).toMatchObject({ version: null, publicPlace: null, resolved: true });
  expect(result.current.states.size).toBe(0);
});

it('answers no id with nothing', async () => {
  const { result } = await renderHook(() => usePlaceVersion('center', null));
  await readsLanded();
  expect(result.current).toMatchObject({ version: null, publicPlace: null, resolved: true });
});

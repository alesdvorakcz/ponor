import { renderHook, waitFor } from '@testing-library/react-native';

import type { Dive } from '../domain/types';
import type { PressedPlace } from '../navigation/logDiveLink';
import { openLiveDb, publicCentre, publicSite, readsLanded } from '../testing/livePlaces';
import { applyPulledDiveCenters, applyPulledDiveSites, getDiveCenter, getDiveSite } from './catalogue';
import { saveOwnChanges } from './placeVersions';
import type { TestDb } from './testDb';
import { usePlaceToLog } from './usePlaceToLog';

/**
 * **The place a dive is logged from, and whether the last dive's other place comes along** (#157) —
 * over a real database. The two reads are wrapped so a test can count them, hold one back or fail one.
 */

type LivePlaces = typeof import('../testing/livePlaces');
type Catalogue = typeof import('./catalogue');

jest.mock('expo-sqlite', () => jest.requireActual<LivePlaces>('../testing/livePlaces').expoSqliteWithChanges());
jest.mock('./client', () => jest.requireActual<LivePlaces>('../testing/livePlaces').clientOnTestDb());
jest.mock('./catalogue', () => ({ ...jest.requireActual('./catalogue'), getDiveSite: jest.fn(), getDiveCenter: jest.fn() }));

const actual = jest.requireActual<Catalogue>('./catalogue');
const mockGetSite = getDiveSite as jest.MockedFunction<typeof getDiveSite>;
const mockGetCenter = getDiveCenter as jest.MockedFunction<typeof getDiveCenter>;

/** On the equator, so a degree is 111 km: `near` is 89 km from `here`, `far` 222 km. */
const here = publicSite({ id: 'here', name: 'Blue Hole', latitude: 0, longitude: 0 });
const near = publicSite({ id: 'near', latitude: 0, longitude: 0.8 });
const far = publicSite({ id: 'far', latitude: 0, longitude: 2 });
const nowhere = publicSite({ id: 'nowhere', latitude: null, longitude: null });
const farCentre = publicCentre({ id: 'far-centre', latitude: 0, longitude: 2 });
const hereCentre = publicCentre({ id: 'here-centre', name: 'Aquarius', latitude: 0, longitude: 0 });

let db: TestDb;
beforeEach(async () => {
  db = openLiveDb();
  await applyPulledDiveSites(db, [here, near, far, nowhere]);
  await applyPulledDiveCenters(db, [farCentre, hereCentre]);
  mockGetSite.mockReset().mockImplementation(actual.getDiveSite);
  mockGetCenter.mockReset().mockImplementation(actual.getDiveCenter);
});

type Last = Pick<Dive, 'siteId' | 'centerId'> | null | undefined;
const HERE: PressedPlace = { kind: 'site', id: 'here' };
const at = (siteId: string | null, centerId: string | null = null) => ({ siteId, centerId });

const show = (from: PressedPlace | null, last: Last) =>
  renderHook((props: { last: Last }) => usePlaceToLog(from, props.last), { initialProps: { last } });

/** What the hook settles on. */
async function settled(from: PressedPlace | null, last: Last) {
  const { result } = await show(from, last);
  await waitFor(() => expect(result.current.ready).toBe(true));
  return result.current;
}

it('is ready at once for a dive opened from +, and reads nothing', async () => {
  const { result } = await show(null, at('near'));
  expect(result.current).toEqual({ ready: true, pressed: null, carriesOther: true });
  expect(mockGetSite).not.toHaveBeenCalled();
  expect(mockGetCenter).not.toHaveBeenCalled();
});

it('waits for the last dive', async () => {
  const { result, rerender } = await show(HERE, undefined);
  await readsLanded();
  expect(result.current).toEqual({ ready: false, pressed: null, carriesOther: true });
  await rerender({ last: null });
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ pressed: { kind: 'site', place: { id: 'here' } }, carriesOther: true });
});

it('answers with the place as the diver sees it', async () => {
  await saveOwnChanges(db, 'site', 'here', { name: 'My Hole' }, here);
  expect((await settled(HERE, null)).pressed).toMatchObject({ kind: 'site', place: { name: 'My Hole' } });
  expect((await settled({ kind: 'center', id: 'here-centre' }, null)).pressed).toMatchObject({
    kind: 'center',
    place: { name: 'Aquarius' },
  });
});

it('carries the other place from near and not from far', async () => {
  expect((await settled(HERE, at('near'))).carriesOther).toBe(true);
  expect((await settled(HERE, at('far'))).carriesOther).toBe(false);
  expect((await settled({ kind: 'center', id: 'here-centre' }, at('far'))).carriesOther).toBe(false);
});

it('measures from the last dive’s centre when its site cannot say where it was', async () => {
  expect((await settled(HERE, at(null, 'far-centre'))).carriesOther).toBe(false);
  expect((await settled(HERE, at('nowhere', 'far-centre'))).carriesOther).toBe(false);
  expect((await settled(HERE, at('gone', 'far-centre'))).carriesOther).toBe(false);
  expect((await settled(HERE, at('nowhere'))).carriesOther).toBe(true);
});

it('is no place, and drops nothing, for one this phone does not hold or could not read', async () => {
  expect(await settled({ kind: 'site', id: 'gone' }, at('far'))).toEqual({ ready: true, pressed: null, carriesOther: true });
  mockGetSite.mockRejectedValue(new Error('disk I/O error'));
  expect(await settled(HERE, at('far'))).toEqual({ ready: true, pressed: null, carriesOther: true });
});

it('keeps the place when only the last dive’s own could not be read', async () => {
  mockGetSite.mockImplementation((client, id) => (id === 'far' ? Promise.reject(new Error('busy')) : actual.getDiveSite(client, id)));
  expect(await settled(HERE, at('far'))).toMatchObject({ pressed: { place: { id: 'here' } }, carriesOther: true });
});

// Once a form has the place it keeps it, so what the last dive's other place is measured from stays too.
it.each([
  ['no longer finds it', async () => null],
  ['fails', () => Promise.reject(new Error('busy'))],
])('keeps the place it has read, and measures from it, when a later read %s', async (_what, read) => {
  const { result, rerender } = await show(HERE, at('near'));
  await waitFor(() => expect(result.current).toMatchObject({ ready: true, carriesOther: true }));
  mockGetSite.mockImplementation((client, id) => (id === 'here' ? read() : actual.getDiveSite(client, id)));
  await rerender({ last: at('far') });
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(result.current).toMatchObject({ pressed: { kind: 'site', place: { id: 'here' } }, carriesOther: false });
});

it('waits again when the last dive changes, and drops a late answer about the old one', async () => {
  const held = new Map<string, () => void>();
  mockGetSite.mockImplementation(async (client, id) => {
    if (id !== 'here') await new Promise<void>((resolve) => held.set(id, resolve));
    return actual.getDiveSite(client, id);
  });
  const answer = async (id: string) => {
    held.get(id)?.();
    await readsLanded();
  };

  const { result, rerender } = await show(HERE, at('near'));
  await readsLanded();
  expect(result.current.ready).toBe(false);

  await rerender({ last: at('far') });
  await answer('near');
  expect(result.current.ready).toBe(false);
  await answer('far');
  await waitFor(() => expect(result.current).toMatchObject({ ready: true, carriesOther: false }));

  // Not ready about the next one while its read is out, rather than still answering for the old one.
  await rerender({ last: at('near') });
  await readsLanded();
  expect(result.current).toEqual({ ready: false, pressed: null, carriesOther: true });
  await answer('near');
  await waitFor(() => expect(result.current).toMatchObject({ ready: true, carriesOther: true }));

  // Nor does an old answer that lands only once the new one is in.
  await rerender({ last: at('far') });
  await readsLanded();
  await rerender({ last: at('near') });
  await answer('far');
  expect(result.current).toMatchObject({ ready: true, carriesOther: true });
});

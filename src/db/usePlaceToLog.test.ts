import { renderHook, waitFor } from '@testing-library/react-native';

import type { CatalogueDownload } from '../cloud/catalogueDownload';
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

interface Given {
  last: Last;
  /** How the first download of the catalogue is going: over, on nearly every phone. */
  download?: CatalogueDownload;
}
const show = (from: PressedPlace | null, last: Last, download: CatalogueDownload = 'done') =>
  renderHook((props: Given) => usePlaceToLog(from, props.last, props.download ?? 'done'), { initialProps: { last, download } as Given });

/** What the hook settles on. */
async function settled(from: PressedPlace | null, last: Last) {
  const { result } = await show(from, last);
  await waitFor(() => expect(result.current.ready).toBe(true));
  return result.current;
}

it('is ready at once for a dive opened from +, and reads nothing', async () => {
  const { result } = await show(null, at('near'));
  expect(result.current).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true });
  expect(mockGetSite).not.toHaveBeenCalled();
  expect(mockGetCenter).not.toHaveBeenCalled();
});

it('waits for the last dive', async () => {
  const { result, rerender } = await show(HERE, undefined);
  await readsLanded();
  expect(result.current).toEqual({ ready: false, pressed: null, awaited: null, carriesOther: true });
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
  expect(await settled({ kind: 'site', id: 'gone' }, at('far'))).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true });
  mockGetSite.mockRejectedValue(new Error('disk I/O error'));
  expect(await settled(HERE, at('far'))).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true });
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
  expect(result.current).toEqual({ ready: false, pressed: null, awaited: null, carriesOther: true });
  await answer('near');
  await waitFor(() => expect(result.current).toMatchObject({ ready: true, carriesOther: true }));

  // Nor does an old answer that lands only once the new one is in.
  await rerender({ last: at('far') });
  await readsLanded();
  await rerender({ last: at('near') });
  await answer('far');
  expect(result.current).toMatchObject({ ready: true, carriesOther: true });
});

/**
 * **A link can name a place this phone does not hold yet** (#181): somebody comes from a page of the
 * website to a browser that has never opened the app, and the first download is still running.
 */
describe('while the catalogue is on its way', () => {
  const LATE: PressedPlace = { kind: 'site', id: 'late' };
  const late = publicSite({ id: 'late', name: 'Vrak Teti', latitude: 0, longitude: 0 });

  it('is ready at once and says which place is awaited, so the form opens', async () => {
    const { result } = await show(LATE, at('far'), 'running');
    await waitFor(() => expect(result.current).toEqual({ ready: true, pressed: null, awaited: 'site', carriesOther: true }));
  });

  it.each(['running', 'failed'] as const)('asks again when a download that was %s is over, and finds the place', async (download) => {
    const { result, rerender } = await show(LATE, at('far'), download);
    await waitFor(() => expect(result.current.awaited).toBe('site'));
    await applyPulledDiveSites(db, [late]);
    await rerender({ last: at('far'), download: 'done' });
    await waitFor(() => expect(result.current).toMatchObject({ ready: true, pressed: { kind: 'site', place: { name: 'Vrak Teti' } }, awaited: null, carriesOther: false }));
  });

  it('stays ready, and awaits the place, through the second read', async () => {
    const said: { ready: boolean; awaited: string | null; found: boolean }[] = [];
    const { result, rerender } = await renderHook(
      ({ download }: { download: CatalogueDownload }) => {
        const now = usePlaceToLog(LATE, null, download);
        said.push({ ready: now.ready, awaited: now.awaited, found: now.pressed !== null });
        return now;
      },
      { initialProps: { download: 'running' as CatalogueDownload } },
    );
    await waitFor(() => expect(result.current.ready).toBe(true));
    await applyPulledDiveSites(db, [late]);
    said.length = 0;
    await rerender({ download: 'done' });
    await waitFor(() => expect(result.current.pressed).not.toBeNull());
    expect(said.filter(({ ready }) => !ready)).toEqual([]);
    expect(said.filter(({ awaited, found }) => (awaited === null) !== found)).toEqual([]);
  });

  it('awaits nothing once all of it is here and the place is not in it', async () => {
    const { result, rerender } = await show({ kind: 'center', id: 'gone' }, null, 'running');
    await waitFor(() => expect(result.current.awaited).toBe('center'));
    await rerender({ last: null, download: 'done' });
    await waitFor(() => expect(result.current).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true }));
  });

  // A signed-in diver's dives come first and the places after them, so where the last dive was is known late.
  it('measures from the last dive’s place once that has come, and keeps the place as it was read', async () => {
    const { result, rerender } = await show(HERE, at('late-far'), 'running');
    await waitFor(() => expect(result.current).toMatchObject({ ready: true, pressed: { place: { name: 'Blue Hole' } }, awaited: null, carriesOther: true }));
    await applyPulledDiveSites(db, [
      publicSite({ id: 'late-far', latitude: 0, longitude: 40 }),
      { ...here, name: 'Renamed meanwhile', updatedAt: '2027-01-01T00:00:00.000Z' },
    ]);
    await rerender({ last: at('late-far'), download: 'done' });
    await waitFor(() => expect(result.current.carriesOther).toBe(false));
    expect(result.current).toMatchObject({ ready: true, pressed: { place: { name: 'Blue Hole' } }, awaited: null });
  });

  it('finds a place that is here when the download fails after it', async () => {
    const { result, rerender } = await show(LATE, null, 'running');
    await waitFor(() => expect(result.current.awaited).toBe('site'));
    await applyPulledDiveSites(db, [late]);
    await rerender({ last: null, download: 'failed' });
    await waitFor(() => expect(result.current).toMatchObject({ ready: true, pressed: { place: { name: 'Vrak Teti' } }, awaited: null }));
  });

  // The device has the whole catalogue, and says so a moment after the place was looked for.
  it('never says that a place is on its way on a device that has them all', async () => {
    const said: (string | null)[] = [];
    const { result, rerender } = await renderHook(
      ({ download }: { download: CatalogueDownload }) => {
        const now = usePlaceToLog({ kind: 'site', id: 'gone' }, null, download);
        said.push(now.awaited);
        return now;
      },
      { initialProps: { download: 'unread' as CatalogueDownload } },
    );
    await readsLanded();
    await rerender({ download: 'done' });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(said.filter(Boolean)).toEqual([]);
  });

  it('does not answer for another place than the one it is asked about', async () => {
    const { result, rerender } = await renderHook(({ from }: { from: PressedPlace }) => usePlaceToLog(from, null, 'done'), { initialProps: { from: HERE } });
    await waitFor(() => expect(result.current.pressed).not.toBeNull());
    await rerender({ from: { kind: 'site', id: 'gone' } });
    await waitFor(() => expect(result.current).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true }));
  });

  // The device has not been asked yet: neither *on its way* nor *not here* is known.
  it('says nothing of a place it does not find until it knows how the download is going', async () => {
    const { result, rerender } = await show(LATE, null, 'unread');
    await readsLanded();
    expect(result.current).toMatchObject({ ready: false, awaited: null });
    await rerender({ last: null, download: 'running' });
    await waitFor(() => expect(result.current).toMatchObject({ ready: true, awaited: 'site' }));
  });

  it('goes on awaiting it while a last dive that came down meanwhile is read', async () => {
    const { result, rerender } = await show(LATE, null, 'running');
    await waitFor(() => expect(result.current.awaited).toBe('site'));
    mockGetSite.mockImplementation(() => new Promise(() => {}));
    await rerender({ last: at('near'), download: 'running' });
    await readsLanded();
    expect(result.current).toMatchObject({ ready: false, awaited: 'site' });
  });

  it('awaits nothing for a dive opened from +', async () => {
    expect((await show(null, null, 'running')).result.current).toEqual({ ready: true, pressed: null, awaited: null, carriesOther: true });
  });
});

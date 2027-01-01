import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSiteRead } from '../db/useDiveSite';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { regionFor, type MapRegion } from '../domain/mapSites';
import { zoomTowards } from '../domain/pickerMap';
import { type Dive, type DiveCenter, type DiveSite } from '../domain/types';
import { completePlacePick, forgetPlacePick, placePickRequest, type PlacePickRequest } from '../navigation/placePick';
import { freshRoughPosition, grantedPosition, roughPosition, type PositionOutcome } from '../platform/location';
import { locationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { makeStyles, screenTopInset } from '../theme/styles';
import PlacePickerMapScreen from './PlacePickerMapScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveSite', () => ({ useDiveSiteRead: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/client', () => ({ db: {} }));
// How the first download is going, and the engine the notice asks: each has a suite of its own.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ token: 'tok' })),
  // Inert: a test that needs the page to regain focus calls the registered effect itself.
  useFocusEffect: jest.fn(),
  // The map's page on screen, which a card's Back and Esc are heard on (`PickerMap.test.tsx`).
  useIsFocused: jest.fn(() => true),
}));
// The hand-back registry at its own seam, as the list's suite holds it: what completing and
// forgetting do is `placePick.test.ts`'s. The depth and param readers are the real ones.
jest.mock('../navigation/placePick', () => ({
  ...jest.requireActual('../navigation/placePick'),
  placePickRequest: jest.fn(),
  completePlacePick: jest.fn(),
  forgetPlacePick: jest.fn(),
}));
// Where the diver is, at the device's seam: the standing answer (never a sheet), the quiet fix, and
// the ask that may raise the sheet. Each test says its answers.
jest.mock('../platform/locationPermission', () => ({ locationPermission: jest.fn() }));
jest.mock('../platform/location', () => ({
  grantedPosition: jest.fn(),
  roughPosition: jest.fn(),
  freshRoughPosition: jest.fn(),
  ROUGH_POSITION_MAX_AGE_MS: 600_000,
}));
let mockReturnToApp: () => void;
jest.mock('../hooks/useForegroundReturn', () => ({
  useForegroundReturn: (back: () => void) => {
    mockReturnToApp = back;
  },
}));

/** Whoever listens for a browser's switch: the map's opening and *Show where I am* both do. */
const mockListening = new Set<() => void>();
jest.mock('../platform/locationPermissionChange', () => ({
  onLocationPermissionChange: (listener: () => void) => {
    mockListening.add(listener);
    return () => mockListening.delete(listener);
  },
}));
const accessChanged = () => {
  for (const listener of [...mockListening]) listener();
};

const mockDownload = useCatalogueDownload as jest.MockedFunction<typeof useCatalogueDownload>;
const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseDiveSiteRead = useDiveSiteRead as jest.MockedFunction<typeof useDiveSiteRead>;
const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;
const mockForget = forgetPlacePick as jest.MockedFunction<typeof forgetPlacePick>;
const mockPermission = locationPermission as jest.MockedFunction<typeof locationPermission>;
const mockGranted = grantedPosition as jest.MockedFunction<typeof grantedPosition>;
const mockRough = roughPosition as jest.MockedFunction<typeof roughPosition>;
const mockFind = freshRoughPosition as jest.MockedFunction<typeof freshRoughPosition>;
const mockFocusEffect = useFocusEffect as jest.MockedFunction<typeof useFocusEffect>;
const mockParams = useLocalSearchParams as jest.Mock;

const styles = makeStyles('light');

const at = (latitude: number, longitude: number) => ({ latitude, longitude });

let seq = 0;
const site = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: `s${String(seq++)}`,
  name: 'Kotelna',
  country: null,
  latitude: null,
  longitude: null,
  salinity: null,
  waterBody: null,
  entry: [],
  maxDepthM: null,
  siteTypes: [],
  suitableFor: null,
  altNames: [],
  description: null,
  wreckName: null,
  wreckSunkYear: null,
  regionId: null,
  minDepthM: null,
  research: null,
  notice: null,
  source: null,
  pictures: [],
  rejectedAt: null,
  rejectionNote: null,
  altitudeM: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

const center = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: `c${String(seq++)}`,
  name: 'Ponorka',
  country: null,
  latitude: null,
  longitude: null,
  website: null,
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  services: [],
  agencies: [],
  siteIds: [],
  description: null,
  source: null,
  rejectedAt: null,
  rejectionNote: null,
  createdBy: null,
  status: 'active',
  mergedInto: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  deletedAt: null,
  dirty: false,
  ...over,
});

function sitesState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

function centersState(centers: DiveCenter[], over: Partial<DiveCenterListState> = {}): DiveCenterListState {
  return { centers, resolved: true, error: undefined, ...over };
}

function divesState(dives: Dive[]): DiveListState {
  return { dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined };
}

const request = (over: Partial<PlacePickRequest> = {}): PlacePickRequest => ({
  kind: 'site',
  selected: null,
  dive: { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null },
  onPick: jest.fn(),
  onClear: jest.fn(),
  ...over,
});

/** A promise the test settles by hand — an answer from the device, held in flight. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** The places these tests draw, all off Vis: the map draws only the marks near its camera (#113). */
const VIS = at(43.06, 16.18);
const RAVNIK = at(43.065, 16.19);
const WATER = { latitude: 43.098474, longitude: 16.249551 };

beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  jest.clearAllMocks();
  mockParams.mockReturnValue({ token: 'tok' });
  mockUseDiveSites.mockReturnValue(sitesState([]));
  mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: true });
  mockUseDiveCenters.mockReturnValue(centersState([]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseUnitSystem.mockReturnValue('metric');
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockRequest.mockReturnValue(request());
  // No standing answer and nowhere to be found, unless a test says otherwise: a test that reaches
  // the ask by accident lands by Vis rather than on whatever an earlier test left.
  mockPermission.mockResolvedValue('undetermined');
  mockGranted.mockResolvedValue(null);
  mockRough.mockResolvedValue({ found: true, ...VIS });
  mockFind.mockResolvedValue({ found: true, ...RAVNIK });
});

// --- Reading what was drawn ---------------------------------------------------------------------

type Node = NonNullable<RenderResult['root']>;
const allNodes = (t: RenderResult): Node[] => (t.root ? [t.root, ...t.root.queryAll(() => true)] : []);
const stylesOf = (n: Node): unknown[] => [n.props?.style].flat(Infinity);
const hosts = (t: RenderResult, style: object) => allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(style));
const textOf = (n: Node): string => n.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const textIn = (t: RenderResult) =>
  allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
const mapView = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined);
const marks = (t: RenderResult) => allNodes(t).filter((n) => n.props?.coordinate !== undefined && n.props?.accessibilityLabel !== undefined);
const cardName = (t: RenderResult) => hosts(t, styles.mapPickCardName).map(textOf)[0];

/** Renders the page and lets its reads, and any answer from the device, land. */
async function show(kind: 'site' | 'center' = 'site') {
  const t = await render(<PlacePickerMapScreen kind={kind} />);
  await act(async () => {});
  return t;
}

async function pressMark(t: RenderResult, label: string) {
  const mark = marks(t).find((n) => n.props.accessibilityLabel === label);
  if (mark === undefined) throw new Error(`no mark labelled ${label}`);
  await act(async () => {
    (mark.props.onPress as () => void)();
  });
}

async function pressButton(t: RenderResult, name: string) {
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name }));
  });
}

async function tapWater(t: RenderResult, point: { latitude: number; longitude: number }) {
  await act(async () => {
    (mapView(t)?.props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: point } });
  });
}

/** The page regains focus — `‹ Back` on a page it pushed (the focus effect is inert here). */
async function refocus() {
  await act(async () => {
    for (const [effect] of mockFocusEffect.mock.calls) effect();
  });
}

// --- The page -----------------------------------------------------------------------------------

it('shows Back, the title and the map, and no search', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...VIS })]));
  const t = await show();
  expect(hosts(t, styles.pickerBackLabel).map(textOf)).toEqual(['‹ Back']);
  expect(t.getByRole('header').props.children).toBe('Choose on the map');
  expect(mapView(t)).toBeDefined();
  expect(allNodes(t).filter((n) => n.type === 'TextInput')).toHaveLength(0);
  expect(t.queryByLabelText('Search sites')).toBeNull();
  expect(t.queryByRole('button', { name: 'Map' })).toBeNull();
  expect(t.queryByRole('button', { name: 'Near me' })).toBeNull();
});

// The list underneath still holds the pick: its query, its *Show all* and its fix are all there to
// go back to, and it is the list's own leaving that forgets the token.
it('Back goes back without forgetting the pick', async () => {
  const t = await show();
  await pressButton(t, 'Go back');
  await pressButton(t, 'Go back');
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockForget).not.toHaveBeenCalled();
  await t.unmount();
  expect(mockForget).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
});

// #177: reloaded in the browser, the map page is the only page there is.
it('Back with nothing under the page opens the dives list', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  const t = await show();
  await pressButton(t, 'Go back');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(router.back).not.toHaveBeenCalled();
});

// --- Where it opens -------------------------------------------------------------------------------

it('opens on the chosen place with its card open', async () => {
  const vis = site({ name: 'Vis', ...VIS });
  mockUseDiveSites.mockReturnValue(sitesState([vis, site({ name: 'Ravnik', ...RAVNIK })]));
  mockParams.mockReturnValue({ token: 'tok', chosen: vis.id });
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(at(50.08, 14.42));
  const t = await show();
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(VIS));
  expect(cardName(t)).toBe('Vis');
  expect(textIn(t)).toContain('Use this site');
  // What the diver asked to see beats where they are, so where they are is never read. (Whether the
  // page may draw the phone's dot is, since #159: a read that asks nothing.)
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();
});

it('opens on the held place without reading the position', async () => {
  const vis = site({ name: 'Vis', ...VIS });
  mockUseDiveSites.mockReturnValue(sitesState([vis, site({ name: 'Ravnik', ...RAVNIK })]));
  mockRequest.mockReturnValue(request({ selected: { id: vis.id, name: 'Vis' } }));
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(at(50.08, 14.42));
  const t = await show();
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(VIS));
  // Held, not chosen: no card until a mark is pressed.
  expect(cardName(t)).toBeUndefined();
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();
});

// A value carried from a dive that names its place without pairing it (#161): the list marks the row
// its dives are counted under, and the map holds the same place.
it('opens on a held place that has only a name, as the list marks it', async () => {
  const vis = site({ name: 'Vis', ...VIS });
  mockUseDiveSites.mockReturnValue(sitesState([vis, site({ name: 'Ravnik', ...RAVNIK })]));
  mockRequest.mockReturnValue(request({ selected: { id: null, name: 'vis' } }));
  mockPermission.mockResolvedValue('granted');
  const t = await show();
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(VIS));
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();
});

it('the centre map opens on the dive’s site, without reading the position', async () => {
  const anchor = site({ id: 's-vis', name: 'Vis', ...VIS });
  mockUseDiveSiteRead.mockImplementation((id) => ({ site: id === anchor.id ? anchor : null, resolved: true }));
  mockUseDiveCenters.mockReturnValue(centersState([center({ name: 'Nautica Vis', ...RAVNIK })]));
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...request().dive, siteId: anchor.id } }));
  mockPermission.mockResolvedValue('granted');
  const t = await show('center');
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(VIS));
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockUseDiveSites).not.toHaveBeenCalled();
});

// **The dive's site is read by id, beside the centres** (#36), and its answer can land after theirs —
// on the web each read answers on its own. Until it has, the rule would take "no site" for the truth
// and open on the diver, or ask, instead of on the site the centres are near (spec §4, step 3).
it('the centre map waits for the dive’s site before it opens or asks anything', async () => {
  const anchor = site({ id: 's-vis', name: 'Vis', ...VIS });
  mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: false });
  mockUseDiveCenters.mockReturnValue(centersState([center({ name: 'Nautica Vis', ...RAVNIK })]));
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...request().dive, siteId: anchor.id } }));
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(at(50.08, 14.42));
  const t = await show('center');
  expect(mapView(t)).toBeUndefined();
  expect(hosts(t, styles.pickerMap)).toHaveLength(1);
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();

  mockUseDiveSiteRead.mockReturnValue({ site: anchor, resolved: true });
  await t.rerender(<PlacePickerMapScreen kind="center" />);
  await act(async () => {});
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(VIS));
  expect(mockGranted).not.toHaveBeenCalled();
});

// A site that is gone, or has no position, answers no site once read: the rule moves on to the diver.
it('the centre map moves on once the dive’s site answers that it is not there', async () => {
  mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: true });
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...request().dive, siteId: 's-gone' } }));
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(RAVNIK);
  const t = await show('center');
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(RAVNIK));
});

// With no site on the dive there is nothing to wait for: the read of no id is not consulted.
it('the centre map without a dive site does not wait on a site read', async () => {
  mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: false });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(RAVNIK);
  const t = await show('center');
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(RAVNIK));
});

it('with nothing held, reads a granted position and opens on it', async () => {
  const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
  mockUseDiveSites.mockReturnValue(sitesState([dived]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  mockPermission.mockResolvedValue('granted');
  mockGranted.mockResolvedValue(RAVNIK);
  const t = await show();
  // The position beats the places dived: a new dive is most likely where the diver is.
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(RAVNIK));
  expect(mockGranted).toHaveBeenCalledTimes(1);
  expect(mockRough).not.toHaveBeenCalled();
});

it('with nothing held and no access, asks only through the opening rule', async () => {
  // Places dived frame the map, so nothing is asked.
  const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
  mockUseDiveSites.mockReturnValue(sitesState([dived]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  const framed = await show();
  expect(mapView(framed)?.props.initialRegion).toEqual(regionFor([at(43.1, 16.3)]));
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();
  await framed.unmount();

  // Nothing to frame: the rule's ask, as the *Map* pill's press asked (#30) — the diver's own press
  // on *Choose on the map* is what brought them here.
  mockUseDives.mockReturnValue(divesState([]));
  mockRough.mockResolvedValue({ found: true, ...RAVNIK });
  const asked = await show();
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).toHaveBeenCalledTimes(1);
  expect(mapView(asked)?.props.initialRegion).toEqual(zoomTowards(RAVNIK));
});

// The ask can stand for a while — iOS's sheet, then a fix of up to ten seconds — and an empty ground
// for all of it would look like a page that failed. So the ground carries the placing page's word for
// the same wait, in the map's hint pill (review of PR #88, carried).
it('shows the ground and Locating… while the phone answers', async () => {
  const fix = deferred<PositionOutcome>();
  mockRough.mockReturnValue(fix.promise);
  const t = await show();
  expect(mapView(t)).toBeUndefined();
  expect(hosts(t, styles.pickerMap)).toHaveLength(1);
  const [hint] = hosts(t, styles.pickerMapHintText);
  expect(hint && textOf(hint)).toBe('Locating…');
  await act(async () => {
    fix.resolve({ found: true, ...RAVNIK });
  });
  expect(mapView(t)?.props.initialRegion).toEqual(zoomTowards(RAVNIK));
  expect(textIn(t)).not.toContain('Locating…');
});

it('says why when the location was refused, over a map zoomed out on every place', async () => {
  mockRough.mockResolvedValue({ found: false, reason: 'denied' });
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43, 16) }), site({ name: 'Brač', ...at(44, 17) })]));
  const t = await show();
  expect(textIn(t)).toContain('Location is off for Ponor. Turn it on in the device’s Settings.');
  expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.5, longitude: expect.closeTo(16.5, 9) });
});

// A browser has no Settings: there the sentence names the page's permission instead (#161).
it('says where the switch is in a browser when the location was refused', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    mockRough.mockResolvedValue({ found: false, reason: 'denied' });
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43, 16) })]));
    const t = await show();
    expect(textIn(t)).toContain('Location is blocked for this page. Allow it in the browser.');
    expect(textIn(t).join(' ')).not.toContain('Settings');
  } finally {
    os.restore();
  }
});

// **Not before the logbook has answered** (carried from the list's *Map* pill, review of PR #88):
// before the reads, the places and the dives are both `[]`, so the rule would take "nothing to
// frame" for the truth and ask for the location — the permission sheet, on a first run — instead
// of opening on the places dived.
it('waits for the logbook before it opens or asks anything', async () => {
  const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
  mockUseDiveSites.mockReturnValue(sitesState([], { resolved: false }));
  mockUseDives.mockReturnValue({ ...divesState([]), resolved: false });
  const t = await show();
  expect(mapView(t)).toBeUndefined();
  expect(hosts(t, styles.pickerMap)).toHaveLength(1);
  // Nothing is being located yet: the ground says nothing.
  expect(textIn(t)).not.toContain('Locating…');
  expect(mockGranted).not.toHaveBeenCalled();
  expect(mockRough).not.toHaveBeenCalled();

  mockUseDiveSites.mockReturnValue(sitesState([dived]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  await t.rerender(<PlacePickerMapScreen kind="site" />);
  await act(async () => {});
  expect(mockRough).not.toHaveBeenCalled();
  expect(mapView(t)?.props.initialRegion).toEqual(regionFor([at(43.1, 16.3)]));
});

// **The list's notes stand over the map too** (carried from the list, review of PR #88): a
// catalogue that could not be read leaves the map empty, and without the reason a diver would drop
// a pin for a place that is there.
it('says the catalogue could not be read over the map', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...VIS })], { error: new Error('nope') }));
  const t = await show();
  expect(mapView(t)).toBeDefined();
  expect(textIn(t)).toContain(catalogueUnreadable());
});

// The same reason before the whole catalogue has been here once (#106; review of PR #258): the map is as empty
// then, a tap on the water offers *Create a site here*, and the place may exist and only not be here yet.
describe('before the whole catalogue has been here once (#106)', () => {
  const DOWNLOADING = 'Downloading dive sites and centres…';
  const FAILED = 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.';
  const notes = (t: RenderResult) => hosts(t, styles.pickerNoteText).map(textOf);
  afterEach(() => {
    mockDownload.mockReturnValue('done');
    (syncEngine.request as jest.Mock).mockReset();
  });

  it.each(['site', 'center'] as const)('says over the %s map that it is on its way', async (kind) => {
    mockDownload.mockReturnValue('running');
    const t = await show(kind);
    expect(mapView(t)).toBeDefined();
    expect(notes(t)).toEqual([DOWNLOADING]);
  });

  it.each(['site', 'center'] as const)('says over the %s map that it failed, and asks again when pressed', async (kind) => {
    mockDownload.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockResolvedValue({ kind: 'failed' });
    const t = await show(kind);
    expect(mapView(t)).toBeDefined();
    expect(textIn(t)).toContain(FAILED);
    expect(hosts(t, styles.downloadNoticeLeading)).toHaveLength(1);
    expect(notes(t)).toEqual([]);
    await fireEvent.press(allNodes(t).find((n) => n.props?.accessibilityLabel === 'Try again') as Node);
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
  });

  it.each(['unread', 'done'] as const)('says nothing of it when it is %s', async (state) => {
    mockDownload.mockReturnValue(state);
    const t = await show();
    expect(notes(t)).toEqual([]);
    expect(textIn(t)).not.toContain(FAILED);
  });

  it.each(['running', 'failed'] as const)('says only that the catalogue cannot be read when it cannot (%s)', async (state) => {
    mockDownload.mockReturnValue(state);
    mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('nope') }));
    const t = await show();
    expect(notes(t)).toEqual([catalogueUnreadable()]);
    expect(textIn(t)).not.toContain(FAILED);
  });
});

// #30's review focus, carried: an answer that lands after the diver moved on changes nothing — and
// above all raises no sheet on a page that has gone.
it('asks nothing when the standing answer lands after the page closed', async () => {
  const standing = deferred<LocationPermissionState>();
  mockPermission.mockReturnValue(standing.promise);
  const t = await show();
  await t.unmount();
  await act(async () => {
    standing.resolve('undetermined');
  });
  expect(mockRough).not.toHaveBeenCalled();
  expect(mockGranted).not.toHaveBeenCalled();
});

// --- Its cards ----------------------------------------------------------------------------------

describe('a mark’s card', () => {
  const vis = () => site({ id: 's-vis', name: 'Vis', ...VIS, description: 'A wall off the island’s west cape.' });
  beforeEach(() => {
    mockUseDiveSites.mockReturnValue(sitesState([vis()]));
    mockRough.mockResolvedValue({ found: true, ...at(43.06, 16.19) });
  });

  it('carries the description and See its page, and no Show on map', async () => {
    const t = await show();
    await pressMark(t, 'Vis, dive site');
    expect(textIn(t)).toEqual(expect.arrayContaining(['A wall off the island’s west cape.', 'See its page']));
    expect(textIn(t)).not.toContain('Show on map');
  });

  it('picks the place and closes two screens', async () => {
    const t = await show();
    await pressMark(t, 'Vis, dive site');
    await pressButton(t, 'Use this site');
    await pressButton(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 2);
  });

  it('opens its page three deep', async () => {
    const t = await show();
    await pressMark(t, 'Vis, dive site');
    await pressButton(t, 'See its page');
    await pressButton(t, 'See its page');
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-vis', pick: 'tok', depth: '3' } });
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Every push is a way off that can come back: `‹ Back` on the page returns here, and the diver
  // may pick after all.
  it('lets the diver pick once they come back from its page', async () => {
    const t = await show();
    await pressMark(t, 'Vis, dive site');
    await pressButton(t, 'See its page');
    await refocus();
    await pressButton(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  it('a centre’s opens the centre’s page', async () => {
    mockUseDiveCenters.mockReturnValue(centersState([center({ id: 'c-nv', name: 'Nautica Vis', ...VIS })]));
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await show('center');
    await pressMark(t, 'Nautica Vis, dive centre');
    expect(textIn(t)).toContain('Use this centre');
    await pressButton(t, 'See its page');
    expect(router.push).toHaveBeenCalledWith({ pathname: '/center/[id]', params: { id: 'c-nv', pick: 'tok', depth: '3' } });
  });

  // Lost to a reload, or opened again by a browser's Forward (#177): no form is waiting, so a pick
  // only leaves, as the list's does.
  it('with no request behind the token, picks nothing and goes back', async () => {
    mockRequest.mockReturnValue(null);
    const t = await show();
    await pressMark(t, 'Vis, dive site');
    await pressButton(t, 'Use this site');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

it('a pin’s Create a site here opens the create page three deep', async () => {
  mockRough.mockResolvedValue({ found: true, ...WATER });
  const t = await show();
  await tapWater(t, WATER);
  await pressButton(t, 'Create a site here');
  await pressButton(t, 'Create a site here');
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/site/new',
    params: { token: 'tok', name: '', latitude: '43.09847', longitude: '16.24955', depth: '3' },
  });
});

it('a pin on the centre map opens the new centre page', async () => {
  mockRough.mockResolvedValue({ found: true, ...WATER });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await show('center');
  await tapWater(t, WATER);
  await pressButton(t, 'Create a centre here');
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/center/new',
    params: { token: 'tok', name: '', latitude: '43.09847', longitude: '16.24955', depth: '3' },
  });
});

it('a map page pushed from a page two deep closes three', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis', ...VIS })]));
  mockParams.mockReturnValue({ token: 'tok', chosen: 's-vis', depth: '3' });
  const t = await show();
  await pressButton(t, 'See its page');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-vis', pick: 'tok', depth: '4' } });
  await refocus();
  await pressButton(t, 'Use this site');
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 3);
});

/**
 * ***Show where I am*** (#159): the placing page's control, on the map a place is picked from. When the
 * phone is asked, and what a late answer does, is `useLocate.test.tsx`'s; this is what the page makes
 * of it.
 */
describe('Show where I am', () => {
  const LABEL = 'Show where I am';
  const DENIED = 'Location is off for Ponor. Turn it on in the device’s Settings.';
  const FAILED = 'Couldn’t find where you are. Try again.';
  const button = (t: RenderResult) => t.getByRole('button', { name: LABEL });
  const on = (t: RenderResult) => (button(t).props.accessibilityState as { selected?: boolean }).selected === true;
  const camera = (t: RenderResult) => mapView(t)?.props.__camera as MapRegion;
  const pan = (t: RenderResult, region: MapRegion) =>
    act(async () => {
      (mapView(t)?.props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(region, {});
    });
  const locate = async (t: RenderResult) => {
    await pressButton(t, LABEL);
    await act(async () => {});
  };

  /** A map that opens on a dived place, so nothing is asked and nobody's position is known. */
  const DIVED = at(43.1, 16.3);
  beforeEach(() => {
    const dived = site({ name: 'Modrá stěna', ...DIVED });
    mockUseDiveSites.mockReturnValue(sitesState([dived]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  });

  it('is one glyph at Back’s level once the map is open, and not before', async () => {
    const t = await show();
    const [layer] = hosts(t, styles.capsuleLayer);
    if (layer === undefined) throw new Error('no capsule layer');
    expect(StyleSheet.flatten(layer.props.style as object)).toMatchObject({ position: 'absolute', top: screenTopInset(0) });
    // The layer runs over Back's whole row, so neither it nor its column may take the touch.
    expect(layer.props.pointerEvents).toBe('box-none');
    expect(hosts(t, styles.capsuleColumn)[0]?.props.pointerEvents).toBe('box-none');
    expect(button(t)).toBeTruthy();
    await t.unmount();

    mockUseDives.mockReturnValue(divesState([]));
    mockRough.mockReturnValue(new Promise(() => {}));
    const opening = await show();
    expect(textIn(opening)).toContain('Locating…');
    expect(opening.queryByRole('button', { name: LABEL })).toBeNull();
  });

  it('draws the dot only while access is granted, and opening asks nothing', async () => {
    const t = await show();
    expect(mapView(t)?.props.showsUserLocation).toBe(false);
    mockPermission.mockResolvedValue('granted');
    await act(async () => mockReturnToApp());
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(mockFind).not.toHaveBeenCalled();
  });

  it('a press goes to one place’s view of the diver, and the glyph stands on until the map is moved', async () => {
    const t = await show();
    expect(on(t)).toBe(false);
    await locate(t);
    expect(camera(t)).toEqual(zoomTowards(RAVNIK));
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(on(t)).toBe(true);
    await pan(t, zoomTowards(WATER));
    expect(on(t)).toBe(false);
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
  });

  it('goes off with the dot when access is turned off', async () => {
    const t = await show();
    await locate(t);
    mockPermission.mockResolvedValue('denied');
    await act(async () => mockReturnToApp());
    expect(on(t)).toBe(false);
    expect(mapView(t)?.props.showsUserLocation).toBe(false);
  });

  it('does not say the map is on the diver by where they were before a long time away', async () => {
    const t = await show();
    await locate(t);
    mockPermission.mockResolvedValue('granted');
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
    await act(async () => mockReturnToApp());
    now.mockRestore();
    expect(on(t)).toBe(false);
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
  });

  it('stands on when the page opened on a position it may already read', async () => {
    mockPermission.mockResolvedValue('granted');
    mockGranted.mockResolvedValue(RAVNIK);
    expect(on(await show())).toBe(true);
  });

  it('stands on, with the dot, when the page asked as it opened and was allowed', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockRough.mockImplementation(async () => {
      mockPermission.mockResolvedValue('granted');
      return { found: true, ...RAVNIK };
    });
    const t = await show();
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(on(t)).toBe(true);
  });

  // Put back to asking in the address bar (#209), the browser no longer blocks anything.
  it('the opening’s refusal goes once the browser is put back to asking', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockPermission.mockResolvedValue('undetermined');
    mockRough.mockResolvedValue({ found: false, reason: 'denied' });
    const t = await show();
    expect(textIn(t)).toContain(DENIED);
    await act(async () => accessChanged());
    expect(textIn(t)).not.toContain(DENIED);
  });

  // A browser whose own access the system has switched off refuses whatever it allows the page.
  it('allowed as the page asked, and refused all the same, it says why and draws no dot', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockPermission.mockResolvedValue('undetermined');
    mockRough.mockImplementation(async () => {
      if (mockRough.mock.calls.length === 1) {
        mockPermission.mockResolvedValue('granted');
        accessChanged();
      }
      return { found: false, reason: 'denied' };
    });
    const t = await show();
    expect(mockRough).toHaveBeenCalledTimes(2);
    expect(textIn(t)).toContain(DENIED);
    expect(mapView(t)?.props.showsUserLocation).toBe(false);
  });

  it('says the newest refusal only, over the opening’s, and none after a fix', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockRough.mockResolvedValue({ found: false, reason: 'denied' });
    mockFind.mockResolvedValueOnce({ found: false, reason: 'failed' });
    const t = await show();
    expect(textIn(t)).toContain(DENIED);
    await locate(t);
    expect(textIn(t)).toContain(FAILED);
    expect(textIn(t)).not.toContain(DENIED);
    await locate(t);
    expect(textIn(t)).not.toContain(FAILED);
    expect(textIn(t)).not.toContain(DENIED);
  });

  it('a dropped pin goes when the map goes to the diver', async () => {
    const t = await show();
    await pan(t, zoomTowards(WATER));
    await tapWater(t, WATER);
    expect(textIn(t)).toContain('Create a site here');
    await locate(t);
    expect(textIn(t)).not.toContain('Create a site here');
  });

  it('a pin dropped while the phone looks stays, with its card, and so does the map', async () => {
    const fix = deferred<PositionOutcome>();
    const t = await show();
    await pan(t, zoomTowards(WATER));
    mockFind.mockReturnValue(fix.promise);
    await locate(t);
    await tapWater(t, WATER);
    const there = camera(t);
    await act(async () => fix.resolve({ found: true, ...RAVNIK }));
    expect(textIn(t)).toContain('Create a site here');
    expect(camera(t)).toEqual(there);
    // The fix is kept all the same: the dot is drawn, and the next press goes there.
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
  });

  it('a card whose page was opened while the phone looked is there on the way back', async () => {
    const fix = deferred<PositionOutcome>();
    const t = await show();
    await pressMark(t, 'Modrá stěna, 1 dive');
    mockFind.mockReturnValue(fix.promise);
    await locate(t);
    await pressButton(t, 'See its page');
    await act(async () => fix.resolve({ found: true, ...RAVNIK }));
    expect(cardName(t)).toBe('Modrá stěna');
  });

  it('pressed while the map still glides, goes to the diver all the same', async () => {
    const fix = deferred<PositionOutcome>();
    mockFind.mockReturnValue(fix.promise);
    const t = await show();
    await act(async () => (mapView(t)?.props.onRegionChangeStart as () => void)());
    await locate(t);
    await pan(t, zoomTowards(WATER));
    await act(async () => fix.resolve({ found: true, ...RAVNIK }));
    expect(camera(t)).toEqual(zoomTowards(RAVNIK));
  });
});

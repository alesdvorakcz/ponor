import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState, Platform, StyleSheet, type AppStateStatus } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { zoomTowards } from '../domain/pickerMap';
import { type Dive, type DiveSite } from '../domain/types';
import { formatCoordinates } from '../format/display';
import {
  completePositionPick,
  forgetPositionPick,
  positionPickRequest,
  type PositionPickRequest,
} from '../navigation/positionPick';
import { currentPosition, roughPosition, type PositionOutcome } from '../platform/location';
import { locationPermission, requestLocationPermission, type LocationPermissionState } from '../platform/locationPermission';
import { makeStyles, screenTopInset } from '../theme/styles';
import { doubleTap } from '../testing/doubleTap';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import PlacePositionScreen from './PlacePositionScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn(() => ({ session: null, resolved: true })) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ token: 'tok' })),
}));
jest.mock('../navigation/positionPick', () => ({
  positionPickRequest: jest.fn(),
  completePositionPick: jest.fn(),
  forgetPositionPick: jest.fn(),
}));
jest.mock('../platform/location', () => ({ roughPosition: jest.fn(), currentPosition: jest.fn() }));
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
// Read on every opening; asking is the half the page must never do on its own (#162).
jest.mock('../platform/locationPermission', () => ({
  locationPermission: jest.fn(async () => 'undetermined'),
  requestLocationPermission: jest.fn(),
}));

const mockSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockDives = useDives as jest.MockedFunction<typeof useDives>;
const mockAuth = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = positionPickRequest as jest.MockedFunction<typeof positionPickRequest>;
const mockComplete = completePositionPick as jest.MockedFunction<typeof completePositionPick>;
const mockForget = forgetPositionPick as jest.MockedFunction<typeof forgetPositionPick>;
const mockRough = roughPosition as jest.MockedFunction<typeof roughPosition>;
const mockCurrent = currentPosition as jest.MockedFunction<typeof currentPosition>;
const mockPermission = locationPermission as jest.MockedFunction<typeof locationPermission>;
const mockAskPermission = requestLocationPermission as jest.MockedFunction<typeof requestLocationPermission>;

const styles = makeStyles('light');
const PIN = { latitude: 43.09847, longitude: 16.24955 };
const CLOSE = { latitude: 43.08416, longitude: 16.26286, latitudeDelta: 0.02, longitudeDelta: 0.02 };
const FAR = { latitude: 43.08416, longitude: 16.26286, latitudeDelta: 3, longitudeDelta: 3 };
// The phone's fix after *Show where I am*, an invented point; and a map settled 200 m north of it,
// off the phone's position (`ON_YOUR_POSITION_M`, 50 m).
const FIX = { latitude: 43.0616, longitude: 16.1853 };
const AWAY = { ...zoomTowards(FIX), latitude: FIX.latitude + 0.0018 };

let seq = 0;
const site = (over: Partial<DiveSite>): DiveSite =>
  ({
    id: `s${String(seq++)}`, name: 'Vis', country: 'HR', latitude: null, longitude: null, salinity: null, waterBody: null, entry: [],
    maxDepthM: null, siteTypes: [], suitableFor: null, altNames: [], description: null, wreckName: null, wreckSunkYear: null,
    altitudeM: null, createdBy: null, status: 'active', mergedInto: null, createdAt: '2026-08-16T00:00:00.000Z',
    updatedAt: '2026-08-16T00:00:00.000Z', deletedAt: null, dirty: false, ...over,
  }) as DiveSite;
const sitesState = (sites: DiveSite[]): DiveSiteListState => ({ sites, resolved: true, error: undefined });
const centersState = (): DiveCenterListState => ({ centers: [], resolved: true, error: undefined });
const divesState = (dives: Dive[]): DiveListState => ({
  dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined,
});
const request = (over: Partial<PositionPickRequest> = {}): PositionPickRequest => ({
  kind: 'site', name: 'Kut', start: PIN, onPlace: jest.fn(), ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSites.mockReturnValue(sitesState([]));
  mockCenters.mockReturnValue(centersState());
  mockDives.mockReturnValue(divesState([]));
  mockAuth.mockReturnValue({ session: null, resolved: true });
  mockRequest.mockReturnValue(request());
  // `clearAllMocks` keeps what a test set, so each test starts from a page that may not draw the dot.
  mockPermission.mockResolvedValue('undetermined');
  mockCurrent.mockReset();
});

type Node = NonNullable<RenderResult['root']>;
const allNodes = (t: RenderResult): Node[] => (t.root ? [t.root, ...t.root.queryAll(() => true)] : []);
const stylesOf = (n: Node) => [n.props?.style].flat(Infinity);
const mapView = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined);
const textIn = (t: RenderResult) =>
  allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');

async function show() {
  const t = await render(<PlacePositionScreen />);
  await act(async () => {});
  return t;
}

/** The phone's answer to *Show where I am*, held until the test gives it. */
function phoneAnswer() {
  let give: (outcome: PositionOutcome) => void = () => {};
  mockCurrent.mockReturnValue(new Promise((resolve) => (give = resolve)));
  return async (outcome: PositionOutcome) => {
    await act(async () => {
      give(outcome);
    });
  };
}

const locateButton = (t: RenderResult) => t.getByRole('button', { name: 'Show where I am' });
async function press(t: RenderResult, name: string) {
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name }));
  });
}

/** Opened on the places dived, not on a pin the page holds, so nothing but the diver chose its point. */
function openOnDived() {
  mockRequest.mockReturnValue(request({ start: null }));
  const dived = site({ name: 'Modrá stěna', latitude: 43.1, longitude: 16.3 });
  mockSites.mockReturnValue(sitesState([dived]));
  mockDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
}

async function settle(t: RenderResult, region: typeof CLOSE) {
  await act(async () => {
    (mapView(t)?.props.onRegionChangeComplete as (r: unknown) => void)(region);
  });
}

it('opens on the page’s pin when it holds one, titled for the kind', async () => {
  const t = await show();
  const opened = zoomTowards(PIN);
  expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: opened.latitude, longitude: expect.closeTo(opened.longitude, 9) });
  expect(textIn(t)).toEqual(expect.arrayContaining(['Where is the site?', 'move the map to put the pin on the site', 'Kut']));
  expect(mockRough).not.toHaveBeenCalled();
});

it('holds the pin over the middle of the map, not on a mark', async () => {
  const t = await show();
  const pins = allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.mapDroppedPin));
  expect(pins).toHaveLength(1);
  expect(allNodes(t).filter((n) => n.props?.coordinate !== undefined)).toHaveLength(0);
});

it('shows where the pin is once the map comes to rest', async () => {
  const t = await show();
  await settle(t, CLOSE);
  expect(textIn(t)).toContain('43.08416, 16.26286');
});

/** #30's review focus: a point placed on a map showing a country would be kilometres off. */
it('keeps Use this position off until zoomed in close enough', async () => {
  const t = await show();
  await settle(t, FAR);
  expect(t.getByRole('button', { name: 'Use this position' }).props.accessibilityState).toMatchObject({ disabled: true });
  expect(textIn(t)).toContain('zoom in to place it precisely');
  await settle(t, CLOSE);
  expect(t.getByRole('button', { name: 'Use this position' }).props.accessibilityState).toMatchObject({ disabled: false });
});

it('hands the centre back and closes', async () => {
  const t = await show();
  await settle(t, CLOSE);
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name: 'Use this position' }));
  });
  // With no fix there is no altitude to hand back (#162).
  expect(mockComplete).toHaveBeenCalledWith('tok', { latitude: CLOSE.latitude, longitude: CLOSE.longitude }, undefined);
});

it('draws every place but opens none of them', async () => {
  // Beside the pin the map opens on — only the marks near the camera are drawn (#113).
  mockSites.mockReturnValue(sitesState([site({ name: 'Vis', latitude: 43.0975, longitude: 16.2475 })]));
  const t = await show();
  const mark = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Vis, dive site');
  expect(mark).toBeDefined();
  await act(async () => {
    (mark?.props.onPress as () => void)();
  });
  expect(mockComplete).not.toHaveBeenCalled();
  expect(textIn(t)).not.toContain('Use this site');
});

it('forgets the request when the diver leaves', async () => {
  const t = await show();
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name: 'Leave without choosing' }));
  });
  expect(mockForget).toHaveBeenCalledWith('tok');
  expect(router.back).toHaveBeenCalledTimes(1);
  await t.unmount();
  expect(mockForget).toHaveBeenLastCalledWith('tok');
});

// #177: reloaded in the browser, this is the only page there is. Without its request it asks *Where is
// the site?*, so it is the sites it leaves for.
it('leaves for the sites when there is nothing under the page', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  mockRequest.mockReturnValue(null);
  // With no request there is no pin to open on, so the page asks the phone where it is.
  mockRough.mockResolvedValue({ found: true, latitude: 43.5, longitude: 16.4 });
  const t = await show();
  await act(async () => {
    fireEvent.press(t.getByRole('button', { name: 'Leave without choosing' }));
  });
  expect(router.replace).toHaveBeenCalledWith('/sites');
  expect(router.back).not.toHaveBeenCalled();
});

// Lost to a reload, or forgotten when the page closed and a browser's Forward opened it again: the
// registry would do nothing for the second, so the page leaves by itself.
it('with no request behind the token, Use this position just leaves, once', async () => {
  mockRequest.mockReturnValue(null);
  mockRough.mockResolvedValue({ found: true, latitude: 43.5, longitude: 16.4 });
  const use = async (t: RenderResult) => {
    await settle(t, CLOSE);
    for (let taps = 0; taps < 2; taps += 1) {
      await act(async () => {
        fireEvent.press(t.getByRole('button', { name: 'Use this position' }));
      });
    }
    await t.unmount();
  };
  await use(await show());
  expect(router.back).toHaveBeenCalledTimes(1);
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  await use(await show());
  expect(router.replace).toHaveBeenCalledTimes(1);
  expect(router.replace).toHaveBeenCalledWith('/sites');
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockComplete).not.toHaveBeenCalled();
});

it('asks for the rough location when the page holds no pin and nothing is dived', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockResolvedValue({ found: true, latitude: 43.5, longitude: 16.4 });
  const t = await show();
  await act(async () => {});
  expect(mockRough).toHaveBeenCalledTimes(1);
  expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.5 });
});

// **It says it is locating while the phone answers** (review of PR #88): *Locating…*, so an empty
// map with no word on it could not last the whole timeout.
it('says Locating… while it waits for the rough location', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  let answer: (outcome: Awaited<ReturnType<typeof roughPosition>>) => void = () => {};
  mockRough.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const t = await show();
  expect(textIn(t)).toContain('Locating…');
  expect(mapView(t)).toBeUndefined();
  await act(async () => {
    answer({ found: true, latitude: 43.5, longitude: 16.4 });
  });
  expect(textIn(t)).not.toContain('Locating…');
  expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.5 });
});

it('opens on the places dived when the page holds no pin', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  const dived = site({ name: 'Modrá stěna', latitude: 43.1, longitude: 16.3 });
  mockSites.mockReturnValue(sitesState([dived]));
  mockDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  const t = await show();
  expect(mockRough).not.toHaveBeenCalled();
  expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.1 });
});

// `useColorScheme()` reports light under Jest and this screen resolves its own scheme from it, so
// the sweep runs against the sheet that rendered (MapScreen.test.tsx's note); the pieces it draws
// with — the marks, the pin, the card — are swept in both schemes in their own suites.
it('paints nothing the stylesheet does not own', async () => {
  const t = await show();
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// A hint that wraps — the Czech one does on a phone — grows to the screen's column and no further
// (#30): its pill sits inside the row that stands on the column.
it('keeps the hint inside the screen’s column, however long its words', async () => {
  const t = await show();
  expect(styles.pickerMapHintRow).toBeDefined();
  const rows = allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.pickerMapHintRow));
  expect(rows).toHaveLength(1);
  expect(rows[0]?.queryAll((c) => typeof c.type === 'string' && stylesOf(c).includes(styles.pickerMapHint))).toHaveLength(1);
});

// **The pin and the map share one frame, ending above the home indicator** (#30, measured on the
// simulator): Apple Maps centres its camera on what the indicator leaves clear, so with the map
// running under it the camera's centre — the point *Use this position* places — sat 17 pt above
// the pin's tip, some 67 m away on the water. Ended above the indicator, the frame's middle is the
// camera's centre, and the pin stands on it.
it('stands the map and its pin in one frame that ends above the home indicator', async () => {
  expect(styles.placePositionFrame).toBeDefined();
  const t = await render(
    <SafeAreaInsetsContext.Provider value={{ top: 59, right: 0, bottom: 34, left: 0 }}>
      <PlacePositionScreen />
    </SafeAreaInsetsContext.Provider>,
  );
  await act(async () => {});
  const frames = allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.placePositionFrame));
  expect(frames).toHaveLength(1);
  const frame = frames[0] as Node;
  expect(StyleSheet.flatten(frame.props.style as object)).toMatchObject({ bottom: 34 });
  expect(frame.queryAll((n) => n.props?.initialRegion !== undefined)).not.toHaveLength(0);
  expect(frame.queryAll((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.mapDroppedPin))).toHaveLength(1);
  // The card still reaches the screen's bottom edge: it is not in the frame.
  expect(frame.queryAll((n) => n.children.includes('Use this position'))).toHaveLength(0);
  expect(textIn(t)).toContain('Use this position');
});

// **A point nobody chose is never placed** (#30, final review). Opened anywhere but on the page's
// own pin — on the places dived, or on the rough location — the camera's centre is a point the
// diver has not chosen: a dived site's own spot again, or a fix that may be kilometres off. So *Use
// this position* waits until the map has been moved; opened on the page's own pin, it is ready.
it('waits for the map to be moved when it did not open on the page’s pin', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  const dived = site({ name: 'Modrá stěna', latitude: 43.1, longitude: 16.3 });
  mockSites.mockReturnValue(sitesState([dived]));
  mockDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
  const t = await show();
  const use = () => t.getByRole('button', { name: 'Use this position' }).props.accessibilityState as object;
  expect(use()).toMatchObject({ disabled: true });
  // The map reporting where it opened is not a move.
  await settle(t, mapView(t)?.props.initialRegion as typeof CLOSE);
  expect(use()).toMatchObject({ disabled: true });
  await settle(t, CLOSE);
  expect(use()).toMatchObject({ disabled: false });
});

it('is ready at once when it opened on the page’s own pin', async () => {
  const t = await show();
  expect(t.getByRole('button', { name: 'Use this position' }).props.accessibilityState).toMatchObject({ disabled: false });
});

// --- Where you are (#162) ---

// **Read, never asked** (#162, as the Map tab draws it): the dot is a nicety, and the page must not
// be what spends iOS's one permission sheet. Only *Show where I am* may ask.
it('draws the phone’s dot only when location is already allowed, and never asks to', async () => {
  const undetermined = await show();
  expect(mapView(undetermined)?.props.showsUserLocation).toBe(false);
  expect(mockCurrent).not.toHaveBeenCalled();
  expect(mockAskPermission).not.toHaveBeenCalled();
  await undetermined.unmount();
  mockPermission.mockResolvedValue('granted');
  const granted = await show();
  expect(mapView(granted)?.props.showsUserLocation).toBe(true);
  expect(mockCurrent).not.toHaveBeenCalled();
  expect(mockAskPermission).not.toHaveBeenCalled();
});

// At the level of `‹ Cancel` (the board): the layer's top is the page's own top inset, and the
// capsule stands at the end of the page's column, letting a tap beside it through to `‹ Cancel`.
it('offers Show where I am at the top right once the map is open', async () => {
  const t = await render(
    <SafeAreaInsetsContext.Provider value={{ top: 59, right: 0, bottom: 34, left: 0 }}>
      <PlacePositionScreen />
    </SafeAreaInsetsContext.Provider>,
  );
  await act(async () => {});
  const layers = allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.capsuleLayer));
  expect(layers).toHaveLength(1);
  const layer = layers[0] as Node;
  expect(StyleSheet.flatten(layer.props.style as object)).toMatchObject({ position: 'absolute', top: screenTopInset(59) });
  expect(layer.props.pointerEvents).toBe('box-none');
  // The column inside it lets a touch through too: the layer runs over `‹ Cancel`'s whole row.
  const columns = layer.queryAll((n) => typeof n.type === 'string' && stylesOf(n).includes(styles.capsuleColumn));
  expect(columns).toHaveLength(1);
  expect(columns[0]?.props.pointerEvents).toBe('box-none');
  expect(layer.queryAll((n) => n.props?.accessibilityLabel === 'Show where I am' && n.props?.accessibilityRole === 'button')).not.toHaveLength(0);
  expect(locateButton(t).props.accessibilityState).toMatchObject({ disabled: false });
  await t.unmount();
  // While the map is still opening — the rough position not yet answered — there is nothing to fly.
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockReturnValue(new Promise(() => {}));
  const opening = await show();
  expect(textIn(opening)).toContain('Locating…');
  expect(opening.queryByRole('button', { name: 'Show where I am' })).toBeNull();
});

it('a press asks the phone, turns the ring, and a second press asks nothing more', async () => {
  phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  expect(mockCurrent).toHaveBeenCalledTimes(1);
  expect(locateButton(t).props.accessibilityState).toMatchObject({ busy: true });
  await press(t, 'Show where I am');
  expect(mockCurrent).toHaveBeenCalledTimes(1);
});

// **Two presses in one moment ask the phone once** (review of PR #203): the capsule keeps its
// handler until the page has drawn the ring, so the guard is the page's own, and synchronous
// (`doubleTap`: the second tap meets the glyph as the first found it).
it('two presses before the ring is drawn ask the phone once', async () => {
  phoneAnswer();
  const t = await show();
  await doubleTap(locateButton(t));
  expect(mockCurrent).toHaveBeenCalledTimes(1);
});

// **A fix that answers after the diver moved the map leaves the map where they put it** (review of
// PR #203): a locate takes up to 20 s, and a diver who gave up and moved the map to the site has
// chosen that point. The fix is kept all the same: the dot shows, and back on it, *your position*.
it('a fix that answers after the map was moved leaves the pin where the diver put it', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  await settle(t, AWAY);
  await answer({ found: true, ...FIX });
  expect(mapView(t)?.props.__camera).not.toEqual(zoomTowards(FIX));
  expect(textIn(t)).toContain(formatCoordinates(AWAY.latitude, AWAY.longitude));
  expect(mapView(t)?.props.showsUserLocation).toBe(true);
  await settle(t, zoomTowards(FIX));
  expect(locateButton(t).props.accessibilityState).toMatchObject({ selected: true });
});

// A change of zoom alone is no move (`movedFrom`): the fix still brings the map to it.
it('a fix that answers after the map was only zoomed still flies there', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  const opened = zoomTowards(PIN);
  await settle(t, { ...opened, latitudeDelta: opened.latitudeDelta / 2, longitudeDelta: opened.longitudeDelta / 2 });
  await answer({ found: true, ...FIX });
  expect(mapView(t)?.props.__camera).toEqual(zoomTowards(FIX));
});

it('found, the map comes to the fix close enough to place, and the dot shows', async () => {
  openOnDived();
  const answer = phoneAnswer();
  const t = await show();
  const use = () => t.getByRole('button', { name: 'Use this position' }).props.accessibilityState as object;
  expect(use()).toMatchObject({ disabled: true });
  await press(t, 'Show where I am');
  await answer({ found: true, ...FIX });
  expect(mapView(t)?.props.__camera).toEqual(zoomTowards(FIX));
  await settle(t, zoomTowards(FIX));
  expect(use()).toMatchObject({ disabled: false });
  expect(mapView(t)?.props.showsUserLocation).toBe(true);
  expect(locateButton(t).props.accessibilityState).toMatchObject({ busy: false });
});

it('on the phone’s position the glyph stands on and the card says your position; moved away, neither', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  await answer({ found: true, ...FIX });
  await settle(t, zoomTowards(FIX));
  expect(locateButton(t).props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t).filter((text) => text.endsWith(' · your position'))).toHaveLength(1);
  await settle(t, AWAY);
  // Off the fix it is a plain trigger again, not a switch that is off.
  expect(locateButton(t).props.accessibilityState?.selected).toBeUndefined();
  expect(textIn(t).filter((text) => text.includes('your position'))).toHaveLength(0);
  // The fix is kept: back on it, both again.
  await settle(t, zoomTowards(FIX));
  expect(locateButton(t).props.accessibilityState).toMatchObject({ selected: true });
  // Centred on the fix but far out, the map's centre is nowhere in particular: not on you.
  await settle(t, { ...FIX, latitudeDelta: 3, longitudeDelta: 3 });
  expect(locateButton(t).props.accessibilityState?.selected).not.toBe(true);
});

// **The newest word about the phone stands in the note, and a fix takes every refusal away**
// (#162 review). The opening's rough fix refused, a locate's own refusal replaces its sentence
// while it stands, and a found fix leaves neither: the dot and *your position* under a sentence
// saying location is off would contradict each other.
it('a locate’s refusal replaces the opening’s, and a fix takes both away', async () => {
  const openingDenied = 'Location is off for Ponor. Turn it on in the device’s Settings.';
  const locateTimedOut = 'That took too long. Try again where there is more sky.';
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockResolvedValue({ found: false, reason: 'denied' });
  const t = await show();
  expect(textIn(t)).toContain(openingDenied);
  const refused = phoneAnswer();
  await press(t, 'Show where I am');
  await refused({ found: false, reason: 'timedOut' });
  expect(textIn(t)).toContain(locateTimedOut);
  expect(textIn(t)).not.toContain(openingDenied);
  const found = phoneAnswer();
  await press(t, 'Show where I am');
  await found({ found: true, ...FIX });
  expect(textIn(t)).not.toContain(locateTimedOut);
  expect(textIn(t)).not.toContain(openingDenied);
});

// A browser has no Settings to send the diver to (#161): there both refusals, the opening's and
// *Show where I am*'s, name the page's permission in the browser instead.
it('in a browser, a refusal names the browser’s permission, not the device’s Settings', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    mockRequest.mockReturnValue(request({ start: null }));
    mockRough.mockResolvedValue({ found: false, reason: 'denied' });
    const t = await show();
    expect(textIn(t)).toContain('Location is blocked for this page. Allow it in the browser.');
    const refused = phoneAnswer();
    await press(t, 'Show where I am');
    await refused({ found: false, reason: 'denied' });
    expect(textIn(t)).toContain(
      'Ponor is not allowed to use your location. Allow it for this page in the browser, then tap again.',
    );
    expect(textIn(t).join(' ')).not.toContain('Settings');
  } finally {
    os.restore();
  }
});

// Put back to asking in the address bar (#209), the browser no longer blocks anything.
it('the opening’s refusal goes once the browser is put back to asking', async () => {
  const openingDenied = 'Location is off for Ponor. Turn it on in the device’s Settings.';
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockResolvedValue({ found: false, reason: 'denied' });
  const t = await show();
  expect(textIn(t)).toContain(openingDenied);
  await act(async () => accessChanged());
  expect(textIn(t)).not.toContain(openingDenied);
});

// A browser whose own access the system has switched off refuses whatever it allows the page.
it('allowed as the page asked, and refused all the same, it says why and draws no dot', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockImplementation(async () => {
    if (mockRough.mock.calls.length === 1) {
      mockPermission.mockResolvedValue('granted');
      accessChanged();
    }
    return { found: false, reason: 'denied' };
  });
  const t = await show();
  expect(mockRough).toHaveBeenCalledTimes(2);
  expect(textIn(t)).toContain('Location is off for Ponor. Turn it on in the device’s Settings.');
  expect(mapView(t)?.props.showsUserLocation).toBe(false);
});

// **The dot follows the system's switch** (#162, as the Map tab's does): the switch is in Settings,
// so the page reads again when the diver comes back to the app.
it('reads the permission again on a return to the app, and draws the dot once it is allowed', async () => {
  let handlers: ((state: AppStateStatus) => void)[] = [];
  // Taken over rather than driven, as `useForegroundReturn.test.tsx` does: under Jest nothing
  // delivers an `AppState` event of its own. The preset's `addEventListener` is already a
  // `jest.fn`, so a spy would be that same mock and restoring it would strip the implementation
  // every later test's page subscribes with; its own implementation is put back instead.
  const listen = jest.mocked(AppState.addEventListener);
  const before = listen.getMockImplementation();
  listen.mockImplementation((event, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    if (event === 'change') handlers.push(listener);
    return { remove: () => (handlers = handlers.filter((h) => h !== listener)) } as ReturnType<typeof AppState.addEventListener>;
  });
  try {
    const t = await show();
    expect(mapView(t)?.props.showsUserLocation).toBe(false);
    mockPermission.mockResolvedValue('granted');
    for (const next of ['background', 'active'] as const) {
      await act(async () => {
        for (const handler of handlers) handler(next);
      });
    }
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(mockCurrent).not.toHaveBeenCalled();
    expect(mockAskPermission).not.toHaveBeenCalled();
    await t.unmount();
  } finally {
    if (before !== undefined) listen.mockImplementation(before);
  }
});

/**
 * Runs `body` with the app's foreground events in the test's hands, as the test above does (the
 * preset's `addEventListener` mock implementation is saved and put back, never spied on), handing
 * it a function that is the diver coming back from Settings with the permission now `granted`, or
 * in the state it is given.
 */
async function withReturnToApp(body: (returnWith: (state?: LocationPermissionState) => Promise<void>) => Promise<void>) {
  let handlers: ((state: AppStateStatus) => void)[] = [];
  const listen = jest.mocked(AppState.addEventListener);
  const before = listen.getMockImplementation();
  listen.mockImplementation((event, handler) => {
    const listener = handler as (state: AppStateStatus) => void;
    if (event === 'change') handlers.push(listener);
    return { remove: () => (handlers = handlers.filter((h) => h !== listener)) } as ReturnType<typeof AppState.addEventListener>;
  });
  try {
    await body(async (state = 'granted') => {
      mockPermission.mockResolvedValue(state);
      for (const next of ['background', 'active'] as const) {
        await act(async () => {
          for (const handler of handlers) handler(next);
        });
      }
    });
  } finally {
    if (before !== undefined) listen.mockImplementation(before);
  }
}

// **A permission now granted takes away a sentence that says it is not** (final review of #162):
// the diver turns location on in Settings and comes back to the page; the dot is drawn, so a
// sentence saying location is off, from the opening or from a locate, would contradict it. A
// refusal about the fix itself (too long, too rough) is not about the permission and stands.
it('a return to the app with the permission granted takes the opening’s denial away', async () => {
  const openingDenied = 'Location is off for Ponor. Turn it on in the device’s Settings.';
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockResolvedValue({ found: false, reason: 'denied' });
  await withReturnToApp(async (returnGranted) => {
    const t = await show();
    expect(textIn(t)).toContain(openingDenied);
    await returnGranted();
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(textIn(t)).not.toContain(openingDenied);
    await t.unmount();
  });
});

it('a return to the app with the permission granted takes a locate’s denial away', async () => {
  const locateDenied = 'Ponor is not allowed to use your location. Allow it in the device’s Settings, then tap again.';
  await withReturnToApp(async (returnGranted) => {
    const answer = phoneAnswer();
    const t = await show();
    await press(t, 'Show where I am');
    await answer({ found: false, reason: 'denied' });
    expect(textIn(t)).toContain(locateDenied);
    await returnGranted();
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    expect(textIn(t)).not.toContain(locateDenied);
    await t.unmount();
  });
});

// **A read of the permission asked before a locate answered is older than that answer** (review of
// PR #203): the page opens reading, the diver presses at once and allows access, the fix lands, and
// then the opening's read, asked before the grant, says *undetermined*. A read that fails says
// nothing either way. A read asked afterwards still counts: location turned off in Settings takes
// the dot away.
it('a permission read older than the fix, or one that failed, leaves the dot drawn', async () => {
  let openingRead: (state: LocationPermissionState) => void = () => {};
  mockPermission.mockReturnValueOnce(new Promise((resolve) => (openingRead = resolve)));
  await withReturnToApp(async (returnWith) => {
    const answer = phoneAnswer();
    const t = await show();
    await press(t, 'Show where I am');
    await answer({ found: true, ...FIX });
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    await act(async () => {
      openingRead('undetermined');
    });
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    await returnWith('unknown');
    expect(mapView(t)?.props.showsUserLocation).toBe(true);
    await returnWith('denied');
    expect(mapView(t)?.props.showsUserLocation).toBe(false);
    await t.unmount();
  });
});

it('a return to the app leaves a locate’s timeout standing: it is about the fix, not the permission', async () => {
  const locateTimedOut = 'That took too long. Try again where there is more sky.';
  await withReturnToApp(async (returnGranted) => {
    const answer = phoneAnswer();
    const t = await show();
    await press(t, 'Show where I am');
    await answer({ found: false, reason: 'timedOut' });
    await returnGranted();
    expect(textIn(t)).toContain(locateTimedOut);
    await t.unmount();
  });
});

// The phone is asked once more than the opening asked it, and may answer the very point the map
// opened on: no move, and still the diver's own choice.
it('a fix on the point the map opened on is the diver’s choice all the same', async () => {
  mockRequest.mockReturnValue(request({ start: null }));
  mockRough.mockResolvedValue({ found: true, ...FIX });
  const answer = phoneAnswer();
  const t = await show();
  const use = () => t.getByRole('button', { name: 'Use this position' }).props.accessibilityState as object;
  expect(use()).toMatchObject({ disabled: true });
  await press(t, 'Show where I am');
  await answer({ found: true, ...FIX });
  expect(use()).toMatchObject({ disabled: false });
});

// **Where the pin is going is said as the map is sent there**, as the Map tab records its own
// moves: the map reports only when its flight ends, and a press of *Use this position* during it
// must place the fix, not the point the map is leaving.
it('says where the pin is going while the map flies there, and places that', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  await answer({ found: true, ...FIX, altitude: 312 });
  expect(textIn(t).filter((text) => text.endsWith(' · your position'))).toHaveLength(1);
  await press(t, 'Use this position');
  expect(mockComplete).toHaveBeenCalledWith('tok', { latitude: FIX.latitude, longitude: expect.closeTo(FIX.longitude, 9) as number }, 312);
});

it('refused, the page says why and the map still moves by hand', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  await answer({ found: false, reason: 'denied' });
  expect(textIn(t)).toContain('Ponor is not allowed to use your location. Allow it in the device’s Settings, then tap again.');
  expect(locateButton(t).props.accessibilityState).toMatchObject({ busy: false });
  await settle(t, CLOSE);
  expect(textIn(t)).toContain('43.08416, 16.26286');
  // A later fix takes the sentence away.
  const again = phoneAnswer();
  await press(t, 'Show where I am');
  await again({ found: true, ...FIX });
  expect(textIn(t)).not.toContain('Ponor is not allowed to use your location. Allow it in the device’s Settings, then tap again.');
});

// **The altitude is the fix's, so it goes back only with a point on the fix** (#162, #31): 200 m
// away it would be the height of somewhere else.
it('hands back the fix’s altitude only when placed on the phone’s position', async () => {
  const placed = { latitude: FIX.latitude, longitude: expect.closeTo(FIX.longitude, 9) as number };
  const on = phoneAnswer();
  const t = await show();
  await press(t, 'Show where I am');
  await on({ found: true, ...FIX, altitude: 312 });
  await settle(t, zoomTowards(FIX));
  await press(t, 'Use this position');
  expect(mockComplete).toHaveBeenCalledWith('tok', placed, 312);
  await t.unmount();
  mockComplete.mockClear();
  const off = phoneAnswer();
  const away = await show();
  await press(away, 'Show where I am');
  await off({ found: true, ...FIX, altitude: 312 });
  await settle(away, AWAY);
  await press(away, 'Use this position');
  expect(mockComplete).toHaveBeenCalledWith('tok', { latitude: AWAY.latitude, longitude: expect.closeTo(AWAY.longitude, 9) as number }, undefined);
});

it('opened on the page’s pin, it stays there until asked', async () => {
  const t = await show();
  expect(mapView(t)?.props.__camera).toEqual(zoomTowards(PIN));
  expect(mockCurrent).not.toHaveBeenCalled();
});

// **Review focus**: the phone may answer after the diver has left; the page that asked is gone,
// and nothing may move, place or log for it. What this pins is the outcome — no error, nothing
// completed — and not the page's `alive` guard itself: React 19 drops a state update after an
// unmount without a word, and the map's ref is empty by then, so it passes with the guard or
// without it. The guard stays as the page's own statement that a late answer is nobody's.
it('a fix landing after the page was left changes nothing', async () => {
  const spy = jest.spyOn(console, 'error');
  try {
    const answer = phoneAnswer();
    const t = await show();
    await press(t, 'Show where I am');
    await t.unmount();
    await answer({ found: true, ...FIX, altitude: 312 });
    expect(spy).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});

// #159's review: a map reports where it stands only once it stops, so a press during the glide of a
// flick took the glide's own end for the diver moving on, and did nothing.
it('pressed while the map still glides, flies to the fix all the same', async () => {
  const answer = phoneAnswer();
  const t = await show();
  await act(async () => (mapView(t)?.props.onRegionChangeStart as () => void)());
  await press(t, 'Show where I am');
  await settle(t, AWAY);
  await answer({ found: true, ...FIX });
  expect(mapView(t)?.props.__camera).toEqual(zoomTowards(FIX));
});

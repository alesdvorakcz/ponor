import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { zoomTowards } from '../domain/pickerMap';
import { type Dive, type DiveSite } from '../domain/types';
import {
  completePositionPick,
  forgetPositionPick,
  positionPickRequest,
  type PositionPickRequest,
} from '../navigation/positionPick';
import { roughPosition } from '../platform/location';
import { makeStyles } from '../theme/styles';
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
jest.mock('../platform/location', () => ({ roughPosition: jest.fn() }));

const mockSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockDives = useDives as jest.MockedFunction<typeof useDives>;
const mockAuth = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = positionPickRequest as jest.MockedFunction<typeof positionPickRequest>;
const mockComplete = completePositionPick as jest.MockedFunction<typeof completePositionPick>;
const mockForget = forgetPositionPick as jest.MockedFunction<typeof forgetPositionPick>;
const mockRough = roughPosition as jest.MockedFunction<typeof roughPosition>;

const styles = makeStyles('light');
const PIN = { latitude: 43.09847, longitude: 16.24955 };
const CLOSE = { latitude: 43.08416, longitude: 16.26286, latitudeDelta: 0.02, longitudeDelta: 0.02 };
const FAR = { latitude: 43.08416, longitude: 16.26286, latitudeDelta: 3, longitudeDelta: 3 };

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
  expect(mockComplete).toHaveBeenCalledWith('tok', { latitude: CLOSE.latitude, longitude: CLOSE.longitude });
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

// **It says it is locating while the phone answers** (review of PR #88), the word *Use current
// position* says for the same wait — an empty map with no word on it could last the whole timeout.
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

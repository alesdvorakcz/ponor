// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason `DivesScreen.test.tsx` records: a `jest.mock()` factory may
// only close over out-of-scope identifiers starting with `mock`/`require`, and every
// `jest.mock()` call is hoisted above every import regardless. This screen's root composes
// `screenTopInset(insets.top)` like every other, and the real hook throws without a Provider.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Linking, StyleSheet } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useAuthSession } from '../cloud/useAuthSession';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { type ProfilePoint } from '../domain/profile';
import { unnamedCenter, unnamedSite } from '../format/display';
import { type Dive, type DiveCenter, type DiveSite } from '../domain/types';
import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { syncEngine } from '../cloud/syncEngine';
import { saveMapLayers, useMapLayers } from '../db/useMapLayers';
import { aroundRegion, EUROPE_AFRICA, openingView } from '../domain/mapOpening';
import { freshRoughPosition, grantedPosition, type PositionOutcome } from '../platform/location';
import { locationPermission, requestLocationPermission } from '../platform/locationPermission';
import { regionContains, type MapRegion } from '../domain/mapSites';
import { type MapFocus } from '../domain/mapFocus';
import { mockFlights, mockPixels } from '../testing/mapPixels';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { depthBandColor } from '../theme/depth';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { useWindowLayout } from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import MapScreen from './MapScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../hooks/useWideLayout', () => ({ ...jest.requireActual('../hooks/useWideLayout'), useWindowLayout: jest.fn(() => ({ wide: false, rail: 'none', pane: 393 })) }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
// The centres half of the catalogue (M3c) — its own hook, mocked on its own, which is also what
// makes "a failed centres read does not take the sites off the map" a thing this file can state.
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
// Task 6's row sparkline map — its own hook, mocked on its own for the same reason `useDives`
// above is: a live database read this screen must be renderable without.
jest.mock('../db/useDiveSampleShapes', () => ({ useDiveSampleShapes: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
// `back`/`canGoBack`/`replace` are a focused map's way back (issue #21), which `leaveTo` takes. The tab is
// in focus from the start; `leaveTab` is the diver going to another one, which keeps this one mounted.
const mockFocus = new Set<{ enter: () => void | (() => void); leave: void | (() => void) }>();
let mockUnder: { key: string; name: string }[] = [];
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useFocusEffect: (effect: () => void | (() => void)) =>
    jest.requireActual('react').useEffect(() => {
      const focus = { enter: effect, leave: effect() };
      mockFocus.add(focus);
      return () => mockFocus.delete(focus);
    }, [effect]),
  // The page's place in the stack (`useLogDive`, #157): a test puts a dive form under it.
  useRootNavigationState: () => ({ routes: [{ state: { routes: [...mockUnder, { key: 'here', name: 'this page' }] } }] }),
  useRoute: () => ({ key: 'here' }),
}));
const leaveTab = () => act(async () => mockFocus.forEach(({ leave }) => leave?.()));
const returnToTab = () =>
  act(async () => {
    mockFocus.forEach((focus) => {
      focus.leave = focus.enter();
    });
  });
// **Both halves mocked, and the second one is the point.** `platform/locationPermission.ts`
// keeps reading the status apart from asking for it precisely because iOS spends its one sheet
// on whoever asks first (§3, M2m). Mocking only the read would leave "this screen never asks"
// unassertable — the ask would not exist to be counted. With both here, a screen that started
// calling `requestLocationPermission` is red.
jest.mock('../platform/locationPermission', () => ({
  locationPermission: jest.fn(async () => 'denied'),
  requestLocationPermission: jest.fn(async () => 'granted'),
}));

// **What the diver left switched on** (#158). The tests that are about one kind at a time start from a
// diver who keeps only their dives on the map; *the first look* below is about nobody's choice.
jest.mock('../db/useMapLayers', () => ({ useMapLayers: jest.fn(), saveMapLayers: jest.fn() }));
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn() }));
// Where the diver is, when Ponor may already know (#158). `platform/location.test.ts` owns the rule that
// this never asks; the two halves mocked above say the screen does not either. `freshRoughPosition` is
// what may ask, and only *Show where I am* calls it (#159).
jest.mock('../platform/location', () => ({ grantedPosition: jest.fn(), freshRoughPosition: jest.fn(), ROUGH_POSITION_MAX_AGE_MS: 600_000 }));
let mockReturnToApp: () => void;
jest.mock('../hooks/useForegroundReturn', () => ({
  useForegroundReturn: (back: () => void) => {
    mockReturnToApp = back;
  },
}));

const mockUseMapLayers = useMapLayers as jest.MockedFunction<typeof useMapLayers>;
const mockSaveMapLayers = saveMapLayers as jest.MockedFunction<typeof saveMapLayers>;
const mockDownload = useCatalogueDownload as jest.MockedFunction<typeof useCatalogueDownload>;
const mockGrantedPosition = grantedPosition as jest.MockedFunction<typeof grantedPosition>;
const mockFind = freshRoughPosition as jest.MockedFunction<typeof freshRoughPosition>;
beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  mockUseMapLayers.mockReturnValue({ stored: ['mine'], resolved: true });
  mockSaveMapLayers.mockReset();
  mockDownload.mockReturnValue('done');
  mockGrantedPosition.mockReset().mockResolvedValue(null);
  mockFind.mockReset();
});

const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.MockedFunction<typeof useDiveSampleShapes>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockLocationPermission = locationPermission as jest.MockedFunction<typeof locationPermission>;
const mockRequestLocationPermission = requestLocationPermission as jest.MockedFunction<
  typeof requestLocationPermission
>;

/** The dive read, in the state a screen normally meets it: resolved, no failure, real numbers
 * from the real numbering rule rather than hand-written ones (§2.5 computes them, so a test
 * that typed them would be asserting its own arithmetic). */
function divesState(dives: Dive[], over: Partial<DiveListState> = {}): DiveListState {
  return {
    dives,
    numbers: assignDiveNumbers(dives, 0),
    resolved: true,
    error: undefined,
    settingsError: undefined,
    ...over,
  };
}

function catalogueState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

function centresState(centers: DiveCenter[], over: Partial<DiveCenterListState> = {}): DiveCenterListState {
  return { centers, resolved: true, error: undefined, ...over };
}

let centreSeq = 0;
/** A catalogue centre in the shape M2o actually writes: **a name and nothing else** (§2.3 — "a
 * centre inherits its name alone"). Every other field is opted into by a test that is about it,
 * which is what stops a fixture full of complete centres from hiding the common case. */
const centre = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: `centre-${String(centreSeq++).padStart(4, '0')}`,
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

let siteSeq = 0;
const site = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: `site-${String(siteSeq++).padStart(4, '0')}`,
  name: null,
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

/**
 * **The two sites the diver's own dives below are at** (`pinned()`, and Shark Point's dives). A
 * dive is drawn at its site's own position since #39, so the catalogue the screen reads has to
 * hold them — the default every test starts from. A test about the community layer that sets a
 * catalogue of its own includes `BLUE_HOLE_SITE` when the diver's mark is part of it.
 */
const BLUE_HOLE_SITE = site({ id: 's1', name: 'Blue Hole', latitude: 43.5081, longitude: 16.4402 });
const SHARK_POINT_SITE = site({ id: 's2', name: 'Shark Point', latitude: 43.9, longitude: 15.2 });

beforeEach(() => {
  mockUseDives.mockReturnValue(divesState([]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, SHARK_POINT_SITE]));
  mockUseDiveCenters.mockReturnValue(centresState([]));
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockUseUnitSystem.mockReturnValue('metric');
  mockLocationPermission.mockResolvedValue('denied');
  mockRequestLocationPermission.mockClear();
  (router.push as jest.Mock).mockClear();
});

/** Renders and lets the permission read settle, so no assertion runs against a frame the screen
 * has already moved past and no `act()` warning is printed after the test has passed. */
async function show(): Promise<RenderResult> {
  const t = await render(<MapScreen />);
  await act(async () => {});
  return t;
}

function allNodes(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/**
 * **What the screen says**: its words, leaving out the marks the layers sheet draws as its legend.
 * Your sites' mark there is the count pill with the canvas's figure, a picture of a count that says
 * nothing about the logbook.
 */
function saidIn(t: RenderResult): string[] {
  const glyphs = allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapLayerGlyph));
  const drawn = new Set(glyphs.flatMap((g) => g.queryAll((n) => n.type === 'Text')));
  return allNodes(t)
    .filter((n) => n.type === 'Text' && !drawn.has(n))
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function markers(t: RenderResult) {
  return allNodes(t).filter((n) => n.props?.coordinate !== undefined);
}

/** Every mark's spoken name, which since M3e names the KIND as well as the place — three kinds
 * draw at once and the numeral, the glyph and the empty disc that tell them apart are invisible
 * to a screen reader (`format/display.ts`). */
function markLabels(t: RenderResult): string[] {
  return markers(t).map((m) => String(m.props.accessibilityLabel));
}

/**
 * **The summary line itself, found by its own style rather than by looking for a substring.**
 *
 * Measured: assertions that merely searched every `Text` for a phrase could not tell a line the
 * screen chose not to draw from one whose words happened to differ, so a summary that described a
 * kind the diver had switched OFF stayed green. This answers `null` when the screen drew no line
 * at all, which is what §10's "a screen with no answer must not state one" actually looks like.
 */
function summaryLine(t: RenderResult): string | null {
  const styles = makeStyles('light');
  const node = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.mapSummary));
  if (node === undefined) return null;
  // Read back with its spaces normalised: the line's clauses are joined with U+00A0 inside them
  // so it folds at a middot rather than through a figure (`format/display.ts`), and pasting
  // invisible characters into a dozen expectations here would make every one of them unreadable
  // for a reason none of them is about. `display.test.ts` owns that rule and names the
  // characters out loud.
  return node.children
    .filter((c): c is string => typeof c === 'string')
    .join('')
    .replaceAll('\u00A0', ' ');
}

function hasMap(t: RenderResult): boolean {
  return allNodes(t).some((n) => n.props?.initialRegion !== undefined);
}

/** The capsule's glyphs, by the label a screen reader would hear. */
function capsuleButtons(t: RenderResult) {
  const styles = makeStyles('light');
  const float = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.capsuleFloat));
  if (float === undefined) throw new Error('MapScreen did not render its floating capsule');
  return float.queryAll(
    (n) => typeof n.props?.accessibilityLabel === 'string' && n.props?.accessibilityRole === 'button',
  );
}

/** The layers sheet's rows (#113), opening the sheet first when it is shut, as a diver would. */
async function layerRows(t: RenderResult) {
  const styles = makeStyles('light');
  const rows = () =>
    allNodes(t).filter(
      (n) =>
        typeof n.type === 'string' &&
        n.props?.accessibilityRole === 'button' &&
        [n.props?.style].flat(5).some((x) => x === styles.mapLayerRowOutlined || x === styles.mapLayerRowPlain),
    );
  if (rows().length === 0) await openLayers(t);
  return rows();
}

/** The capsule's filter, its last glyph, pressed — in whatever language the screen is in. */
async function openLayers(t: RenderResult) {
  const button = capsuleButtons(t).at(-1);
  if (button === undefined) throw new Error('MapScreen drew no button in its capsule');
  await fireEvent.press(button);
}

/** What each row of the sheet offers to do, by the label a screen reader would hear. */
async function capsuleLabels(t: RenderResult): Promise<string[]> {
  return (await layerRows(t)).map((n) => String(n.props.accessibilityLabel));
}

/** Which of the sheet's rows report their kind as on — the state channel a screen reader gets,
 * beside the ink outline a sighted diver gets. */
async function capsuleSelected(t: RenderResult): Promise<boolean[]> {
  return (await layerRows(t)).map((n) => Boolean((n.props.accessibilityState as { selected?: boolean })?.selected));
}

function labelled(t: RenderResult, label: string) {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`MapScreen rendered nothing labelled ${label}`);
  return node;
}

/** A real control — a capsule switch, a sheet's close — pressed through `fireEvent`, which is
 * the responder gate a device actually consults. M2l's own lesson: a test that calls the
 * handler directly would not notice a control that refuses the press. */
async function press(t: RenderResult, label: string) {
  // A kind's switch is a row of the layers sheet (#113): open the sheet first, as a diver would.
  if (!allNodes(t).some((n) => n.props?.accessibilityLabel === label)) await openLayers(t);
  await fireEvent.press(labelled(t, label));
}

/**
 * **A mark on the map, which under Jest is a stand-in `View`** (`__mocks__/react-native-maps.js`).
 *
 * Its handler is invoked rather than pressed, and that is deliberate rather than a shortcut: on
 * a device this press arrives from `MKMapView` selecting an annotation, so a synthesised touch
 * on a stand-in view would be a gesture no diver makes and would prove nothing extra. The claim
 * carried here is the one we wrote — the handler each mark is given reports that mark, and the
 * screen does the right thing with it. **That a mark is pressable at all, and that the three
 * kinds read as three kinds, is a simulator question.**
 */
async function tapMark(t: RenderResult, label: string) {
  const node = labelled(t, label);
  await act(async () => {
    (node.props.onPress as () => void)();
  });
}

/** A dive at Blue Hole, a catalogue site with a position — so on the map, at the site's own
 * position (#39). The name is kept from when the dive carried a pin of its own. */
const pinned = (over: Partial<Dive> = {}) => dive({ siteId: 's1', siteName: 'Blue Hole', ...over });

// Task 6's row sparkline: a small hand-rolled series, enough to prove the wiring reaches the
// row at all — `ProfileSparkline.test.tsx` and `DiveRow.test.tsx` already own the real fixture.
const SERIES: ProfilePoint[] = [
  { t: 0, v: 5 },
  { t: 30, v: 12 },
  { t: 60, v: 3 },
];

// --- The screen names itself in every state (§0.6, and `DivesScreen`'s own four branches) ---

it('says what screen this is whatever else it can say', async () => {
  for (const state of [
    divesState([], { resolved: false }),
    divesState([], { error: new Error('nope') }),
    divesState([]),
    divesState([pinned()]),
  ]) {
    mockUseDives.mockReturnValue(state);
    const t = await show();
    expect(textIn(t)).toContain('Map');
  }
});

// §10: "a screen with no answer must not state one." An unread logbook and an empty one are the
// same `[]`, so the branch before the read lands says nothing at all — no summary, no empty
// sentence, and no map centred on nowhere.
it('states nothing about a logbook it has not read yet', async () => {
  mockUseDives.mockReturnValue(divesState([], { resolved: false }));
  const t = await show();
  expect(saidIn(t)).toEqual(['Map']);
  expect(hasMap(t)).toBe(false);
});

// A failed read must never fall through to an empty-map sentence, which is the same rule
// `DivesScreen` keeps between its own error and empty branches.
it('reports a failed logbook read rather than an empty map', async () => {
  mockUseDives.mockReturnValue(divesState([], { error: new Error('nope') }));
  const t = await show();
  expect(textIn(t).join(' ')).toContain(logbookUnreadable());
  expect(hasMap(t)).toBe(false);
});

// **The two empty states, and they are different sentences.** The second is a logbook whose
// dives are at sites with no position — or at no site — and it is the one that has to name the
// gesture: nothing on this screen sets a position, so a diver told only "nothing here" has been
// given no way to act. Since #39 that gesture is the create page's, not the dive form's.
it('tells an empty logbook apart from a logbook at sites with no position', async () => {
  mockUseDives.mockReturnValue(divesState([]));
  const empty = textIn(await show()).join(' ');
  expect(empty).toContain('No dives logged yet');

  mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 's1', name: 'Blue Hole' })]));
  mockUseDives.mockReturnValue(divesState([pinned(), dive(), dive()]));
  const unplaced = textIn(await show()).join(' ');
  expect(unplaced).not.toContain('No dives logged yet');
  expect(unplaced).toContain('None of your 3 logged dives is at a site with a position yet');
  // Since #162 the create page has one way to give a site a position, its *Set position*, and the
  // sentence names that alone — not the two rows it had from #30 until then.
  expect(unplaced).toContain('when you tap “Set position” as you create it');
  expect(unplaced).not.toContain('Use current position');
  expect(unplaced).not.toContain('Choose on map');
});

// The diver's own layer stands on the sites' positions (#39), so until the sites are read the
// screen does not know whether that layer is empty — and says nothing rather than the sentence
// above for a frame.
it('says nothing about the dives on the map until the sites are read', async () => {
  mockUseDives.mockReturnValue(divesState([pinned(), dive()]));
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  const t = await show();
  expect(saidIn(t)).toEqual(['Map']);
  expect(summaryLine(t)).toBeNull();
});

// ...and a sites read that failed is said for the diver's own layer too, since that layer is drawn
// from it: an empty map with no reason would read as "none of your dives has a place".
it('reports a failed sites read for the diver’s own dives', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const t = await show();
  expect(textIn(t).join(' ')).toContain(catalogueUnreadable());
  expect(textIn(t).join(' ')).not.toContain('is at a site with a position');
  expect(summaryLine(t)).toBeNull();
});

// **One dive is its own sentence, and it shipped as "None of your 1 logged dives" (M3i).** Every
// new diver reaches this screen with exactly one dive, so the singular is the first form most
// people ever see and was the only one nothing asserted — the test above seeds three, which is
// the count that cannot tell a missing `_one` from a present one. The fix is not the plural with
// its numeral swapped: with one dive there is no set to count, so the sentence names the dive
// instead, and the instruction that follows needs no number at all.
it('names the single dive rather than counting a set of one', async () => {
  mockUseDives.mockReturnValue(divesState([dive()]));
  const alone = textIn(await show()).join(' ');

  expect(alone).toContain('Your only logged dive is at a site with no position yet');
  expect(alone).not.toContain('logged dives');
  expect(alone).not.toContain(' 1 ');
  expect(alone).toContain('Set position');
});

// §1: the tab opens and says something true with no dives, no permission and no network. The
// map itself is drawn only when there is somewhere to put it — `regionFor` answers null for no
// marks rather than inventing a centre.
it('draws no map at all until there is a place to draw one', async () => {
  mockUseDives.mockReturnValue(divesState([dive(), dive()]));
  expect(hasMap(await show())).toBe(false);
});

// --- The marks (§3: "clustered pins of your dives (badge = count per site)") ---

it('draws one mark per site, badged with the dives there', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      pinned(),
      pinned(),
      dive({ siteId: 's2', siteName: 'Shark Point' }),
    ]),
  );
  const t = await show();
  expect(markers(t)).toHaveLength(2);
  expect(markLabels(t)).toEqual(['Blue Hole, 2 dives', 'Shark Point, 1 dive']);
  const badges = markers(t).map((m) =>
    m
      .queryAll((n) => n.type === 'Text')
      .flatMap((n) => n.children)
      .filter((c): c is string => typeof c === 'string'),
  );
  expect(badges).toEqual([['2'], ['1']]);
});

// The line under the title, which is the only thing that says how much of the logbook is on the
// map. `formatMapSummary` owns the words; what is pinned here is that the screen counts the
// right populations — dives at drawn places, and every dive (#40).
it('says how much of the logbook is on the map', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      pinned(),
      pinned(),
      dive(),
      dive({ date: '2099-01-01' }),
    ]),
  );
  expect(summaryLine(await show())).toBe('2 of 4 dives');
});

// --- The site sheet (§3: "tapping a site shows your dives there with a depth/temp summary") ---

async function openBlueHole(): Promise<RenderResult> {
  mockUseDives.mockReturnValue(
    divesState([
      pinned({ maxDepthM: 18.2, waterTempC: 24, durationMin: 45 }),
      pinned({ maxDepthM: 12, waterTempC: 18, durationMin: 40 }),
    ]),
  );
  const t = await show();
  await tapMark(t, 'Blue Hole, 2 dives');
  return t;
}

it('opens a sheet naming the site, its depth and its water', async () => {
  const lines = textIn(await openBlueHole());
  expect(lines).toContain('Blue Hole');
  expect(lines).toContain('2 dives · deepest 18.2 m · 18–24 °C');
});

/**
 * **M3n.** The sheet's heading is the site, and its rows used to be the site again — the same
 * name three times over two dives — while the one fact a diver opens it for, *when was I here*,
 * appeared nowhere. `DiveRow` withheld a logged dive's date for a reason that belonged to the
 * Dives list's trip headers; this sheet groups by place, so nothing above a row says the day.
 */
it('dates the dives in the sheet, since its heading names the place and not the day', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      pinned({ date: '2026-06-12', maxDepthM: 18.2, waterTempC: 24, durationMin: 45 }),
      pinned({ date: '2026-08-20', maxDepthM: 12, waterTempC: 18, durationMin: 40 }),
    ]),
  );
  const t = await show();
  await tapMark(t, 'Blue Hole, 2 dives');

  const text = textIn(t).join(' ');
  expect(text).toContain('12 Jun 2026');
  expect(text).toContain('20 Aug 2026');
});

// The sheet lists every dive at the place, including the one carrying no fix of its own — §3
// says "your dives there", and the badge already promised two.
it('lists every dive at the site, not only the ones that were pinned', async () => {
  const t = await openBlueHole();
  const styles = makeStyles('light');
  const rows = allNodes(t).filter((n) => [n.props?.style].flat(5).includes(styles.diveRow));
  expect(rows).toHaveLength(2);
});

/**
 * **Where §0.1's colour actually lives on this screen.**
 *
 * The marks are monochrome — `DiveMap.test.tsx` sweeps that, and `DiveMap.tsx` carries the
 * argument — and the palette appears here instead, on the dives in the sheet, each depth in its
 * own band beside its own number, exactly as on the logbook. Asserted positively rather than
 * left as the absence of colour elsewhere: "no hue on the marks" is only half a design decision,
 * and a screen that had quietly stopped showing depth colour anywhere would satisfy the other
 * half perfectly.
 */
it('draws each dive’s own depth in its own band inside the sheet', async () => {
  const t = await openBlueHole();
  const colours = allNodes(t)
    .flatMap((n) => [n.props?.style].flat(5))
    .filter((entry): entry is { color?: string } => typeof entry === 'object' && entry !== null)
    .map((entry) => entry.color)
    .filter((value): value is string => typeof value === 'string');
  // The two dives in this sheet are 18.2 m and 12.0 m, which are two different bands — asserted
  // as two rather than one, because a sheet that painted every row the same colour would satisfy
  // a single-band check and would be exactly the defect (a hue that no longer encodes depth).
  // `depthBandColor` is asked for the answer rather than a hex being typed here, so a palette
  // edit moves this test with the app (§4.1, and `theme/depth.ts` is the scale's one reader).
  expect(colours).toContain(depthBandColor(3, 'light'));
  expect(colours).toContain(depthBandColor(2, 'light'));
  expect(depthBandColor(3, 'light')).not.toBe(depthBandColor(2, 'light'));
});

it('opens a dive from the sheet', async () => {
  const t = await openBlueHole();
  const styles = makeStyles('light');
  const row = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.diveRow));
  expect(row).toBeDefined();
  await fireEvent.press(row!);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(String((router.push as jest.Mock).mock.calls[0]?.[0])).toMatch(/^\/dive\//);
});

it('closes the sheet again', async () => {
  const t = await openBlueHole();
  expect(textIn(t)).toContain('2 dives · deepest 18.2 m · 18–24 °C');
  await press(t, 'Close Blue Hole');
  expect(textIn(t)).not.toContain('2 dives · deepest 18.2 m · 18–24 °C');
});

// --- The filter (§3, M3e: "the three layers are a filter, not a mode") ---

/**
 * **Three switches, all of them drawn, all of them saying what a press would do.**
 *
 * M3c's capsule showed "the two layers you are not on", so its contents changed with its state
 * and a glyph moved under the diver's thumb. A row of switches cannot do that: the set is fixed,
 * the order is `MAP_MARK_KINDS`', and what changes is each switch's own label and its state.
 */
it('offers a switch for each kind, and says what pressing it would do', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  expect(await capsuleLabels(t)).toEqual(['Hide your dives', 'Show community sites', 'Show dive centres']);
  await press(t, 'Show community sites');
  expect(await capsuleLabels(t)).toEqual(['Hide your dives', 'Hide community sites', 'Show dive centres']);
  await press(t, 'Hide your dives');
  expect(await capsuleLabels(t)).toEqual(['Show your dives', 'Hide community sites', 'Show dive centres']);
});

/**
 * **The state is reported, and in two channels** — inverted ink for a diver who can see it
 * (`ActionCapsule.test.tsx` owns that half) and `accessibilityState.selected` for one who
 * cannot. §0.1 leaves no third one.
 *
 * It opens on the diver's own dives alone, which is exactly what the tab did before it was a
 * filter: a diver who never touches the control sees no change, and a fresh device still meets
 * one sentence rather than three.
 */
it('opens on the diver’s own dives and reports which switches are on', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  expect(await capsuleSelected(t)).toEqual([true, false, false]);
  await press(t, 'Show dive centres');
  expect(await capsuleSelected(t)).toEqual([true, false, true]);
  await press(t, 'Hide your dives');
  expect(await capsuleSelected(t)).toEqual([false, false, true]);
});

/**
 * **The whole point of the reversal: all three kinds on one map at once** (owner's call, M3e).
 *
 * §3: *"the question a diver actually has on a map is what is near here, and a mode can only
 * ever answer one third of it at a time."* Three marks, three spoken kinds, one map.
 */
it('draws the diver’s dives, the community’s sites and its centres together', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka', latitude: 43.5, longitude: 16.44 })]));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive', 'Vis, dive site', 'Ponorka, dive centre']);
  // Both sites are counted, the one under the diver's own mark included (#158): it is on the map.
  expect(summaryLine(t)).toBe('1 dive · 2 sites · 1 centre');
});

// Switching a kind off takes its marks off the map and its clause out of the line — the half
// that makes this a filter rather than three things always drawn.
it('takes a kind off the map when it is switched off', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  const t = await show();
  await press(t, 'Show community sites');
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive', 'Vis, dive site']);
  await press(t, 'Hide community sites');
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive']);
  expect(summaryLine(t)).toBe('1 dive');
});

/**
 * **And the same for each of the other two**, which is a table rather than three sentences
 * because the interesting claim is that no kind is drawn by accident: measured, dropping the
 * filter from the CENTRES alone left every other assertion in this file green, since nothing
 * else here has a positioned centre it does not also switch on.
 */
it.each([
  ['Show community sites', 'Vis, dive site'],
  ['Show dive centres', 'Ponorka, dive centre'],
] as const)('draws nothing for a kind whose switch is off (%s)', async (label, mark) => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka', latitude: 43.5, longitude: 16.44 })]));
  const t = await show();
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive']);
  expect(summaryLine(t)).toBe('1 dive');
  await press(t, label);
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive', mark]);
});

/**
 * **Nothing switched on is a legitimate state, and the control is what says so** — every glyph
 * plain, none inverted. What it may not be is a blank map with no explanation (brief §3), so the
 * screen names all three switches in a sentence.
 */
it('says what an empty selection means rather than drawing a blank map', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  await press(t, 'Hide your dives');
  expect(await capsuleSelected(t)).toEqual([false, false, false]);
  expect(hasMap(t)).toBe(false);
  const said = textIn(t).join(' ');
  expect(said).toContain('Nothing selected');
  expect(said).toContain('your dives');
  expect(said).toContain('community sites');
  expect(said).toContain('dive centres');
  // ...and no summary line at all, since there is no population to describe. Asserted as the
  // absence of the LINE rather than of a phrase: a screen still reporting the logbook it was
  // told not to draw would otherwise slip through on wording.
  expect(summaryLine(t)).toBeNull();
});

// The capsule is drawn even on the branches that have nothing to show, unlike the Dives
// screen's: those glyphs act on the data, this one acts on the screen, and a diver whose
// logbook read failed must still be able to switch the community on and look at that.
it('keeps the filter reachable when a kind it is showing has failed', async () => {
  mockUseDives.mockReturnValue(divesState([], { error: new Error('nope') }));
  expect(await capsuleLabels(await show())).toEqual([
    'Hide your dives',
    'Show community sites',
    'Show dive centres',
  ]);
});

// --- The community sites ---

// **What the community switch does when there is nothing behind it**: `dive_sites` arrives
// through a download, a guest's included since #28 — so a guest and a signed-in diver wait for the
// same thing, and are told the same sentence.
const NO_COMMUNITY_SITES =
  'No community sites here yet. Sites appear as divers add them and your next sync brings them down.';

it('says why there are no community sites, and says the same to a guest (#28)', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  const guest = await show();
  await press(guest, 'Show community sites');
  const guestText = textIn(guest).join(' ');
  expect(guestText).toContain(NO_COMMUNITY_SITES);
  expect(guestText).not.toContain('an account');

  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
  const member = await show();
  await press(member, 'Show community sites');
  expect(textIn(member).join(' ')).toContain(NO_COMMUNITY_SITES);
});

/**
 * **The device holds sites and none of them can be drawn, which is a different sentence from
 * "there are none" — and the screen did not have it until M3e.**
 *
 * The community layer counted only the sites it could position, so a device holding thirty
 * pinless rows was told "No community sites here yet. …your next sync brings them down", which
 * is false twice over: they are here, and no sync will change anything. The centres layer has
 * had its own version of this sentence since M3c; this is the sibling it should always have had.
 */
it('tells an empty catalogue apart from a catalogue with no positions in it', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([site({ name: 'Vis' }), site({ name: 'Kotelna' })]));
  const t = await show();
  await press(t, 'Show community sites');
  const said = textIn(t).join(' ');
  expect(said).not.toContain('No community sites here yet');
  expect(said).toContain('None of the 2 dive sites on this phone has a position yet');
  // The one way a new site gets a position: the create page's own *Set position* since #162 (its two
  // rows before that). It named the dive's pin too until #39 took the pin off the dive.
  expect(said).not.toContain('Use my location');
  expect(said).not.toContain('Use current position');
  expect(said).toContain('Tap “Set position” as you create a new one.');
});

// "Couldn't read the catalogue" and "there are no community sites yet" are different sentences,
// and today they would look identical — an empty catalogue is the expected state, which is
// exactly what would let a failure hide inside it for ever.
it('reports a failed catalogue read rather than an empty one', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const t = await show();
  await press(t, 'Show community sites');
  expect(textIn(t).join(' ')).toContain(catalogueUnreadable());
});

it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  const t = await show();
  await press(t, 'Show community sites');
  expect(textIn(t).join(' ')).not.toContain('No community sites here yet');
  // No clause in the summary either: a read with no answer must not be reported as `0 sites` —
  // and since #39 not as `0 of 1 dives` either, since the diver's own marks stand on the sites.
  expect(summaryLine(t)).toBeNull();
});

/**
 * **An emptiness is NOT explained while there is still a map**, which is the other half of the
 * same rule and the half that keeps the screen livable.
 *
 * A failure is always said, because the map is then silently not showing what was asked for. An
 * emptiness is reported by the summary line's own `0 sites`, in the line the screen was drawing
 * anyway — and a paragraph explaining an empty community catalogue over a map full of the diver's
 * own dives is a reproach for something they did not do. It is also the ordinary state of every
 * device today, so the alternative is that paragraph appearing for everyone, always.
 *
 * Measured: without this, dropping the `marks.length > 0` guard left the whole file green.
 */
it('reports an empty kind as a nought rather than a paragraph, while there is a map', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE]));
  const t = await show();
  await press(t, 'Show community sites');
  expect(hasMap(t)).toBe(true);
  // The one site the device holds is under the diver's own mark, and it counts as a site (#158).
  expect(summaryLine(t)).toBe('1 dive · 1 site');
  expect(textIn(t).join(' ')).not.toContain('No community sites here yet');
  await press(t, 'Show dive centres');
  expect(summaryLine(t)).toBe('1 dive · 1 site · 0 centres');
  expect(textIn(t).join(' ')).not.toContain('No dive centres here yet');
});

/**
 * **A failure is said even while there is still a map**, which is a state a mode never had: with
 * one layer drawing, a failed read WAS the empty screen. With three filters the catalogue can
 * fail behind a map full of the diver's own dives, and a screen that reported nothing would
 * quietly draw fewer marks than were asked for.
 */
it('says a switched-on kind failed even when the map is still full', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveCenters.mockReturnValue(centresState([], { error: new Error('nope') }));
  const t = await show();
  await press(t, 'Show dive centres');
  expect(hasMap(t)).toBe(true);
  expect(textIn(t).join(' ')).toContain(catalogueUnreadable());
});

// ...and it is not said about a kind the diver switched off. A catalogue that failed while
// nobody asked for it is not news. (A failed SITES read is news to the diver's own layer since
// #39, which stands on it — see "reports a failed sites read for the diver's own dives".)
it('says nothing about a kind that failed and is not switched on', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveCenters.mockReturnValue(centresState([], { error: new Error('nope') }));
  expect(textIn(await show()).join(' ')).not.toContain(catalogueUnreadable());
});

/**
 * **One sentence per failure, not per kind.** `catalogueUnreadable` is one sentence about "the
 * community catalogue" and both halves of it failing is one thing gone wrong — printing it twice
 * would be the screen counting its own tables at the diver.
 */
it('says the catalogue failed once, however many of its tables did', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  mockUseDiveCenters.mockReturnValue(centresState([], { error: new Error('nope') }));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  expect(textIn(t).filter((line) => line === catalogueUnreadable())).toHaveLength(1);
});

it('draws the community sites that carry a position, and names them', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      site({ id: 's-vis', name: 'Vis', country: 'Croatia', entry: ['boat'], maxDepthM: 34, latitude: 43.06, longitude: 16.18 }),
      site({ name: 'Nowhere in particular' }),
    ]),
  );
  const t = await show();
  await press(t, 'Show community sites');
  expect(markers(t)).toHaveLength(1);
  expect(summaryLine(t)).toBe('1 of 2 sites');
  expect(markLabels(t)).toEqual(['Vis, dive site']);
});

// §5 asks a new site only for a name, but `dive_sites.name` is nullable in both databases (§6,
// so §7's one-transaction push can never reject a diver's whole sync over one row), and a row
// with none can therefore arrive by pull. A mark a screen reader announces as nothing is worse
// than one it announces as unnamed — and it must be the same "nothing" the dive list already
// uses, which is why `unnamedSite` is imported rather than typed into the screen.
it('calls an unnamed catalogue site what the rest of the app calls one', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([site({ latitude: 43.06, longitude: 16.18 })]));
  const t = await show();
  await press(t, 'Show community sites');
  expect(markLabels(t)).toEqual([`${unnamedSite()}, dive site`]);
});

// --- One place, one mark (M3e, brief §2) ---

/**
 * **A dived site's mark and its community dot are the same coordinate, not near it** — since
 * #39 by construction: the diver's mark stands on the site's own position. With both switched
 * on, nothing stopping it would draw two marks in one pixel — and which one a diver saw would be
 * whichever the platform drew last. (#39's third map case.)
 *
 * The diver's own mark wins because it says strictly more, and `sitesWithoutYourMark`
 * (domain/mapSites.ts) decides it by identity rather than by distance.
 */
it('draws one mark for a place the diver has dived, not two on the same pixel', async () => {
  const row = site({ id: 's1', name: 'Blue Hole', latitude: 43.5081, longitude: 16.4402 });
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([row]));
  const t = await show();
  await press(t, 'Show community sites');
  expect(markLabels(t)).toEqual(['Blue Hole, 1 dive']);
  // And the line counts the site it stands for: one place, which is one dive's and one site (#158).
  expect(summaryLine(t)).toBe('1 dive · 1 site');
});

// The site comes back the moment the diver's own marks are not there to stand on it — which is
// what makes the rule an absorption rather than a filter that hides catalogue rows.
it('draws the catalogue’s own mark for that place once your dives are switched off', async () => {
  const row = site({ id: 's1', name: 'Blue Hole', latitude: 43.5081, longitude: 16.4402 });
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([row]));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Hide your dives');
  expect(markLabels(t)).toEqual(['Blue Hole, dive site']);
});

/**
 * **What absorbing costs, which is nothing** — the place's own sheet carries the catalogue's
 * line, from the same formatter a community site's sheet uses (`formatSiteGlance`, #158), so the
 * row's information is not lost with its dot.
 *
 * It does not consult the filter: switching sites off says "do not put the catalogue on my map",
 * not "do not tell me what my own dive site is". So the facts are there with the community
 * switch off, which is where this asserts them.
 */
it('gives a dived catalogue site’s facts to the sheet its own mark opens', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(
    catalogueState([{ ...BLUE_HOLE_SITE, country: 'Croatia', entry: ['boat'], maxDepthM: 34 }]),
  );
  const t = await show();
  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('1 dive · deepest 18.2 m');
  expect(textIn(t)).toContain('Croatia · 34 m · Boat');
});

// #93, strip 5: the sheet carries research's mark at the head of its line, as every sheet does (#158).
it('says a dived place is unconfirmed on the sheet its own mark opens', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(catalogueState([{ ...BLUE_HOLE_SITE, country: 'Croatia', research: 'unclear' }]));
  const t = await show();
  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('unconfirmed · Croatia');
});

/**
 * **...and the way to that place's page** (M3f), which is the other half of what absorbing costs
 * nothing: the catalogue row's dot is gone, and both its facts and the page behind it are still
 * reachable from the mark standing on it.
 *
 * The link belongs to the catalogue ROW and not to the place, which is why it is absent below for
 * a place the catalogue does not know: a hand-typed site has no page, and a pill that pressed
 * nothing is the dead control §0.6 objects to.
 */
it('offers the site’s page from the sheet its own mark opens', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(catalogueState([{ ...BLUE_HOLE_SITE, country: 'Croatia' }]));
  const t = await show();
  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('Site page');
  // Announced by the place's name rather than by the pill's words, which is Settings' rule for
  // every control that opens something — "Site page" alone says nothing about where it lands.
  await press(t, 'Open Blue Hole');
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/site/s1');
});

// Task 6's whole reason for calling out the wiring by name: a `samples` prop that nothing ever
// passes draws nothing, forever. This proves the map `useDiveSampleShapes()` hands back
// actually reaches this sheet's own `DiveRow` list, not just its number and depth.
// Task 6 review, Finding 6: a second dive with NO entry in `shapes` — without it, a screen
// that passed every row the same constant series would pass this test just as well as one
// that genuinely looks the series up by id.
it("passes each dive its own series from useDiveSampleShapes() through to the sheet's row", async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ id: 'has-series' }), pinned({ id: 'no-series' })]));
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await show();
  await tapMark(t, 'Blue Hole, 2 dives');
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
});

// **A card in the corner of a wide window** (#143): the same sheet, with the map in sight around it.
describe('the place in a wide window', () => {
  const windowed = useWindowLayout as jest.Mock;
  /** An iPad held upright (#143): the card goes with the rail, not with the list beside a dive. */
  const wide = { mockReturnValue: (railed: boolean) => windowed.mockReturnValue({ wide: false, rail: railed ? 'narrow' : 'none', pane: railed ? 762 : 393 }) };
  afterEach(() => wide.mockReturnValue(false));
  const open = async () => {
    mockUseDives.mockReturnValue(divesState([pinned(), pinned()]));
    const t = await show();
    await tapMark(t, 'Blue Hole, 2 dives');
    const [sheet] = allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSheet));
    if (sheet === undefined) throw new Error('no place is open');
    const [list] = allNodes(t).filter((n) => n.props?.contentContainerStyle !== undefined);
    const around = sheet.parent!;
    return { t, around, place: StyleSheet.flatten(around.props.style), frame: StyleSheet.flatten(sheet.props.style), list: StyleSheet.flatten(list?.props.contentContainerStyle) };
  };

  it('is a card 372 wide, 24 from the corner, at most 420 high', async () => {
    wide.mockReturnValue(true);
    const { place, frame, list } = await open();
    expect(place).toMatchObject({ position: 'absolute', left: 24, bottom: 24, width: 372 });
    expect(frame).toMatchObject({ position: 'relative', maxHeight: 420, borderRadius: 16 });
    // Its foot stands clear of everything, so the last dive needs air and not a bar's clearance.
    expect(list.paddingBottom).toBe(8);
  });

  // By arithmetic in review: at 420 whatever the window, the card of a much-dived place covered the
  // title and the way back in a browser 540 high. It gives way instead, and never past the map's head.
  it('gives way in a low window and leaves the map’s own head in sight', async () => {
    wide.mockReturnValue(true);
    const { around, place, frame } = await open();
    expect(place).toMatchObject({ top: 72, justifyContent: 'flex-end' });
    expect(frame.flexShrink).toBe(1);
    // The room above a short card is the map's, and takes its touches.
    expect(around.props.pointerEvents).toBe('box-none');
  });

  it('says what the phone’s sheet says', async () => {
    wide.mockReturnValue(true);
    const card = textIn((await open()).t);
    wide.mockReturnValue(false);
    const { t, frame } = await open();
    expect([...card].sort()).toEqual([...textIn(t)].sort());
    expect(frame).toMatchObject({ left: 0, right: 0, bottom: 0, maxHeight: '50%' });
  });
});

// ...and a dive at a site typed by hand — no id, so no catalogue row — has no mark at all since
// #39 (a dive's place is its site, and only a row has a position). Not even beside a row of the
// same name: §3 never matches by name, so that row keeps its own community dot. Until #39 such a
// dive stood at its own pin, with a sheet that had no facts and no page to offer.
it('draws no mark of the diver’s for a dive at a site typed by hand', async () => {
  mockUseDives.mockReturnValue(divesState([dive({ siteName: 'Kotelna', maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(
    catalogueState([site({ id: 's9', name: 'Kotelna', country: 'Croatia', latitude: 43.5, longitude: 16.4 })]),
  );
  const t = await show();
  expect(markers(t)).toHaveLength(0);
  await press(t, 'Show community sites');
  expect(markLabels(t)).toEqual(['Kotelna, dive site']);
  expect(summaryLine(t)).toBe('0 of 1 dive · 1 site');
});

/**
 * A key from one kind names nothing in another, so a selection that survived a filter change
 * would describe a mark that is no longer drawn.
 *
 * **The round trip is the assertion, and the one-way version was measured green in M2n.** Going
 * away closes the sheet whether or not the key was cleared, because the mark is not rendered at
 * all — so a test that stopped there would pass over a screen that quietly kept the key. Coming
 * BACK is where a kept key shows itself: the sheet reopens on a mark the diver did not press.
 */
it('forgets the open sheet when the filter changes, and does not reopen it on the way back', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  const t = await show();
  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('1 dive · deepest 18.2 m');
  await press(t, 'Hide your dives');
  expect(textIn(t)).not.toContain('1 dive · deepest 18.2 m');
  await press(t, 'Show your dives');
  expect(textIn(t)).not.toContain('1 dive · deepest 18.2 m');
});

// ...including a switch the sheet is not about, which is the blunt half of that rule: switching
// dives ON takes a community site off the map (the absorption above), so a site's sheet has to
// close on a press about something else.
it('forgets the open sheet when a kind it is not about is switched', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  const t = await show();
  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('1 dive · deepest 18.2 m');
  // A press about the CENTRES, over a sheet describing the diver's own dives. Nothing about the
  // open sheet has changed, and it closes anyway — the blunt version of the rule, which M2n
  // measured the narrow one failing.
  await press(t, 'Show dive centres');
  expect(textIn(t)).not.toContain('1 dive · deepest 18.2 m');
});

// --- The centres ---

/** Puts the centres on the map, which is one press from where the screen opens. */
async function withCentres(): Promise<RenderResult> {
  const t = await show();
  await press(t, 'Show dive centres');
  return t;
}

/**
 * **A centre's mark is the same disc a site's is, with the filter's own glyph inside it.**
 *
 * That is the whole vocabulary M3e had left: §0.1 spends every hue on depth and M3c built the
 * shape alternative and looked at it — a square beside a circle reads as the same mark drawn
 * wrong. What this screen owns is which kind each mark is; `DiveMap.test.tsx` owns what each kind
 * draws, and only the simulator can say whether the three read as three.
 */
it('draws the centres that carry a position, and says which kind they are', async () => {
  mockUseDiveCenters.mockReturnValue(
    centresState([
      centre({ name: 'Ponorka', latitude: 50.08, longitude: 14.44 }),
      centre({ name: 'Aqua Split' }),
    ]),
  );
  const t = await withCentres();
  expect(markLabels(t)).toEqual(['Ponorka, dive centre']);
  // No badge — a catalogue row the diver has never dived is not a count of anything.
  expect(markers(t).flatMap((m) => m.queryAll((n) => n.type === 'Text'))).toEqual([]);
});

/**
 * **Both figures, because they are almost never the same one.** §2.3 gives a new centre its name
 * alone — the form's pin is where the diver entered the water — so a catalogue of three centres
 * with one position is the ordinary state, and a line reading "1 centre" would make this look
 * like a map of every centre there is.
 */
it('says how many centres it is NOT drawing', async () => {
  mockUseDiveCenters.mockReturnValue(
    centresState([
      centre({ name: 'Ponorka', latitude: 50.08, longitude: 14.44 }),
      centre({ name: 'Aqua Split' }),
      centre({ name: 'Kotelna' }),
    ]),
  );
  expect(summaryLine(await withCentres())).toBe('1 of 3 centres');
});

/**
 * **The ordinary state of this kind**: the device holds centres and none of them can be drawn. A
 * different sentence from "you have no centres", and one that names the gesture — exactly as the
 * pinless-dives sentence names *"Use my location"*, because a map with nothing on it and no way
 * to act is a reproach.
 */
it('sends a diver to the list when no centre has a position', async () => {
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka' }), centre({ name: 'Kotelna' })]));
  const t = await withCentres();
  expect(textIn(t).join(' ')).toContain('None of your 2 centres has a position yet');
  expect(textIn(t).join(' ')).toContain('Tap the magnifier at the top right');
  expect(hasMap(t)).toBe(false);
});

// #160: the ways into the two directories were a pill each over the map, drawn while its own kind was
// switched on. They stand on the search page, and the map keeps the magnifier, whatever it shows.
it('opens Search from the first glyph of its capsule, whatever the filter shows', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  for (const stored of [['mine'], ['mine', 'community', 'centers'], []] as const) {
    mockUseMapLayers.mockReturnValue({ stored: [...stored], resolved: true });
    const t = await show();
    expect(capsuleButtons(t)[0]?.props.accessibilityLabel).toBe('Search');
    (router.push as jest.Mock).mockClear();
    await press(t, 'Search');
    expect((router.push as jest.Mock).mock.calls).toEqual([['/search']]);
    await cleanup();
  }
});

// Drawn on every branch, the failing one included — the same reasoning the filter is: the lists read
// the same tables and report for themselves.
it('keeps the way to Search when the centres read has failed', async () => {
  mockUseDiveCenters.mockReturnValue(centresState([], { error: new Error('nope') }));
  const t = await withCentres();
  expect(textIn(t)).toContain(catalogueUnreadable());
  expect(capsuleButtons(t)[0]?.props.accessibilityLabel).toBe('Search');
});

it('gives the map the room the two pills took', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseMapLayers.mockReturnValue({ stored: null, resolved: true });
  const t = await show();
  const row = makeStyles('light').mapDirectionsRow;
  expect(allNodes(t).some((n) => [n.props?.style].flat(5).includes(row))).toBe(false);
});

it('states nothing about a centres catalogue it has not read yet', async () => {
  mockUseDiveCenters.mockReturnValue(centresState([], { resolved: false }));
  const t = await withCentres();
  expect(textIn(t).join(' ')).not.toContain('No dive centres here yet');
  // ...and no clause for them in the summary either: a read with no answer must not be
  // reported as `0 centres`. Nor is the line `0 dives` in its place: with centres on, a logbook
  // with none says nothing about itself (#158).
  expect(summaryLine(t)).toBeNull();
});

// The same sentence for a guest as for a signed-in diver, for the community sites' reason (#28).
const NO_CENTRES = 'No dive centres here yet. Centres appear as divers add them and your next sync brings them down.';

it('says why there are no centres, and says the same to a guest (#28)', async () => {
  const guest = await withCentres();
  expect(textIn(guest).join(' ')).toContain(NO_CENTRES);
  expect(textIn(guest).join(' ')).not.toContain('an account');

  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
  const member = await withCentres();
  expect(textIn(member).join(' ')).toContain(NO_CENTRES);
});

/**
 * **Every mark opens the sheet, and the sheet leads to the page** (#158, the owner's pick 4 A,
 * reversing M3f's *a catalogue row goes to its page*). Looking at three sites used to be three trips to
 * three pages; the sheet is the look before one leaves the map.
 */
describe('the sheet of a place you have not dived', () => {
  const ZENOBIA = site({
    id: 'zenobia', name: 'Zenobia', country: 'CY', latitude: 34.897, longitude: 33.658, minDepthM: 16, maxDepthM: 42,
    siteTypes: ['wreck'], entry: ['boat'], description: 'A ferry on her port side, whole.',
  });
  const closes = (t: RenderResult) => allNodes(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Close ')).map((n) => String(n.props.accessibilityLabel));
  const bay = async () => {
    const t = await show();
    await pan(t, { latitude: 34.9, longitude: 33.65, latitudeDelta: 0.2, longitudeDelta: 0.2 });
    return t;
  };
  beforeEach(() => {
    mockUseMapLayers.mockReturnValue({ stored: null, resolved: true });
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(catalogueState([ZENOBIA, site({ id: 'bare', name: null, description: '  ', latitude: 34.95, longitude: 33.66 })]));
    mockUseDiveCenters.mockReturnValue(centresState([centre({ id: 'aqua', name: 'Aqua Dream', country: 'CY', address: 'Adonidos 13', latitude: 34.912, longitude: 33.633 })]));
  });

  it('says where a site is, what it is and how it begins, and leads to its page', async () => {
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    expect(router.push).not.toHaveBeenCalled();
    expect(closes(t)).toEqual(['Close Zenobia']);
    expect(textIn(t)).toContain('Cyprus · 16–42 m · Wreck · Boat');
    const words = allNodes(t).find((n) => n.type === 'Text' && n.children.includes('A ferry on her port side, whole.'));
    expect(words?.props.numberOfLines).toBe(3);
    expect(textIn(t)).toContain('Site page');
    await press(t, 'Open Zenobia');
    expect((router.push as jest.Mock).mock.calls).toEqual([['/site/zenobia']]);
  });

  it('says where a centre is, and leads to its page', async () => {
    const t = await bay();
    await tapMark(t, 'Aqua Dream, dive centre');
    expect(closes(t)).toEqual(['Close Aqua Dream']);
    expect(textIn(t)).toContain('Cyprus · Adonidos 13');
    expect(textIn(t)).toContain('Centre page');
    await press(t, 'Open Aqua Dream');
    expect((router.push as jest.Mock).mock.calls).toEqual([['/center/aqua']]);
  });

  it('names a nameless site as the rest of the app does, and draws no empty line', async () => {
    const t = await bay();
    await tapMark(t, `${unnamedSite()}, dive site`);
    expect(closes(t)).toEqual([`Close ${unnamedSite()}`]);
    const sheet = allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSheet));
    const words = sheet?.queryAll((n) => n.type === 'Text').map((n) => n.children.join('')) ?? [];
    expect(words).toEqual([unnamedSite(), 'Close', 'Site page', '+ Log a dive']);
  });

  // Found on the simulator: the line and the way to the page lay under the tab bar. And in a browser
  // the bar is below the map, not over it, and the room kept for it was an empty strip.
  it.each([
    [83, 83],
    [0, 4],
  ])('ends above a tab bar that lies over the map, and at its own foot where none does (%i)', async (bottom, foot) => {
    const t = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 59, right: 0, bottom, left: 0 }}>
        <MapScreen />
      </SafeAreaInsetsContext.Provider>,
    );
    await pan(t, { latitude: 34.9, longitude: 33.65, latitudeDelta: 0.2, longitudeDelta: 0.2 });
    await tapMark(t, 'Zenobia, dive site');
    const sheet = allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSheet));
    expect(StyleSheet.flatten(sheet?.props.style).paddingBottom).toBe(foot);
  });

  it.each([
    [83, 83],
    [0, 8],
  ])('ends a list of dives there too (%i)', async (bottom, foot) => {
    mockUseDives.mockReturnValue(divesState([pinned()]));
    mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE]));
    const t = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 59, right: 0, bottom, left: 0 }}>
        <MapScreen />
      </SafeAreaInsetsContext.Provider>,
    );
    await tapMark(t, 'Blue Hole, 1 dive');
    const list = allNodes(t).find((n) => n.props?.contentContainerStyle !== undefined);
    expect(StyleSheet.flatten(list?.props.contentContainerStyle).paddingBottom).toBe(foot);
  });

  it('closes on a press on the map beside the marks, and a mark pressed after it opens its own', async () => {
    const t = await bay();
    await pressWater(t);
    expect(closes(t)).toEqual([]);
    await tapMark(t, 'Zenobia, dive site');
    expect(closes(t)).toEqual(['Close Zenobia']);
    await pressWater(t);
    expect(closes(t)).toEqual([]);
    await tapMark(t, 'Aqua Dream, dive centre');
    expect(closes(t)).toEqual(['Close Aqua Dream']);
  });

  it('gives its place to the next mark pressed, whatever its kind', async () => {
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    await tapMark(t, 'Aqua Dream, dive centre');
    expect(closes(t)).toEqual(['Close Aqua Dream']);
    await press(t, 'Close Aqua Dream');
    expect(closes(t)).toEqual([]);
  });

  it('closes when its place leaves the map', async () => {
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    const places = mockUseDiveSites();
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    await t.rerender(<MapScreen />);
    expect(closes(t)).toEqual([]);
    // ...for good: a sign-out takes the catalogue and the next download brings it back, and nobody
    // pressed anything in between.
    mockUseDiveSites.mockReturnValue(places);
    await t.rerender(<MapScreen />);
    expect(markLabels(t)).toContain('Zenobia, dive site');
    expect(closes(t)).toEqual([]);
  });

  it('speaks Czech', async () => {
    await cleanup();
    setActiveLanguage('cs');
    try {
      const t = await bay();
      await tapMark(t, 'Aqua Dream, potápěčské centrum');
      expect(textIn(t)).toContain('Kypr · Adonidos 13');
      expect(textIn(t)).toContain('Stránka centra');
      expect(textIn(t)).toContain('+ Zaznamenat ponor');
      expect(labelled(t, 'Zaznamenat ponor na místě Aqua Dream')).toBeDefined();
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });

  // ---- A dive logged from the sheet (#157) ----

  it.each([
    ['a site', 'Zenobia, dive site', 'Zenobia', { site: 'zenobia' }],
    ['a centre', 'Aqua Dream, dive centre', 'Aqua Dream', { center: 'aqua' }],
  ])('logs a dive at %s, after the way to its page', async (_kind, mark, name, params) => {
    const t = await bay();
    await tapMark(t, mark);
    const pills = allNodes(t).filter((n) => [`Open ${name}`, `Log a dive at ${name}`].includes(String(n.props?.accessibilityLabel)));
    expect(pills.map((n) => n.props.accessibilityLabel)).toEqual([`Open ${name}`, `Log a dive at ${name}`]);
    // The words alone: › is for a page to read, and this one is a form.
    expect(pills[1]!.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toEqual(['+ Log a dive']);
    await press(t, `Log a dive at ${name}`);
    expect((router.push as jest.Mock).mock.calls).toEqual([[{ pathname: '/dive/new', params }]]);
  });

  // The picker's *See its page* and that page's *Show on map*: the diver is choosing a site for the dive
  // they are writing, and a second new dive must not be offered over it.
  it('keeps to the page’s pill on a map opened over a dive that is being filled in', async () => {
    mockUnder = [{ key: 'form', name: 'dive/new' }, { key: 'picker', name: 'pick/site' }];
    try {
      const t = await bay();
      await tapMark(t, 'Zenobia, dive site');
      expect(textIn(t)).toContain('Site page');
      expect(textIn(t)).not.toContain('+ Log a dive');
    } finally {
      mockUnder = [];
    }
  });

  it('logs another at a site you have dived, above its dives', async () => {
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 'zenobia', siteName: 'Zenobia' })]));
    const t = await bay();
    await tapMark(t, 'Zenobia, 1 dive');
    await press(t, 'Log a dive at Zenobia');
    expect((router.push as jest.Mock).mock.calls).toEqual([[{ pathname: '/dive/new', params: { site: 'zenobia' } }]]);
  });

  it('puts the second pill under the first where both do not fit', async () => {
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    const row = labelled(t, 'Log a dive at Zenobia').parent;
    expect(StyleSheet.flatten(row?.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  });

  it('stays open on the site once its first dive is saved, and shows that dive', async () => {
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 'zenobia', siteName: 'Zenobia', maxDepthM: 18.2 })]));
    await t.rerender(<MapScreen />);
    expect(markLabels(t)).toContain('Zenobia, 1 dive');
    expect(closes(t)).toEqual(['Close Zenobia']);
    expect(textIn(t)).toContain('1 dive · deepest 18.2 m');
  });

  it('stays the catalogue’s sheet while your dives are off the map', async () => {
    mockUseMapLayers.mockReturnValue({ stored: ['community'], resolved: true });
    const t = await bay();
    await tapMark(t, 'Zenobia, dive site');
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 'zenobia', siteName: 'Zenobia' })]));
    await t.rerender(<MapScreen />);
    expect(markLabels(t)).toContain('Zenobia, dive site');
    expect(closes(t)).toEqual(['Close Zenobia']);
  });

  /** How far is `riseFor`'s (domain/mapFocus.ts) and the map's; this is the screen telling the map how
   * much of it the sheet covers, once the sheet is as tall as it is. */
  it('brings the mark out from under the sheet once it stands', async () => {
    mockPixels.map = {
      point: (c, camera) => ({ x: 196 + (c.longitude - camera.longitude) * 2000, y: 345 - (c.latitude - camera.latitude) * 2000 }),
      coordinate: (p, camera) => ({ latitude: camera.latitude - (p.y - 345) / 2000, longitude: camera.longitude + (p.x - 196) / 2000 }),
    };
    const t = await bay();
    const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
    await act(async () => {
      (map!.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 691 } } });
    });
    await pan(t, { latitude: 34.96, longitude: 33.65, latitudeDelta: 0.2, longitudeDelta: 0.2 });
    await tapMark(t, 'Zenobia, dive site');
    const before = cameraOf(t);
    const sheet = allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSheet));
    await fireEvent(sheet!, 'layout', { nativeEvent: { layout: { x: 0, y: 391, width: 393, height: 300 } } });
    // Zenobia, at 34.897, stands 44 above the sheet's 391.
    expect(345 - (34.897 - cameraOf(t).latitude) * 2000).toBeCloseTo(691 - 300 - 44, 3);
    expect(cameraOf(t).longitude).toBeCloseTo(before.longitude, 9);
    // Once for each sheet (review of PR #187): a window turned on its side lays the sheet out again, and
    // where the diver has put the map since is theirs.
    const theirs = { latitude: 34.95, longitude: 33.65, latitudeDelta: 0.2, longitudeDelta: 0.2 };
    await pan(t, theirs);
    await fireEvent(sheet!, 'layout', { nativeEvent: { layout: { x: 0, y: 391, width: 560, height: 300 } } });
    expect(cameraOf(t)).toBe(theirs);
    await press(t, 'Close Zenobia');
    await tapMark(t, 'Zenobia, dive site');
    const again = allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSheet));
    await fireEvent(again!, 'layout', { nativeEvent: { layout: { x: 0, y: 391, width: 393, height: 300 } } });
    expect(345 - (34.897 - cameraOf(t).latitude) * 2000).toBeCloseTo(691 - 300 - 44, 3);
    mockPixels.map = null;
  });
});

/**
 * **A mark's sheet is its own kind's, and the kind is what decides that — never the key.**
 *
 * The two catalogue kinds carry ids from two tables and the same id can name a row in each, so a
 * press that read the key without the kind would open a centre's sheet from a site's dot, and lead to
 * the wrong page behind a name that looks right.
 */
it('keeps a site and a centre that share an id apart', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([site({ id: 'shared', name: 'Vis', country: 'Croatia', latitude: 43.06, longitude: 16.18 })]),
  );
  mockUseDiveCenters.mockReturnValue(
    centresState([centre({ id: 'shared', name: 'Ponorka', latitude: 50.08, longitude: 14.44 })]),
  );
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  await tapMark(t, 'Vis, dive site');
  await press(t, 'Open Vis');
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/site/shared');
  // A centre waits for a closer zoom while the sites are on (#158).
  await pan(t, { latitude: 50.08, longitude: 14.44, latitudeDelta: 0.5, longitudeDelta: 0.5 });
  await tapMark(t, 'Ponorka, dive centre');
  await press(t, 'Open Ponorka');
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/center/shared');
});

/**
 * **The two key spaces touch, and the kind is what keeps them apart.**
 *
 * A place's key is `site:<id>` (since #39 the only tier) and a catalogue mark's key is the
 * row's own id, so the two overlap only if a `dive_sites` row is literally called `site:s1` —
 * which nothing this app writes ever is (§6's ids are client-generated UUIDv7) and which a pull
 * from a server this build did not write could still deliver. The sheet is looked up by KIND as
 * well as by key for that, and it was measured under M3e: replacing the kind check with a null
 * check left every other assertion in this file green, because nothing else here makes the two
 * spaces meet.
 */
it('tells a place from a catalogue row whose id spells a place key', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      BLUE_HOLE_SITE,
      site({ id: 'site:s1', name: 'Vis', country: 'Croatia', latitude: 43.06, longitude: 16.18 }),
    ]),
  );
  const t = await show();
  await press(t, 'Show community sites');
  const closes = () =>
    allNodes(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Close '));

  await tapMark(t, 'Blue Hole, 1 dive');
  expect(textIn(t)).toContain('1 dive · deepest 18.2 m');
  expect(closes()).toHaveLength(1);
  expect(router.push).not.toHaveBeenCalled();

  // ...and the other way round, which is a separate failure: the catalogue row's mark must open
  // its own sheet and must not select the place whose key its id happens to spell.
  await press(t, 'Close Blue Hole');
  await tapMark(t, 'Vis, dive site');
  expect(textIn(t)).not.toContain('1 dive · deepest 18.2 m');
  expect(closes().map((n) => n.props.accessibilityLabel as unknown)).toEqual(['Close Vis']);
  await press(t, 'Open Vis');
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/site/site:s1');
});

// `dive_centers.name` is nullable in both databases (§6), so a row with none can arrive by pull.
// A mark a screen reader announces as nothing is worse than one it announces as unnamed — and it
// must be the CENTRE's own words, not the site's: `unnamedSite` here would announce a dive shop
// as a dive site, which is precisely the confusion the glyph exists to avoid.
it('calls an unnamed centre what the rest of the app calls one', async () => {
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: null, latitude: 50.08, longitude: 14.44 })]));
  const t = await withCentres();
  expect(markLabels(t)).toEqual([`${unnamedCenter()}, dive centre`]);
  expect(markLabels(t)).not.toEqual([`${unnamedSite()}, dive centre`]);
});

// A failed centres read must not take the sites off the map — that is what the two hooks are two
// hooks for (db/useDiveCenters.ts), and with both drawn at once it is visible rather than
// theoretical.
it('keeps the community sites drawable when the centres read has failed', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([], { error: new Error('nope') }));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  expect(markLabels(t)).toEqual(['Vis, dive site']);
  expect(summaryLine(t)).toBe('1 site');
});

// ---------------------------------------------------------------------------------------
// The refit (M3l) — a switched-on kind may not land off-frame with nothing saying so
// ---------------------------------------------------------------------------------------
//
// **The defect, in the state it was found in on the device:** one pinned dive, a catalogue two
// islands away, and switching sites and centres on made the header read `1 dive · 2 sites ·
// 1 centre` while the map went on showing only the dive. `initialRegion` is read once, so a
// filter switched on after mount could add marks and never move the camera to them.
//
// **Every claim below is read through `cameraOf`, and none of them is "the refit was called".**
// The mutation pass on this very screen found a subject covered three times by checks that each
// read a different representation of it, all green while the defect was live — so where the
// camera IS has exactly one accessor here, and the assertions are about which marks that
// rectangle holds.
//
// **What a mocked map still cannot say**, and what the simulator pass therefore had to: that the
// flight reads as a movement rather than a teleport, that the refitted frame is legible at the
// zoom it lands on, and that a mark inside the rectangle is a mark a diver can actually see.

/** The region the map is showing — `initialRegion` until something moves it, then whatever the
 * screen commanded or the map reported (`__mocks__/react-native-maps.js`, which models the camera
 * and nothing else about a map). */
function cameraOf(t: RenderResult): MapRegion {
  const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
  if (map === undefined) throw new Error('MapScreen rendered no map');
  return map.props.__camera as MapRegion;
}

/** The diver moving the map with their own hands, which is the only reason the refit rule needs
 * to consult the camera at all — a `MapView` reports where a gesture left it. */
/** A press on the map where no mark is: on iOS and Android the map's own press, with no `action`. */
async function pressWater(t: RenderResult) {
  const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
  if (map === undefined) throw new Error('MapScreen rendered no map');
  await act(async () => {
    (map.props.onPress as (event: unknown) => void)({ nativeEvent: { coordinate: { latitude: 34.8, longitude: 33.7 } } });
  });
}

async function pan(t: RenderResult, region: MapRegion) {
  const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
  if (map === undefined) throw new Error('MapScreen rendered no map');
  await act(async () => {
    (map.props.onRegionChangeComplete as (region: MapRegion, details: unknown) => void)(region, {});
  });
}

/** Split, where the diver's own dive is — at Blue Hole, whose row stands here (#39). */
const HERE = { latitude: BLUE_HOLE_SITE.latitude as number, longitude: BLUE_HOLE_SITE.longitude as number };
/** Two islands and a shop, far enough away that a frame around one dive holds none of them —
 * the seeding that reproduced the defect on the simulator. */
const VIS = { latitude: 43.06, longitude: 16.18 };
const HVAR = { latitude: 43.17, longitude: 16.44 };
const DUBROVNIK = { latitude: 42.65, longitude: 18.09 };

function acrossTheAdriatic() {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      BLUE_HOLE_SITE,
      site({ name: 'Vis', latitude: VIS.latitude, longitude: VIS.longitude }),
      site({ name: 'Hvar', latitude: HVAR.latitude, longitude: HVAR.longitude }),
    ]),
  );
  mockUseDiveCenters.mockReturnValue(
    centresState([centre({ name: 'Ponorka', latitude: DUBROVNIK.latitude, longitude: DUBROVNIK.longitude })]),
  );
}

it('brings a switched-on kind into frame instead of counting it off-screen', async () => {
  acrossTheAdriatic();
  const t = await show();
  // The state the bug was reported from: a map framing one dive, and a catalogue nowhere near it.
  expect(regionContains(cameraOf(t), HERE)).toBe(true);
  expect(regionContains(cameraOf(t), VIS)).toBe(false);
  expect(regionContains(cameraOf(t), HVAR)).toBe(false);

  await press(t, 'Show community sites');
  // Three sites, one of them under the diver's own mark.
  expect(summaryLine(t)).toBe('1 dive · 3 sites');
  // ...and the map now shows what that line is counting, the diver's own place included, because it
  // opens out from where they were looking and leaves nothing of that behind.
  for (const point of [HERE, VIS, HVAR]) {
    expect(regionContains(cameraOf(t), point)).toBe(true);
  }
});

// The second switch is judged against where the first one left the camera, not against where the
// map opened — otherwise the centre would be "already in view" of a frame that no longer exists.
it('brings a second switched-on kind into frame after the first has moved the camera', async () => {
  acrossTheAdriatic();
  const t = await show();
  await press(t, 'Show dive centres');
  expect(regionContains(cameraOf(t), DUBROVNIK)).toBe(true);
  await pan(t, { latitude: DUBROVNIK.latitude, longitude: DUBROVNIK.longitude, latitudeDelta: 0.1, longitudeDelta: 0.1 });

  await press(t, 'Show community sites');
  expect(summaryLine(t)).toBe('1 dive · 3 sites · 1 centre');
  // Both of the sites that arrived, and where the map was. The third is under the diver's own mark.
  for (const point of [VIS, HVAR, DUBROVNIK]) {
    expect(regionContains(cameraOf(t), point)).toBe(true);
  }
});

/**
 * **Half the judgement in the rule: not on every switch** (`refitRegion`, domain/mapSites.ts). A
 * diver who has panned somewhere deliberately and can already see some of what they just turned
 * on keeps the camera they placed.
 */
it('leaves a hand-placed camera alone when the arriving kind is already on it', async () => {
  acrossTheAdriatic();
  const t = await show();
  const headland = { latitude: 43.1, longitude: 16.3, latitudeDelta: 0.4, longitudeDelta: 0.4 };
  await pan(t, headland);
  expect(regionContains(headland, VIS)).toBe(true);

  await press(t, 'Show community sites');
  expect(cameraOf(t)).toBe(headland);
});

// **Switching a kind OFF refits nothing.** There is nothing new to bring into view, and moving the
// map because something disappeared would be gratuitous — including in the case that tempts a
// naive rule most, where what is left behind is off-screen.
it('never moves the map for a kind that has just been switched off', async () => {
  acrossTheAdriatic();
  const t = await show();
  await press(t, 'Show community sites');
  const framed = cameraOf(t);

  await press(t, 'Hide community sites');
  expect(summaryLine(t)).toBe('1 dive');
  expect(cameraOf(t)).toBe(framed);
});

/**
 * **§1: never block.** A kind switched on with no rows, or with rows carrying no pins, has its own
 * sentence already; refitting there would be a camera framing nothing, which is the degenerate
 * region `regionFor` exists to refuse.
 */
it.each([
  ['a catalogue with nothing in it but the dived site', () => catalogueState([BLUE_HOLE_SITE])],
  [
    'a catalogue whose other rows have no pins',
    () => catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis' }), site({ name: 'Hvar' })]),
  ],
] as const)('never moves the map for %s', async (_what, rows) => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(rows());
  const t = await show();
  const opened = cameraOf(t);

  await press(t, 'Show community sites');
  expect(cameraOf(t)).toBe(opened);
  expect(regionContains(cameraOf(t), HERE)).toBe(true);
});

/**
 * **A map that has just been drawn stands where it opened**, and must not then fly somewhere on the
 * strength of a refit worked out for a map that no longer exists. The whole map is torn down whenever the last mark goes away, which is one press
 * from every state this screen has.
 */
it('opens a rebuilt map on its own frame rather than on a refit from before it', async () => {
  acrossTheAdriatic();
  const t = await show();
  await press(t, 'Show community sites');
  expect(regionContains(cameraOf(t), HVAR)).toBe(true);

  await press(t, 'Hide community sites');
  await press(t, 'Hide your dives');
  expect(hasMap(t)).toBe(false);

  await press(t, 'Show your dives');
  expect(regionContains(cameraOf(t), HERE)).toBe(true);
  expect(regionContains(cameraOf(t), HVAR)).toBe(false);
});

/**
 * **...but never on a frame with none of its marks in it** (review of PR #187). The last kind switched
 * off takes the map off the screen, so the refit of the next press has no map to move, and the new one
 * opened where the first had: `1 centre` over an empty bay.
 */
it('reaches what is switched on when the press is what brings the map back', async () => {
  acrossTheAdriatic();
  const t = await show();
  await press(t, 'Hide your dives');
  expect(hasMap(t)).toBe(false);
  await press(t, 'Show dive centres');
  expect(regionContains(cameraOf(t), DUBROVNIK)).toBe(true);
  expect(regionContains(cameraOf(t), HERE)).toBe(true);
});

it('opens as far out as the kinds the diver left on, when none of them is where they dive', async () => {
  acrossTheAdriatic();
  mockUseMapLayers.mockReturnValue({ stored: ['centers'], resolved: true });
  expect(regionContains(cameraOf(await show()), DUBROVNIK)).toBe(true);
});

// --- Location (§5 of the brief: a map needs no permission, and must not ask for one) ---

it('never asks for location permission, and reads the standing answer instead', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  await show();
  await waitFor(() => expect(mockLocationPermission).toHaveBeenCalled());
  expect(mockRequestLocationPermission).not.toHaveBeenCalled();
});

// `granted` specifically, rather than "not denied": `servicesOff` outranks even a granted
// permission and `unknown` is a failed query rather than a yes.
it.each([
  ['granted', true],
  ['denied', false],
  ['undetermined', false],
  ['servicesOff', false],
  ['unknown', false],
] as const)('draws the diver’s own position only when the permission reads %s', async (state, expected) => {
  mockLocationPermission.mockResolvedValue(state);
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
  expect(map?.props.showsUserLocation).toBe(expected);
});

// --- The header's own geometry, which the stylesheet cannot check on its own ---

// **The half `styles.test.ts` structurally cannot see** (`DivesScreen.test.tsx` makes the same
// pairing for its own capsule): the sheet derives the header's trailing reserve from a glyph
// COUNT, and how many glyphs are in the capsule is a prop rather than a style. The count has gone up
// and down across the milestones, and each time this is what would have caught
// the reserve being left behind — putting the summary line back under the glass, silently.
it('reserves exactly the header width the capsule it renders actually needs', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  const styles = makeStyles('light') as unknown as Record<string, Record<string, number>>;
  const glyphs = new Set(capsuleButtons(t).map((n) => String(n.props.accessibilityLabel))).size;
  expect(glyphs).toBe(3);
  const capsuleWidth =
    (styles.actionCapsulePlain?.paddingHorizontal ?? 0) * 2 +
    glyphs * (styles.capsuleGlyph?.width ?? 0) +
    Math.max(glyphs - 1, 0) * (styles.capsuleDivider?.width ?? 0);
  const leadingEdge = (styles.capsuleFloat?.right ?? 0) + capsuleWidth;
  expect(styles.mapTitle?.paddingRight).toBeGreaterThanOrEqual(leadingEdge);
  expect(styles.mapSummary?.paddingRight).toBeGreaterThanOrEqual(leadingEdge);
});

// --- §0.1's sweep, on the one screen where hue was a genuinely open question ---

it('paints nothing outside the sheet, and never from the depth scale on a mark', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ maxDepthM: 18.2 })]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka', latitude: 43.5, longitude: 16.44 })]));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  // `useColorScheme()` reports light under Jest and this screen resolves its own scheme from it,
  // so the sweep can only be run against the sheet that actually rendered — a dark-scheme sweep
  // over a light render would find none of its own styles known and report the entire tree.
  // **The dark half is not skipped, it is somewhere else**: `DiveMap.test.tsx` sweeps the marks
  // in both schemes, because that component takes its scheme as a prop rather than reading the
  // OS, and the marks are the only thing on this screen where the hue question was ever open.
  // One picture: Ponor's mark in the sheet's first row (#158), which the presses above left open.
  expect(unexpectedGraphics(t, 'light').map((n) => n.type)).toEqual(['Image']);
});

// **...and none on a sheet row whose sparkline actually draws** (review, Finding 6). The sweep
// above renders with no entry in `shapes` at all, so the sparkline Task 6 put in every row had
// never met this guard on this screen — exactly the latent exposure `DivesScreen`'s own
// equivalent test (`draws none on a list whose rows have a shape to draw`) closed there.
it('paints nothing of its own on a sheet row whose sparkline actually draws', async () => {
  mockUseDives.mockReturnValue(divesState([pinned({ id: 'has-series' }), pinned({ id: 'no-series' })]));
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await show();
  await tapMark(t, 'Blue Hole, 2 dives');
  // The sweep below is worthless if nothing drew: an empty shapes map would make it pass for
  // the reason the sweep above does.
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});


// ---------------------------------------------------------------------------------------
// Czech (M3h) — the three sentences on this screen that carry a counted noun
// ---------------------------------------------------------------------------------------
//
// Each of the three used to build its count into the sentence with a template literal, and one
// of them (`centres`) composed `formatCenterCount`'s own phrase. Czech puts the noun in the
// genitive after *z vašich*, so a phrase built anywhere else reads wrong there and right here —
// which is exactly the failure M3g named and could not see from English.

/** The centres sentence with the composition removed, in English, at both counts. It is the one
 * of the three that DID decline in English, because it was built from `formatCenterCount`; both
 * forms have to come out byte-identical to what that composition produced. */
it('says the centres sentence in the same English the composed version said', async () => {
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka' })]));
  const one = await withCentres();
  expect(textIn(one).join(' ')).toContain('None of your 1 centre has a position yet.');
  await cleanup();

  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka' }), centre({ name: 'Kotelna' })]));
  const two = await withCentres();
  expect(textIn(two).join(' ')).toContain('None of your 2 centres has a position yet.');
});

// --- Pointed at one place (issue #21) ---
//
// *Show on map* on a dive, a site's page or a centre's page pushes this screen with a `focus`.
// Every region below is written out by hand — the place, and a quarter of 0.02° south of it when a
// sheet will open — rather than asked of `focusRegion`, so this file and `domain/mapFocus.test.ts`
// are two witnesses rather than one.

describe('pointed at one place', () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  beforeEach(() => {
    openURL.mockClear();
    (router.back as jest.Mock).mockClear();
    (router.replace as jest.Mock).mockClear();
    (router.canGoBack as jest.Mock).mockReturnValue(true);
  });

  const BLUE_HOLE = { latitude: 43.0378, longitude: 16.1489 };
  const SPLIT = { latitude: 43.5081, longitude: 16.4402 };
  /** Along the shore from `BLUE_HOLE`, on the map a focus on it opens — only the marks near the
   * camera are drawn (#113). */
  const NEXT_BAY = { latitude: 43.0395, longitude: 16.1515 };

  /** Two Blue Hole dives and a dive far away at Split — so a map that framed every mark would open
   * between the two and visibly not on the dive. Each stands on its site's own position (#39), so
   * the catalogue below holds both sites unless a test says otherwise. */
  const blueDeep = dive({ id: 'blue-deep', siteId: 'blue', siteName: 'Blue Hole', maxDepthM: 18.2 });
  const blueShallow = dive({ id: 'blue-shallow', siteId: 'blue', siteName: 'Blue Hole', maxDepthM: 12 });
  const split = dive({ id: 'split', siteId: 'split', siteName: 'Split' });
  beforeEach(() => {
    mockUseDiveSites.mockReturnValue(
      catalogueState([
        site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE }),
        site({ id: 'split', name: 'Split', ...SPLIT }),
      ]),
    );
  });

  async function showFocused(focus: MapFocus): Promise<RenderResult> {
    const t = await render(<MapScreen focus={focus} />);
    await act(async () => {});
    return t;
  }

  /** The marks drawn chosen — haloed, the one chosen form every kind of mark shares (issue #84,
   * `DiveMap`; that each also grows is `DiveMap.test.tsx`'s). */
  function chosenMarks(t: RenderResult): string[] {
    const halo = makeStyles('light').mapMarkHalo;
    return markers(t)
      .filter((m) => m.queryAll((n) => [n.props?.style].flat(5).includes(halo)).length > 0)
      .map((m) => String(m.props.accessibilityLabel));
  }

  function expectCamera(t: RenderResult, latitude: number, longitude: number) {
    const camera = cameraOf(t);
    expect(camera.latitude).toBeCloseTo(latitude, 10);
    expect(camera.longitude).toBeCloseTo(longitude, 10);
    expect(camera.latitudeDelta).toBe(0.02);
    expect(camera.longitudeDelta).toBe(0.02);
  }

  it('opens a dive’s map on the dive, above where its sheet will stand', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow, split]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    expectCamera(t, 43.0328, 16.1489);
  });

  it('opens with the dive’s place selected and its sheet up', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow, split]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    expect(chosenMarks(t)).toEqual(['Blue Hole, 2 dives']);
    expect(textIn(t)).toContain('2 dives · deepest 18.2 m');
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Blue Hole')).toBe(true);
  });

  // The focus is where the map starts, not a selection it keeps forcing: once the diver closes the
  // sheet it stays closed, including across the re-render a live read produces.
  it('lets go of the place once the diver closes its sheet', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow, split]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    await press(t, 'Close Blue Hole');
    mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow, split]));
    await t.rerender(<MapScreen focus={{ kind: 'dive', id: 'blue-deep' }} />);
    expect(chosenMarks(t)).toEqual([]);
    expect(textIn(t)).not.toContain('2 dives · deepest 18.2 m');
  });

  // §3: the layers are a filter, and a focus on a mark that is not drawn would look broken. A
  // fresh map opens on the diver's own dives alone, so a site and a centre each switch their own
  // kind on — the hidden layer the issue asks to be turned on.
  it('switches on the kind of mark it is pointed at', async () => {
    const row = site({ id: 'vis', name: 'Vis', ...BLUE_HOLE });
    const shop = centre({ id: 'ponorka', name: 'Ponorka', ...SPLIT });
    mockUseDives.mockReturnValue(divesState([split]));
    mockUseDiveSites.mockReturnValue(catalogueState([row]));
    mockUseDiveCenters.mockReturnValue(centresState([shop]));

    expect(await capsuleSelected(await showFocused({ kind: 'dive', id: 'split' }))).toEqual([true, false, false]);
    await cleanup();
    const onSite = await showFocused({ kind: 'site', id: 'vis' });
    expect(await capsuleSelected(onSite)).toEqual([true, true, false]);
    expect(markLabels(onSite)).toContain('Vis, dive site');
    await cleanup();
    const onCentre = await showFocused({ kind: 'center', id: 'ponorka' });
    expect(await capsuleSelected(onCentre)).toEqual([true, false, true]);
    expect(markLabels(onCentre)).toContain('Ponorka, dive centre');
  });

  it('opens a site the diver has not dived above its sheet, which is up', async () => {
    mockUseDives.mockReturnValue(divesState([split]));
    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'vis', name: 'Vis', ...BLUE_HOLE })]));
    const t = await showFocused({ kind: 'site', id: 'vis' });
    expectCamera(t, 43.0328, 16.1489);
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Vis')).toBe(true);
    // Drawn chosen, though its solid disc cannot invert: the lift is what tells it apart from the
    // other sites in its bay.
    expect(chosenMarks(t)).toEqual(['Vis, dive site']);
  });

  // M3e takes the catalogue's dot off the map under the diver's own mark, so for a site they have
  // dived the mark standing there is theirs — selected, with its sheet, and the site's page in it.
  it('selects the diver’s own mark for a site they have dived, with the site’s page in its sheet', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    expect(chosenMarks(t)).toEqual(['Blue Hole, 1 dive']);
    expect(markLabels(t)).not.toContain('Blue Hole, dive site');
    expect(textIn(t)).toContain('Site page');
    expectCamera(t, 43.0328, 16.1489);
  });

  it('selects a centre’s mark and opens its sheet', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep]));
    mockUseDiveCenters.mockReturnValue(centresState([centre({ id: 'ponorka', name: 'Ponorka', ...SPLIT })]));
    const t = await showFocused({ kind: 'center', id: 'ponorka' });
    expect(chosenMarks(t)).toEqual(['Ponorka, dive centre']);
    expect(textIn(t)).toContain('Centre page');
    expectCamera(t, 43.5031, 16.4402);
  });

  // A `MapView` reads its region once (M3l). The diver's own dives are on the map before the
  // catalogue has answered, so a screen that drew the map as soon as it had marks would open on
  // the dives and could never be moved to the site — the mock reads `initialRegion` once too, so
  // that defect is red here.
  it('draws no map until the place has been looked for, then opens on it', async () => {
    mockUseDives.mockReturnValue(divesState([split]));
    mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
    const t = await showFocused({ kind: 'site', id: 'vis' });
    expect(hasMap(t)).toBe(false);

    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'vis', name: 'Vis', ...BLUE_HOLE })]));
    await t.rerender(<MapScreen focus={{ kind: 'site', id: 'vis' }} />);
    expectCamera(t, 43.0328, 16.1489);
  });

  it('opens the way the Map tab does when the place cannot be found', async () => {
    mockUseDives.mockReturnValue(divesState([split]));
    const t = await showFocused({ kind: 'dive', id: 'gone' });
    expectCamera(t, 43.5081, 16.4402);
    expect(chosenMarks(t)).toEqual([]);
    expect(textIn(t)).not.toContain('Directions');
  });

  // #27's review: a focus that is looked for and not found must be let go of. Otherwise a sync that
  // brings the place in later selects its mark and pops its sheet on its own, over a camera that
  // never moved (a `MapView` reads its region once).
  it('does not select a place that arrives after it was looked for', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    expect(chosenMarks(t)).toEqual([]);

    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
    await t.rerender(<MapScreen focus={{ kind: 'site', id: 'blue' }} />);
    expect(chosenMarks(t)).toEqual([]);
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Blue Hole')).toBe(false);
  });

  // Review of #158: a sync that merged the place away took the whole map with it for as long as the
  // diver's position was looked for, and put it back over Europe.
  it('keeps the map it opened when its place goes', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    const [blue, other] = [site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE }), site({ id: 'split', name: 'Split', ...SPLIT })];
    mockUseDiveSites.mockReturnValue(catalogueState([blue, other]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    const opened = cameraOf(t);
    mockGrantedPosition.mockReturnValue(new Promise(() => {}));
    mockUseDiveSites.mockReturnValue(catalogueState([other]));
    await t.rerender(<MapScreen focus={{ kind: 'site', id: 'blue' }} />);
    expect(hasMap(t)).toBe(true);
    expect(cameraOf(t)).toBe(opened);
  });

  // What #3's card did before #21 — the device's maps, with directions — kept one tap away.
  it('offers directions to the place, in the device’s maps', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    expect(textIn(t)).toContain('Directions');
    await press(t, 'Directions to Blue Hole');
    expect(openURL).toHaveBeenCalledWith('https://maps.apple.com/?ll=43.0378,16.1489&q=Blue%20Hole');
  });

  // #5: a pill that opens a page or leaves Ponor says so inside it, after its words — › for the
  // site's page, ↗ for the device's maps.
  it('marks Site page with ›, and Directions with ↗', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const marks = (t: RenderResult, label: string) =>
      ['row-mark-page', 'row-mark-out'].map(
        (id) => within(labelled(t, label)).queryAllByTestId(id, { includeHiddenElements: true }).length,
      );
    // Pointed at a site: its sheet's way to its page, and the way to it in the device's maps.
    const focused = await showFocused({ kind: 'site', id: 'blue' });
    expect(marks(focused, 'Open Blue Hole')).toEqual([1, 0]);
    expect(marks(focused, 'Directions to Blue Hole')).toEqual([0, 1]);
  });

  // Found by the independent review of PR #256: the sentence named a magnifier this map has not.
  it('does not send the diver to a magnifier it has not', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka' })]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    await press(t, 'Show dive centres');
    await press(t, 'Hide your dives');
    await press(t, 'Hide community sites');
    expect(textIn(t)).toContain('None of your 1 centre has a position yet.');
    expect(textIn(t).join(' ')).not.toContain('magnifier');
  });

  // #160: a map pointed at one place is about that place. Its capsule is a glyph narrower than the
  // tab's, and its header takes the width back rather than folding its line for a glyph it has not.
  it('has no magnifier, and a header as wide as its own capsule leaves it', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    const labels = capsuleButtons(t).map((n) => String(n.props.accessibilityLabel));
    expect(new Set(labels)).toEqual(new Set(['Show where I am', 'Choose what the map shows']));
    const styles = makeStyles('light') as unknown as Record<string, Record<string, number>>;
    const reserve = (style: string) => {
      const line = allNodes(t).find((n) => [n.props?.style].flat(5).includes((styles as never)[style]));
      return Number(StyleSheet.flatten(line?.props.style)?.paddingRight);
    };
    const capsuleWidth =
      (styles.actionCapsulePlain?.paddingHorizontal ?? 0) * 2 + 2 * (styles.capsuleGlyph?.width ?? 0) + (styles.capsuleDivider?.width ?? 0);
    const leadingEdge = (styles.capsuleFloat?.right ?? 0) + capsuleWidth;
    for (const line of ['mapTitle', 'mapSummary']) {
      expect(reserve(line)).toBeGreaterThanOrEqual(leadingEdge);
      expect(reserve(line)).toBeLessThan(styles[line]?.paddingRight ?? 0);
    }
  });

  // Every pill answers the finger by the ground it stands on: `surface` over the map's own ground,
  // `border` on the sheet, which is `surface` itself — as the sheet's dive rows do.
  it('fills a held pill by its ground, and a held dive row in the sheet with border', async () => {
    const sheet = makeStyles('light');
    const theme = themeFor('light');
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const t = await showFocused({ kind: 'site', id: 'blue' });
    const host = (label: string) =>
      allNodes(t).find((n) => typeof n.type === 'string' && n.props?.accessibilityLabel === label)!;
    const heldPill = async (label: string) => {
      await fireEvent(host(label), 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
      const pill = host(label).queryAll((n) => [n.props?.style].flat(5).includes(sheet.mapPill))[0]!;
      return StyleSheet.flatten(pill.props.style as never).backgroundColor;
    };
    expect(await heldPill('Directions to Blue Hole')).toBe(theme.surface);
    expect(await heldPill('Open Blue Hole')).toBe(theme.border);
    const row = allNodes(t).find((n) => typeof n.type === 'string' && [n.props?.style].flat(5).includes(sheet.diveRow));
    expect(row).toBeDefined();
    expect(heldStyleOf(row!).backgroundColor).toBe(theme.border);
  });

  // A dive's place is its site (#39): any dive there centres on the site's mark, and Directions
  // goes to the site's own position — what the dive's card shows. (#27's second review had split
  // the two, when a dive carried a pin of its own that could drift from its mark.)
  it('centres any dive at a site on the site’s mark, and gives directions to the site', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow]));
    const t = await showFocused({ kind: 'dive', id: 'blue-shallow' });
    expectCamera(t, 43.0328, 16.1489);
    await press(t, 'Directions to Blue Hole');
    expect(openURL).toHaveBeenLastCalledWith('https://maps.apple.com/?ll=43.0378,16.1489&q=Blue%20Hole');
  });

  // A dive whose site the map cannot draw is not found, and the map opens as the tab does.
  it('finds nothing for a dive whose site has no position', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    mockUseDiveSites.mockReturnValue(
      catalogueState([site({ id: 'blue', name: 'Blue Hole' }), site({ id: 'split', name: 'Split', ...SPLIT })]),
    );
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    expectCamera(t, 43.5081, 16.4402);
    expect(chosenMarks(t)).toEqual([]);
    expect(textIn(t)).not.toContain('Directions');
  });

  // The pill is about the place, not the filter: switching the diver's dives off takes the mark
  // away and leaves the way to the place where it was.
  it('keeps the directions whatever is switched on', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    await press(t, 'Hide your dives');
    expect(textIn(t)).toContain('Directions');
  });

  it('names a site and a centre for the maps app the way their pages do', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'nameless', ...BLUE_HOLE })]));
    const onSite = await showFocused({ kind: 'site', id: 'nameless' });
    await press(onSite, `Directions to ${unnamedSite()}`);
    await cleanup();
    mockUseDiveCenters.mockReturnValue(centresState([centre({ id: 'ponorka', name: 'Ponorka', ...SPLIT })]));
    const onCentre = await showFocused({ kind: 'center', id: 'ponorka' });
    await press(onCentre, 'Directions to Ponorka');
    expect(openURL).toHaveBeenLastCalledWith('https://maps.apple.com/?ll=43.5081,16.4402&q=Ponorka');
  });

  it('goes back to the page it was opened from', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    await press(t, 'Go back');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('lands on that page from a link with nothing to go back to', async () => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    mockUseDives.mockReturnValue(divesState([blueDeep]));
    const t = await showFocused({ kind: 'dive', id: 'blue-deep' });
    await press(t, 'Go back');
    expect(router.replace).toHaveBeenCalledWith({ pathname: '/dive/[id]', params: { id: 'blue-deep' } });
  });

  // #27's review: the sheet and the marks link to dives, sites and centres — the very kinds of page
  // a focused map is pushed over. Pushing the page it came from again stacks site → map → site →
  // map; the link to that one page goes back to it instead, and every other link still pushes.
  describe('a link to the page it was opened from', () => {
    beforeEach(() => (router.back as jest.Mock).mockClear());

    it('goes back from a site’s own page link in the sheet', async () => {
      mockUseDives.mockReturnValue(divesState([blueDeep, split]));
      mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
      const t = await showFocused({ kind: 'site', id: 'blue', overItsPage: true });
      await press(t, 'Open Blue Hole');
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.push).not.toHaveBeenCalled();
    });

    it('still pushes a site’s page from a dive’s map', async () => {
      mockUseDives.mockReturnValue(divesState([blueDeep, split]));
      mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
      const t = await showFocused({ kind: 'dive', id: 'blue-deep', overItsPage: true });
      await press(t, 'Open Blue Hole');
      expect(router.push).toHaveBeenCalledWith('/site/blue');
      expect(router.back).not.toHaveBeenCalled();
    });

    // Kind and id both, since a dive's id and a site's id are two tables' ids: a dive that happens
    // to share its site's id is still not that site's page.
    it('pushes a site’s page from a dive whose id is the same string', async () => {
      const twin = dive({ id: 'blue', siteId: 'blue', siteName: 'Blue Hole', maxDepthM: 18.2 });
      mockUseDives.mockReturnValue(divesState([twin]));
      mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
      const t = await showFocused({ kind: 'dive', id: 'blue', overItsPage: true });
      await press(t, 'Open Blue Hole');
      expect(router.push).toHaveBeenCalledWith('/site/blue');
      expect(router.back).not.toHaveBeenCalled();
    });

    it('goes back from the dive it came from in the sheet, and pushes the others', async () => {
      mockUseDives.mockReturnValue(divesState([blueDeep, blueShallow, split]));
      const t = await showFocused({ kind: 'dive', id: 'blue-deep', overItsPage: true });
      const styles = makeStyles('light');
      const rows = allNodes(t).filter(
        (n) => typeof n.type === 'string' && [n.props?.style].flat(5).includes(styles.diveRow),
      );
      expect(rows).toHaveLength(2);
      for (const row of rows) await fireEvent.press(row);
      expect(router.back).toHaveBeenCalledTimes(1);
      expect((router.push as jest.Mock).mock.calls).toEqual([['/dive/blue-shallow']]);
    });

    it('goes back from the centre’s own sheet', async () => {
      mockUseDiveCenters.mockReturnValue(centresState([centre({ id: 'ponorka', name: 'Ponorka', ...SPLIT })]));
      const t = await showFocused({ kind: 'center', id: 'ponorka', overItsPage: true });
      await press(t, 'Open Ponorka');
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.push).not.toHaveBeenCalled();
    });

    it('goes back from the site’s own sheet, and pushes a neighbour’s page', async () => {
      mockUseDiveSites.mockReturnValue(
        catalogueState([site({ id: 'vis', name: 'Vis', ...BLUE_HOLE }), site({ id: 'bisevo', name: 'Biševo', ...NEXT_BAY })]),
      );
      const t = await showFocused({ kind: 'site', id: 'vis', overItsPage: true });
      await press(t, 'Open Vis');
      await tapMark(t, 'Biševo, dive site');
      await press(t, 'Open Biševo');
      expect(router.back).toHaveBeenCalledTimes(1);
      expect((router.push as jest.Mock).mock.calls).toEqual([['/site/bisevo']]);
    });
  });

  // #27's second review: a map focused on a record but NOT pushed over its page — a dive's
  // map, pointed at its site but sitting over the dive, or a link into a running app — must
  // push that page. Going back would land on the dive (or whatever was showing) and leave the
  // site's page unreachable from its own map.
  describe('a link from a map that is not over that page', () => {
    beforeEach(() => (router.back as jest.Mock).mockClear());

    it('pushes the site’s page from the sheet', async () => {
      mockUseDives.mockReturnValue(divesState([blueDeep, split]));
      mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'blue', name: 'Blue Hole', ...BLUE_HOLE })]));
      const t = await showFocused({ kind: 'site', id: 'blue' });
      await press(t, 'Open Blue Hole');
      expect(router.push).toHaveBeenCalledWith('/site/blue');
      expect(router.back).not.toHaveBeenCalled();
    });

    it('pushes the page of a site the diver has not dived', async () => {
      mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'vis', name: 'Vis', ...BLUE_HOLE })]));
      const t = await showFocused({ kind: 'site', id: 'vis', overItsPage: false });
      await press(t, 'Open Vis');
      expect(router.push).toHaveBeenCalledWith('/site/vis');
      expect(router.back).not.toHaveBeenCalled();
    });
  });

  // The Map tab is a tab: nothing to go back to, and no one place to give directions to.
  it('adds nothing to the Map tab itself', async () => {
    mockUseDives.mockReturnValue(divesState([blueDeep, split]));
    const t = await show();
    expect(textIn(t)).not.toContain('Directions');
    expect(textIn(t)).not.toContain('‹ Back');
    expect(chosenMarks(t)).toEqual([]);
  });
});

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    // Unmounted before the language goes back: `useT` subscribes this screen to i18next's
    // `languageChanged`, so switching while it is mounted is a state update outside `act`.
    await cleanup();
    setActiveLanguage('en');
  });

  /**
   * **Two counts, because one would only prove the key resolved.** Czech's genitive plural is
   * the same word for 2–4 and for 5-and-up — *z vašich 3 ponorů*, *z vašich 30 ponorů* — so the
   * form that has to differ is `one`, which drops the numeral for *jediný* rather than writing
   * the ungrammatical *z vašich 1 ponorů*.
   */
  it('declines the dives-on-no-placed-site sentence rather than interpolating a count into it', async () => {
    mockUseDives.mockReturnValue(divesState([dive({ id: 'a' })]));
    const one = await show();
    expect(textIn(one).join(' ')).toContain('Váš jediný zaznamenaný ponor je na lokalitě, která zatím nemá polohu.');
    await cleanup();

    mockUseDives.mockReturnValue(divesState([dive({ id: 'a' }), dive({ id: 'b' }), dive({ id: 'c' })]));
    const three = await show();
    expect(textIn(three).join(' ')).toContain('Žádný z vašich 3 zaznamenaných ponorů zatím není na lokalitě s polohou.');
    expect(textIn(three).join(' ')).not.toContain('None of your');
  });

  it('says the same no-community-sites sentence to a guest in Czech (#28)', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    const t = await show();
    await press(t, 'Zobrazit komunitní lokality');
    expect(textIn(t).join(' ')).toContain(
      'Zatím tu nejsou žádné komunitní lokality. Lokality přibývají, jak je potápěči přidávají, a další synchronizace je stáhne.',
    );
  });

  it('declines the pinless-sites sentence the same way', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([site({ name: 'Vis' })]));
    const one = await show();
    await press(one, 'Zobrazit komunitní lokality');
    expect(textIn(one).join(' ')).toContain('Jediná potápěčská lokalita v tomto telefonu zatím nemá polohu.');
    await cleanup();

    mockUseDiveSites.mockReturnValue(catalogueState([site({ name: 'Vis' }), site({ name: 'Kotelna' })]));
    const two = await show();
    await press(two, 'Zobrazit komunitní lokality');
    expect(textIn(two).join(' ')).toContain('Žádná z 2 potápěčských lokalit v tomto telefonu zatím nemá polohu.');
  });

  /** The one that used to compose `formatCenterCount`'s phrase — *"z vašich 2 centra"* is what
   * a nominative phrase would have produced, and *center* is the genitive plural it needs. */
  it('declines the pinless-centres sentence, which used to compose a count phrase', async () => {
    mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka' })]));
    const one = await show();
    await press(one, 'Zobrazit potápěčská centra');
    expect(textIn(one).join(' ')).toContain('Vaše jediné centrum zatím nemá polohu.');
    await cleanup();

    mockUseDiveCenters.mockReturnValue(
      centresState([centre({ name: 'Ponorka' }), centre({ name: 'Kotelna' })]),
    );
    const two = await show();
    await press(two, 'Zobrazit potápěčská centra');
    expect(textIn(two).join(' ')).toContain('Žádné z vašich 2 center zatím nemá polohu.');
    expect(textIn(two).join(' ')).not.toContain('2 centra zatím');
  });

  /** The summary line, whose coverage clause is the one M3g left for this task, read on the
   * screen that draws it rather than only through the formatter. */
  it('reads the coverage clause with the noun where Czech can take it', async () => {
    mockUseDives.mockReturnValue(
      divesState([pinned({ id: 'a' }), dive({ id: 'b' }), dive({ id: 'c' })]),
    );
    const t = await show();
    expect(summaryLine(t)).toBe('1 ponor ze 3');
  });

  /** The title and the filter's own six labels, which are this screen's whole chrome. */
  it('names itself and its three switches in Czech', async () => {
    mockUseDives.mockReturnValue(divesState([pinned()]));
    const t = await show();
    expect(textIn(t)).toContain('Mapa');
    expect(await capsuleLabels(t)).toEqual([
      'Skrýt vaše ponory',
      'Zobrazit komunitní lokality',
      'Zobrazit potápěčská centra',
    ]);
  });

  /** The sheet a diver's own place opens, including the directory pill M3f put in it. */
  it('opens a place’s sheet in Czech, with its way to the site’s page', async () => {
    mockUseDives.mockReturnValue(divesState([pinned({ siteId: 'site-a', siteName: 'Vis', maxDepthM: 18.2 })]));
    mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'site-a', name: 'Vis', country: 'HR', latitude: 43.06, longitude: 16.18 })]));
    const t = await show();
    await tapMark(t, 'Vis, 1 ponor');
    expect(textIn(t)).toContain('1 ponor · nejhlubší 18,2 m');
    expect(textIn(t)).toContain('Stránka lokality');
    expect(textIn(t)).toContain('Zavřít');
  });

  /**
   * **This screen's own subscription** (`useT`, src/i18n), and the only thing that proves it is
   * there: nothing is re-rendered by the test, so the repaint can only come from this screen
   * hearing i18next's `languageChanged`. `LanguageSync` is a sibling in the root layout and its
   * state change reaches nobody here — without the hook a diver would change the setting in
   * Settings, come back, and read the old words until something else redrew the screen.
   */
  it('repaints itself when the language changes under it', async () => {
    await cleanup();
    setActiveLanguage('en');
    mockUseDives.mockReturnValue(divesState([pinned()]));
    const t = await show();
    expect(textIn(t)).toContain('Map');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Mapa');
    expect(textIn(t)).not.toContain('Map');
  });

  /**
   * **The marks are kept between renders, and a change of language is a change of them** (review
   * of #85): their spoken labels are worded in the app's language, and nothing they are built
   * from — the dives, the catalogue, the filter — changes when the language does.
   */
  it('re-words its marks when the language changes under it', async () => {
    await cleanup();
    setActiveLanguage('en');
    mockUseDives.mockReturnValue(divesState([pinned(), pinned({ id: 'd2' })]));
    const t = await show();
    expect(markLabels(t)).toEqual(['Blue Hole, 2 dives']);

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(markLabels(t)).toEqual(['Blue Hole, 2 ponory']);
  });
});

// ---------------------------------------------------------------------------------------
// Issue #84 — names beside the marks, and the filter as the legend
// ---------------------------------------------------------------------------------------

/**
 * **The map is handed the same marks while nothing they are built from changes** (review of #85):
 * it places every name beside every mark again whenever its marks change, so a fresh set on every
 * render of this screen was every name re-placed on every render, across the whole community
 * catalogue. Choosing a mark re-renders the screen and changes none of what the marks are built
 * from, so every mark keeps the very coordinate object it was drawn with.
 */
it('hands the map the same marks when nothing they are built from has changed', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  await press(t, 'Show community sites');
  const before = markers(t).map((m) => m.props.coordinate as unknown);
  expect(before).toHaveLength(2);

  await tapMark(t, 'Blue Hole, 1 dive');
  // The screen did re-render: the pressed mark is the chosen one now, its sheet open.
  const halo = makeStyles('light').mapMarkHalo;
  expect(markers(t).filter((m) => m.queryAll((n) => [n.props?.style].flat(5).includes(halo)).length > 0)).toHaveLength(1);
  const after = markers(t).map((m) => m.props.coordinate as unknown);
  expect(after).toHaveLength(2);
  after.forEach((coordinate, i) => expect(coordinate).toBe(before[i]));
});

// The stored choice is read again on every render, as a new list with the same words (#158).
it('hands the map the same marks when the stored layers are the same words', async () => {
  mockUseMapLayers.mockImplementation(() => ({ stored: ['mine', 'community'], resolved: true }));
  mockUseDives.mockReturnValue(divesState([pinned()]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ id: 'vis', name: 'Vis', latitude: 43.5, longitude: 16.43 })]));
  const t = await show();
  const before = markers(t).map((m) => m.props.coordinate as unknown);
  expect(before).toHaveLength(2);
  await tapMark(t, 'Blue Hole, 1 dive');
  markers(t).forEach((m, i) => expect(m.props.coordinate).toBe(before[i]));
});

/**
 * **Each mark is named by its place alone** — the site's or centre's own name, never the spoken
 * label, which also names the kind (*"Blue Hole, 2 dives"*, *"Vis, dive site"*): beside the mark
 * the shape already says the kind. Laid out first, because a map with no size names nothing.
 */
it('names each mark beside it by its place alone', async () => {
  mockUseDives.mockReturnValue(divesState([pinned(), pinned({ id: 'd2' })]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ id: 'vis', name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka', latitude: 43.3, longitude: 16.3 })]));
  const t = await show();
  await press(t, 'Show community sites');
  await press(t, 'Show dive centres');
  const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
  await act(async () => {
    (map!.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  });
  const pill = makeStyles('light').mapLabel;
  const names = markers(t).map((m) =>
    m
      .queryAll((n) => [n.props?.style].flat(5).includes(pill))
      .flatMap((p) => p.queryAll((n) => n.type === 'Text').flatMap((n) => n.children))
      .join(''),
  );
  expect(names.sort()).toEqual(['Blue Hole', 'Ponorka', 'Vis']);
  expect(markLabels(t).sort()).toEqual(['Blue Hole, 2 dives', 'Ponorka, dive centre', 'Vis, dive site']);
});

/** **The filter is the legend**: each switch draws the mark it puts on the map, not a symbol. */
/**
 * **One button for the kinds, and the sheet it opens** (#113, the owner's call; *Show where I am* stands
 * before it since #159): a press opens the sheet with a row per kind — its name, how many there are, and the
 * row outlined while its kind is on. A press on a row switches its kind and leaves the sheet open,
 * so the map behind it changes as the diver goes; *Close* puts it away.
 */
it('opens the sheet of what the map shows from its one button', async () => {
  mockUseDives.mockReturnValue(divesState([pinned(), pinned({ id: 'd2' })]));
  mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ name: 'Vis', latitude: 43.06, longitude: 16.18 })]));
  mockUseDiveCenters.mockReturnValue(centresState([centre({ name: 'Ponorka', latitude: 43.5, longitude: 16.44 })]));
  const t = await show();
  expect(new Set(capsuleButtons(t).map((n) => String(n.props.accessibilityLabel)))).toEqual(new Set(['Search', 'Show where I am', 'Choose what the map shows']));
  expect(textIn(t)).not.toContain('On the map');
  await press(t, 'Choose what the map shows');
  // The sites count every site with a position, the one you have dived included (review of PR
  // #124): the row says what the layer holds, switched on or not.
  expect(textIn(t)).toEqual(expect.arrayContaining(['On the map', 'Your dives', '2 dives', 'Community sites', '2 sites', 'Dive centres', '1 centre']));
  const styles = makeStyles('light');
  const outlined = (await layerRows(t)).map((row) => [row.props.style].flat(5).includes(styles.mapLayerRowOutlined));
  expect(outlined).toEqual([true, false, false]);
  await press(t, 'Show community sites');
  expect((await layerRows(t)).map((row) => [row.props.style].flat(5).includes(styles.mapLayerRowOutlined))).toEqual([true, true, false]);
  expect(markLabels(t)).toContain('Vis, dive site');
  await press(t, 'Close');
  expect(textIn(t)).not.toContain('Your dives');
});

it('shows each kind’s own mark in the layers sheet', async () => {
  mockUseDives.mockReturnValue(divesState([pinned()]));
  const t = await show();
  const styles = makeStyles('light');
  // Your sites' is the map's own count pill (`mapCount`), figure and all, as the canvas draws it.
  const kinds = [styles.mapCount, styles.mapKindDot, styles.mapKindSquare];
  const drawn = (await layerRows(t)).map((b) =>
    kinds.findIndex((k) => b.queryAll((n) => [n.props?.style].flat(5).includes(k)).length > 0),
  );
  expect(drawn).toEqual([0, 1, 2]);
});

// ---------------------------------------------------------------------------------------
// Issue #158 — the first look: the catalogue, where it opens, and the first download
// ---------------------------------------------------------------------------------------

describe('the first look', () => {
  const PRAGUE = { latitude: 50.087, longitude: 14.42 };
  const RED_SEA = { latitude: 27.8, longitude: 33.92 };
  const places = () => [
    site({ id: 'teti', name: 'Teti', latitude: 43.05, longitude: 16.28 }),
    site({ id: 'thistlegorm', name: 'Thistlegorm', latitude: RED_SEA.latitude, longitude: RED_SEA.longitude }),
    site({ id: 'nowhere', name: 'Nowhere' }),
  ];
  const shops = () => [centre({ id: 'kut', name: 'Kut', latitude: 43.06, longitude: 16.19 })];
  const filterRows = async (t: RenderResult) => (await layerRows(t)).map((row) => row.queryAll((n) => n.type === 'Text').flatMap((n) => n.children).join(' | ').replaceAll('\u00A0', ' '));

  beforeEach(() => {
    mockUseMapLayers.mockReturnValue({ stored: null, resolved: true });
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(catalogueState(places()));
    mockUseDiveCenters.mockReturnValue(centresState(shops()));
  });

  it('shows the catalogue to somebody with no dives, and asks for nothing', async () => {
    const t = await show();
    expect(await capsuleSelected(t)).toEqual([true, true, true]);
    expect(markLabels(t)).toContain('Thistlegorm, dive site');
    expect(textIn(t)).not.toContain('No dives logged yet. A dive joins the map at its site’s position.');
    expect([EUROPE_AFRICA, openingView({ width: 2, height: 1 })]).toContainEqual(cameraOf(t));
    expect(mockRequestLocationPermission).not.toHaveBeenCalled();
  });

  it('opens around the diver when Ponor may already know where they are', async () => {
    mockGrantedPosition.mockResolvedValue(PRAGUE);
    const quarry = { latitude: 50.6, longitude: 14.1 };
    mockUseDiveSites.mockReturnValue(catalogueState([...places(), site({ id: 'quarry', name: 'Quarry', ...quarry })]));
    const t = await show();
    expect(cameraOf(t)).toEqual(aroundRegion(PRAGUE, [{ latitude: 43.05, longitude: 16.28 }, RED_SEA, quarry]));
  });

  it('opens on the diver’s own places however far the catalogue reaches', async () => {
    mockUseDives.mockReturnValue(divesState([pinned()]));
    mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, ...places()]));
    const t = await show();
    expect(regionContains(cameraOf(t), HERE)).toBe(true);
    expect(regionContains(cameraOf(t), RED_SEA)).toBe(false);
    expect(mockGrantedPosition).not.toHaveBeenCalled();
  });

  it('draws no map until it knows which kinds the diver left on', async () => {
    mockUseMapLayers.mockReturnValue({ stored: null, resolved: false });
    const t = await show();
    expect(hasMap(t)).toBe(false);
    expect(textIn(t)).not.toContain('No dives logged yet. A dive joins the map at its site’s position.');
  });

  describe('what is switched on', () => {
    it('is what the diver left on, and a word this build cannot draw is nothing', async () => {
      mockUseMapLayers.mockReturnValue({ stored: ['community', 'wrecks'], resolved: true });
      expect(await capsuleSelected(await show())).toEqual([false, true, false]);
    });

    it('is nothing for a diver who switched everything off', async () => {
      mockUseMapLayers.mockReturnValue({ stored: [], resolved: true });
      const t = await show();
      expect(hasMap(t)).toBe(false);
      expect(textIn(t).join(' ')).toContain('Nothing selected.');
    });

    it('is stored with each press', async () => {
      const t = await show();
      await press(t, 'Hide dive centres');
      expect(mockSaveMapLayers).toHaveBeenLastCalledWith(['mine', 'community']);
      await press(t, 'Hide your dives');
      expect(mockSaveMapLayers).toHaveBeenLastCalledWith(['community']);
    });

    it('keeps a press made before the stored choice was read', async () => {
      mockUseMapLayers.mockReturnValue({ stored: null, resolved: false });
      const t = await show();
      await press(t, 'Hide dive centres');
      mockUseMapLayers.mockReturnValue({ stored: ['mine'], resolved: true });
      await t.rerender(<MapScreen />);
      expect(await capsuleSelected(t)).toEqual([true, true, false]);
    });

    it('is not stored from a map about one place', async () => {
      const t = await render(<MapScreen focus={{ kind: 'site', id: 'teti' }} />);
      await act(async () => {});
      await press(t, 'Hide dive centres');
      expect(mockSaveMapLayers).not.toHaveBeenCalled();
    });
  });

  // Review of PR #187: the catalogue is always on now, so *everything drawn* was the whole world.
  it('reaches your dives again from a bay without one, and not the world', async () => {
    mockUseDives.mockReturnValue(divesState([pinned()]));
    mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, site({ id: 'male', name: 'Malé', latitude: 4.2, longitude: 73.5 })]));
    const t = await show();
    await pan(t, { latitude: 42.65, longitude: 18.09, latitudeDelta: 0.1, longitudeDelta: 0.1 });
    await press(t, 'Hide your dives');
    await press(t, 'Show your dives');
    expect(regionContains(cameraOf(t), HERE)).toBe(true);
    expect(cameraOf(t).longitudeDelta).toBeLessThan(5);
  });

  it('opens where it would have while the first places land, though none of them is there', async () => {
    mockGrantedPosition.mockResolvedValue(PRAGUE);
    mockDownload.mockReturnValue('running');
    const t = await show();
    expect(markLabels(t)).toEqual([]);
    expect(cameraOf(t)).toEqual(aroundRegion(PRAGUE, []));
  });

  // Review of #158: the flight to everything drawn ended on the whole world, where centres wait.
  it('stays where it is when the centres are switched on and wait for a closer zoom', async () => {
    mockUseMapLayers.mockReturnValue({ stored: ['mine', 'community'], resolved: true });
    const t = await show();
    const bay = { latitude: 27.8, longitude: 33.92, latitudeDelta: 0.2, longitudeDelta: 0.2 };
    await pan(t, bay);
    await press(t, 'Show dive centres');
    expect(cameraOf(t)).toBe(bay);
  });

  it('still goes to the centres when they are all there is to see', async () => {
    mockUseMapLayers.mockReturnValue({ stored: ['mine'], resolved: true });
    mockUseDives.mockReturnValue(divesState([pinned()]));
    mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE]));
    const t = await show();
    await pan(t, { latitude: 27.8, longitude: 33.92, latitudeDelta: 0.2, longitudeDelta: 0.2 });
    await press(t, 'Show dive centres');
    expect(regionContains(cameraOf(t), { latitude: 43.06, longitude: 16.19 })).toBe(true);
  });

  describe('the line under the title', () => {
    it('leaves the dives out when there are none and something else is on', async () => {
      expect(summaryLine(await show())).toBe('2 of 3 sites · 1 centre');
    });

    it('says there are none when nothing else is on', async () => {
      mockUseMapLayers.mockReturnValue({ stored: ['mine'], resolved: true });
      expect(summaryLine(await show())).toBe('0 dives');
    });

    it('counts a site you have dived as a site', async () => {
      mockUseDives.mockReturnValue(divesState([pinned()]));
      mockUseDiveSites.mockReturnValue(catalogueState([BLUE_HOLE_SITE, ...places().slice(0, 2)]));
      expect(summaryLine(await show())).toBe('1 dive · 3 sites · 1 centre');
    });
  });

  describe('the layers sheet', () => {
    it('says the centres wait for a closer zoom, while the sites are on', async () => {
      const t = await show();
      expect(await filterRows(t)).toEqual(['Your dives | 0 dives', 'Community sites | 2 sites', 'Dive centres | 1 centre · when you zoom in']);
      await press(t, 'Hide community sites');
      expect((await filterRows(t))[2]).toBe('Dive centres | 1 centre');
    });
  });

  describe('while the first download runs', () => {
    const DOWNLOADING = 'Downloading dive sites and centres…';
    const empty = () => {
      mockUseDiveSites.mockReturnValue(catalogueState([]));
      mockUseDiveCenters.mockReturnValue(centresState([]));
    };

    it('stands as a map with nothing on it, and says what is happening', async () => {
      empty();
      mockDownload.mockReturnValue('running');
      const t = await show();
      expect(hasMap(t)).toBe(true);
      expect(summaryLine(t)).toBe(DOWNLOADING);
      expect(textIn(t).join(' ')).not.toContain('No community sites here yet');
    });

    it('counts what has landed, and the camera stays', async () => {
      empty();
      mockDownload.mockReturnValue('running');
      const t = await show();
      const opened = cameraOf(t);
      mockUseDiveSites.mockReturnValue(catalogueState(places().slice(0, 2)));
      await t.rerender(<MapScreen />);
      // The sites come down before the centres: a kind with none yet is not `0 centres`.
      expect(summaryLine(t)).toBe('2 sites · downloading…');
      expect(markers(t).length).toBeGreaterThan(0);
      expect(cameraOf(t)).toBe(opened);
    });

    it('says that it failed, over the map', async () => {
      empty();
      mockDownload.mockReturnValue('failed');
      const t = await show();
      expect(hasMap(t)).toBe(true);
      expect(summaryLine(t)).toBeNull();
      // Found in a browser: with no line what stands under it rose into the capsule.
      expect(allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').mapSummaryRoom))).toHaveLength(1);
      expect(textIn(t)).toContain('Couldn’t download the dive sites and centres just now. Ponor will try again on its own.');
    });

    // #106, pick 2 A: one failure, one answer, wherever it is read.
    it('asks for it again when *Try again* on that card is pressed', async () => {
      empty();
      mockDownload.mockReturnValue('failed');
      const request = jest.spyOn(syncEngine, 'request').mockResolvedValue({ kind: 'failed' });
      try {
        const t = await show();
        expect(request).not.toHaveBeenCalled();
        await press(t, 'Try again');
        expect(request).toHaveBeenCalledTimes(1);
        await waitFor(() => expect(textIn(t)).toContain('Still couldn’t download the dive sites and centres. Try again later. Ponor keeps trying on its own, too.'), { timeout: 4000 });
      } finally {
        request.mockRestore();
      }
    });

    it('is no business of a map that shows only the diver’s dives', async () => {
      empty();
      mockDownload.mockReturnValue('failed');
      mockUseMapLayers.mockReturnValue({ stored: ['mine'], resolved: true });
      const t = await show();
      expect(hasMap(t)).toBe(false);
      expect(textIn(t)).toContain('No dives logged yet. A dive joins the map at its site’s position.');
      expect(textIn(t)).not.toContain('Try again');
    });

    it('says nothing about an empty map before it knows whether one is under way', async () => {
      empty();
      mockDownload.mockReturnValue('unread');
      const t = await show();
      expect(textIn(t).join(' ')).not.toContain('No community sites here yet');
    });

    it('says a catalogue that came down empty is empty', async () => {
      empty();
      const t = await show();
      expect(hasMap(t)).toBe(false);
      expect(textIn(t).join(' ')).toContain('No community sites here yet');
    });

    it('speaks Czech', async () => {
      empty();
      mockDownload.mockReturnValue('running');
      setActiveLanguage('cs');
      try {
        expect(summaryLine(await show())).toBe('Stahuji lokality a centra…');
      } finally {
        await cleanup();
        setActiveLanguage('en');
      }
    });
  });
});

// Issue #159 — where the diver is, and the way back there
// ----------------------------------------------------------------------------

describe('Show where I am', () => {
  const LABEL = 'Show where I am';
  const DAHAB = { latitude: 28.4955, longitude: 34.5178 };
  const FOUND: PositionOutcome = { found: true, ...DAHAB };
  const LIGHTHOUSE = { latitude: 28.4989, longitude: 34.5203 };
  const around = () => aroundRegion(DAHAB, [HERE, LIGHTHOUSE]);

  beforeEach(() => {
    mockFind.mockResolvedValue(FOUND);
    mockUseDives.mockReturnValue(divesState([pinned()]));
    mockUseDiveSites.mockReturnValue(
      catalogueState([BLUE_HOLE_SITE, site({ id: 'lighthouse', name: 'Lighthouse', ...LIGHTHOUSE }), site({ id: 'nowhere', name: 'Nowhere' })]),
    );
  });

  const glyph = (t: RenderResult) => capsuleButtons(t).find((n) => n.props.accessibilityLabel === LABEL);
  const on = (t: RenderResult) => (glyph(t)?.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true;
  const dot = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined)?.props.showsUserLocation as boolean;
  const locate = async (t: RenderResult) => {
    await fireEvent.press(labelled(t, LABEL));
    await act(async () => {});
  };
  const DENIED = 'Location is off for Ponor. Turn it on in the device’s Settings.';

  it('stands before the filter while there is a map, and not without one', async () => {
    const t = await show();
    const labels = () => [...new Set(capsuleButtons(t).map((n) => String(n.props.accessibilityLabel)))];
    expect(labels()).toEqual(['Search', LABEL, 'Choose what the map shows']);
    await press(t, 'Hide your dives');
    expect(hasMap(t)).toBe(false);
    // Nothing to bring anywhere, so a press would do nothing; the filter is how a map comes back,
    // and Search needs none (#160).
    expect(labels()).toEqual(['Search', 'Choose what the map shows']);
  });

  it('a press takes the map around the diver, as it opens there, and draws the dot', async () => {
    const t = await show();
    expect(dot(t)).toBe(false);
    await locate(t);
    expect(cameraOf(t)).toEqual(around());
    expect(dot(t)).toBe(true);
    expect(mockFind).toHaveBeenCalledTimes(1);
  });

  it('turns the ring while the phone looks, and opening the map asks nothing', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    expect(mockFind).not.toHaveBeenCalled();
    const rings = () => allNodes(t).filter((n) => n.props?.testID === 'busy-ring').length;
    expect(rings()).toBe(0);
    await locate(t);
    expect(rings()).toBe(1);
    await act(async () => answer(FOUND));
    expect(rings()).toBe(0);
  });

  it('stands on while the map is on the diver, off once it is moved, and on again back there', async () => {
    const t = await show();
    expect(on(t)).toBe(false);
    await locate(t);
    expect(on(t)).toBe(true);
    const there = around();
    await pan(t, { ...there, latitude: there.latitude + there.latitudeDelta / 4 });
    expect(on(t)).toBe(false);
    expect(dot(t)).toBe(true);
    await pan(t, there);
    expect(on(t)).toBe(true);
    // Closer in on the same spot is no move.
    await pan(t, { ...there, latitudeDelta: there.latitudeDelta / 3, longitudeDelta: there.longitudeDelta / 3 });
    expect(on(t)).toBe(true);
  });

  // A browser asked for less motion lands the map inside the call that sends it, before the fix it was
  // sent to has been drawn (round 1 of the review of PR #208).
  it('stands on when the map lands in the very call that sent it', async () => {
    mockFlights.landAtOnce = true;
    try {
      const t = await show();
      await locate(t);
      expect(cameraOf(t)).toEqual(around());
      expect(on(t)).toBe(true);
    } finally {
      mockFlights.landAtOnce = false;
    }
  });

  it('goes off when a later fix finds the diver elsewhere and the map is left where it is', async () => {
    mockUseMapLayers.mockReturnValue({ stored: ['mine', 'community'], resolved: true });
    const t = await show();
    await locate(t);
    expect(on(t)).toBe(true);
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await locate(t);
    await tapMark(t, 'Lighthouse, dive site');
    await act(async () => answer({ found: true, latitude: 27.3, longitude: 33.9 }));
    expect(cameraOf(t)).toEqual(around());
    expect(on(t)).toBe(false);
  });

  it('does not say the map is on the diver by where they were before a long time away', async () => {
    const t = await show();
    await locate(t);
    mockLocationPermission.mockResolvedValue('granted');
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
    await act(async () => mockReturnToApp());
    now.mockRestore();
    expect(on(t)).toBe(false);
    expect(dot(t)).toBe(true);
    await locate(t);
    expect(on(t)).toBe(true);
  });

  it('stands on when the map opened around the diver', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockUseMapLayers.mockReturnValue({ stored: ['community'], resolved: true });
    mockGrantedPosition.mockResolvedValue(DAHAB);
    mockLocationPermission.mockResolvedValue('granted');
    const t = await show();
    expect(cameraOf(t)).toEqual(around());
    expect(on(t)).toBe(true);
    expect(mockFind).not.toHaveBeenCalled();
  });

  it('goes off with the dot when access is turned off in Settings', async () => {
    const t = await show();
    await locate(t);
    mockLocationPermission.mockResolvedValue('denied');
    await act(async () => mockReturnToApp());
    expect(dot(t)).toBe(false);
    expect(on(t)).toBe(false);
  });

  it.each([
    ['denied', DENIED],
    ['servicesOff', 'Location Services are off for this device.'],
    ['failed', 'Couldn’t find where you are. Try again.'],
  ] as const)('refused as %s, says why and leaves the map where it was', async (reason, sentence) => {
    mockFind.mockResolvedValue({ found: false, reason });
    const t = await show();
    const before = cameraOf(t);
    await locate(t);
    expect(textIn(t)).toContain(sentence);
    expect(cameraOf(t)).toBe(before);
    expect(dot(t)).toBe(false);
    expect(on(t)).toBe(false);
  });

  it('says one refusal at a time, and none after a fix', async () => {
    mockFind.mockResolvedValueOnce({ found: false, reason: 'denied' }).mockResolvedValueOnce({ found: false, reason: 'failed' });
    const t = await show();
    await locate(t);
    await locate(t);
    expect(textIn(t)).not.toContain(DENIED);
    expect(textIn(t)).toContain('Couldn’t find where you are. Try again.');
    await locate(t);
    expect(textIn(t)).not.toContain('Couldn’t find where you are. Try again.');
  });

  it('forgets a refusal when the diver leaves the tab', async () => {
    mockFind.mockResolvedValue({ found: false, reason: 'failed' });
    const t = await show();
    await locate(t);
    await leaveTab();
    expect(textIn(t)).not.toContain('Couldn’t find where you are. Try again.');
  });

  it('closes the open sheet when the map leaves for the diver, and not on a refusal', async () => {
    mockFind.mockResolvedValueOnce({ found: false, reason: 'failed' });
    const t = await show();
    const open = () => allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Blue Hole');
    await tapMark(t, 'Blue Hole, 1 dive');
    expect(open()).toBe(true);
    await locate(t);
    expect(open()).toBe(true);
    await locate(t);
    expect(open()).toBe(false);
  });

  // The first places to land are not the nearest ones: ten reefs off Bali would have shown a diver in
  // Dahab half the world.
  it('does not measure by the sites landed so far while the catalogue is still coming down', async () => {
    mockUseMapLayers.mockReturnValue({ stored: ['community'], resolved: true });
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(
      catalogueState(Array.from({ length: 12 }, (_, i) => site({ name: `Bali ${String(i)}`, latitude: -8.5 + i / 50, longitude: 115.5 }))),
    );
    mockDownload.mockReturnValue('running');
    const t = await show();
    await locate(t);
    expect(cameraOf(t)).toEqual(aroundRegion(DAHAB, []));
  });

  it('pressed while the map still glides from a flick, goes to the diver all the same', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined);
    await act(async () => (map?.props.onRegionChangeStart as () => void)());
    await locate(t);
    await pan(t, { latitude: 42, longitude: 15, latitudeDelta: 1, longitudeDelta: 1 });
    await act(async () => answer(FOUND));
    expect(cameraOf(t)).toEqual(around());
  });

  it('a nudge of the map, or its own resizing, is not the diver going elsewhere', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    const before = cameraOf(t);
    await pan(t, before);
    await locate(t);
    await pan(t, { ...before, latitude: before.latitude + before.latitudeDelta / 50 });
    await act(async () => answer(FOUND));
    expect(cameraOf(t)).toEqual(around());
  });

  it('a place opened while the phone looks keeps its sheet, and the map', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    const before = cameraOf(t);
    await locate(t);
    await tapMark(t, 'Blue Hole, 1 dive');
    await act(async () => answer(FOUND));
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Blue Hole')).toBe(true);
    expect(cameraOf(t)).toEqual(before);
    expect(dot(t)).toBe(true);
  });

  it.each([
    ['its page', 'Open Blue Hole', '/site/s1'],
    ['a new dive there', 'Log a dive at Blue Hole', { pathname: '/dive/new', params: { site: 's1' } }],
  ])('a sheet left for %s while the phone looks is there on the way back', async (_where, pill, href) => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    await tapMark(t, 'Blue Hole, 1 dive');
    await locate(t);
    await fireEvent.press(labelled(t, pill));
    expect(router.push).toHaveBeenCalledWith(href);
    await act(async () => answer(FOUND));
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Close Blue Hole')).toBe(true);
  });

  it('a refusal that comes after the diver left the tab is not waiting when they return', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    await locate(t);
    await leaveTab();
    await act(async () => answer({ found: false, reason: 'failed' }));
    await returnToTab();
    expect(textIn(t)).not.toContain('Couldn’t find where you are. Try again.');
  });

  it('with no site on the device yet, goes to the diver all the same', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    mockUseMapLayers.mockReturnValue({ stored: ['community'], resolved: true });
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    mockDownload.mockReturnValue('running');
    const t = await show();
    await locate(t);
    expect(cameraOf(t)).toEqual(aroundRegion(DAHAB, []));
    expect(on(t)).toBe(true);
  });

  it('the last kind switched off while the phone looks leaves nothing standing on', async () => {
    let answer: (outcome: PositionOutcome) => void = () => {};
    mockFind.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const t = await show();
    await locate(t);
    await press(t, 'Hide your dives');
    expect(hasMap(t)).toBe(false);
    await act(async () => answer(FOUND));
    await press(t, 'Show your dives');
    expect(regionContains(cameraOf(t), HERE)).toBe(true);
    expect(dot(t)).toBe(true);
    expect(on(t)).toBe(false);
  });

  it('is on a map opened from a place’s page too, and leaves Directions there', async () => {
    const t = await render(<MapScreen focus={{ kind: 'site', id: 'lighthouse' }} />);
    await act(async () => {});
    await locate(t);
    expect(cameraOf(t)).toEqual(around());
    expect(textIn(t)).toContain('Directions');
  });
});

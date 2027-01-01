import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { BackHandler, Keyboard, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchCenters, searchCentersNear } from '../cloud/searchCenters';
import { searchSites, searchSitesNear } from '../cloud/searchSites';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSiteRead } from '../db/useDiveSite';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { type Dive, type DiveCenter, type DiveRegion, type DiveSite } from '../domain/types';
import { LIVE_SEARCH_DELAY_MS } from '../hooks/useCatalogueSupplement';
import { usePickerLocation, type PickerLocation } from '../hooks/usePickerLocation';
import { setActiveLanguage } from '../i18n';
import {
  clearPlacePick,
  completePlacePick,
  forgetPlacePick,
  placePickRequest,
  type PlacePickRequest,
} from '../navigation/placePick';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import PlacePickerScreen from './PlacePickerScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// Jest's own window, which a test may make smaller (`windowIs`).
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 750, height: 1334, scale: 2, fontScale: 1 })),
}));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../db/useDiveSite', () => ({ useDiveSiteRead: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ token: 'tok' })),
  // Inert: a test that needs the page to regain focus calls the registered effect itself.
  useFocusEffect: jest.fn(),
  // The picker on screen; a test that pushes a page over it says when it is not.
  useIsFocused: jest.fn(() => true),
}));
// The hand-back registry at its own seam: its suite proves what completing and forgetting do to
// the form and the stack. What is left for this file is which of the three the page calls, when,
// and with what.
jest.mock('../navigation/placePick', () => ({
  placePickRequest: jest.fn(),
  clearPlacePick: jest.fn(),
  completePlacePick: jest.fn(),
  forgetPlacePick: jest.fn(),
  firstParam: jest.requireActual('../navigation/placePick').firstParam,
}));
// Where the diver is, at the hook's own seam: its suite proves when it reads, asks and re-reads
// (`usePickerLocation.test.tsx`). What is left for this file is what the page draws for each of
// its answers, and which of its two acts a press calls. Each test says its answer (`located`).
jest.mock('../hooks/usePickerLocation', () => ({ usePickerLocation: jest.fn() }));
// How the first download is going, and the engine the notice asks: each has a suite of its own.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
// The online supplement's two halves, mocked where `DiveSitesScreen.test.tsx` mocks them: the
// RPC clients (whose own suites prove what they ask) and the catalogue writers.
jest.mock('../cloud/searchSites', () => ({
  searchSites: jest.fn(async () => []),
  searchSitesNear: jest.fn(async () => []),
}));
jest.mock('../cloud/searchCenters', () => ({
  searchCenters: jest.fn(async () => []),
  searchCentersNear: jest.fn(async () => []),
}));
jest.mock('../db/catalogue', () => ({
  applyPulledDiveSites: jest.fn(async () => []),
  applyPulledDiveCenters: jest.fn(async () => []),
}));
jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));

const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockDownload = useCatalogueDownload as jest.MockedFunction<typeof useCatalogueDownload>;
const mockUseDiveRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;
const mockUseDiveSiteRead = useDiveSiteRead as jest.MockedFunction<typeof useDiveSiteRead>;
const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;
const mockClear = clearPlacePick as jest.MockedFunction<typeof clearPlacePick>;
const mockForget = forgetPlacePick as jest.MockedFunction<typeof forgetPlacePick>;
const mockUsePickerLocation = usePickerLocation as jest.MockedFunction<typeof usePickerLocation>;
const mockAsk = jest.fn();
const mockOpenSettings = jest.fn();
const mockRecheck = jest.fn();
const mockSearchSites = searchSites as jest.MockedFunction<typeof searchSites>;
const mockSearchSitesNear = searchSitesNear as jest.MockedFunction<typeof searchSitesNear>;
const mockSearchCenters = searchCenters as jest.MockedFunction<typeof searchCenters>;
const mockSearchCentersNear = searchCentersNear as jest.MockedFunction<typeof searchCentersNear>;
const mockFocusEffect = useFocusEffect as jest.MockedFunction<typeof useFocusEffect>;
const actualPlacePick = jest.requireActual<typeof import('../navigation/placePick')>('../navigation/placePick');
const mockParams = useLocalSearchParams as jest.Mock;

const styles = makeStyles('light');
const theme = themeFor('light');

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

const noDive = { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null };

const request = (over: Partial<PlacePickRequest> = {}): PlacePickRequest => ({
  kind: 'site',
  selected: null,
  dive: noDive,
  onPick: jest.fn(),
  onClear: jest.fn(),
  ...over,
});

const signedIn = () =>
  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });

/** A promise the test settles by hand — the server's answer about a fix, held in flight. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** Lets the server's answer about the fix come back (the supplement asks on a timer). */
async function settleNearby() {
  await act(async () => {});
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

/** What `usePickerLocation` answers from now on: the state, and its two acts as spies. */
function located(location: PickerLocation) {
  mockUsePickerLocation.mockReturnValue({ location, ask: mockAsk, openSettings: mockOpenSettings, recheck: mockRecheck });
}

/** The fix every test with a position has: a point in the Adriatic, where the near places below are. */
const FIX = { latitude: 43, longitude: 16 };

const MAP_ROW = 'Choose on the map';
const ASK_ROW = 'Places near you';

const RED_SEA: DiveRegion = {
  id: 'r-red',
  name: 'Red Sea',
  countries: ['EG'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  jest.clearAllMocks();
  mockUseDiveSites.mockReturnValue(sitesState([]));
  mockUseDiveRegions.mockReturnValue({
    regions: [RED_SEA],
    byId: new Map([[RED_SEA.id, RED_SEA]]),
    resolved: true,
    error: undefined,
  });
  // The centre picker reads the dive's one site by id (#36), and has its answer at once unless a test
  // says it is still out. It answers from whatever sites the test handed `mockUseDiveSites`, read
  // without calling it, so a test can still say the centre page never reads the sites table.
  mockUseDiveSiteRead.mockImplementation((id) => ({
    site: mockUseDiveSites.getMockImplementation()?.().sites.find((s) => s.id === id) ?? null,
    resolved: true,
  }));
  mockUseDiveCenters.mockReturnValue(centersState([]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseUnitSystem.mockReturnValue('metric');
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockRequest.mockReturnValue(request());
  mockSearchSites.mockResolvedValue([]);
  mockSearchSitesNear.mockResolvedValue([]);
  mockSearchCenters.mockResolvedValue([]);
  mockSearchCentersNear.mockResolvedValue([]);
  // The permission read still out: the page draws no near slot yet. A test about the slot says
  // which answer it is about.
  located({ state: 'reading' });
});

// --- Reading what was drawn ---------------------------------------------------------------------

type Node = NonNullable<RenderResult['root']>;

function allNodes(t: RenderResult): Node[] {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function stylesOf(node: Node): unknown[] {
  return [node.props?.style].flat(Infinity);
}

function hosts(t: RenderResult, style: object): Node[] {
  return allNodes(t).filter((n) => typeof n.type === 'string' && stylesOf(n).includes(style));
}

/** Every string under a node, in reading order — so a nested `Text` reads as one line. */
function textOf(node: Node): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

const groupTitles = (t: RenderResult) => hosts(t, styles.pickerGroupTitle).map(textOf);
const rowNames = (t: RenderResult) => hosts(t, styles.pickerRowName).map(textOf);

/** The pressable row whose name is `name`. */
function rowFor(t: RenderResult, name: string): Node {
  const row = hosts(t, styles.pickerRow).find((n) =>
    n.queryAll((c) => stylesOf(c).includes(styles.pickerRowName)).some((c) => textOf(c) === name),
  );
  if (row === undefined) throw new Error(`the picker drew no row named ${name}`);
  return row;
}

function within(row: Node, style: object): string | undefined {
  const node = row.queryAll((c) => typeof c.type === 'string' && stylesOf(c).includes(style))[0];
  return node === undefined ? undefined : textOf(node);
}

const metaOf = (row: Node) => within(row, styles.pickerRowMeta);

/** The SF Symbol names drawn inside a node (a real `SymbolView` resolves to `SymbolModule`). */
function symbolsIn(node: Node): string[] {
  return node
    .queryAll((c) => typeof c.type === 'string' && c.type.includes('SymbolModule'))
    .map((c) => String(c.props.name));
}

function labelled(t: RenderResult, label: string): Node {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`the picker rendered nothing labelled ${label}`);
  return node;
}

function textNode(t: RenderResult, text: string): Node {
  const node = allNodes(t).find((n) => n.type === 'Text' && textOf(n) === text);
  if (node === undefined) throw new Error(`the picker rendered no text ${text}`);
  return node;
}

/** The turning rings inside a control (#153): an act on its way shows on the control that was pressed. */
const ringsIn = (node: Node): Node[] => node.queryAll((n) => n.props?.testID === 'busy-ring');

/** The list's short action row reading `text`: *Choose on the map* or *Show all N* (#161). */
function actionRow(t: RenderResult, text: string): Node {
  const row = hosts(t, styles.pickerActionRowShort).find((n) => textOf(n) === text);
  if (row === undefined) throw new Error(`the picker drew no action row reading ${text}`);
  return row;
}

/** The order the page reads in, top to bottom: every string drawn, so a heading, a sentence and
 * a row's name can be placed against each other. */
const before = (t: RenderResult, upper: string, lower: string): boolean => {
  const text = textIn(t);
  return text.includes(upper) && text.includes(lower) && text.indexOf(upper) < text.indexOf(lower);
};

const notes = (t: RenderResult) => hosts(t, styles.pickerNoteText).map(textOf);

/** The place's card standing over the list (#161), or undefined while none is open. */
const cardIn = (t: RenderResult): Node | undefined => hosts(t, styles.mapPickCard)[0];

function card(t: RenderResult): Node {
  const found = cardIn(t);
  if (found === undefined) throw new Error('the picker shows no card');
  return found;
}

/** The dimmed list under an open card: the scrim a press on which shuts it. */
const scrimIn = (t: RenderResult): Node | undefined => hosts(t, styles.pickerCardScrim)[0];

const showSite = () => render(<PlacePickerScreen kind="site" />);
const showCenter = () => render(<PlacePickerScreen kind="center" />);

async function type(t: RenderResult, text: string, field = 'Search sites') {
  await fireEvent.changeText(labelled(t, field), text);
}

/** Presses what reads `text` — a row where the *Selected* card over the list names the same place,
 * because the card's name is not a control (#156). */
async function press(t: RenderResult, text: string) {
  const held = hosts(t, styles.pickerSelectedName);
  const node = allNodes(t).find((n) => n.type === 'Text' && textOf(n) === text && !held.includes(n));
  await fireEvent.press(node ?? textNode(t, text));
}

// --- Opening ------------------------------------------------------------------------------------

it('opens with Dived here, most recently dived first, and the search focused', async () => {
  mockUseDiveSites.mockReturnValue(
    sitesState([site({ id: 's-a', name: 'Alpha' }), site({ id: 's-b', name: 'Bravo' }), site({ id: 's-c', name: 'Charlie' })]),
  );
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-a', date: '2026-01-10' }),
      dive({ siteId: 's-b', date: '2026-05-18' }),
      // Charlie is in the catalogue and never dived.
    ]),
  );
  const t = await showSite();
  expect(textIn(t)).toContain('Choose a site');
  expect(groupTitles(t)).toEqual(['Dived here']);
  expect(rowNames(t)).toEqual([MAP_ROW, 'Bravo', 'Alpha']);
  expect(labelled(t, 'Search sites').props.autoFocus).toBe(true);
  // What is typed can become a new place's name: a capital on its first letter only.
  expect(labelled(t, 'Search sites').props.autoCapitalize).toBe('sentences');
});

// #161: the list is the page. Both pills went — *Near me* to the near slot, *Map* to the list's
// first row and a page of its own.
it('has no pills: neither Near me nor Map', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha', latitude: 43.01, longitude: 16 })]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  located({ state: 'on', fix: FIX });
  const t = await showSite();
  await settleNearby();
  expect(textIn(t)).not.toContain('Near me');
  expect(textIn(t)).not.toContain('Map');
  expect(t.queryByRole('button', { name: 'Near me' })).toBeNull();
  expect(t.queryByRole('button', { name: 'Map' })).toBeNull();
});

it('opens with Choose on the map first, which pushes the map page with the token once', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  located({ state: 'ask' });
  const t = await showSite();
  expect(rowNames(t)[0]).toBe(MAP_ROW);
  // A short row in ink, its map glyph trailing.
  expect(symbolsIn(actionRow(t, MAP_ROW))).toEqual(['map']);
  expect(within(actionRow(t, MAP_ROW), styles.pickerRowName)).toBe(MAP_ROW);
  await press(t, MAP_ROW);
  await press(t, MAP_ROW);
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/pick/site/map', params: { token: 'tok' } });
  expect(mockComplete).not.toHaveBeenCalled();
});

it('the centre picker’s map row pushes /pick/center/map', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await press(t, MAP_ROW);
  expect(router.push).toHaveBeenCalledWith({ pathname: '/pick/center/map', params: { token: 'tok' } });
});

// The form's rule (DiveFormScreen.tsx's `history`) carried to the picker: the dive under edit is
// not history. Fixing a dive paired with the wrong site — its only dive there — must not find that
// site under Dived here, counted from the very pairing being undone.
it('editing a dive leaves that dive out of Dived here and its counts', async () => {
  mockUseDiveSites.mockReturnValue(
    sitesState([site({ id: 's-a', name: 'Alpha' }), site({ id: 's-wrong', name: 'Wrong Reef' })]),
  );
  mockUseDives.mockReturnValue(
    divesState([
      dive({ id: 'd-edit', siteId: 's-wrong', date: '2026-09-01' }),
      dive({ id: 'd-a1', siteId: 's-a', date: '2026-01-10' }),
      dive({ id: 'd-a2', siteId: 's-a', date: '2026-05-18' }),
    ]),
  );
  mockRequest.mockReturnValue(
    request({ selected: { id: 's-wrong', name: 'Wrong Reef' }, dive: { ...noDive, siteId: 's-wrong', diveId: 'd-edit' } }),
  );
  const t = await showSite();
  expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha']);
  expect(metaOf(rowFor(t, 'Alpha'))).toBe('2 dives · last 18 May 2026');
  // What the dive holds now is still said, on the Selected card.
  expect(selectedCard(t)).toEqual(['Wrong Reef', 'Selected', 'Clear']);
});

it('editing a dive still counts the others at its site', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
  mockUseDives.mockReturnValue(
    divesState([
      dive({ id: 'd-a1', siteId: 's-a', date: '2026-01-10' }),
      dive({ id: 'd-edit', siteId: 's-a', date: '2026-09-01' }),
    ]),
  );
  mockRequest.mockReturnValue(request({ dive: { ...noDive, siteId: 's-a', diveId: 'd-edit' } }));
  const t = await showSite();
  expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha']);
  expect(metaOf(rowFor(t, 'Alpha'))).toBe('1 dive · last 10 Jan 2026');
});

/**
 * **Until the first download is done, the phone cannot say what there is** (#106). After one that had failed
 * the page said *Nothing within 50 km.* of a phone that held no place at all, and a name typed into it found
 * nothing but *Create*, which is how a second Blue Hole gets made. It says what the Map says, over the rows.
 */
describe('before the whole catalogue has been here once (#106)', () => {
  const DOWNLOADING = 'Downloading dive sites and centres…';
  const FAILED = 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.';
  const LOOKING = 'Looking for places within 50 km…';
  afterEach(() => {
    mockDownload.mockReturnValue('done');
    (syncEngine.request as jest.Mock).mockReset();
  });

  it.each([['site', showSite, 'Search sites'], ['centre', showCenter, 'Search centres']] as const)('says on the %s page that it is on its way, and goes on saying so over what is typed', async (_kind, open, field) => {
    mockDownload.mockReturnValue('running');
    located({ state: 'ask' });
    const t = await open();
    expect(notes(t)).toEqual([DOWNLOADING]);
    expect(before(t, DOWNLOADING, MAP_ROW)).toBe(true);
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW]);
    await type(t, 'Blue Hole', field);
    expect(notes(t)).toEqual([DOWNLOADING]);
    expect(rowNames(t)).toEqual(['Create “Blue Hole”']);
  });

  it('goes on looking near the diver until it is over, and only then says there is nothing', async () => {
    mockDownload.mockReturnValue('running');
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    expect(notes(t)).toEqual([DOWNLOADING, LOOKING]);
    mockDownload.mockReturnValue('done');
    await t.rerender(<PlacePickerScreen kind="site" />);
    expect(notes(t)).toEqual(['Nothing within 50 km.']);
  });

  it.each([['site', showSite], ['centre', showCenter]] as const)('says on the %s page that it failed, and asks again when pressed', async (_kind, open) => {
    mockDownload.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockResolvedValue({ kind: 'failed' });
    located({ state: 'ask' });
    const t = await open();
    expect(textIn(t)).toContain(FAILED);
    expect(before(t, FAILED, MAP_ROW)).toBe(true);
    // Nothing between the search field and the card brings a gap of its own.
    expect(hosts(t, styles.downloadNoticeLeading)).toHaveLength(1);
    expect(notes(t)).toEqual([]);
    expect(syncEngine.request).not.toHaveBeenCalled();
    await fireEvent.press(labelled(t, 'Try again'));
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
  });

  it('keeps the card over a typed name, where *Create* is the only row', async () => {
    mockDownload.mockReturnValue('failed');
    located({ state: 'ask' });
    const t = await showSite();
    await type(t, 'Blue Hole');
    expect(textIn(t)).toContain(FAILED);
    expect(rowNames(t)).toEqual(['Create “Blue Hole”']);
  });

  // The server can still answer for the places near a diver: the signal may be back before the next try.
  it('leaves *Near you* out once the server found nothing, and keeps it for what it did find', async () => {
    mockDownload.mockReturnValue('failed');
    const asked = deferred<Awaited<ReturnType<typeof searchSitesNear>>>();
    mockSearchSitesNear.mockReturnValue(asked.promise);
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    expect(notes(t)).toEqual([LOOKING]);
    await act(async () => asked.resolve([]));
    await settleNearby();
    expect(groupTitles(t)).toEqual([]);
    expect(notes(t)).toEqual([]);
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Near', latitude: FIX.latitude, longitude: FIX.longitude })]));
    await t.rerender(<PlacePickerScreen kind="site" />);
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(textIn(t)).toContain(FAILED);
  });

  it('says neither before it knows whether one is under way', async () => {
    mockDownload.mockReturnValue('unread');
    located({ state: 'ask' });
    const t = await showSite();
    expect(notes(t)).toEqual([]);
    expect(textIn(t)).not.toContain(FAILED);
  });

  it.each(['running', 'failed'] as const)('says only that the catalogue cannot be read when it cannot (%s)', async (state) => {
    mockDownload.mockReturnValue(state);
    mockUseDiveSites.mockReturnValue({ ...sitesState([]), error: new Error('nope') });
    located({ state: 'ask' });
    const t = await showSite();
    expect(notes(t)).toEqual([catalogueUnreadable()]);
    expect(textIn(t)).not.toContain(FAILED);
  });
});

// #260. A list handed fewer rows after a scroll stays scrolled, so it opened at its end; and in a browser the
// jump that follows is a scroll, which dismisses the keyboard: the first letter landed and the rest went
// nowhere. Jest cannot scroll, and sees the one thing that prevents it: a new word, a new list.
it.each([
  ['sites', showSite, 'Search sites'],
  ['centres', showCenter, 'Search centres'],
] as const)('gives every word a list of %s of its own, and keeps it while the word is the same', async (_, show, field) => {
  located({ state: 'ask' });
  const t = await show();
  const list = () => {
    const node = allNodes(t).find((n) => n.props?.keyboardDismissMode !== undefined);
    if (!node) throw new Error('no list');
    return node;
  };
  const whole = list();
  await type(t, ' ', field);
  expect(list()).toBe(whole);
  await type(t, 'b', field);
  const found = list();
  expect(found).not.toBe(whole);
  await type(t, 'b ', field);
  expect(list()).toBe(found);
  await type(t, 'ba', field);
  expect(list()).not.toBe(found);
});

// A new diver opened a page holding a title, a search and a pill and nothing else — no row, no
// sentence, nothing saying that typing is the way in. One muted line says it, and only there. The
// row that asks for the position is not a place, so it does not count as something listed (#161).
describe('the prompt', () => {
  const SITE_PROMPT = 'Type a name to find a site or create one.';
  const CENTRE_PROMPT = 'Type a name to find a centre or create one.';

  it('stands above the rows for a diver with nothing to list, and goes once a name is typed', async () => {
    located({ state: 'ask' });
    const t = await showSite();
    expect(notes(t)).toEqual([SITE_PROMPT]);
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW]);
    expect(before(t, SITE_PROMPT, MAP_ROW)).toBe(true);
    await type(t, 'Vis');
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    expect(rowNames(t)).toEqual(['Create “Vis”']);
  });

  it('is not shown once Dived here lists something', async () => {
    located({ state: 'ask' });
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a', date: '2026-01-10' })]));
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW, 'Alpha']);
    expect(textIn(t)).not.toContain(SITE_PROMPT);
  });

  // With access the slot is Near you's: its rows, its Looking line, or *Nothing within 50 km.*
  it('is not shown while Near you looks or once it has answered', async () => {
    located({ state: 'locating' });
    const looking = await showSite();
    expect(textIn(looking)).not.toContain(SITE_PROMPT);
    await looking.unmount();
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    expect(textIn(t)).toContain('Nothing within 50 km.');
  });

  // A read that has not answered states nothing — the dived rows, or the places near the diver,
  // may be a moment away.
  it('says nothing before the logbook, the catalogue and the permission have answered', async () => {
    located({ state: 'ask' });
    mockUseDives.mockReturnValue({ ...divesState([]), resolved: false });
    const t = await showSite();
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    await t.unmount();
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(sitesState([], { resolved: false }));
    const again = await showSite();
    expect(textIn(again)).not.toContain(SITE_PROMPT);
    await again.unmount();
    mockUseDiveSites.mockReturnValue(sitesState([]));
    located({ state: 'reading' });
    const reading = await showSite();
    expect(textIn(reading)).not.toContain(SITE_PROMPT);
  });

  // The centre picker says it in its own words, and stands alone as the site picker's does: no row
  // empties the field (#145). The card does, and only while the field holds a centre (#156).
  it('in the centre picker, stands alone', async () => {
    located({ state: 'ask' });
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await showCenter();
    expect(notes(t)).toEqual([CENTRE_PROMPT]);
    expect(groupTitles(t)).toEqual([]);
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW]);
    await type(t, 'Ponorka', 'Search centres');
    expect(textIn(t)).not.toContain(CENTRE_PROMPT);
  });
});

/** What the *Selected* card over the search reads, in order (#156). */
function selectedCard(t: RenderResult): string[] {
  const card = hosts(t, styles.pickerSelected)[0];
  return card ? card.queryAll((n) => n.type === 'Text').map(textOf) : [];
}

it('shows the held place on a card over the search, and checks its row', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' }), site({ id: 's-b', name: 'Bravo' })]));
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-a', date: '2026-01-10', maxDepthM: 20 }),
      dive({ siteId: 's-b', date: '2026-05-18', maxDepthM: 30 }),
    ]),
  );
  const t = await showSite();

  expect(selectedCard(t)).toEqual(['Bravo', 'Selected', 'Clear']);

  const bravo = rowFor(t, 'Bravo');
  expect(symbolsIn(bravo)).toEqual(['checkmark']);
  expect(within(bravo, styles.pickerRowFigure)).toBeUndefined();
  expect(bravo.props.accessibilityState).toMatchObject({ selected: true });

  const alpha = rowFor(t, 'Alpha');
  expect(symbolsIn(alpha)).toEqual([]);
  expect(within(alpha, styles.pickerRowFigure)).toBe('20.0 m');
  expect(alpha.props.accessibilityState).toMatchObject({ selected: false });
});

// The line under the name says where the place lives, as the form's row under its own name does.
it('says the held place’s country on the card, or that a guest’s own is on this phone only', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-b', name: 'Bravo', country: 'HR' })]));
  expect(selectedCard(await showSite())).toEqual(['Bravo', 'Selected · HR', 'Clear']);
  await cleanup();

  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-b', name: 'Bravo', country: 'HR', dirty: true })]));
  expect(selectedCard(await showSite())).toEqual(['Bravo', 'Selected · on this phone only', 'Clear']);
  await cleanup();

  // A row with no name is still a place, and one this device does not hold still has its name.
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: '' } }));
  mockUseDiveSites.mockReturnValue(sitesState([]));
  expect(selectedCard(await showSite())).toEqual(['Unnamed site', 'Selected', 'Clear']);
});

it('draws no card while the field holds nothing', async () => {
  const t = await showSite();
  expect(selectedCard(t)).toEqual([]);
  expect(textIn(t)).not.toContain('Clear');
});

// #156: the field is emptied here, not on the form's row.
it('Clear on the card empties the field and closes the picker, without a pick', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
  const t = await showSite();
  // A listener hears what is cleared: the word alone could be the search's.
  await fireEvent.press(labelled(t, 'Clear the site'));
  expect(mockClear).toHaveBeenCalledTimes(1);
  expect(mockClear).toHaveBeenCalledWith('tok', 1);
  expect(mockComplete).not.toHaveBeenCalled();
});

// Over a tall keyboard and at a large text size the card would push the search under the keyboard, so
// there it stands under the search, the first thing in the list, and leaves the room to what is typed.
describe('the card on a screen with little room', () => {
  const windowIs = (height: number, fontScale: number) =>
    (useWindowDimensions as jest.Mock).mockReturnValue({ width: 375, height, scale: 2, fontScale });
  const roomy = { width: 750, height: 1334, scale: 2, fontScale: 1 };
  afterEach(() => (useWindowDimensions as jest.Mock).mockReturnValue(roomy));

  /** *card* and *search* in the order the page draws them. */
  const order = (t: RenderResult): string[] =>
    (t.root ? t.root.queryAll(() => true) : []).flatMap((n) => {
      if (n.type === 'TextInput') return ['search'];
      const style = StyleSheet.flatten(n.props.style) as { borderWidth?: number } | undefined;
      return style?.borderWidth === 1 && n.queryAll((c) => c.children.includes('Selected')).length > 0 ? ['card'] : [];
    });

  it.each([
    ['a tall phone at the usual text size', 812, 1, ['card', 'search']],
    ['an iPhone SE at the usual text size', 667, 1, ['card', 'search']],
    ['a tall phone at the largest ordinary text', 812, 1.353, ['card', 'search']],
    ['an iPhone SE at the largest ordinary text', 667, 1.353, ['search', 'card']],
    ['a tall phone at an accessibility text size', 812, 2.143, ['search', 'card']],
  ])('on %s', async (_, height, fontScale, expected) => {
    windowIs(height, fontScale);
    mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
    const t = await showSite();
    expect(order(t)).toEqual(expected);
    await fireEvent.press(labelled(t, 'Clear the site'));
    expect(mockClear).toHaveBeenCalledWith('tok', 1);
  });

  // In a browser the window's height shrinks as the keyboard opens, so the card would move under the
  // diver's finger; and the browser brings a focused field into view by itself.
  it('stays over the search in a browser, whatever the height', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      windowIs(664, 1);
      mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
      const t = await showSite();
      expect(order(t)).toEqual(['card', 'search']);
      windowIs(370, 1);
      await type(t, 'vis');
      expect(order(t)).toEqual(['card', 'search']);
    } finally {
      os.restore();
    }
  });

  it('gives its place under the search to what is typed, and comes back', async () => {
    windowIs(667, 2.143);
    mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
    const t = await showSite();
    await type(t, 'vis');
    expect(order(t)).toEqual(['search']);
    await type(t, '');
    expect(order(t)).toEqual(['search', 'card']);
  });
});

// It stays while the diver types: typing must not take away the way to empty the field.
it('keeps the card while something is typed', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
  const t = await showSite();
  await type(t, 'vis');
  expect(selectedCard(t)).toEqual(['Bravo', 'Selected', 'Clear']);
});

// A value carried from a dive that names its place without pairing it (#161, found on the
// simulator): the row its dive is counted under is checked, as a paired value's row is.
it('checks the row a name-only value names, the one its dive is counted under', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: null, name: 'Bravo' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' }), site({ id: 's-b', name: 'Bravo' })]));
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-a', date: '2026-01-10' }),
      dive({ siteId: null, siteName: 'bravo', date: '2026-05-18' }),
    ]),
  );
  const t = await showSite();
  expect(symbolsIn(rowFor(t, 'Bravo'))).toEqual(['checkmark']);
  expect(rowFor(t, 'Bravo').props.accessibilityState).toMatchObject({ selected: true });
  expect(symbolsIn(rowFor(t, 'Alpha'))).toEqual([]);
});

// --- Typing: the five defects of #19 ---------------------------------------------------------------

it('a catalogue site nobody has dived is listed when its name is typed', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Kotelna', country: 'CZ' })]));
  const t = await showSite();
  expect(rowNames(t)).toEqual([MAP_ROW]);
  await type(t, 'kot');
  expect(groupTitles(t)).toEqual(['Other sites · 1']);
  expect(rowNames(t)).toEqual(['Kotelna', 'Create “kot”']);
});

it('typing an existing site’s full name lists it above Create, and picking it completes with its id', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' })]));
  const t = await showSite();
  await type(t, 'Vis');
  expect(rowNames(t)).toEqual(['Vis', 'Create “Vis”']);
  await press(t, 'Vis');
  await press(t, 'Use this site');
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 1);
  expect(router.push).not.toHaveBeenCalled();
});

// #31: a diver who knows the place as *Stone Gate* finds *Kamena vrata*, and the row says why —
// otherwise a row named nothing like what was typed reads as a wrong answer.
it('shows a site found by its other name, saying so', async () => {
  mockUseDiveSites.mockReturnValue(
    sitesState([site({ id: 's-kv', name: 'Kamena vrata', altNames: ['Stone Gate'] }), site({ name: 'Vis' })]),
  );
  const t = await showSite();
  await type(t, 'stone');
  expect(groupTitles(t)).toEqual(['Other sites · 1']);
  expect(rowNames(t)).toEqual(['Kamena vrata', 'Create “stone”']);
  expect(metaOf(rowFor(t, 'Kamena vrata'))).toBe('also called Stone Gate · community');
});

it('a site created on this phone moments ago is found and reads in review (#54)', async () => {
  signedIn();
  const t = await showSite();
  // The live read after the create page's write: the row is local and waiting to go up. A live
  // read re-renders the component that holds it, so the swapped mock is delivered by a re-render.
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-new', name: 'Nová stěna', dirty: true, createdBy: 'me', status: 'pending' })]));
  await t.rerender(<PlacePickerScreen kind="site" />);
  await type(t, 'nova');
  expect(rowNames(t)).toEqual(['Nová stěna', 'Create “nova”']);
  expect(metaOf(rowFor(t, 'Nová stěna'))).toBe('in review');
});

it('a row’s meta and figure', async () => {
  signedIn();
  mockUseDiveSites.mockReturnValue(
    sitesState([
      site({ id: 's-dived', name: 'Divers Bay', country: 'HR' }),
      site({ id: 's-comm', name: 'Divoká skála', country: 'HR', createdBy: 'someone' }),
    ]),
  );
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-dived', date: '2026-02-01', maxDepthM: 20 }),
      dive({ siteId: 's-dived', date: '2026-05-18', maxDepthM: 34.6 }),
      dive({ siteId: 's-dived', date: '2026-04-01', maxDepthM: 12 }),
      dive({ siteId: 's-dived', date: '2026-03-01' }),
    ]),
  );
  const t = await showSite();
  const dived = rowFor(t, 'Divers Bay');
  expect(metaOf(dived)).toBe('4 dives · last 18 May 2026');
  expect(within(dived, styles.pickerRowFigure)).toBe('34.6 m');
  // An aggregate takes no band colour (§0.6): the figure is drawn in ink and nothing else.
  expect(styles.pickerRowFigure.color).toBe(theme.fg);
  const [figure] = dived.queryAll((c) => typeof c.type === 'string' && stylesOf(c).includes(styles.pickerRowFigure));
  expect(figure && stylesOf(figure)).toEqual([styles.pickerRowFigure]);

  await type(t, 'div');
  expect(metaOf(rowFor(t, 'Divoká skála'))).toBe('community · HR');

  // A guest's own row: nothing will push it until they sign in.
  await cleanup();
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Moje lom', dirty: true })]));
  const guest = await showSite();
  await type(guest, 'moje');
  expect(metaOf(rowFor(guest, 'Moje lom'))).toBe('on this phone only · not shared yet');
});

// --- Marks and regions (#93) ---------------------------------------------------------------------

/**
 * Strip 5 and strip 8, wired: the page hands `pickerGroups` the region list, so typing a region's
 * name finds the places in it after the name matches, and a row says research's mark after where it
 * came from. The ranking itself is `placePicker.test.ts`'.
 */
it('finds places by their region’s name and says which are unconfirmed', async () => {
  mockUseDiveSites.mockReturnValue(
    sitesState([
      site({ id: 's-abu', name: 'Abu Dabab', country: 'EG', regionId: 'r-red', research: 'unclear' }),
      site({ id: 's-reef', name: 'Red Sea Reef', country: 'EG' }),
      site({ id: 's-kot', name: 'Kotelna', country: 'CZ' }),
    ]),
  );
  const t = await showSite();
  await type(t, 'red sea');
  expect(rowNames(t)).toEqual(['Red Sea Reef', 'Abu Dabab', 'Create “red sea”']);
  expect(metaOf(rowFor(t, 'Abu Dabab'))).toBe('community · unconfirmed · EG');
});

it('never reads the region list on the centre page', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  await showCenter();
  expect(mockUseDiveRegions).not.toHaveBeenCalled();
});

// --- Creating -------------------------------------------------------------------------------------

it('Create opens the new site page with the typed name', async () => {
  signedIn();
  const t = await showSite();
  await type(t, 'Vis ');
  expect(metaOf(rowFor(t, 'Create “Vis”'))).toBe('new site · details next');
  await press(t, 'Create “Vis”');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/new', params: { token: 'tok', name: 'Vis' } });
  expect(mockComplete).not.toHaveBeenCalled();
});

it('Create opens the new centre page from the centre picker', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await type(t, 'Ponorka', 'Search centres');
  await press(t, 'Create “Ponorka”');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/center/new', params: { token: 'tok', name: 'Ponorka' } });
});

it('guest: the create row says kept on this phone', async () => {
  const t = await showSite();
  await type(t, 'Vis');
  expect(metaOf(rowFor(t, 'Create “Vis”'))).toBe('new site · kept on this phone until you sign in');
});

// --- The card: a look before the pick (#161) --------------------------------------------------------
//
// A tap on a place no longer picks it: it opens the place's card over the dimmed list, so two places
// with similar names can be told apart before one is picked — by their line, their description,
// their page or where they are. #5's *a list picks on every row* still holds everywhere but here.

describe('the card', () => {
  const VIS_TEXT = 'A wall on the island’s south side, down to 40 m, with a cave at 18 m.';
  /** A site the diver has dived, with a position and a description: its card offers everything. */
  function divedVis(over: Partial<DiveSite> = {}) {
    mockUseDiveSites.mockReturnValue(
      sitesState([site({ id: 's-vis', name: 'Vis', latitude: 43.05, longitude: 16.1, description: VIS_TEXT, ...over })]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-vis', date: '2026-05-18' })]));
  }
  /** The same for the centre picker: a centre the diver has dived with. */
  function divedShop() {
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    mockUseDiveCenters.mockReturnValue(
      centersState([center({ id: 'c-shop', name: 'Ponorka', latitude: 43.05, longitude: 16.1, description: 'A shop on the quay.' })]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ centerId: 'c-shop', date: '2026-05-18' })]));
  }

  it('a tap on a place opens its card and picks nothing', async () => {
    divedVis();
    const t = await showSite();
    const line = metaOf(rowFor(t, 'Vis'));
    expect(line).toBe('1 dive · last 18 May 2026');
    expect(cardIn(t)).toBeUndefined();
    expect(scrimIn(t)).toBeUndefined();
    await press(t, 'Vis');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    // The place's name over its row's own line, then what the catalogue says of it.
    const shown = card(t);
    expect(within(shown, styles.mapPickCardName)).toBe('Vis');
    expect(within(shown, styles.mapPickCardMeta)).toBe(line);
    expect(within(shown, styles.mapPickCardDescription)).toBe(VIS_TEXT);
    // Its page and the map, each a row that opens a page, then the pick.
    expect(before(t, VIS_TEXT, 'See its page')).toBe(true);
    expect(before(t, 'See its page', 'Show on map')).toBe(true);
    expect(before(t, 'Show on map', 'Use this site')).toBe(true);
    // The list stays under it, dimmed.
    expect(rowNames(t)).toEqual([MAP_ROW, 'Vis']);
    expect(scrimIn(t)).toBeDefined();
  });

  it('Use this site picks it and closes the picker', async () => {
    divedVis();
    const t = await showSite();
    await press(t, 'Vis');
    await press(t, 'Use this site');
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('the centre card says Use this centre', async () => {
    divedShop();
    const t = await showCenter();
    await press(t, 'Ponorka');
    expect(within(card(t), styles.mapPickCardDescription)).toBe('A shop on the quay.');
    expect(textIn(t)).not.toContain('Use this site');
    await press(t, 'Use this centre');
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'c-shop', name: 'Ponorka' }, 1);
  });

  // The place's page offers its own *Use this site* / *Use this centre*, which closes that page and
  // this one: two screens above the form (the spec's section 5).
  it.each([
    ['site', '/site/[id]', 's-vis', 'Vis'],
    ['center', '/center/[id]', 'c-shop', 'Ponorka'],
  ] as const)('See its page opens the place’s page for the pick, two deep (%s)', async (kind, pathname, id, name) => {
    if (kind === 'site') divedVis();
    else divedShop();
    const t = await (kind === 'site' ? showSite() : showCenter());
    await press(t, name);
    await press(t, 'See its page');
    expect(router.push).toHaveBeenCalledWith({ pathname, params: { id, pick: 'tok', depth: '2' } });
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it.each([
    ['site', '/pick/site/map', 's-vis', 'Vis'],
    ['center', '/pick/center/map', 'c-shop', 'Ponorka'],
  ] as const)('Show on map opens the map page with the place chosen (%s)', async (kind, pathname, id, name) => {
    if (kind === 'site') divedVis();
    else divedShop();
    const t = await (kind === 'site' ? showSite() : showCenter());
    await press(t, name);
    await press(t, 'Show on map');
    expect(router.push).toHaveBeenCalledWith({ pathname, params: { token: 'tok', chosen: id } });
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // Each is a way off that comes back (`‹ Back` on the page it opened): one page per press, and
  // nothing else leaves until the diver is here again — where the card still stands, to be used.
  it.each(['See its page', 'Show on map'])('a double press on %s pushes one page', async (link) => {
    divedVis();
    const t = await showSite();
    await press(t, 'Vis');
    await press(t, link);
    await press(t, link);
    expect(router.push).toHaveBeenCalledTimes(1);
    await press(t, 'Use this site');
    expect(mockComplete).not.toHaveBeenCalled();
    const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
    await act(async () => {
      focused?.();
    });
    expect(within(card(t), styles.mapPickCardName)).toBe('Vis');
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 1);
  });

  // A map opened on a place with no position would open on nothing.
  it('a place with no position has no Show on map', async () => {
    divedVis({ latitude: null, longitude: null });
    const t = await showSite();
    await press(t, 'Vis');
    expect(textIn(t)).toContain('See its page');
    expect(textIn(t)).not.toContain('Show on map');
    expect(within(card(t), styles.mapPickCardDescription)).toBe(VIS_TEXT);
  });

  it('a place with no description shows none', async () => {
    divedVis({ description: null });
    const t = await showSite();
    await press(t, 'Vis');
    expect(within(card(t), styles.mapPickCardDescription)).toBeUndefined();
    expect(textIn(t)).toContain('See its page');
  });

  it('Close and the dimmed list both shut the card, and the query stays', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' }), site({ id: 's-vi', name: 'Vila' })]));
    const t = await showSite();
    await type(t, 'vi');
    expect(rowNames(t)).toEqual(['Vila', 'Vis', 'Create “vi”']);
    await press(t, 'Vis');
    await press(t, 'Close');
    expect(cardIn(t)).toBeUndefined();
    expect(scrimIn(t)).toBeUndefined();
    expect(labelled(t, 'Search sites').props.value).toBe('vi');
    expect(rowNames(t)).toEqual(['Vila', 'Vis', 'Create “vi”']);
    await press(t, 'Vila');
    expect(within(card(t), styles.mapPickCardName)).toBe('Vila');
    const scrim = scrimIn(t);
    expect(scrim).toBeDefined();
    // The scrim says what a press on it does, in the app's word for closing.
    expect(scrim?.props.accessibilityLabel).toBe('Close');
    await fireEvent.press(scrim!);
    expect(cardIn(t)).toBeUndefined();
    expect(labelled(t, 'Search sites').props.value).toBe('vi');
    expect(rowNames(t)).toEqual(['Vila', 'Vis', 'Create “vi”']);
    expect(mockComplete).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
  });

  it('the selected place’s row opens its card too', async () => {
    divedVis();
    mockRequest.mockReturnValue(request({ selected: { id: 's-vis', name: 'Vis' } }));
    const t = await showSite();
    expect(symbolsIn(rowFor(t, 'Vis'))).toEqual(['checkmark']);
    await press(t, 'Vis');
    expect(mockComplete).not.toHaveBeenCalled();
    expect(within(card(t), styles.mapPickCardName)).toBe('Vis');
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's-vis', name: 'Vis' }, 1);
  });

  // The rows that are not places keep their own acts: none of them opens a card.
  it('Create still goes straight to the create page', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' })]));
    const t = await showSite();
    await type(t, 'Vis');
    await press(t, 'Create “Vis”');
    expect(cardIn(t)).toBeUndefined();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/site/new', params: { token: 'tok', name: 'Vis' } });
  });

  it('opening the card puts the keyboard away', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    try {
      divedVis();
      const t = await showSite();
      expect(dismiss).not.toHaveBeenCalled();
      await press(t, 'Vis');
      expect(dismiss).toHaveBeenCalledTimes(1);
    } finally {
      dismiss.mockRestore();
    }
  });

  // The card is the page's own state, which the router knows nothing of: Back must shut it and not
  // leave the picker under it (`useBackPress`, #143). iOS's edge swipe is the router's and leaves.
  it('Android’s back closes the card before the page', async () => {
    const held: (() => boolean)[] = [];
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      held.push(handler as () => boolean);
      return { remove: () => held.splice(held.indexOf(handler as () => boolean), 1) } as never;
    });
    try {
      divedVis();
      const t = await showSite();
      // With no card open, Back is the router's.
      expect(held).toHaveLength(0);
      await press(t, 'Vis');
      expect(held).toHaveLength(1);
      let handled = false;
      await act(async () => {
        handled = held.at(-1)!();
      });
      expect(handled).toBe(true);
      expect(cardIn(t)).toBeUndefined();
      expect(held).toHaveLength(0);
      expect(router.back).not.toHaveBeenCalled();
      expect(mockForget).not.toHaveBeenCalled();
      expect(mockComplete).not.toHaveBeenCalled();
    } finally {
      listen.mockRestore();
    }
  });

  // The card stays open under a page pushed from it, and the picker stays mounted there. A listener
  // it kept would hear Back first (the last to come is the first asked) and shut a card nobody can
  // see, while the page on screen did not move: a press that does nothing. So Back is the card's only
  // while the picker is the page on screen.
  it('Back on a page opened from the card is that page’s, and the card’s again once back', async () => {
    const held: (() => boolean)[] = [];
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      held.push(handler as () => boolean);
      return { remove: () => held.splice(held.indexOf(handler as () => boolean), 1) } as never;
    });
    const focused = useIsFocused as jest.Mock;
    try {
      divedVis();
      const t = await showSite();
      await press(t, 'Vis');
      expect(held).toHaveLength(1);
      await press(t, 'See its page');
      expect(router.push).toHaveBeenCalledTimes(1);
      // The place's page is on screen: the picker under it holds no Back, so the router's is asked.
      focused.mockReturnValue(false);
      await t.rerender(<PlacePickerScreen kind="site" />);
      expect(held).toHaveLength(0);
      expect(within(card(t), styles.mapPickCardName)).toBe('Vis');
      // `‹ Back` there: the picker is on screen again, its card still up, and Back shuts it.
      focused.mockReturnValue(true);
      await t.rerender(<PlacePickerScreen kind="site" />);
      expect(held).toHaveLength(1);
      let handled = false;
      await act(async () => {
        handled = held.at(-1)!();
      });
      expect(handled).toBe(true);
      expect(cardIn(t)).toBeUndefined();
    } finally {
      focused.mockReturnValue(true);
      listen.mockRestore();
    }
  });

  // A browser has no Back of the phone's: Esc shuts the card there, as it shuts the rail's drawer.
  it('Esc in a browser shuts the card', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    const document = { addEventListener: jest.fn(), removeEventListener: jest.fn() };
    (globalThis as { document?: unknown }).document = document;
    try {
      divedVis();
      const t = await showSite();
      expect(document.addEventListener).not.toHaveBeenCalled();
      await press(t, 'Vis');
      const [name, onKey] = document.addEventListener.mock.calls.at(-1)! as [string, (event: { key: string }) => void];
      expect(name).toBe('keydown');
      await act(async () => {
        onKey({ key: 'Escape' });
      });
      expect(cardIn(t)).toBeUndefined();
      expect(document.removeEventListener).toHaveBeenCalledWith('keydown', onKey);
      expect(mockComplete).not.toHaveBeenCalled();
    } finally {
      os.restore();
      delete (globalThis as { document?: unknown }).document;
    }
  });
});

// --- The near slot (#161) ----------------------------------------------------------------------------
//
// What stands under *Choose on the map* with nothing typed, for each answer `usePickerLocation`
// gives: Near you's rows, its heading over a sentence, or the row that asks. Which answer comes
// when is the hook's (its own suite); the rows Near you holds are `pickerGroups`' (placePicker.test.ts).

describe('the near slot', () => {
  /** Six community places north of the fix, 1.1 to 6.7 km off, a dived place 33 km off and one
   * out of range. Seven within 50 km: Near you shows five and offers the rest. Few enough that the
   * list's first render holds every line (a `FlatList` draws ten at first). */
  function aroundTheFix() {
    mockUseDiveSites.mockReturnValue(
      sitesState([
        ...[1, 2, 3, 4, 5, 6].map((n) => site({ id: `s-n${n}`, name: `N${n}`, latitude: 43 + n / 100, longitude: 16 })),
        site({ id: 's-far', name: 'Far', latitude: 43.3, longitude: 16 }),
        site({ id: 's-out', name: 'Pula', latitude: 44, longitude: 16 }),
      ]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-far', date: '2026-05-18' })]));
  }

  it('with a position, Near you leads with five and Show all N, then Dived here', async () => {
    aroundTheFix();
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    expect(groupTitles(t)).toEqual(['Near you · within 50 km', 'Dived here']);
    // Far is within 50 km but behind five closer places, so it stays under Dived here — once.
    expect(rowNames(t)).toEqual([MAP_ROW, 'N1', 'N2', 'N3', 'N4', 'N5', 'Far']);
    expect(within(rowFor(t, 'N1'), styles.pickerRowDistance)).toBe('1.1 km');
    expect(metaOf(rowFor(t, 'N1'))).toBe('community');
    // *Show all* counts every place within 50 km, dived or not, in the muted meta voice.
    expect(within(actionRow(t, 'Show all 7'), styles.pickerRowMeta)).toBe('Show all 7');
    expect(before(t, 'N5', 'Show all 7')).toBe(true);
    expect(before(t, 'Show all 7', 'Dived here')).toBe(true);
    expect(textIn(t)).not.toContain(ASK_ROW);
    // The server is asked around the fix too, for this page's table only (§2.3's supplement).
    expect(mockSearchSitesNear).toHaveBeenCalledWith(expect.anything(), FIX, 50_000);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();
  });

  it('Show all lists every place within 50 km in place', async () => {
    aroundTheFix();
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    await press(t, 'Show all 7');
    expect(rowNames(t)).toEqual([MAP_ROW, 'N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'Far']);
    // A dived place under Near you says so, with its count; it is no longer under Dived here.
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(metaOf(rowFor(t, 'Far'))).toBe('dived · 1 dive');
    expect(within(rowFor(t, 'Far'), styles.pickerRowDistance)).toBe('33 km');
    expect(textIn(t).join(' ')).not.toContain('Show all');
    expect(router.push).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // The one step the design accepts: the line becomes the rows when the fix lands.
  it('while locating, the Near you heading and Looking for places stand above Dived here', async () => {
    aroundTheFix();
    located({ state: 'locating' });
    const t = await showSite();
    expect(groupTitles(t)).toEqual(['Near you · within 50 km', 'Dived here']);
    expect(notes(t)).toEqual(['Looking for places within 50 km…']);
    expect(before(t, 'Near you · within 50 km', 'Looking for places within 50 km…')).toBe(true);
    expect(before(t, 'Looking for places within 50 km…', 'Dived here')).toBe(true);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Far']);
    expect(mockSearchSitesNear).not.toHaveBeenCalled();
  });

  // The phone holds nothing near, and the community's rows may be on their way: the page must not
  // say nothing is near and then be contradicted a moment later.
  it('nothing in range says Nothing within 50 km under the heading', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', latitude: 44, longitude: 16 })]));
    const asked = deferred<Awaited<ReturnType<typeof searchSitesNear>>>();
    mockSearchSitesNear.mockReturnValue(asked.promise);
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    expect(mockSearchSitesNear).toHaveBeenCalled();
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(notes(t)).toEqual(['Looking for places within 50 km…']);
    await act(async () => asked.resolve([]));
    await settleNearby();
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(notes(t)).toEqual(['Nothing within 50 km.']);
    expect(before(t, 'Near you · within 50 km', 'Nothing within 50 km.')).toBe(true);
    expect(rowNames(t)).toEqual([MAP_ROW]);
  });

  it('without access, the row that asks stands under the map row and asks on a press', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    located({ state: 'ask' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW, 'Alpha']);
    expect(groupTitles(t)).toEqual(['Dived here']);
    const row = rowFor(t, ASK_ROW);
    expect(metaOf(row)).toBe('asks where you are · nothing is kept');
    expect(symbolsIn(row)).toEqual(['location']);
    expect(ringsIn(row)).toHaveLength(0);
    await press(t, ASK_ROW);
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(mockOpenSettings).not.toHaveBeenCalled();
    // The site picker reads the position; it is the press that asks for it.
    expect(mockUsePickerLocation).toHaveBeenCalledWith(true);
  });

  it('asking turns the ring in the row', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    located({ state: 'asking', at: 'slot' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW, 'Alpha']);
    const row = rowFor(t, ASK_ROW);
    expect(metaOf(row)).toBe('asks where you are · nothing is kept');
    expect(ringsIn(row)).toHaveLength(1);
    expect(symbolsIn(row)).toEqual([]);
    expect(row.props.accessibilityState).toMatchObject({ busy: true });
    // The phone is answering: a second press asks nothing.
    await press(t, ASK_ROW);
    expect(mockAsk).not.toHaveBeenCalled();
  });

  // A row moves only as the answer to the diver's own press, and a no moves it out of the way.
  it('after a no the row stands at the end and a press opens Settings', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    located({ state: 'refused', reason: 'denied', at: 'end' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha', ASK_ROW]);
    const row = rowFor(t, ASK_ROW);
    expect(metaOf(row)).toBe('location is off for Ponor · turn it on in Settings');
    expect(symbolsIn(row)).toEqual(['location']);
    await press(t, ASK_ROW);
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    expect(mockAsk).not.toHaveBeenCalled();
  });

  // #153: an act on its way shows on the control that was pressed. A press at the end must not lift
  // the row into the slot (pushing every group down) and drop it back when the phone answers.
  it('a press on the row at the end turns its ring there and keeps it last', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    located({ state: 'refused', reason: 'failed', at: 'end' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha', ASK_ROW]);
    await press(t, ASK_ROW);
    expect(mockAsk).toHaveBeenCalledTimes(1);
    // The hook's answer to that press: asking, where the row stood.
    located({ state: 'asking', at: 'end' });
    await t.rerender(<PlacePickerScreen kind="site" />);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha', ASK_ROW]);
    expect(groupTitles(t)).toEqual(['Dived here']);
    expect(ringsIn(rowFor(t, ASK_ROW))).toHaveLength(1);
  });

  it('with Location Services off the row says so and opens Settings', async () => {
    located({ state: 'refused', reason: 'servicesOff', at: 'end' });
    const t = await showSite();
    expect(metaOf(rowFor(t, ASK_ROW))).toBe('Location Services are off for this device');
    await press(t, ASK_ROW);
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    expect(mockAsk).not.toHaveBeenCalled();
  });

  // Granted, but no fix in time: the row takes the slot, so nothing below it moves.
  it('a failed fix says to try again and asks again', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    located({ state: 'refused', reason: 'failed', at: 'slot' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW, 'Alpha']);
    expect(metaOf(rowFor(t, ASK_ROW))).toBe('couldn’t find where you are · try again');
    await press(t, ASK_ROW);
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(mockOpenSettings).not.toHaveBeenCalled();
  });

  // A browser has no Settings page to open: a denied row says where the switch is, and a press asks
  // again rather than doing nothing.
  it('on the web a denied row says so for the browser and asks again', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      located({ state: 'refused', reason: 'denied', at: 'end' });
      const t = await showSite();
      expect(metaOf(rowFor(t, ASK_ROW))).toBe('location is blocked for this page · allow it in the browser');
      await press(t, ASK_ROW);
      expect(mockAsk).toHaveBeenCalledTimes(1);
      expect(mockOpenSettings).not.toHaveBeenCalled();
    } finally {
      os.restore();
    }
  });

  it('a new diver without access sees the map row, the row that asks and Type a name', async () => {
    located({ state: 'ask' });
    const t = await showSite();
    expect(rowNames(t)).toEqual([MAP_ROW, ASK_ROW]);
    expect(groupTitles(t)).toEqual([]);
    expect(notes(t)).toEqual(['Type a name to find a site or create one.']);
  });

  // The position plays no part in a typed list: Near me's near-only mode is gone with the pill.
  it('typing hides the map row and the slot and lists as today', async () => {
    aroundTheFix();
    located({ state: 'on', fix: FIX });
    const t = await showSite();
    await settleNearby();
    await type(t, 'n');
    expect(groupTitles(t)).toEqual(['Other sites · 6']);
    expect(rowNames(t)).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'Create “n”']);
    expect(textIn(t)).not.toContain(MAP_ROW);
    expect(textIn(t).join(' ')).not.toContain('Show all');
    await type(t, 'far');
    expect(groupTitles(t)).toEqual(['Dived here · 1']);
    expect(metaOf(rowFor(t, 'Far'))).toBe('1 dive · last 18 May 2026');
    await cleanup();

    // …and the row that asks goes with it, wherever it stood.
    located({ state: 'refused', reason: 'denied', at: 'end' });
    const refused = await showSite();
    expect(textIn(refused)).toContain(ASK_ROW);
    await type(refused, 'Vis');
    expect(rowNames(refused)).toEqual(['Create “Vis”']);
  });

  // Your own position adds nothing beside the dive's site: the centre picker keeps today's list and
  // reads nothing — even an answer the hook gave before the site's row arrived is not drawn: neither
  // a row that asks nor a fix, which would otherwise lead with Near you and ask the server about it.
  it.each([
    ['the row that asks', { state: 'ask' }],
    ['a fix', { state: 'on', fix: FIX }],
  ] as const)('the centre picker with a positioned site keeps Dived with and Near [site] and asks nothing (%s)', async (_label, answer) => {
    mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-teti' } }));
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-teti', name: 'Vrak Teti', latitude: 43, longitude: 16 })]));
    mockUseDiveCenters.mockReturnValue(
      centersState([
        center({ id: 'c-dived', name: 'Dived Shop', latitude: 43.01, longitude: 16 }),
        center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 }),
      ]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ centerId: 'c-dived', siteId: 's-teti', date: '2026-05-18' })]));
    located(answer);
    const t = await showCenter();
    // A fix would start the nearby search on a timer: let it fire, so its absence means something.
    await settleNearby();
    expect(mockUsePickerLocation).toHaveBeenCalledWith(false);
    expect(mockUsePickerLocation).not.toHaveBeenCalledWith(true);
    expect(groupTitles(t)).toEqual(['Dived with', 'Near Vrak Teti']);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Dived Shop', 'Near Shop']);
    expect(textIn(t)).not.toContain(ASK_ROW);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();
  });

  // The dive's site is read by id beside the centres, and its row can land after them — on the web
  // each read answers on its own. Until it has, the page cannot know whether the site has a position,
  // so it reads nothing of where the diver is: a fix taken then would reach the server for a page that
  // reads nothing, and a Near you heading drawn then would go again a moment later, under the thumb.
  it.each([
    ['a fix being taken', { state: 'locating' }],
    ['a fix', { state: 'on', fix: FIX }],
  ] as const)('the centre picker reads nothing of where the diver is before the dive’s site has answered (%s)', async (_label, answer) => {
    const teti = site({ id: 's-teti', name: 'Vrak Teti', latitude: 43, longitude: 16 });
    mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: teti.id } }));
    mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: false });
    mockUseDiveCenters.mockReturnValue(
      centersState([
        center({ id: 'c-dived', name: 'Dived Shop', latitude: 43.01, longitude: 16 }),
        center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 }),
      ]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ centerId: 'c-dived', siteId: teti.id, date: '2026-05-18' })]));
    // What the hook would answer, were it reading.
    located(answer);
    const t = await showCenter();
    await settleNearby();
    expect(mockUsePickerLocation).not.toHaveBeenCalledWith(true);
    expect(groupTitles(t)).toEqual(['Dived with']);
    expect(notes(t)).toEqual([]);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Dived Shop']);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();

    // The site lands, with a position: the page is the one that reads nothing, from the first frame.
    mockUseDiveSiteRead.mockReturnValue({ site: teti, resolved: true });
    await t.rerender(<PlacePickerScreen kind="center" />);
    await settleNearby();
    expect(mockUsePickerLocation).not.toHaveBeenCalledWith(true);
    expect(groupTitles(t)).toEqual(['Dived with', 'Near Vrak Teti']);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Dived Shop', 'Near Shop']);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();
  });

  // Nor does it say that typing is the way in while the site's read is out: *Near [site]* may be a
  // moment away, as the permission's answer may on the other pages.
  it('the centre picker holds the prompt until the dive’s site has answered', async () => {
    const teti = site({ id: 's-teti', name: 'Vrak Teti', latitude: 43, longitude: 16 });
    mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: teti.id } }));
    mockUseDiveSiteRead.mockReturnValue({ site: null, resolved: false });
    mockUseDiveCenters.mockReturnValue(centersState([center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 })]));
    located({ state: 'ask' });
    const t = await showCenter();
    expect(notes(t)).toEqual([]);
    expect(rowNames(t)).toEqual([MAP_ROW]);

    mockUseDiveSiteRead.mockReturnValue({ site: teti, resolved: true });
    await t.rerender(<PlacePickerScreen kind="center" />);
    expect(notes(t)).toEqual([]);
    expect(groupTitles(t)).toEqual(['Near Vrak Teti']);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Near Shop']);
  });

  // Without a positioned site the centre picker does what the site picker does, on its own table.
  it('the centre picker without a site leads with Near you, asked of the centres', async () => {
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    mockUseDiveCenters.mockReturnValue(centersState([center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 })]));
    located({ state: 'on', fix: FIX });
    const t = await showCenter();
    await settleNearby();
    expect(mockUsePickerLocation).toHaveBeenCalledWith(true);
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(rowNames(t)).toEqual([MAP_ROW, 'Near Shop']);
    expect(mockSearchCentersNear).toHaveBeenCalledWith(expect.anything(), FIX, 50_000);
    expect(mockSearchSitesNear).not.toHaveBeenCalled();
  });
});

// --- The centre picker ------------------------------------------------------------------------------

// #36: each page reads the table it chooses from, and the centre page the one site *Near [site]*
// is measured from — never a whole table it does not list.
it('reads only the sites table on the site picker', async () => {
  await showSite();
  expect(mockUseDiveSites).toHaveBeenCalled();
  expect(mockUseDiveCenters).not.toHaveBeenCalled();
  expect(mockUseDiveSiteRead).not.toHaveBeenCalled();
});

it('reads only the centres table and the dive’s one site on the centre picker', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-teti' } }));
  await showCenter();
  expect(mockUseDiveCenters).toHaveBeenCalled();
  expect(mockUseDiveSites).not.toHaveBeenCalled();
  expect(mockUseDiveSiteRead).toHaveBeenCalledWith('s-teti');
});

// Review Focus 4: the dive names a site the catalogue does not hold (merged away, or never pulled).
it('offers no Near [site] when the dive’s site is not in the catalogue', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-gone' } }));
  mockUseDiveCenters.mockReturnValue(centersState([center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 })]));
  const t = await showCenter();
  expect(groupTitles(t)).toEqual([]);
  expect(rowNames(t)).toEqual([MAP_ROW]);
});

it('centre: Near Vrak Teti leaves out centres already under Dived with', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-teti' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-teti', name: 'Vrak Teti', latitude: 43, longitude: 16 })]));
  mockUseDiveCenters.mockReturnValue(
    centersState([
      center({ id: 'c-dived', name: 'Dived Shop', latitude: 43.01, longitude: 16 }),
      center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 }),
      center({ id: 'c-far', name: 'Far Shop', latitude: 43.5, longitude: 16 }),
    ]),
  );
  mockUseDives.mockReturnValue(divesState([dive({ centerId: 'c-dived', siteId: 's-teti', date: '2026-05-18' })]));
  const t = await showCenter();
  expect(textIn(t)).toContain('Choose a centre');
  expect(groupTitles(t)).toEqual(['Dived with', 'Near Vrak Teti']);
  expect(rowNames(t)).toEqual([MAP_ROW, 'Dived Shop', 'Near Shop']);
  expect(metaOf(rowFor(t, 'Dived Shop'))).toBe('1 dive · 1 site · last 18 May 2026');
  // Where it came from, as on every other row; the distance trails it and the heading names the site.
  expect(metaOf(rowFor(t, 'Near Shop'))).toBe('community');
  expect(within(rowFor(t, 'Near Shop'), styles.pickerRowDistance)).toBe('3.3 km');
});

describe('the live supplement', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  // The pair that must travel together: the centre picker asks `search_centers`, never sites.
  it('asks the server for what the picker is choosing', async () => {
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await showCenter();
    await type(t, 'Ponorka', 'Search centres');
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS);
    });
    expect(mockSearchCenters).toHaveBeenCalledWith(expect.anything(), 'Ponorka');
    expect(mockSearchSites).not.toHaveBeenCalled();
  });

  // The near half is fed by the hook's fix, and only once there is one: no question while the
  // position is still being read or found.
  it('asks the server around the diver only once the fix is known', async () => {
    located({ state: 'locating' });
    const t = await showSite();
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS);
    });
    expect(mockSearchSitesNear).not.toHaveBeenCalled();
    located({ state: 'on', fix: FIX });
    await t.rerender(<PlacePickerScreen kind="site" />);
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    expect(mockSearchSitesNear).toHaveBeenCalledTimes(1);
    expect(mockSearchSitesNear).toHaveBeenCalledWith(expect.anything(), FIX, 50_000);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();
  });
});

// --- When things go wrong ----------------------------------------------------------------------------

it('a failed catalogue read still lists Dived here, shows the unreadable message and offers Create', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })], { error: new Error('nope') }));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  const t = await showSite();
  expect(groupTitles(t)).toEqual(['Dived here']);
  expect(rowNames(t)).toEqual([MAP_ROW, 'Alpha']);
  expect(textIn(t)).toContain(catalogueUnreadable());
  await type(t, 'Zlatá');
  expect(rowNames(t)).toEqual(['Create “Zlatá”']);
  expect(textIn(t)).toContain(catalogueUnreadable());
});

// The other half of a failed read: the FIRST read failed, so there are no rows at all. The page
// says it could not read the catalogue, and never also says that nothing is near — a failed read
// counts as resolved (db/liveQuery.ts), so "resolved" alone would let the false empty through.
it('a first catalogue read that failed says so, never calls the catalogue empty, and offers Create', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('nope') }));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  const t = await showSite();
  expect(rowNames(t)).toEqual([MAP_ROW]);
  expect(textIn(t)).toContain(catalogueUnreadable());
  await t.unmount();
  // With a position too: Near you's heading is not drawn over a table the page could not read.
  located({ state: 'on', fix: FIX });
  const withFix = await showSite();
  // The fix starts the nearby search on a timer; settled here, as every test that ends with a fix
  // does, rather than left to whichever later act() the timer happens to fire in (#61).
  await settleNearby();
  expect(textIn(withFix)).toContain(catalogueUnreadable());
  expect(textIn(withFix).join(' ')).not.toContain('Nothing within');
  expect(groupTitles(withFix)).toEqual([]);
  await type(withFix, 'Vis');
  expect(rowNames(withFix)).toEqual(['Create “Vis”']);
  expect(textIn(withFix).join(' ')).not.toContain('Nothing within');
});

// Lost to a reload, or forgotten when the page closed and a browser's Forward opened it again (#177):
// the registry would do nothing for the second, so the page leaves by itself.
it('with no request behind the token it still lists, searches and creates, and a pick just goes back, once', async () => {
  mockRequest.mockReturnValue(null);
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' })]));
  const t = await showSite();
  await type(t, 'vis');
  expect(rowNames(t)).toEqual(['Vis', 'Create “vis”']);
  await press(t, 'Vis');
  await press(t, 'Use this site');
  await press(t, 'Use this site');
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockComplete).not.toHaveBeenCalled();
});

it('long names render whole', async () => {
  const long =
    'Vrak Teti — jižní ostroh pod majákem, kde se za dobré viditelnosti dá doplavat až ke druhé kotvě';
  mockRequest.mockReturnValue(request({ selected: { id: 's-long', name: long } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-long', name: long })]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-long' })]));
  const t = await showSite();
  const carrying = allNodes(t).filter((n) => n.type === 'Text' && textOf(n).includes(long));
  // The row's name and the Selected card's, at least.
  expect(carrying.length).toBeGreaterThanOrEqual(2);
  for (const node of carrying) expect(node.props.numberOfLines).toBeUndefined();
});

// --- Leaving ----------------------------------------------------------------------------------------

it('Cancel forgets the request and goes back without a pick', async () => {
  const t = await showSite();
  await fireEvent.press(labelled(t, 'Leave without choosing'));
  expect(mockForget).toHaveBeenCalledWith('tok');
  expect(router.back).toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
});

// #177: reloaded in the browser, the picker is the only page there is.
it('Cancel with nothing under the page opens the dives list', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  const t = await showSite();
  await fireEvent.press(labelled(t, 'Leave without choosing'));
  expect(mockForget).toHaveBeenCalledWith('tok');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(router.back).not.toHaveBeenCalled();
});

it('so does a pick', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  mockRequest.mockReturnValue(null);
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' })]));
  const t = await showSite();
  await type(t, 'vis');
  await press(t, 'Vis');
  await press(t, 'Use this site');
  expect(router.replace).toHaveBeenCalledWith('/');
  expect(router.back).not.toHaveBeenCalled();
});

// --- One way off per tap ------------------------------------------------------------------------
//
// The real `completePlacePick` here, so what is counted is what reaches the stack: a second
// completion's `dismiss(1)` would pop the dive form itself. The real registry settles a token for
// good, so each test gets a token of its own.
describe('a double tap', () => {
  let token = 'tok';
  let tests = 0;
  beforeEach(() => {
    token = `tok-double-${(tests += 1)}`;
    mockParams.mockReturnValue({ token });
    mockComplete.mockImplementation(actualPlacePick.completePlacePick);
  });
  afterEach(() => {
    mockComplete.mockReset();
    mockParams.mockReturnValue({ token: 'tok' });
  });

  // A row opens the card (#161): it is the card's *Use this site* that picks.
  it('on a row’s Use completes once and closes one screen', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    const t = await showSite();
    await press(t, 'Alpha');
    await press(t, 'Use this site');
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(router.dismiss).toHaveBeenCalledTimes(1);
    expect(router.dismiss).toHaveBeenCalledWith(1);
  });

  it('on Clear empties once, and a pick after it does nothing', async () => {
    const held = request({ selected: { id: 's-a', name: 'Alpha' } });
    mockRequest.mockReturnValue(held);
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    const t = await showSite();
    await fireEvent.press(labelled(t, 'Clear the site'));
    await fireEvent.press(labelled(t, 'Clear the site'));
    await press(t, 'Alpha');
    await press(t, 'Use this site');
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it('on Cancel goes back once', async () => {
    const t = await showSite();
    await fireEvent.press(labelled(t, 'Leave without choosing'));
    await fireEvent.press(labelled(t, 'Leave without choosing'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('on Create pushes one create page, and coming back from it lets the diver pick', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-vis', name: 'Vis' })]));
    const t = await showSite();
    await type(t, 'Vis');
    await press(t, 'Create “Vis”');
    await press(t, 'Create “Vis”');
    expect(router.push).toHaveBeenCalledTimes(1);
    // Nothing else leaves while the create page is the way off…
    await press(t, 'Vis');
    await press(t, 'Use this site');
    expect(mockComplete).not.toHaveBeenCalled();
    // …until `‹ Back` on the create page brings the diver here again.
    const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
    expect(focused).toBeDefined();
    await act(async () => {
      focused?.();
    });
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledWith(token, { id: 's-vis', name: 'Vis' }, 1);
  });

  // The map page is the other way off that comes back (#161): `‹ Back` there returns to this list.
  it('on Choose on the map pushes one map page, and coming back from it lets the diver pick', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    const t = await showSite();
    await press(t, MAP_ROW);
    await press(t, MAP_ROW);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pick/site/map', params: { token } });
    await press(t, 'Alpha');
    await press(t, 'Use this site');
    expect(mockComplete).not.toHaveBeenCalled();
    mockRecheck.mockClear();
    const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
    await act(async () => {
      focused?.();
    });
    // …and reads the location again: the map page may have asked and been allowed, which in a
    // browser nothing but this return can notice (review of PR #204).
    expect(mockRecheck).toHaveBeenCalledTimes(1);
    await press(t, 'Use this site');
    expect(mockComplete).toHaveBeenCalledWith(token, { id: 's-a', name: 'Alpha' }, 1);
  });
});

// Swipe-back leaves the same way Cancel does: the page unmounts and the request goes with it.
it('leaving by swipe-back forgets the request too', async () => {
  const t = await showSite();
  await t.unmount();
  expect(mockForget).toHaveBeenCalledWith('tok');
  expect(mockComplete).not.toHaveBeenCalled();
});

// §0.1's sweep: every colour on the page is the sheet's.
it('paints nothing of its own', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-a', name: 'Alpha' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha', maxDepthM: 42 })]));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a', maxDepthM: 41 })]));
  expect(unexpectedGraphics(await showSite(), 'light')).toEqual([]);
  await cleanup();
  // The row that asks, its ring turning: ink on the hairline track, like every other ring (#153).
  located({ state: 'asking', at: 'slot' });
  expect(unexpectedGraphics(await showSite(), 'light')).toEqual([]);
  await cleanup();
  // A place's card open over the list (#161): the scrim is the sheets' own, the card the sheet's ground.
  located({ state: 'reading' });
  const open = await showSite();
  await press(open, 'Alpha');
  expect(cardIn(open)).toBeDefined();
  expect(unexpectedGraphics(open, 'light')).toEqual([]);
});

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('titles the page, words the map row, the row that asks and the create row in Czech', async () => {
    located({ state: 'ask' });
    const t = await showSite();
    expect(textIn(t)).toContain('Vyberte lokalitu');
    expect(textIn(t)).toContain('Napište název a najděte lokalitu, nebo vytvořte novou.');
    expect(rowNames(t)).toEqual(['Vybrat z mapy', 'Místa ve vašem okolí']);
    expect(metaOf(rowFor(t, 'Místa ve vašem okolí'))).toBe('zeptá se na polohu · nic se neukládá');
    await type(t, 'Vis', 'Hledat lokality');
    expect(rowNames(t)).toEqual(['Vytvořit „Vis“']);
    expect(textIn(t)).not.toContain('Choose a site');
  });

  it('words the Selected card in Czech, and names what it clears', async () => {
    mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-b', name: 'Bravo', country: 'HR' })]));
    const t = await showSite();
    expect(selectedCard(t)).toEqual(['Bravo', 'Vybráno · HR', 'Vymazat']);
    expect(labelled(t, 'Vymazat lokalitu')).toBeDefined();
  });
});

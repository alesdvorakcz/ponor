import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { Platform, processColor } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

import { searchCenters, searchCentersNear } from '../cloud/searchCenters';
import { searchSites, searchSitesNear } from '../cloud/searchSites';
import { useAuthSession } from '../cloud/useAuthSession';
import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { type Dive, type DiveCenter, type DiveRegion, type DiveSite } from '../domain/types';
import { LIVE_SEARCH_DELAY_MS } from '../hooks/useCatalogueSupplement';
import { setActiveLanguage } from '../i18n';
import {
  completePlacePick,
  forgetPlacePick,
  placePickRequest,
  type PlacePickRequest,
} from '../navigation/placePick';
import { roughPosition, type PositionOutcome } from '../platform/location';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import PlacePickerScreen from './PlacePickerScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../db/useDiveSite', () => ({ useDiveSite: jest.fn() }));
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
}));
// The hand-back registry at its own seam: its suite proves what completing and forgetting do to
// the form and the stack. What is left for this file is which of the three the page calls, when,
// and with what.
jest.mock('../navigation/placePick', () => ({
  placePickRequest: jest.fn(),
  completePlacePick: jest.fn(),
  forgetPlacePick: jest.fn(),
  firstParam: jest.requireActual('../navigation/placePick').firstParam,
}));
// Near me's question to the device, answered by each test.
jest.mock('../platform/location', () => ({ roughPosition: jest.fn() }));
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
const mockUseDiveRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;
const mockUseDiveSite = useDiveSite as jest.MockedFunction<typeof useDiveSite>;
const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;
const mockForget = forgetPlacePick as jest.MockedFunction<typeof forgetPlacePick>;
const mockRough = roughPosition as jest.MockedFunction<typeof roughPosition>;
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
  ...over,
});

const signedIn = () =>
  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });

/** A promise the test settles by hand — Near me's fix, held in flight. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** Lets the fix land and the server's answer about it come back (the supplement asks on a timer). */
async function settleNearMe() {
  await act(async () => {});
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

const RED_SEA: DiveRegion = {
  id: 'r-red',
  name: 'Red Sea',
  countries: ['EG'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUseDiveSites.mockReturnValue(sitesState([]));
  mockUseDiveRegions.mockReturnValue({
    regions: [RED_SEA],
    byId: new Map([[RED_SEA.id, RED_SEA]]),
    resolved: true,
    error: undefined,
  });
  // The centre picker reads the dive's one site by id (#36). It answers from whatever sites the
  // test handed `mockUseDiveSites`, read without calling it, so a test can still say the centre
  // page never reads the sites table.
  mockUseDiveSite.mockImplementation(
    (id) => mockUseDiveSites.getMockImplementation()?.().sites.find((s) => s.id === id) ?? null,
  );
  mockUseDiveCenters.mockReturnValue(centersState([]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseUnitSystem.mockReturnValue('metric');
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockRequest.mockReturnValue(request());
  mockSearchSites.mockResolvedValue([]);
  mockSearchSitesNear.mockResolvedValue([]);
  mockSearchCenters.mockResolvedValue([]);
  mockSearchCentersNear.mockResolvedValue([]);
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

const nearMe = (t: RenderResult) => {
  const [pill] = hosts(t, styles.pickerNearMe);
  if (pill === undefined) throw new Error('the picker drew no Near me pill');
  return pill;
};

const showSite = () => render(<PlacePickerScreen kind="site" />);
const showCenter = () => render(<PlacePickerScreen kind="center" />);

async function type(t: RenderResult, text: string, field = 'Search sites') {
  await fireEvent.changeText(labelled(t, field), text);
}

async function press(t: RenderResult, text: string) {
  await fireEvent.press(textNode(t, text));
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
  expect(rowNames(t)).toEqual(['Bravo', 'Alpha']);
  expect(labelled(t, 'Search sites').props.autoFocus).toBe(true);
  // What is typed can become a new place's name: a capital on its first letter only.
  expect(labelled(t, 'Search sites').props.autoCapitalize).toBe('sentences');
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
  expect(rowNames(t)).toEqual(['Alpha']);
  expect(metaOf(rowFor(t, 'Alpha'))).toBe('2 dives · last 18 May 2026');
  // What the dive holds now is still said, on the Selected line.
  const [line] = hosts(t, styles.pickerSelectedText);
  expect(line && textOf(line)).toBe('Selected: Wrong Reef');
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
  expect(rowNames(t)).toEqual(['Alpha']);
  expect(metaOf(rowFor(t, 'Alpha'))).toBe('1 dive · last 10 Jan 2026');
});

// A new diver opened a page holding a title, a search and a pill and nothing else — no row, no
// sentence, nothing saying that typing is the way in. One muted line says it, and only there.
describe('the prompt', () => {
  const SITE_PROMPT = 'Type a name to find a site or create one.';
  const CENTRE_PROMPT = 'Type a name to find a centre or create one.';
  const notes = (t: RenderResult) => hosts(t, styles.pickerNoteText).map(textOf);

  it('stands where rows would be for a diver with nothing to list, and goes once a name is typed', async () => {
    const t = await showSite();
    expect(notes(t)).toEqual([SITE_PROMPT]);
    expect(rowNames(t)).toEqual([]);
    await type(t, 'Vis');
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    expect(rowNames(t)).toEqual(['Create “Vis”']);
  });

  it('is not shown once Dived here lists something', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a', date: '2026-01-10' })]));
    const t = await showSite();
    expect(rowNames(t)).toEqual(['Alpha']);
    expect(textIn(t)).not.toContain(SITE_PROMPT);
  });

  it('is not shown under Near me', async () => {
    mockRough.mockResolvedValue({ found: true, latitude: 43, longitude: 16 });
    const t = await showSite();
    await press(t, 'Near me');
    await settleNearMe();
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    expect(textIn(t)).toContain('Nothing within 50 km.');
  });

  // A read that has not answered states nothing — the dived rows may be a moment away.
  it('says nothing before the logbook and the catalogue have answered', async () => {
    mockUseDives.mockReturnValue({ ...divesState([]), resolved: false });
    const t = await showSite();
    expect(textIn(t)).not.toContain(SITE_PROMPT);
    await t.unmount();
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(sitesState([], { resolved: false }));
    const again = await showSite();
    expect(textIn(again)).not.toContain(SITE_PROMPT);
  });

  // The centre picker says it in its own words, and stands alone as the site picker's does: it has
  // no row that empties the field, which is the form's ring (#145).
  it('in the centre picker, stands alone', async () => {
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await showCenter();
    expect(notes(t)).toEqual([CENTRE_PROMPT]);
    expect(groupTitles(t)).toEqual([]);
    expect(rowNames(t)).toEqual([]);
    await type(t, 'Ponorka', 'Search centres');
    expect(textIn(t)).not.toContain(CENTRE_PROMPT);
  });
});

it('shows Selected: and the name, and checks that row', async () => {
  mockRequest.mockReturnValue(request({ selected: { id: 's-b', name: 'Bravo' } }));
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' }), site({ id: 's-b', name: 'Bravo' })]));
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-a', date: '2026-01-10', maxDepthM: 20 }),
      dive({ siteId: 's-b', date: '2026-05-18', maxDepthM: 30 }),
    ]),
  );
  const t = await showSite();

  const [line] = hosts(t, styles.pickerSelectedText);
  expect(line && textOf(line)).toBe('Selected: Bravo');

  const bravo = rowFor(t, 'Bravo');
  expect(symbolsIn(bravo)).toEqual(['checkmark']);
  expect(within(bravo, styles.pickerRowFigure)).toBeUndefined();
  expect(bravo.props.accessibilityState).toMatchObject({ selected: true });

  const alpha = rowFor(t, 'Alpha');
  expect(symbolsIn(alpha)).toEqual([]);
  expect(within(alpha, styles.pickerRowFigure)).toBe('20.0 m');
  expect(alpha.props.accessibilityState).toMatchObject({ selected: false });
});

// --- Typing: the five defects of #19 ---------------------------------------------------------------

it('a catalogue site nobody has dived is listed when its name is typed', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Kotelna', country: 'CZ' })]));
  const t = await showSite();
  expect(rowNames(t)).toEqual([]);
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

// --- Near me ---------------------------------------------------------------------------------------

describe('Near me', () => {
  const fix = { latitude: 43, longitude: 16 };

  it('turns the ring in Near me, then shows one Near you list nearest first, with distances', async () => {
    mockUseDiveSites.mockReturnValue(
      sitesState([
        site({ id: 's-far', name: 'Far', latitude: 43.3, longitude: 16 }),
        site({ id: 's-near', name: 'Near', latitude: 43.01, longitude: 16 }),
        site({ id: 's-out', name: 'Out of range', latitude: 44, longitude: 16 }),
        site({ id: 's-nowhere', name: 'Nowhere' }),
      ]),
    );
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-far', date: '2026-05-18' })]));
    const located = deferred<PositionOutcome>();
    mockRough.mockReturnValue(located.promise);
    const t = await showSite();
    expect(groupTitles(t)).toEqual(['Dived here']);

    await press(t, 'Near me');
    // Its word stays and the ring turns before it (#153), in a pill that is not switched on yet.
    expect(textIn(t)).toContain('Near me');
    expect(ringsIn(nearMe(t))).toHaveLength(1);
    expect(nearMe(t).props.accessibilityState).toMatchObject({ selected: false, busy: true });

    await act(async () => located.resolve({ found: true, ...fix }));
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(rowNames(t)).toEqual(['Near', 'Far']);
    expect(within(rowFor(t, 'Near'), styles.pickerRowDistance)).toBe('1.1 km');
    expect(within(rowFor(t, 'Far'), styles.pickerRowDistance)).toBe('33 km');
    expect(metaOf(rowFor(t, 'Far'))).toBe('dived · 1 dive');
    expect(metaOf(rowFor(t, 'Near'))).toBe('community');
    expect(nearMe(t).props.accessibilityState).toMatchObject({ selected: true, busy: false });
    expect(ringsIn(nearMe(t))).toHaveLength(0);
    // The query still filters, and *Near you* takes no count: its heading already states a bound.
    await type(t, 'ar');
    expect(groupTitles(t)).toEqual(['Near you · within 50 km']);
    expect(rowNames(t)).toEqual(['Near', 'Far', 'Create “ar”']);
    await type(t, '');
    // The same RPC, asked around the fix (§2.3's supplement, by position).
    expect(mockSearchSitesNear).toHaveBeenCalledWith(expect.anything(), fix, 50_000);
    expect(mockSearchCentersNear).not.toHaveBeenCalled();

    // Pressed again, it turns off and the history comes back.
    await press(t, 'Near me');
    expect(groupTitles(t)).toEqual(['Dived here']);
    expect(nearMe(t).props.accessibilityState).toMatchObject({ selected: false });
  });

  // The phone holds nothing near yet, and the community's rows are on their way: the page must not
  // say nothing is near and then be contradicted a moment later.
  it('says it is looking while the server is asked, and that nothing is near only once it has answered', async () => {
    mockRough.mockResolvedValue({ found: true, ...fix });
    const asked = deferred<Awaited<ReturnType<typeof searchSitesNear>>>();
    mockSearchSitesNear.mockReturnValue(asked.promise);
    const t = await showSite();
    await press(t, 'Near me');
    await settleNearMe();
    expect(mockSearchSitesNear).toHaveBeenCalled();
    expect(textIn(t)).toContain('Looking for places within 50 km…');
    expect(textIn(t).join(' ')).not.toContain('Nothing within');
    await act(async () => asked.resolve([]));
    await settleNearMe();
    expect(textIn(t)).toContain('Nothing within 50 km.');
    expect(textIn(t).join(' ')).not.toContain('Looking for places');
  });

  it('says so when nothing is in range, and keeps Create while something is typed', async () => {
    mockRough.mockResolvedValue({ found: true, ...fix });
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', latitude: 44, longitude: 16 })]));
    const t = await showSite();
    await press(t, 'Near me');
    await settleNearMe();
    expect(textIn(t)).toContain('Nothing within 50 km.');
    await type(t, 'vis');
    expect(textIn(t)).toContain('Nothing within 50 km matches “vis”.');
    expect(rowNames(t)).toEqual(['Create “vis”']);
  });

  it.each([
    ['denied', 'Location is off for Ponor. Turn it on in the device’s Settings.'],
    ['servicesOff', 'Location Services are off for this device.'],
    ['timedOut', 'Couldn’t find where you are. Try again.'],
    ['failed', 'Couldn’t find where you are. Try again.'],
  ] as const)('refused (%s) turns the pill off and says why', async (reason, sentence) => {
    mockRough.mockResolvedValue({ found: false, reason });
    const t = await showSite();
    await press(t, 'Near me');
    await act(async () => {});
    expect(textIn(t)).toContain(sentence);
    expect(textIn(t)).toContain('Near me');
    expect(nearMe(t).props.accessibilityState).toMatchObject({ selected: false, busy: false });
    expect(ringsIn(nearMe(t))).toHaveLength(0);
  });

  it('pressed twice while locating asks once', async () => {
    const located = deferred<PositionOutcome>();
    mockRough.mockReturnValue(located.promise);
    const t = await showSite();
    await fireEvent.press(nearMe(t));
    await fireEvent.press(nearMe(t));
    expect(mockRough).toHaveBeenCalledTimes(1);
    await act(async () => located.resolve({ found: true, ...fix }));
    // The fix starts the nearby search on a timer, and its answer sets state. Settled here, inside
    // act(); left in flight, it landed after the test's last act() whenever the run was busy, and
    // React said so (#61).
    await settleNearMe();
    expect(mockRough).toHaveBeenCalledTimes(1);
  });

  // Pins the OUTCOME, not the `alive` guard: under React 19 a state update after unmount is a
  // silent no-op, so this stays green with the guard removed (checked). The guard is kept for
  // Review Focus 2 all the same; what this asserts is that nothing reaches the server or the form,
  // and that nothing is logged, which the suite-wide console check enforces (#61).
  it('a fix arriving after the page closed changes nothing', async () => {
    const located = deferred<PositionOutcome>();
    mockRough.mockReturnValue(located.promise);
    const t = await showSite();
    await press(t, 'Near me');
    await t.unmount();
    await act(async () => located.resolve({ found: true, ...fix }));
    expect(mockSearchSitesNear).not.toHaveBeenCalled();
    expect(mockComplete).not.toHaveBeenCalled();
  });
});

// --- The centre picker ------------------------------------------------------------------------------

// #36: each page reads the table it chooses from, and the centre page the one site *Near [site]*
// is measured from — never a whole table it does not list.
it('reads only the sites table on the site picker', async () => {
  await showSite();
  expect(mockUseDiveSites).toHaveBeenCalled();
  expect(mockUseDiveCenters).not.toHaveBeenCalled();
  expect(mockUseDiveSite).not.toHaveBeenCalled();
});

it('reads only the centres table and the dive’s one site on the centre picker', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-teti' } }));
  await showCenter();
  expect(mockUseDiveCenters).toHaveBeenCalled();
  expect(mockUseDiveSites).not.toHaveBeenCalled();
  expect(mockUseDiveSite).toHaveBeenCalledWith('s-teti');
});

// Review Focus 4: the dive names a site the catalogue does not hold (merged away, or never pulled).
it('offers no Near [site] when the dive’s site is not in the catalogue', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: { ...noDive, siteId: 's-gone' } }));
  mockUseDiveCenters.mockReturnValue(centersState([center({ id: 'c-near', name: 'Near Shop', latitude: 43.03, longitude: 16 })]));
  const t = await showCenter();
  expect(groupTitles(t)).toEqual([]);
  expect(rowNames(t)).toEqual([]);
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
  expect(rowNames(t)).toEqual(['Dived Shop', 'Near Shop']);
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
});

// --- When things go wrong ----------------------------------------------------------------------------

it('a failed catalogue read still lists Dived here, shows the unreadable message and offers Create', async () => {
  mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })], { error: new Error('nope') }));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  const t = await showSite();
  expect(groupTitles(t)).toEqual(['Dived here']);
  expect(rowNames(t)).toEqual(['Alpha']);
  expect(textIn(t)).toContain(catalogueUnreadable());
  await type(t, 'Zlatá');
  expect(rowNames(t)).toEqual(['Create “Zlatá”']);
  expect(textIn(t)).toContain(catalogueUnreadable());
});

// The other half of a failed read: the FIRST read failed, so there are no rows at all. The page
// says it could not read the catalogue, and never also says that nothing is near — a failed read
// counts as resolved (db/liveQuery.ts), so "resolved" alone would let the false empty through.
it('a first catalogue read that failed says so, never calls the catalogue empty, and offers Create', async () => {
  mockRough.mockResolvedValue({ found: true, latitude: 43, longitude: 16 });
  mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('nope') }));
  mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
  const t = await showSite();
  expect(rowNames(t)).toEqual([]);
  expect(textIn(t)).toContain(catalogueUnreadable());
  await press(t, 'Near me');
  // The fix starts the nearby search on a timer; settled here, as every test that ends with Near
  // me still on does, rather than left to whichever later act() the timer happens to fire in (#61).
  await settleNearMe();
  expect(nearMe(t).props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t)).toContain(catalogueUnreadable());
  expect(textIn(t).join(' ')).not.toContain('Nothing within');
  await type(t, 'Vis');
  expect(rowNames(t)).toEqual(['Create “Vis”']);
  expect(textIn(t).join(' ')).not.toContain('Nothing within');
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
  await press(t, 'Vis');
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
  // The row's name and the Selected line, at least.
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

  it('on a row completes once and closes one screen', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ id: 's-a', name: 'Alpha' })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 's-a' })]));
    const t = await showSite();
    await press(t, 'Alpha');
    await press(t, 'Alpha');
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(router.dismiss).toHaveBeenCalledTimes(1);
    expect(router.dismiss).toHaveBeenCalledWith(1);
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
    expect(mockComplete).not.toHaveBeenCalled();
    // …until `‹ Back` on the create page brings the diver here again.
    const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
    expect(focused).toBeDefined();
    await act(async () => {
      focused?.();
    });
    await press(t, 'Vis');
    expect(mockComplete).toHaveBeenCalledWith(token, { id: 's-vis', name: 'Vis' }, 1);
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
});

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('titles the page and words the create row in Czech', async () => {
    const t = await showSite();
    expect(textIn(t)).toContain('Vyberte lokalitu');
    expect(textIn(t)).toContain('Napište název a najděte lokalitu, nebo vytvořte novou.');
    await type(t, 'Vis', 'Hledat lokality');
    expect(rowNames(t)).toEqual(['Vytvořit „Vis“']);
    expect(textIn(t)).not.toContain('Choose a site');
  });
});

// --- The map (#30) ------------------------------------------------------------------------------

describe('the map (#30)', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });

  // With nothing dived to frame, the map opens on the rough location: here, beside Vis, where
  // these tests' places are — only the marks near the camera are drawn (#113). Said here rather
  // than left to whatever an earlier test's answer was (`clearAllMocks` keeps implementations).
  beforeEach(() => mockRough.mockResolvedValue({ found: true, ...at(43.06, 16.19) }));

  async function show(kind: 'site' | 'center' = 'site') {
    const t = await render(<PlacePickerScreen kind={kind} />);
    await act(async () => {});
    return t;
  }

  async function pressMap(t: RenderResult) {
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Map' }));
    });
  }

  const marks = (t: RenderResult) => allNodes(t).filter((n) => n.props?.coordinate !== undefined && n.props?.accessibilityLabel !== undefined);
  const markLabels = (t: RenderResult) => marks(t).map((n) => String(n.props.accessibilityLabel));
  const mapView = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined);

  async function pressMark(t: RenderResult, label: string) {
    const mark = marks(t).find((n) => n.props.accessibilityLabel === label);
    if (mark === undefined) throw new Error(`no mark labelled ${label}`);
    await act(async () => {
      (mark.props.onPress as () => void)();
    });
  }

  const cardName = (t: RenderResult) => hosts(t, styles.mapPickCardName).map(textOf)[0];
  const cardMeta = (t: RenderResult) => hosts(t, styles.mapPickCardMeta).map(textOf)[0];

  it('offers Map beside Near me, inverted while on', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43.06, 16.18) })]));
    const t = await show();
    expect(mapView(t)).toBeUndefined();
    await pressMap(t);
    expect(t.getByRole('button', { name: 'Map' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(mapView(t)).toBeDefined();
    expect(hosts(t, styles.pickerRow)).toHaveLength(0);
  });

  // **The list's notes stand over the map too** (review of PR #88): a catalogue that could not be
  // read leaves the map empty, and without the reason a diver would drop a pin for a place that is
  // there. The typing prompt stays the list's: the map has its own hint.
  it('says the catalogue could not be read over the map, as over the list', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43.06, 16.18) })], { error: new Error('nope') }));
    const t = await show();
    await pressMap(t);
    expect(mapView(t)).toBeDefined();
    expect(textIn(t)).toContain(catalogueUnreadable());
  });

  it('draws your sites with their count and the rest hollow', async () => {
    const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
    // Beside it, so on the map that opens on it (#113).
    mockUseDiveSites.mockReturnValue(sitesState([dived, site({ name: 'Stupišće', ...at(43.098, 16.296) })]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id }), dive({ siteId: dived.id, date: '2026-05-20' })]));
    const t = await show();
    await pressMap(t);
    expect(markLabels(t)).toEqual(['Modrá stěna, 2 dives', 'Stupišće, dive site']);
  });

  it('picks a mark through the same path as a row', async () => {
    const vis = site({ name: 'Vis', ...at(43.06, 16.18) });
    mockUseDiveSites.mockReturnValue(sitesState([vis]));
    const t = await show();
    await pressMap(t);
    await pressMark(t, 'Vis, dive site');
    expect(cardName(t)).toBe('Vis');
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Use this site' }));
    });
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: vis.id, name: 'Vis' }, 1);
  });

  it('says a mark’s line as its list row does', async () => {
    const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
    mockUseDiveSites.mockReturnValue(sitesState([dived]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id, date: '2026-11-22' })]));
    const t = await show();
    const listed = metaOf(rowFor(t, 'Modrá stěna'));
    await pressMap(t);
    await pressMark(t, 'Modrá stěna, 1 dive');
    expect(cardMeta(t)).toBe(listed);
  });

  it('closes the card when the search takes its mark off the map', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43.06, 16.18) }), site({ name: 'Ravnik', ...at(43.06, 16.28) })]));
    const t = await show();
    await pressMap(t);
    await pressMark(t, 'Vis, dive site');
    expect(cardName(t)).toBe('Vis');
    await act(async () => {
      fireEvent.changeText(t.getByLabelText('Search sites'), 'Rav');
    });
    expect(markLabels(t)).toEqual(['Ravnik, dive site']);
    expect(cardName(t)).toBeUndefined();
  });

  it('moves the map to show what the search found', async () => {
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43.06, 16.18) }), site({ name: 'Brač', ...at(43.3, 16.6) })]));
    mockUseDives.mockReturnValue(divesState([]));
    mockRequest.mockReturnValue(request({ selected: { id: null, name: '' } }));
    const t = await show();
    await pressMap(t);
    await act(async () => {
      fireEvent.changeText(t.getByLabelText('Search sites'), 'Bra');
    });
    expect(mapView(t)?.props.__camera).toMatchObject({ latitude: 43.3 });
    await act(async () => {
      fireEvent.changeText(t.getByLabelText('Search sites'), 'nothing here');
    });
    expect(mapView(t)?.props.__camera).toMatchObject({ latitude: 43.3 });
  });

  it('fills the square of a centre you have dived with', async () => {
    const used = center({ name: 'Nautica Vis', ...at(43.06, 16.18) });
    mockUseDiveCenters.mockReturnValue(centersState([used, center({ name: 'Blue Bay', ...at(43.05, 16.2) })]));
    mockUseDives.mockReturnValue(divesState([dive({ centerId: used.id })]));
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await show('center');
    await pressMap(t);
    expect(hosts(t, styles.mapSquareDived)).toHaveLength(1);
    expect(hosts(t, styles.mapSquare)).toHaveLength(2);
  });

  // Until #26 the browser's map was a sentence and the pill was not drawn there.
  it('draws the Map pill on the web too, now that the browser draws a real map (#26)', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const t = await show();
      expect(t.getByRole('button', { name: 'Map' })).toBeTruthy();
    } finally {
      os.restore();
    }
  });
});

describe('a new place on the map (#30)', () => {
  it('opens the create page with the pinned point and the typed name', async () => {
    const dived = site({ name: 'Modrá stěna', latitude: 43.1012, longitude: 16.2985 });
    mockUseDiveSites.mockReturnValue(sitesState([dived]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
    const t = await render(<PlacePickerScreen kind="site" />);
    await act(async () => {
      fireEvent.changeText(t.getByLabelText('Search sites'), 'Kut');
    });
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Map' }));
    });
    const map = allNodes(t).find((n) => n.props?.initialRegion !== undefined) as Node;
    await act(async () => {
      (map.props.onPress as (e: unknown) => void)({ nativeEvent: { coordinate: { latitude: 43.098474, longitude: 16.249551 } } });
    });
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Create a site here' }));
    });
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/site/new',
      params: { token: 'tok', name: 'Kut', latitude: '43.09847', longitude: '16.24955' },
    });
  });
});

describe('a map with nothing to frame (#30)', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });
  const mapView = (t: RenderResult) => allNodes(t).find((n) => n.props?.initialRegion !== undefined);

  async function show() {
    const t = await render(<PlacePickerScreen kind="site" />);
    await act(async () => {});
    return t;
  }

  async function pressMap(t: RenderResult) {
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Map' }));
    });
  }

  it('asks for the rough location only when the map has nothing to frame', async () => {
    mockRough.mockResolvedValue({ found: true, ...at(43.5, 16.4) });
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43.06, 16.18) })]));
    const asked = await show();
    await pressMap(asked);
    expect(mockRough).toHaveBeenCalledTimes(1);
    await cleanup();

    mockRough.mockClear();
    const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
    mockUseDiveSites.mockReturnValue(sitesState([dived]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
    const framed = await show();
    await pressMap(framed);
    expect(mockRough).not.toHaveBeenCalled();
    expect(mapView(framed)?.props.initialRegion).toMatchObject({ latitude: 43.1, longitude: expect.closeTo(16.3, 9) });
  });

  // **Not before the logbook has answered** (review of PR #88): before the reads, the places and the
  // dives are both `[]`, so a press then would take "nothing to frame" for the truth and ask for the
  // location — the permission sheet, on a first run — instead of opening on the places dived.
  it('waits for the logbook before Map does anything', async () => {
    const dived = site({ name: 'Modrá stěna', ...at(43.1, 16.3) });
    mockUseDiveSites.mockReturnValue(sitesState([], { resolved: false }));
    mockUseDives.mockReturnValue({ ...divesState([]), resolved: false });
    const t = await show();
    expect(t.getByRole('button', { name: 'Map' }).props.accessibilityState).toMatchObject({ disabled: true });
    await pressMap(t);
    expect(mockRough).not.toHaveBeenCalled();
    expect(mapView(t)).toBeUndefined();

    mockUseDiveSites.mockReturnValue(sitesState([dived]));
    mockUseDives.mockReturnValue(divesState([dive({ siteId: dived.id })]));
    await t.rerender(<PlacePickerScreen kind="site" />);
    expect(t.getByRole('button', { name: 'Map' }).props.accessibilityState).toMatchObject({ disabled: false });
    await pressMap(t);
    expect(mockRough).not.toHaveBeenCalled();
    expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.1 });
  });

  it('opens on the fix, and leaves Near me off', async () => {
    mockRough.mockResolvedValue({ found: true, ...at(43.5, 16.4) });
    const t = await show();
    await pressMap(t);
    await act(async () => {});
    expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.5, longitude: expect.closeTo(16.4, 9) });
    expect(t.getByRole('button', { name: 'Near me' }).props.accessibilityState).toMatchObject({ selected: false });
  });

  // **The map's refusal goes once Near me has found the diver** (review of PR #88): the map is then
  // on them, and "couldn't find where you are" above it would say the opposite of what it shows.
  it('drops the map’s refusal once Near me finds the diver', async () => {
    mockRough.mockResolvedValueOnce({ found: false, reason: 'timedOut' });
    const t = await show();
    await pressMap(t);
    await act(async () => {});
    expect(textIn(t)).toContain('Couldn’t find where you are. Try again.');
    mockRough.mockResolvedValueOnce({ found: true, ...at(43.5, 16.4) });
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name: 'Near me' }));
    });
    await act(async () => {});
    expect(t.getByRole('button', { name: 'Near me' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(textIn(t)).not.toContain('Couldn’t find where you are. Try again.');
  });

  it('opens zoomed out under the refusal sentence when refused', async () => {
    mockRough.mockResolvedValue({ found: false, reason: 'denied' });
    mockUseDiveSites.mockReturnValue(sitesState([site({ name: 'Vis', ...at(43, 16) }), site({ name: 'Brač', ...at(44, 17) })]));
    const t = await show();
    await pressMap(t);
    await act(async () => {});
    expect(textIn(t)).toContain('Location is off for Ponor. Turn it on in the device’s Settings.');
    expect(mapView(t)?.props.initialRegion).toMatchObject({ latitude: 43.5, longitude: expect.closeTo(16.5, 9) });
  });

  // The pill is inverted while the map is on, so its ring is in its word's colour (#153).
  it('turns the ring in Map and draws no map while the phone answers', async () => {
    const fix = deferred<PositionOutcome>();
    mockRough.mockReturnValue(fix.promise);
    const t = await show();
    await pressMap(t);
    const map = () => t.getByRole('button', { name: 'Map' });
    expect(map().props.accessibilityState).toMatchObject({ selected: true, busy: true });
    const [ring] = ringsIn(map());
    const { actionFg } = themeFor('light');
    const strokes = ring!.queryAll((n) => n.type === 'RNSVGCircle').map((n) => n.props.stroke.payload);
    expect(strokes).toEqual([processColor(actionFg), processColor(actionFg)]);
    expect(mapView(t)).toBeUndefined();
    await act(async () => {
      fix.resolve({ found: true, ...at(43.5, 16.4) });
    });
    expect(ringsIn(map())).toHaveLength(0);
    expect(map().props.accessibilityState).toMatchObject({ selected: true, busy: false });
  });

  /** #30's review focus: an answer that lands after the diver moved on changes nothing. */
  it('drops a fix that lands after Map was switched off', async () => {
    const fix = deferred<PositionOutcome>();
    mockRough.mockReturnValue(fix.promise);
    const t = await show();
    await pressMap(t);
    await pressMap(t);
    await act(async () => {
      fix.resolve({ found: true, ...at(43.5, 16.4) });
    });
    expect(mapView(t)).toBeUndefined();
    expect(t.getByRole('button', { name: 'Map' }).props.accessibilityState).toMatchObject({ selected: false });
  });

  it('drops a fix that lands after the page closed', async () => {
    const fix = deferred<PositionOutcome>();
    mockRough.mockReturnValue(fix.promise);
    const t = await show();
    await pressMap(t);
    await t.unmount();
    await act(async () => {
      fix.resolve({ found: true, ...at(43.5, 16.4) });
    });
    expect(mockRough).toHaveBeenCalledTimes(1);
  });
});

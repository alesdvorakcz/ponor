import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Platform, StyleSheet } from 'react-native';

import { addCenter, addSite, editCenter, editSite, findSiteTwins, type SiteTwin } from '../cloud/addToCatalogue';
import { useAuthSession } from '../cloud/useAuthSession';
import { createDiveSite, updateDiveSite } from '../db/catalogue';
import { saveOwnChanges } from '../db/placeVersions';
import { diveSites } from '../db/schema';
import { queueSuggestion } from '../db/suggestionQueue';
import { createTestDb } from '../db/testDb';
import { usePlaceRow } from '../db/usePlaceRow';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { useSuspended } from '../db/useSuspended';
import { useTrusted } from '../db/useTrusted';
import { useUnitSystem } from '../db/useUnitSystem';
import { SUPPORT_EMAIL } from '../domain/support';
import { type OwnField, type OwnFieldState } from '../domain/ownVersion';
import { takeSuggestionSent } from '../domain/suggestion';
import { type OwnVersion } from '../domain/types';
import { useDiscardGuard, type DiscardGuard } from '../hooks/useDiscardGuard';
import { setActiveLanguage } from '../i18n';
import { en } from '../i18n/en';
import { completePlacePick, placePickRequest, placePickSettled, type DiveContext, type PlacePickRequest } from '../navigation/placePick';
import { openPositionPicker, type PositionPickRequest } from '../navigation/positionPick';
import { countryFor, countryForAddress } from '../platform/geocode';
import { currentPosition, type PositionOutcome } from '../platform/location';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { pressableStyleOf } from '../testing/pressableStyleOf';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { drawnFields, walkedFields } from '../testing/walkFields';
import NewPlaceScreen from './NewPlaceScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ token: 'tok', name: 'Lom Leštinka' })),
  useFocusEffect: jest.fn(),
}));
// The question before something half-written is left, at its own seam: `useDiscardGuard.test.tsx` runs it
// against the real router. What is this page's is what counts as written, and when it may go freely.
const mockLeaveFreely = jest.fn();
jest.mock('../hooks/useDiscardGuard', () => ({ useDiscardGuard: jest.fn(() => mockLeaveFreely) }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/useTrusted', () => ({ useTrusted: jest.fn(() => false) }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
// The hand-back registry at its own seam, as `PlacePickerScreen.test.tsx` mocks it: its suite proves
// what completing does to the form and the stack; what is left here is when the page completes and
// with what.
jest.mock('../navigation/placePick', () => ({
  placePickRequest: jest.fn(),
  placePickSettled: jest.fn(() => false),
  completePlacePick: jest.fn(),
  firstParam: jest.requireActual('../navigation/placePick').firstParam,
  depthParam: jest.requireActual('../navigation/placePick').depthParam,
  pointFromParams: jest.requireActual('../navigation/placePick').pointFromParams,
}));
// The catalogue's writes and §2.3's duplicate check, at their own seam: `addToCatalogue.test.ts` proves
// what each writes and asks. This file owns which of them the page calls, when, and with what.
jest.mock('../cloud/addToCatalogue', () => ({
  findSiteTwins: jest.fn(),
  addSite: jest.fn(),
  addCenter: jest.fn(),
  editSite: jest.fn(),
  editCenter: jest.fn(),
}));
// The places the gate opens on, at their own seams, each proven by its own suite: `usePlaceRow` is the
// place as the diver sees it (Suggest), `usePlaceVersion` the place as held (Edit, and what a
// suggestion is measured against), the diver's version of it and which fields are theirs.
jest.mock('../db/usePlaceRow', () => ({ usePlaceRow: jest.fn() }));
jest.mock('../db/usePlaceVersion', () => ({ usePlaceVersion: jest.fn() }));
// The suggestion queue's write, at its own seam: `suggestionQueue.test.ts` proves the row it makes.
jest.mock('../db/suggestionQueue', () => ({ queueSuggestion: jest.fn() }));
// The diver's version's write, at its own seam: `placeVersions.test.ts` proves what it folds and keeps.
jest.mock('../db/placeVersions', () => ({ ...jest.requireActual('../db/placeVersions'), saveOwnChanges: jest.fn() }));
// The device's answer to "where am I" — the stored-pin request, unchanged — and its geocoder.
jest.mock('../platform/location', () => ({
  ...jest.requireActual('../platform/location'),
  currentPosition: jest.fn(),
}));
jest.mock('../platform/geocode', () => ({ countryFor: jest.fn(), countryForAddress: jest.fn() }));
// *Choose on map* hands its request to the placing screen's registry (#30), whose own suite proves
// what it does; this file owns what the page asks it and what the page does with the answer.
jest.mock('../navigation/positionPick', () => ({ openPositionPicker: jest.fn() }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));

/** What the page last told the guard. */
const guard = () => (useDiscardGuard as jest.Mock).mock.lastCall![0] as DiscardGuard;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;
const mockTwins = findSiteTwins as jest.MockedFunction<typeof findSiteTwins>;
const mockAddSite = addSite as jest.MockedFunction<typeof addSite>;
const mockAddCenter = addCenter as jest.MockedFunction<typeof addCenter>;
const mockEditSite = editSite as jest.MockedFunction<typeof editSite>;
const mockEditCenter = editCenter as jest.MockedFunction<typeof editCenter>;
const mockQueue = queueSuggestion as jest.MockedFunction<typeof queueSuggestion>;
const mockPlaceRow = usePlaceRow as jest.MockedFunction<typeof usePlaceRow>;
const mockPlaceVersion = usePlaceVersion as jest.MockedFunction<typeof usePlaceVersion>;
const mockSaveOwn = saveOwnChanges as jest.MockedFunction<typeof saveOwnChanges>;
const mockPosition = currentPosition as jest.MockedFunction<typeof currentPosition>;
const mockCountry = countryFor as jest.MockedFunction<typeof countryFor>;
const mockAddressCountry = countryForAddress as jest.MockedFunction<typeof countryForAddress>;
const mockFocusEffect = useFocusEffect as jest.MockedFunction<typeof useFocusEffect>;
const mockTrusted = useTrusted as jest.MockedFunction<typeof useTrusted>;
const mockSuspended = useSuspended as jest.MockedFunction<typeof useSuspended>;
const mockUnits = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;

const styles = makeStyles('light');

/** A position the phone answers *Use current position* with, in tests that need one on the page.
 * (It was the dive's own pin, handed over, until #39 took the position off the dive.) */
const pin = { latitude: 43.06, longitude: 16.18 };
// The dive's entry as a new site inherits it — a set of its one way in (#31, `siteFactsFrom`).
// A salt lake (#53): a dive in the ocean hides the Salinity row, and most tests here need the row.
const diveAt: DiveContext = { entry: ['boat'], salinity: 'salt', waterBody: 'lake', siteId: null, diveId: null };
const noDive: DiveContext = { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null };

/** One of §2.3's near-matches as `findSiteTwins` answers it — no country and no position unless
 * told, and through the site's own name. */
const twin = (value: string, id: string, over: Partial<SiteTwin> = {}): SiteTwin => ({
  value,
  id,
  country: null,
  point: null,
  relation: { kind: 'similar' },
  alsoCalled: null,
  ...over,
});

/** The same, for a match whose name IS the name typed (§2.3's exact device match). */
const sameName = (value: string, id: string): SiteTwin => twin(value, id, { relation: { kind: 'sameName' } });

const request = (over: Partial<PlacePickRequest> = {}): PlacePickRequest => ({
  kind: 'site',
  selected: null,
  dive: noDive,
  onPick: jest.fn(),
  ...over,
});

/** A promise the test settles by hand — a check, a write or a fix held in flight. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  mockParams.mockReturnValue({ token: 'tok', name: 'Lom Leštinka' });
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockRequest.mockReturnValue(request());
  mockTwins.mockResolvedValue([]);
  mockAddSite.mockResolvedValue('new-id');
  mockAddCenter.mockResolvedValue('new-centre-id');
  mockCountry.mockResolvedValue(null);
  mockAddressCountry.mockResolvedValue(null);
  mockUnits.mockReturnValue('metric');
  mockTrusted.mockReturnValue(false);
  mockSuspended.mockReturnValue(false);
  mockPlaceRow.mockReturnValue({ place: null, resolved: true });
  mockPlaceVersion.mockReturnValue({ version: null, publicPlace: null, states: new Map(), resolved: true });
  mockSaveOwn.mockResolvedValue(undefined);
  mockEditSite.mockResolvedValue(undefined);
  mockEditCenter.mockResolvedValue(undefined);
});

// --- Reading what was drawn ---------------------------------------------------------------------

type Node = NonNullable<RenderResult['root']>;

function allNodes(t: RenderResult): Node[] {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function stylesOf(node: Node): unknown[] {
  return [node.props?.style].flat(Infinity);
}

/** Every string under a node, in reading order — so a nested `Text` reads as one line. */
function textOf(node: Node): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .map(textOf);
}

const count = (t: RenderResult, text: string) => textIn(t).filter((line) => line === text).length;

function labelled(t: RenderResult, label: string): Node {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`the page rendered nothing labelled ${label}`);
  return node;
}

const has = (t: RenderResult, label: string) => allNodes(t).some((n) => n.props?.accessibilityLabel === label);

/** The symbols drawn inside a node (a real `SymbolView` resolves to `SymbolModule`). */
function symbolsIn(node: Node): unknown[] {
  return node.queryAll((c) => typeof c.type === 'string' && c.type.includes('SymbolModule')).map((c) => c.props.name);
}

/**
 * The `onPress` a node was rendered with, read off its fiber the way `fireEvent` itself finds it. A
 * test calls it to deliver taps from ONE render — two before the first one's re-render could disable
 * the control, as a real double tap can — or to tap a control `fireEvent` would refuse as disabled,
 * so it is the handler's own guard being tested and not only the `disabled` prop.
 */
function onPressOf(node: Node): () => void {
  type Fiber = { memoizedProps?: { onPress?: unknown } | null; return: Fiber | null };
  let fiber = (node as unknown as { unstable_fiber?: Fiber }).unstable_fiber ?? null;
  for (; fiber !== null; fiber = fiber.return) {
    const onPress = fiber.memoizedProps?.onPress;
    if (typeof onPress === 'function') return onPress as () => void;
  }
  throw new Error('nothing above this node handles a press');
}

/** The value a read-only row draws beside its label (the *Country* row). */
function rowValue(t: RenderResult, label: string): string | undefined {
  const row = allNodes(t).find(
    (n) =>
      typeof n.type === 'string' &&
      stylesOf(n).includes(styles.formFieldRow) &&
      n.queryAll((c) => c.type === 'Text').some((c) => textOf(c) === label),
  );
  const texts = row?.queryAll((c) => c.type === 'Text').map(textOf) ?? [];
  return texts.find((text) => text !== label);
}

const showSite = () => render(<NewPlaceScreen kind="site" />);
const showCenter = () => render(<NewPlaceScreen kind="center" />);

const saveButton = (t: RenderResult, label = 'Save site') => labelled(t, label);

async function press(t: RenderResult, label: string) {
  await fireEvent.press(labelled(t, label));
}

/** The turning rings inside a control (#153): an act on its way shows on the control that was pressed. */
const ringsIn = (node: Node): number => node.queryAll((n) => n.props?.testID === 'busy-ring').length;
const ringsOn = (t: RenderResult): number => allNodes(t).filter((n) => n.props?.testID === 'busy-ring').length;

/** Puts a position on the page the one way there is since #39 — *Use current position*, with the
 * phone answering `at`. (A dive handed its own pin over until then.) */
async function locateAt(t: RenderResult, at: { latitude: number; longitude: number } = pin) {
  mockPosition.mockResolvedValue({ found: true, ...at });
  await press(t, 'Use current position');
}

async function type(t: RenderResult, label: string, text: string) {
  await fireEvent.changeText(labelled(t, label), text);
}

/** Opens a closed group by its header, as a diver does (`FormGroup` says *Expand …* while shut). */
async function expand(t: RenderResult, title: string) {
  await press(t, `Expand ${title}`);
}

/** Every input labelled `label`, in reading order — the *Other name* rows share one label. */
function inputsLabelled(t: RenderResult, label: string): Node[] {
  return allNodes(t).filter((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === label);
}

const otherNames = (t: RenderResult): string[] => inputsLabelled(t, 'Other name').map((n) => n.props.value);

async function typeOtherName(t: RenderResult, index: number, text: string) {
  const row = inputsLabelled(t, 'Other name')[index];
  if (row === undefined) throw new Error(`the page has no other-name row ${index}`);
  await fireEvent.changeText(row, text);
}

/** Every #31 fact as `addSite` / `addCenter` is handed it when the page left it blank — `null`, or
 * an empty set. */
const NO_SITE_DETAILS = {
  description: null,
  siteTypes: [],
  suitableFor: null,
  maxDepthM: null,
  altitudeM: null,
  wreckName: null,
  wreckSunkYear: null,
  altNames: [],
};
const NO_CENTRE_DETAILS = {
  address: null,
  phone: null,
  email: null,
  openingHours: null,
  description: null,
  services: [],
  agencies: [],
};

// --- Opening ------------------------------------------------------------------------------------

it('prefills the typed name, salinity, water body and entry — and no position', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  mockCountry.mockResolvedValue('HR');
  const t = await showSite();

  expect(textIn(t)).toContain('New dive site');
  expect(textIn(t)).toContain('the name is the only thing required');
  expect(labelled(t, 'Name').props.value).toBe('Lom Leštinka');
  // A capital on the first letter only — most languages do not title-case a place's name.
  expect(labelled(t, 'Name').props.autoCapitalize).toBe('sentences');
  // No position from the dive: a dive carries none since #39, its place being its site. The card
  // says what a press does, and the country has nothing to answer to.
  expect(textIn(t)).toContain('asks the phone where you are');
  expect(mockCountry).not.toHaveBeenCalled();
  expect(rowValue(t, 'Country')).toBe('—');
  // The water and the entry, as the dive has them — each one marked as the dive's.
  expect(labelled(t, 'Salinity: Salt').props.accessibilityState).toMatchObject({ selected: true });
  expect(labelled(t, 'Water body: Lake').props.accessibilityState).toMatchObject({ selected: true });
  expect(labelled(t, 'Entry: Boat').props.accessibilityState).toMatchObject({ checked: true });
  expect(count(t, 'from this dive')).toBe(3);
  // Never the phone's position unasked (the spec's anti-goal).
  expect(mockPosition).not.toHaveBeenCalled();

  // A chip the diver changes is no longer the dive's.
  await press(t, 'Salinity: Fresh');
  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).toMatchObject({ selected: true });
  expect(count(t, 'from this dive')).toBe(2);
});

it('a centre’s position starts empty', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center', dive: diveAt }));
  const t = await showCenter();
  expect(textIn(t)).toContain('New dive centre');
  expect(textIn(t)).not.toContain('43.06000, 16.18000');
  expect(textIn(t)).toContain('asks the phone where you are');
  expect(rowValue(t, 'Country')).toBe('—');
  expect(mockCountry).not.toHaveBeenCalled();
  // A centre inherits its name alone: no water, no entry; a website instead, under *Contact*.
  expect(has(t, 'Salinity: Salt')).toBe(false);
  expect(textIn(t)).not.toContain('from this dive');
  await expand(t, 'Contact');
  const website = labelled(t, 'Website');
  expect(website.props.accessibilityValue).toEqual({ text: 'Not set' });
  // An address, not prose: the URL keyboard and AutoFill hint, and no capital on the first letter.
  expect(website.props).toMatchObject({ keyboardType: 'url', textContentType: 'URL', autoCapitalize: 'none' });
  expect(has(t, 'Save centre')).toBe(true);
});

// --- Position -----------------------------------------------------------------------------------

it('Use current position asks the device and shows the coordinates', async () => {
  const located = deferred<PositionOutcome>();
  mockPosition.mockReturnValue(located.promise);
  mockCountry.mockResolvedValue('CZ');
  const t = await showSite();
  expect(textIn(t)).toContain('asks the phone where you are');
  expect(rowValue(t, 'Country')).toBe('—');

  await press(t, 'Use current position');
  expect(textIn(t)).toContain('Locating…');
  expect(mockPosition).toHaveBeenCalledTimes(1);

  await act(async () => located.resolve({ found: true, latitude: 50.1, longitude: 14.4 }));
  expect(textIn(t)).toContain('50.10000, 14.40000');
  // The phone's position, asked for — not the dive's.
  expect(textIn(t)).not.toContain('from this dive');
  expect(mockCountry).toHaveBeenCalledWith(50.1, 14.4);
  expect(rowValue(t, 'Country')).toBe('CZ');
});

it('a site created from a dive takes the phone’s position once asked, and saves that', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  mockPosition.mockResolvedValue({ found: true, latitude: 50.1, longitude: 14.4 });
  const t = await showSite();
  await press(t, 'Use current position');
  expect(textIn(t)).toContain('50.10000, 14.40000');
  // The position is the phone's, never captioned as the dive's; the three chips still are.
  expect(count(t, 'from this dive')).toBe(3);
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledWith('Lom Leštinka', [], { latitude: 50.1, longitude: 14.4 });
  // The country handed on is the phone's position's.
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ latitude: 50.1, longitude: 14.4 }), 'private', {
    latitude: 50.1,
    longitude: 14.4,
    country: null,
  });
});

// `currentPosition` can take its full 20 s. A Save pressed meanwhile would write the row without the
// position the diver asked for, so Save waits for the answer.
it('Save is shut while Locating…, and saves the fix once it lands', async () => {
  const located = deferred<PositionOutcome>();
  mockPosition.mockReturnValue(located.promise);
  const t = await showSite();
  await press(t, 'Use current position');
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(saveButton(t))());
  expect(mockTwins).not.toHaveBeenCalled();
  expect(mockAddSite).not.toHaveBeenCalled();

  await act(async () => located.resolve({ found: true, latitude: 50.1, longitude: 14.4 }));
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: false });
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(
    expect.objectContaining({ latitude: 50.1, longitude: 14.4 }), 'private',
    { latitude: 50.1, longitude: 14.4, country: null },
  );
});

// The server's check was asked around the old position, so a new one is a new question.
it('a new position forgets the question', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  mockPosition.mockResolvedValue({ found: true, latitude: 50.1, longitude: 14.4 });
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');

  await press(t, 'Use current position');
  expect(textIn(t)).not.toContain('Did you mean “Lom Leština”?');
  expect(has(t, 'Save site')).toBe(true);
  mockTwins.mockResolvedValue([]);
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledTimes(2);
  expect(mockTwins).toHaveBeenLastCalledWith('Lom Leštinka', [], { latitude: 50.1, longitude: 14.4 });
  expect(mockAddSite).toHaveBeenCalledTimes(1);
});

it('Use current position pressed twice at once asks the device once', async () => {
  const located = deferred<PositionOutcome>();
  mockPosition.mockReturnValue(located.promise);
  const t = await showSite();
  const locate = onPressOf(labelled(t, 'Use current position'));
  await act(async () => {
    locate();
    locate();
  });
  expect(mockPosition).toHaveBeenCalledTimes(1);
  await act(async () => located.resolve({ found: true, latitude: 50.1, longitude: 14.4 }));
  expect(mockPosition).toHaveBeenCalledTimes(1);
});

it.each([
  ['servicesOff', 'Location Services are off for this device. Turn them on to pin a place.'],
  ['denied', 'Ponor is not allowed to use your location. Allow it in the device’s Settings, then tap again.'],
  ['timedOut', 'That took too long. Try again where there is more sky.'],
  [
    'imprecise',
    'That fix was only good to about 100 m — too rough to pin a dive site. Try again where there is more sky.',
  ],
  ['failed', 'Could not get a location fix. Try again in a moment.'],
] as const)('a refusal (%s) shows its sentence and keeps the position empty', async (reason, sentence) => {
  mockPosition.mockResolvedValue({ found: false, reason });
  const t = await showSite();
  await press(t, 'Use current position');
  expect(textIn(t)).toContain(sentence);
  expect(textIn(t)).toContain('asks the phone where you are');
  expect(mockCountry).not.toHaveBeenCalled();
});

// A browser has no Settings: there a denial names the page's permission instead (#161).
it('a denial in a browser names the browser, not the device’s Settings', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    mockPosition.mockResolvedValue({ found: false, reason: 'denied' });
    const t = await showSite();
    await press(t, 'Use current position');
    expect(textIn(t)).toContain(
      'Ponor is not allowed to use your location. Allow it for this page in the browser, then tap again.',
    );
    expect(textIn(t).join(' ')).not.toContain('Settings');
  } finally {
    os.restore();
  }
});

// --- Who is creating ----------------------------------------------------------------------------

it('a guest sees no chips and the guest head', async () => {
  const guestLine = 'Only yours, on this phone. You can share it with the community from its page once you sign in.';
  const guest = await showSite();
  expect(textIn(guest)).toContain('the name is the only thing required');
  expect(textIn(guest)).toContain(guestLine);
  expect(has(guest, 'Who sees it: Everyone')).toBe(false);
  expect(has(guest, 'Who sees it: Only me')).toBe(false);
  expect(textIn(guest)).not.toContain('Who sees it');
  await cleanup();

  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });
  const diver = await showSite();
  expect(textIn(diver)).not.toContain(guestLine);
  expect(textIn(diver)).toContain('the name is required, and the position to share it');
});

// --- Who sees it (#54) --------------------------------------------------------------------------

const signIn = () => mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });

it('a signed-in diver sees the chips with Everyone chosen', async () => {
  signIn();
  const t = await showSite();
  expect(textIn(t)).toContain('Who sees it');
  expect(labelled(t, 'Who sees it: Everyone').props.accessibilityState).toMatchObject({ selected: true });
  expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: false });
  // No position yet, so the line that outranks the rest.
  expect(textIn(t)).toContain('Others need to know where it is. Add its position above, or choose Only me.');
});

it('a centre asks who sees it in its own words and keeps the site line for a position', async () => {
  signIn();
  const t = await showCenter();
  expect(textIn(t)).toContain('Who sees it');
  await locateAt(t);
  expect(textIn(t)).toContain('Others see it once it’s checked. Until then only you do, and you can change anything.');
});

it('the line under the chips follows the choice and whether the diver is trusted', async () => {
  signIn();
  const t = await showSite();
  await locateAt(t);
  expect(textIn(t)).toContain('Others see it once it’s checked. Until then only you do, and you can change anything.');
  await cleanup();

  mockTrusted.mockReturnValue(true);
  const trusted = await showSite();
  await locateAt(trusted);
  expect(textIn(trusted)).toContain('Others see it as soon as it syncs.');
  await press(trusted, 'Who sees it: Only me');
  expect(textIn(trusted)).toContain('Only you see it. You can share it later from its page.');
});

it('Save is quiet with Everyone and no position', async () => {
  signIn();
  const t = await showSite();
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(saveButton(t))());
  expect(mockAddSite).not.toHaveBeenCalled();
  await locateAt(t);
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: false });
});

it('Save waits while the session resolves, so a signed-in diver is never saved Only me unasked', async () => {
  // PR #127's review: the name comes prefilled from the picker, and the keychain is slow.
  mockUseAuthSession.mockReturnValue({ session: null, resolved: false });
  const t = await showSite();
  await locateAt(t);
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(saveButton(t))());
  expect(mockAddSite).not.toHaveBeenCalled();

  // Once it resolves signed in, the chips are there and Save shares: 'saving writes pending for
  // Everyone and private for Only me' below.
});

it('Only me saves with the name alone', async () => {
  signIn();
  const t = await showSite();
  // Everyone needs a position, so Save is shut and dims until *Only me* makes it possible.
  expect(saveButton(t).props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(stylesOf(saveButton(t))).toContainEqual(styles.controlWaiting);
  await press(t, 'Who sees it: Only me');
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: false });
  expect(stylesOf(saveButton(t))).not.toContainEqual(styles.controlWaiting);
});

it('saving writes pending for Everyone and private for Only me', async () => {
  signIn();
  const shared = await showSite();
  await locateAt(shared);
  await press(shared, 'Save site');
  expect(mockAddSite).toHaveBeenLastCalledWith(expect.anything(), 'pending', expect.anything());
  await cleanup();

  const mine = await showSite();
  await press(mine, 'Who sees it: Only me');
  await press(mine, 'Save site');
  expect(mockAddSite).toHaveBeenLastCalledWith(expect.anything(), 'private', undefined);
  await cleanup();

  const centre = await showCenter();
  await press(centre, 'Who sees it: Only me');
  await press(centre, 'Save centre');
  expect(mockAddCenter).toHaveBeenLastCalledWith(expect.anything(), 'private', undefined, undefined);
});

it('a guest saves with the name alone and writes private', async () => {
  const t = await showSite();
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenLastCalledWith(expect.anything(), 'private', undefined);
});

// --- Saving a site ------------------------------------------------------------------------------

it('Save with no near match creates the site and returns its id and name to the form, closing both pages', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  await locateAt(t);
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledWith('Lom Leštinka', [], pin);
  expect(mockAddSite).toHaveBeenCalledWith(
    {
      name: 'Lom Leštinka',
      latitude: 43.06,
      longitude: 16.18,
      entry: ['boat'],
      salinity: 'salt',
      waterBody: 'lake',
      ...NO_SITE_DETAILS,
    }, 'private',
    // The *Country* row's answer for this very pin (`—`, here), so Save asks the geocoder nothing.
    { ...pin, country: null },
  );
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 2);
  expect(router.back).not.toHaveBeenCalled();
});

it('saves the name as trimmed, and a site with no position and no water as nulls', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Kotelna' });
  const t = await showSite();
  await type(t, 'Name', '  Nová Kotelna  ');
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledWith('Nová Kotelna', [], null);
  expect(mockAddSite).toHaveBeenCalledWith(
    {
      name: 'Nová Kotelna',
      latitude: null,
      longitude: null,
      entry: [],
      salinity: null,
      waterBody: null,
      ...NO_SITE_DETAILS,
    }, 'private',
    // No position, so nothing was looked up and nothing is handed over.
    undefined,
  );
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Nová Kotelna' }, 2);
});

it('Save is disabled while the name is blank', async () => {
  const t = await showSite();
  await type(t, 'Name', '   ');
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(saveButton(t))());
  expect(mockTwins).not.toHaveBeenCalled();
  expect(mockAddSite).not.toHaveBeenCalled();
});

it('a near match is asked first; the second press creates anyway', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');
  expect(mockAddSite).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();

  await press(t, 'Save as a new site anyway');
  expect(mockTwins).toHaveBeenCalledTimes(1);
  expect(mockAddSite).toHaveBeenCalledTimes(1);
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 2);
});

// How a match relates is `findSiteTwins`' answer (`twinRelation`), and the page words it: it folds
// no name itself.
it('an exact device match gets its own sentence, not a question', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'lom lestinka' });
  mockTwins.mockResolvedValue([sameName('Lom Leštinka', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('“Lom Leštinka” is already a site.');
  expect(textIn(t).join(' ')).not.toContain('Did you mean');
  expect(has(t, 'Save as a new site anyway')).toBe(true);
});

// #31's third sentence: a match on another name is neither a guess nor the same name. Here the
// issue's own case — *Stone Gate*, typed with *Kamena vrata* beside it, meets an existing
// *Kamena vrata* — and a tap opens that site, as any match's does.
it('says “Kamena vrata” is another name for Stone Gate', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Stone Gate' });
  mockTwins.mockResolvedValue([
    twin('Kamena vrata', 's-kamena', { relation: { kind: 'otherName', alias: 'Kamena vrata', name: 'Stone Gate' } }),
  ]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('“Kamena vrata” is another name for Stone Gate.');
  expect(textIn(t).join(' ')).not.toContain('Did you mean');
  expect(textIn(t).join(' ')).not.toContain('is already a site');
  expect(has(t, 'Save as a new site anyway')).toBe(true);
  await press(t, '“Kamena vrata” is another name for Stone Gate.');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-kamena', pick: 'tok', depth: '3' } });
});

// The owner's call of 2026-11-17: a guess that came through one of the site's other names says
// which, so *Kamena vrat* typed is not left wondering why *Stone Gate* came up. A guess through the
// site's own name still asks the plain question, and the device's exact finding on an other name
// keeps its own sentence whatever the server said.
it('says which other name a guess came through', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Kamena vrat' });
  mockTwins.mockResolvedValue([
    twin('Stone Gate', 's-stone', { alsoCalled: 'Kamena vrata' }),
    twin('Lom Leština', 's-twin'),
    twin('Silfra', 's-silfra', {
      relation: { kind: 'otherName', alias: 'Kamena vrata', name: 'Silfra' },
      alsoCalled: 'Kamena vrata',
    }),
  ]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Did you mean “Stone Gate” (also called Kamena vrata)?');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');
  expect(textIn(t)).toContain('“Kamena vrata” is another name for Silfra.');
  expect(textIn(t).join(' ')).not.toContain('Did you mean “Silfra”');
  await press(t, 'Did you mean “Stone Gate” (also called Kamena vrata)?');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-stone', pick: 'tok', depth: '3' } });
});

// The question is asked about the row Save would write: its other names clean (`cleanAltNames`) —
// no blank, no repeat, nothing that is the name itself — exactly as they are then saved.
it('asks with the other names it will save', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Stone Gate' });
  const t = await showSite();
  await expand(t, 'Other names');
  for (const [index, other] of [' Kamena vrata ', 'stone gate', 'Kamená Vrata'].entries()) {
    await typeOtherName(t, index, other);
    await press(t, 'Add another name');
  }
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledWith('Stone Gate', ['Kamena vrata'], null);
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ altNames: ['Kamena vrata'] }), 'private', undefined);
});

// The server's half was asked with the other names that were on the page, so changing one is a new
// question, as a new name or a new position is.
it('forgets a standing question when an other name changes', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');

  await expand(t, 'Other names');
  await typeOtherName(t, 0, 'Lom pod Leštinou');
  expect(textIn(t)).not.toContain('Did you mean “Lom Leština”?');
  expect(has(t, 'Save site')).toBe(true);
  mockTwins.mockResolvedValue([]);
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledTimes(2);
  expect(mockTwins).toHaveBeenLastCalledWith('Lom Leštinka', ['Lom pod Leštinou'], null);
  expect(mockAddSite).toHaveBeenCalledTimes(1);
});

// Owner's call on PR #35: a diver checks a match is really the same place before using it, so a tap
// opens the site's own page — carrying the form's token, for its *Use this site* — and picks nothing.
it('tapping a match opens that site’s page with the pick token, and picks nothing', async () => {
  mockTwins.mockResolvedValue([sameName('Lom Leštinka', 's-same'), twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Did you mean “Lom Leština”?');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-twin', pick: 'tok', depth: '3' } });
  expect(mockComplete).not.toHaveBeenCalled();
  expect(mockAddSite).not.toHaveBeenCalled();
  // One way off while that page opens: a second tap, on the other match, on Save or on Back, does
  // nothing more.
  await press(t, '“Lom Leštinka” is already a site.');
  await act(async () => onPressOf(labelled(t, 'Save as a new site anyway'))());
  await press(t, 'Go back');
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.back).not.toHaveBeenCalled();
  expect(mockAddSite).not.toHaveBeenCalled();
});

// `‹ Back` on the match's page returns here exactly as it was left — the name, the chips, the
// position and the question still standing — and the page is usable again.
it('comes back from a match’s page as it was left, and can open another or save anyway', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  mockTwins.mockResolvedValue([sameName('Lom Leštinka', 's-same'), twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await locateAt(t);
  await press(t, 'Salinity: Fresh');
  await press(t, 'Save site');
  await press(t, 'Did you mean “Lom Leština”?');
  const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
  expect(focused).toBeDefined();
  await act(async () => {
    focused?.();
  });
  expect(labelled(t, 'Name').props.value).toBe('Lom Leštinka');
  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t)).toContain('43.06000, 16.18000');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');
  await press(t, '“Lom Leštinka” is already a site.');
  expect(router.push).toHaveBeenLastCalledWith({ pathname: '/site/[id]', params: { id: 's-same', pick: 'tok', depth: '3' } });
  await act(async () => {
    focused?.();
  });
  await press(t, 'Save as a new site anyway');
  expect(mockAddSite).toHaveBeenCalledTimes(1);
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 2);
});

// The owner's call on PR #35: the match's country and how far it is from the position on the page,
// so a diver can judge it before opening it — and no fold chevron, which §0.6 spends on in-place
// disclosure. The tap opens a page, which #5 says with a drawn › (below), not a symbol.
it('words a match with its country and its distance from the position on the page, and draws no symbol', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  // 0.0011° of latitude north of the position on the page: about 122 m, read to the nearest ten.
  mockTwins.mockResolvedValue([
    twin('Lom Leština', 's-twin', { country: 'HR', point: { latitude: 43.0611, longitude: 16.18 } }),
  ]);
  const t = await showSite();
  await locateAt(t);
  await press(t, 'Save site');
  expect(textIn(t)).toContain('HR · 120 m away');
  expect(labelled(t, 'Did you mean “Lom Leština”?').props.accessibilityHint).toBe('HR · 120 m away');
  expect(symbolsIn(labelled(t, 'Did you mean “Lom Leština”?'))).toEqual([]);
});

it('leaves out the distance when either place has no position, and the line when nothing is known', async () => {
  mockTwins.mockResolvedValue([
    twin('Lom Leština', 's-twin', { country: 'HR', point: { latitude: 43.0611, longitude: 16.18 } }),
    sameName('Lom Leštinka', 's-same'),
  ]);
  // No position on the page: nobody pressed *Use current position*.
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('HR');
  expect(textIn(t).join(' ')).not.toContain('away');
  // The second match knows neither, so it is the sentence alone.
  const same = labelled(t, '“Lom Leštinka” is already a site.');
  expect(same.props.accessibilityHint).toBeUndefined();
  expect(same.queryAll((n) => n.type === 'Text').map(textOf)).toEqual(['“Lom Leštinka” is already a site.']);
});

// #5: a near match opens that site's page and *Choose on map* the placing page, so each ends in ›
// — the row's last child, centred on it as a Settings row's is. *Use current position* asks the
// device on the spot, an act, so it carries no mark.
it('ends each near match and Choose on map in ›, and leaves Use current position unmarked', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin'), sameName('Lom Leštinka', 's-same')]);
  const t = await showSite();
  await press(t, 'Save site');
  const pageMarks = (node: Node) => node.queryAll((n) => n.props?.testID === 'row-mark-page');
  for (const label of ['Did you mean “Lom Leština”?', '“Lom Leštinka” is already a site.', 'Choose on map']) {
    const row = labelled(t, label);
    const [mark] = pageMarks(row);
    expect(`${label}: ${String(pageMarks(row).length)}`).toBe(`${label}: 1`);
    // Last in the row, in the wrapper that takes the row's 12 gap back, so it stands 10 after the
    // words rather than 22 (#5).
    const last = row.children[row.children.length - 1];
    const wrapped =
      last !== undefined && typeof last !== 'string' && [last.props.style].flat().includes(styles.rowMarkAfterGap) && last.children[0] === mark;
    expect(`${label}: ${String(wrapped)}`).toBe(`${label}: true`);
    expect(`${label}: ${String(StyleSheet.flatten(row.props.style)?.alignItems)}`).toBe(`${label}: center`);
    expect(`${label}: ${String(StyleSheet.flatten(row.props.style)?.flexDirection)}`).toBe(`${label}: row`);
  }
  const locate = labelled(t, 'Use current position');
  expect(locate.queryAll((n) => String(n.props?.testID ?? '').startsWith('row-mark-'))).toHaveLength(0);

  // Pinned, the same row still opens the placing page.
  mockParams.mockReturnValue({ token: 'tok', name: 'Kut', latitude: '43.09847', longitude: '16.24955' });
  const pinned = await showSite();
  expect(pageMarks(labelled(pinned, 'Pinned on the map'))).toHaveLength(1);
});

// Every Pressable answers the finger (#5): a near match is a row on `bg`, so it fills `surface`
// while held; the position card's rows sit on `surface`, so they fill `border`.
it('fills a near match with surface and a position row with border while held', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  const held = (label: string) =>
    StyleSheet.flatten(pressableStyleOf(labelled(t, label))({ pressed: true, hovered: false }) as never)?.backgroundColor;
  expect(held('Did you mean “Lom Leština”?')).toBe(themeFor('light').surface);
  expect(held('Use current position')).toBe(themeFor('light').border);
  expect(held('Choose on map')).toBe(themeFor('light').border);
});

it('editing the name forgets the question', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Did you mean “Lom Leština”?');

  await type(t, 'Name', 'Lom Leštinka II');
  expect(textIn(t)).not.toContain('Did you mean “Lom Leština”?');
  expect(has(t, 'Save site')).toBe(true);
  // The next press is about a new name, so it is checked again rather than created.
  mockTwins.mockResolvedValue([]);
  await press(t, 'Save site');
  expect(mockTwins).toHaveBeenCalledTimes(2);
  expect(mockTwins).toHaveBeenLastCalledWith('Lom Leštinka II', [], null);
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka II' }, 2);
});

// What is written is what is on screen: from Save until a question or a failure hands them back,
// the name and the chips cannot change underneath the check or the write.
it('holds the name and the chips still while the check is out', async () => {
  const checked = deferred<SiteTwin[]>();
  mockTwins.mockReturnValue(checked.promise);
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  await press(t, 'Save site');
  expect(labelled(t, 'Name').props.editable).toBe(false);
  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).toMatchObject({ disabled: true });
  await type(t, 'Name', 'Lom Leštinka II');
  await press(t, 'Salinity: Fresh');
  expect(labelled(t, 'Name').props.value).toBe('Lom Leštinka');
  expect(labelled(t, 'Salinity: Salt').props.accessibilityState).toMatchObject({ selected: true });

  await act(async () => checked.resolve([twin('Lom Leština', 's-twin')]));
  // The question hands them back.
  expect(labelled(t, 'Name').props.editable).not.toBe(false);
  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).not.toMatchObject({ disabled: true });
});

it('a failed write shows the failed line and does not complete', async () => {
  const failedLine = "Couldn't save that just now. Nothing on the dive has changed.";
  mockAddSite.mockRejectedValueOnce(new Error('disk full'));
  const t = await showSite();
  await press(t, 'Save site');
  expect(textIn(t)).toContain(failedLine);
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
  // The button comes back, and a retry goes through.
  expect(saveButton(t).props.accessibilityState).toMatchObject({ disabled: false });
  await press(t, 'Save site');
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 2);
  expect(textIn(t)).not.toContain(failedLine);
});

// --- Waiting (#153) -----------------------------------------------------------------------------
// Save asks the server whether the site is there already, for up to four seconds. The word stays and
// the ring turns before it; until this issue the word became *Saving…* and nothing moved.

it('Save keeps its word and turns the ring while the server is asked', async () => {
  const checked = deferred<SiteTwin[]>();
  mockTwins.mockReturnValue(checked.promise);
  const t = await showSite();
  expect(ringsOn(t)).toBe(0);
  await press(t, 'Save site');
  expect(textIn(t)).toContain('Save site');
  expect(ringsIn(saveButton(t))).toBe(1);
  expect(ringsOn(t)).toBe(1);
  expect(saveButton(t).props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(stylesOf(saveButton(t))).not.toContainEqual(styles.controlWaiting);

  // Answered with a question: the ring goes and the button waits for the diver again.
  await act(async () => checked.resolve([twin('Lom Leština', 's-twin')]));
  expect(ringsOn(t)).toBe(0);
  expect(saveButton(t, 'Save as a new site anyway').props.accessibilityState).toEqual({ disabled: false, busy: false });
});

it('the answer *anyway* keeps its own word under the ring', async () => {
  const written = deferred<string>();
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Save as a new site anyway');
  expect(textIn(t)).toContain('Save as a new site anyway');
  expect(ringsIn(saveButton(t, 'Save as a new site anyway'))).toBe(1);
  await act(async () => written.resolve('new-id'));
});

it('a save that fails takes the ring away and can be pressed again', async () => {
  const written = deferred<string>();
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Save site');
  expect(ringsIn(saveButton(t))).toBe(1);
  await act(async () => written.reject(new Error('disk full')));
  expect(ringsOn(t)).toBe(0);
  expect(saveButton(t).props.accessibilityState).toEqual({ disabled: false, busy: false });
});

it('Use current position turns the ring in its glyph’s place, and Save dims until the phone answers', async () => {
  const located = deferred<PositionOutcome>();
  mockPosition.mockReturnValue(located.promise);
  const t = await showSite();
  const row = () => labelled(t, 'Use current position');
  const glyphs = symbolsIn(row()).length;
  expect(glyphs).toBe(1);

  await press(t, 'Use current position');
  expect(ringsIn(row())).toBe(1);
  expect(symbolsIn(row())).toHaveLength(0);
  expect(textIn(t)).toContain('Locating…');
  expect(row().props.accessibilityState).toEqual({ disabled: true, busy: true });
  // The other way to set it is shut, and not busy: nothing of its own is on its way.
  expect(labelled(t, 'Choose on map').props.accessibilityState).toEqual({ disabled: true, busy: false });
  // Save is shut while the phone looks, and says so; the one ring is the row's.
  expect(stylesOf(saveButton(t))).toContainEqual(styles.controlWaiting);
  expect(saveButton(t).props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(ringsOn(t)).toBe(1);

  await act(async () => located.resolve({ found: false, reason: 'timedOut' }));
  expect(ringsOn(t)).toBe(0);
  expect(symbolsIn(row())).toHaveLength(1);
  expect(stylesOf(saveButton(t))).not.toContainEqual(styles.controlWaiting);
});

// Review Focus 1: both presses land before the page re-renders, so `disabled` cannot be what stops
// the second — they are delivered from the same render, as a real double tap can be.
it('Save pressed twice while saving creates one row', async () => {
  const checked = deferred<SiteTwin[]>();
  const written = deferred<string>();
  mockTwins.mockReturnValue(checked.promise);
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  const save = onPressOf(saveButton(t));
  await act(async () => {
    save();
    save();
  });
  expect(mockTwins).toHaveBeenCalledTimes(1);
  expect(saveButton(t).props.accessibilityState).toEqual({ disabled: true, busy: true });

  await act(async () => checked.resolve([]));
  await act(async () => onPressOf(saveButton(t))());
  expect(mockAddSite).toHaveBeenCalledTimes(1);

  await act(async () => written.resolve('new-id'));
  // And once it has gone through, the page is on its way out: nothing makes a second row.
  await act(async () => onPressOf(saveButton(t))());
  expect(mockTwins).toHaveBeenCalledTimes(1);
  expect(mockAddSite).toHaveBeenCalledTimes(1);
  expect(mockComplete).toHaveBeenCalledTimes(1);
});

// Review Focus 2. Under React 19 a state update after unmount is a silent no-op, so what this pins is
// the outcome — nothing written, nothing delivered, nothing logged — rather than the guard itself.
// "Nothing logged" here and in the next two is the suite-wide console check's to enforce (#61).
it('closing the page while the check is out delivers nothing', async () => {
  const checked = deferred<SiteTwin[]>();
  mockTwins.mockReturnValue(checked.promise);
  const t = await showSite();
  await press(t, 'Save site');
  await t.unmount();
  await act(async () => checked.resolve([]));
  expect(mockAddSite).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
});

it('closing the page while the write is out keeps the row and delivers nothing', async () => {
  const written = deferred<string>();
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledTimes(1);
  await t.unmount();
  await act(async () => written.resolve('new-id'));
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
});

// `‹ Back` while the write is out: the page is already leaving, so the write landing a moment later
// must not also complete — a `dismiss(2)` after the pop would close the dive form itself.
it('‹ Back goes back once, and a write landing after it delivers nothing', async () => {
  const written = deferred<string>();
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Go back');
  await press(t, 'Go back');
  expect(router.back).toHaveBeenCalledTimes(1);
  await act(async () => written.resolve('new-id'));
  expect(mockComplete).not.toHaveBeenCalled();
});

it('‹ Back while the check is out writes nothing', async () => {
  const checked = deferred<SiteTwin[]>();
  mockTwins.mockReturnValue(checked.promise);
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Go back');
  await act(async () => checked.resolve([]));
  expect(mockAddSite).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalledTimes(1);
});

// The diver answered the question with *anyway*; a match tapped while that write is out would pair
// the dive with the old site and then be overwritten by the new row.
it('a match is inert while the write it was answered with is out', async () => {
  const written = deferred<string>();
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Save as a new site anyway');
  await act(async () => onPressOf(labelled(t, 'Did you mean “Lom Leština”?'))());
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  await act(async () => written.resolve('new-id'));
  expect(mockComplete).toHaveBeenCalledTimes(1);
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 2);
});

// Review Focus 3: the registry lost the request (a JS reload under the open pages).
it('a token the registry no longer knows still creates, and just goes back', async () => {
  mockRequest.mockReturnValue(null);
  const t = await showSite();
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledTimes(1);
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalledTimes(1);
});

// The create page is opened from the picker (two screens above the form) or from the map's card (three);
// it says so in `depth`, and its near-match's page is one screen deeper again.
it('a create page opened from the map closes three screens', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Lom Leštinka', depth: '3' });
  const t = await showSite();
  await press(t, 'Save site');
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-id', name: 'Lom Leštinka' }, 3);
});

it('its near-match opens the site page one deeper', async () => {
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  mockParams.mockReturnValue({ token: 'tok', name: 'Lom Leštinka', depth: '3' });
  const t = await showSite();
  await press(t, 'Save site');
  await press(t, 'Did you mean “Lom Leština”?');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]', params: { id: 's-twin', pick: 'tok', depth: '4' } });
});

// --- Saving a centre ----------------------------------------------------------------------------

it('a centre saves straight away with its website and no check', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Ponorka' });
  mockRequest.mockReturnValue(request({ kind: 'center', dive: diveAt }));
  const t = await showCenter();
  await expand(t, 'Contact');
  await type(t, 'Website', '  https://ponorka.example  ');
  await press(t, 'Save centre');
  expect(mockTwins).not.toHaveBeenCalled();
  expect(mockAddSite).not.toHaveBeenCalled();
  expect(mockAddCenter).toHaveBeenCalledWith(
    {
      name: 'Ponorka',
      latitude: null,
      longitude: null,
      website: 'https://ponorka.example',
      ...NO_CENTRE_DETAILS,
    }, 'private',
    undefined,
    undefined,
  );
  expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'new-centre-id', name: 'Ponorka' }, 2);
});

it('holds a centre’s website still while the write is out', async () => {
  const written = deferred<string>();
  mockAddCenter.mockReturnValue(written.promise);
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await expand(t, 'Contact');
  await press(t, 'Save centre');
  expect(labelled(t, 'Website').props.editable).toBe(false);
  expect(labelled(t, 'Name').props.editable).toBe(false);
  await act(async () => written.resolve('new-centre-id'));
});

it('a centre with a position and no website saves both halves of the pin and a null website', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Ponorka' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockPosition.mockResolvedValue({ found: true, latitude: 43.1, longitude: 16.2 });
  const t = await showCenter();
  await press(t, 'Use current position');
  await press(t, 'Save centre');
  expect(mockAddCenter).toHaveBeenCalledWith(
    { name: 'Ponorka', latitude: 43.1, longitude: 16.2, website: null, ...NO_CENTRE_DETAILS }, 'private',
    { latitude: 43.1, longitude: 16.2, country: null },
    undefined,
  );
});

// --- What else a place says (issue #31) -----------------------------------------------------------

// The canvas's round 3: the description is what a diver opens a place to learn, so it is an
// ordinary field straight under the name — and public, which the row says.
it('puts the description straight under the name, saying everyone can read it', async () => {
  const t = await showSite();
  const lines = textIn(t);
  const at = lines.indexOf('Name');
  // An empty description reads *Not set* on its box's first line (#5).
  expect(lines.slice(at, at + 5)).toEqual(['Name', 'Description', 'everyone can read it', 'Not set', 'Position']);
  expect(lines.indexOf('Use current position')).toBeGreaterThan(at);
  const description = labelled(t, 'Description');
  expect(description.props).toMatchObject({ accessibilityValue: { text: 'Not set' }, multiline: true, autoCapitalize: 'sentences' });
  // The server's cap (#59), so the diver meets it here rather than losing text to it.
  expect(description.props.maxLength).toBe(2000);
});

it('puts a centre’s address under its name, and the description under the address', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  const lines = textIn(t);
  const at = lines.indexOf('Name');
  // Each empty one reads *Not set* (#5): the address in its row, the description on its box's first line.
  expect(lines.slice(at, at + 7)).toEqual(['Name', 'Address', 'Not set', 'Description', 'everyone can read it', 'Not set', 'Position']);
  // Never corrected: a street the keyboard does not know is still the street.
  expect(labelled(t, 'Address').props).toMatchObject({ autoCapitalize: 'words', autoCorrect: false, accessibilityValue: { text: 'Not set' } });
});

it('puts the country under the position card', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const site = textIn(await showSite());
  // Under the card's coordinates, and above the group the dive's water and entry opened.
  expect(site.indexOf('Country')).toBeGreaterThan(site.indexOf('43.06000, 16.18000'));
  expect(site.indexOf('Country')).toBeLessThan(site.indexOf('The site'));
  expect(site.indexOf('The site')).toBeLessThan(site.indexOf('Salinity'));
  await cleanup();

  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const centre = textIn(await showCenter());
  expect(centre.indexOf('Country')).toBeGreaterThan(centre.indexOf('Use current position'));
  expect(centre.indexOf('Country')).toBeLessThan(centre.indexOf('Contact'));
});

// §2.2 on this page: no data, closed; data carried, open. A site made from a dive holds the dive's
// water and entry, so *The site* opens on them, each still marked as the dive's.
it('opens The site when the dive handed it a value, with the dive’s marks', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  expect(labelled(t, 'Collapse The site').props.accessibilityState).toMatchObject({ expanded: true });
  expect(textIn(t)).not.toContain('water, entry, type, depth');
  expect(labelled(t, 'Salinity: Salt').props.accessibilityState).toMatchObject({ selected: true });
  expect(labelled(t, 'Water body: Lake').props.accessibilityState).toMatchObject({ selected: true });
  expect(labelled(t, 'Entry: Boat').props.accessibilityState).toMatchObject({ checked: true });
  expect(count(t, 'from this dive')).toBe(3);
  // *Other names* holds nothing, so it stays shut.
  expect(labelled(t, 'Expand Other names').props.accessibilityState).toMatchObject({ expanded: false });

  // Closed again, the group still saves what it holds.
  await press(t, 'Collapse The site');
  expect(has(t, 'Salinity: Salt')).toBe(false);
  await press(t, 'Save site');
  // No position, so no country asked for one: `addSite` is handed nothing to reuse.
  expect(mockAddSite).toHaveBeenCalledWith(
    expect.objectContaining({ salinity: 'salt', waterBody: 'lake', entry: ['boat'], latitude: null, longitude: null }), 'private',
    undefined,
  );
});

it('keeps a group closed while it holds nothing, saying what it holds', async () => {
  // A dive that hands nothing over opens nothing.
  mockRequest.mockReturnValue(request({ dive: noDive }));
  const site = await showSite();
  expect(labelled(site, 'Expand The site').props.accessibilityState).toMatchObject({ expanded: false });
  expect(textIn(site)).toContain('water, entry, type, depth');
  expect(textIn(site)).toContain('names it also goes by');
  expect(textIn(site)).not.toContain('Salinity');
  expect(has(site, 'Salinity: Salt')).toBe(false);
  expect(has(site, 'Other name')).toBe(false);
  // Opened, its fields say it instead.
  await expand(site, 'The site');
  expect(textIn(site)).not.toContain('water, entry, type, depth');
  expect(has(site, 'Salinity: Salt')).toBe(true);
  await cleanup();

  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const centre = await showCenter();
  expect(textIn(centre)).toContain('website, phone, email, hours');
  expect(textIn(centre)).toContain('services, agencies');
  expect(has(centre, 'Website')).toBe(false);
  expect(has(centre, 'Phone')).toBe(false);
  expect(has(centre, 'Services: Air')).toBe(false);
});

// The canvas rule (§0.6): an optional text field with no unit says `optional`, never a blank that
// looks like it forgot something; one with a unit shows the unit instead.
// Issue #6: the place's water body, its ways in and its types are tiles with their drawings, as on
// the dive form; salinity and suitable-for have no shape to draw and stay word chips.
it('draws water body, entry and site types as tiles with their drawings, and the rest as chips', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  const drawings = (label: string) => labelled(t, label).queryAll((n) => n.type === 'RNSVGSvgView').length;
  for (const label of ['Water body: Ocean', 'Water body: Cave', 'Entry: Shore', 'Entry: Boat', 'Site type: Wreck', 'Site type: Blue water']) {
    expect([label, drawings(label)]).toEqual([label, 1]);
  }
  expect(drawings('Entry: Other')).toBe(0);
  expect(drawings('Salinity: Salt')).toBe(0);
  const styles = makeStyles('light');
  const worn = (label: string) => [labelled(t, label).props.style].flat(5);
  expect(worn('Site type: Wreck')).toContain(styles.formTile);
  expect(worn('Entry: Shore')).toContain(styles.formTile);
  expect(worn('Water body: Ocean')).toContain(styles.formTile);
  expect(worn('Salinity: Salt')).toContain(styles.formChip);
});

// Issue #5: an empty field reads *Not set*, as every row of every form does, where this page said
// *optional* and where a figure showed its bare unit. Never a placeholder (the caret would meet it),
// and announced as the row's value. *Country* keeps its dash: nobody sets it.
it('reads Not set where it said optional', async () => {
  // No name handed over from the picker, so *Name* is empty too.
  mockParams.mockReturnValue({ token: 'tok' });
  const notSet = (t: RenderResult, label: string) => {
    for (const input of inputsLabelled(t, label)) {
      expect([label, input.props.placeholder, input.props.accessibilityValue]).toEqual([label, undefined, { text: 'Not set' }]);
    }
    expect(inputsLabelled(t, label).length).toBeGreaterThan(0);
  };
  const site = await showSite();
  await expand(site, 'The site');
  await press(site, 'Site type: Wreck');
  await expand(site, 'Other names');
  for (const label of ['Name', 'Description', 'Wreck name', 'Year sunk', 'Other name', 'Site depth', 'Altitude']) notSet(site, label);
  expect(rowValue(site, 'Site depth')).toBe('Not set');
  expect(rowValue(site, 'Altitude')).toBe('Not set');
  expect(rowValue(site, 'Country')).toBe('—');
  expect(textIn(site)).not.toContain('optional');
  await site.unmount();

  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const centre = await showCenter();
  await expand(centre, 'Contact');
  for (const label of ['Name', 'Address', 'Description', 'Website', 'Phone', 'Email', 'Opening hours']) notSet(centre, label);
  expect(textIn(centre)).not.toContain('optional');
});

it('asks the wreck’s name and year only while Wreck is a type', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  expect(labelled(t, 'Site type: Wreck').props.accessibilityRole).toBe('checkbox');
  expect(has(t, 'Wreck name')).toBe(false);
  expect(has(t, 'Year sunk')).toBe(false);
  await press(t, 'Site type: Reef');
  expect(has(t, 'Wreck name')).toBe(false);

  await press(t, 'Site type: Wreck');
  expect(labelled(t, 'Wreck name').props).toMatchObject({ autoCorrect: false });
  const year = labelled(t, 'Year sunk');
  expect(year.props.keyboardType).toBe('number-pad');
  // A year is a figure: mono, as every figure on the form.
  expect(stylesOf(year)).toContain(styles.formFieldInputMono);
  await type(t, 'Wreck name', 'Teti');
  await type(t, 'Year sunk', '1930');

  await press(t, 'Site type: Wreck');
  expect(has(t, 'Wreck name')).toBe(false);
  expect(has(t, 'Year sunk')).toBe(false);
  // Kept while hidden, should Wreck be chosen again.
  await press(t, 'Site type: Wreck');
  expect(labelled(t, 'Wreck name').props.value).toBe('Teti');
  expect(labelled(t, 'Year sunk').props.value).toBe('1930');
});

// A site's entry is a set (#31): *the site offers what is possible; the dive logs which one was
// done*. The dive's one way in seeds it and is marked as the dive's until the set is changed; from
// then on the row says what kind of field it is, as *Site type* does.
it('takes every way into the site, starting from the dive’s', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  const boat = labelled(t, 'Entry: Boat');
  expect(boat.props.accessibilityRole).toBe('checkbox');
  expect(boat.props.accessibilityState).toMatchObject({ checked: true });
  expect(count(t, 'from this dive')).toBe(3);
  // *Site type*'s caption, and not yet the entry's: that one still says the set is the dive's.
  expect(count(t, 'any that apply')).toBe(1);

  await press(t, 'Entry: Shore');
  expect(labelled(t, 'Entry: Shore').props.accessibilityState).toMatchObject({ checked: true });
  expect(labelled(t, 'Entry: Boat').props.accessibilityState).toMatchObject({ checked: true });
  expect(count(t, 'from this dive')).toBe(2);
  expect(count(t, 'any that apply')).toBe(2);

  await press(t, 'Save site');
  // The vocabulary's order, whichever was pressed first.
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ entry: ['shore', 'boat'] }), 'private', undefined);
});

it('says any that apply on the entry of a site no dive handed one, and saves none as an empty set', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  expect(labelled(t, 'Entry: Shore').props.accessibilityState).toMatchObject({ checked: false });
  expect(count(t, 'any that apply')).toBe(2);
  expect(count(t, 'from this dive')).toBe(0);
  // Pressed and pressed again is nothing again, and a set, not a null.
  await press(t, 'Entry: Other');
  await press(t, 'Entry: Other');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ entry: [] }), 'private', undefined);
});

it('saves every new fact of a site', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Vrak Teti' });
  const t = await showSite();
  await type(t, 'Description', 'A steamer on the southern spur.');
  await expand(t, 'The site');
  await press(t, 'Site type: Wall');
  await press(t, 'Site type: Wreck');
  await press(t, 'Suitable for: Advanced');
  await type(t, 'Site depth', '34');
  await type(t, 'Wreck name', 'Teti');
  await type(t, 'Year sunk', '1930');
  await expand(t, 'Other names');
  await type(t, 'Other name', 'Teti wreck');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(
    {
      name: 'Vrak Teti',
      latitude: null,
      longitude: null,
      entry: [],
      salinity: null,
      waterBody: null,
      description: 'A steamer on the southern spur.',
      // The vocabulary's order, whichever was pressed first.
      siteTypes: ['wreck', 'wall'],
      suitableFor: 'advanced',
      maxDepthM: 34,
      altitudeM: null,
      wreckName: 'Teti',
      wreckSunkYear: 1930,
      altNames: ['Teti wreck'],
    },
    'private',
    undefined,
  );
});

// Review Focus 5: SI is stored. An imperial diver's 100 published as 100 m would tell every diver
// the site is three times as deep as it is.
it('stores a site depth typed in feet as metres', async () => {
  mockUnits.mockReturnValue('imperial');
  const t = await showSite();
  await expand(t, 'The site');
  // Empty, the row reads *Not set* (#5); the figure carries the diver's unit.
  expect(rowValue(t, 'Site depth')).toBe('Not set');
  expect(labelled(t, 'Site depth').props.keyboardType).toBe('decimal-pad');
  expect(stylesOf(labelled(t, 'Site depth'))).toContain(styles.formFieldInputMono);
  await type(t, 'Site depth', '100');
  expect(rowValue(t, 'Site depth')).toBe('ft');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].maxDepthM).toBeCloseTo(30.48, 2);
});

// --- Altitude (#31) -----------------------------------------------------------------------------

it('asks for a site’s altitude after its depth, in the diver’s unit, optional and a figure', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  // Empty, the row reads *Not set* (#5); the diver in it sees the unit beside the caret.
  expect(rowValue(t, 'Altitude')).toBe('Not set');
  await fireEvent(labelled(t, 'Altitude'), 'focus');
  expect(rowValue(t, 'Altitude')).toBe('m');
  await fireEvent(labelled(t, 'Altitude'), 'blur');
  expect(labelled(t, 'Altitude').props.value).toBe('');
  // A minus sign on the keypad: below sea level is a place.
  expect(labelled(t, 'Altitude').props.keyboardType).toBe('numbers-and-punctuation');
  expect(stylesOf(labelled(t, 'Altitude'))).toContain(styles.formFieldInputMono);
  const labels = textIn(t);
  expect(labels.indexOf('Altitude')).toBeGreaterThan(labels.indexOf('Site depth'));
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBeNull();
});

it('saves an altitude below sea level', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  await type(t, 'Altitude', '-430');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(-430);
});

it('saves a thousands-grouped altitude as the whole figure, not a decimal', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  await type(t, 'Altitude', '3,812');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(3812);
});

it('stores an altitude typed in feet as whole metres', async () => {
  mockUnits.mockReturnValue('imperial');
  const t = await showSite();
  await expand(t, 'The site');
  await type(t, 'Altitude', '1000');
  expect(rowValue(t, 'Altitude')).toBe('ft');
  await press(t, 'Save site');
  // 304.8 m, to the metre.
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(305);
});

// --- The GPS altitude offer (#31, round 4) ------------------------------------------------------
//
// The owner's call (2026-11-17): a diver often logs a dive somewhere else than the site, so the fix
// tells nothing useful about the site's height. *Use current position* therefore never writes the
// Altitude row: when the fix carries an altitude, the row OFFERS it, and a tap fills it.

/** The offer as a screen reader finds it: a button labelled by its own text. */
const offer = (value: string) => `Use GPS altitude · ${value}`;

const withAltitude = (altitude: number): PositionOutcome => ({ found: true, latitude: 50.1, longitude: 14.4, altitude });

it('offers the fix’s altitude under the Altitude row rather than filling it, and saves nothing untapped', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  expect(has(t, offer('313 m'))).toBe(false);
  await press(t, 'Use current position');
  expect(labelled(t, 'Altitude').props.value).toBe('');
  const pill = labelled(t, offer('313 m'));
  expect(pill.props.accessibilityRole).toBe('button');
  expect(textOf(pill)).toBe(offer('313 m'));
  // Under the row it would fill.
  const lines = textIn(t);
  expect(lines.indexOf(offer('313 m'))).toBeGreaterThan(lines.indexOf('Altitude'));
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBeNull();
});

it('draws the offer as + Add a name’s quiet pill', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  const pill = labelled(t, offer('313 m'));
  expect(stylesOf(pill)).toContain(styles.newPlaceAltitudeOffer);
  expect(pill.queryAll((n) => stylesOf(n).includes(styles.newPlaceAltitudeOfferPill)).length).toBeGreaterThan(0);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

it('fills the field with the offer when tapped, and the offer goes', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  await press(t, offer('313 m'));
  expect(labelled(t, 'Altitude').props.value).toBe('313');
  expect(has(t, offer('313 m'))).toBe(false);
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(313);
});

it('stays gone once taken, even when the diver then edits the row', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  await press(t, offer('313 m'));
  await type(t, 'Altitude', '318');
  expect(has(t, offer('313 m'))).toBe(false);
});

it('keeps a typed altitude until the offer is tapped', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await expand(t, 'The site');
  await type(t, 'Altitude', '250');
  await press(t, 'Use current position');
  expect(labelled(t, 'Altitude').props.value).toBe('250');
  expect(has(t, offer('313 m'))).toBe(true);
  // Typing again leaves the offer standing: only a tap takes it.
  await type(t, 'Altitude', '260');
  expect(has(t, offer('313 m'))).toBe(true);
  await press(t, offer('313 m'));
  expect(labelled(t, 'Altitude').props.value).toBe('313');
});

it('saves a typed altitude over a standing offer the diver ignored', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  await type(t, 'Altitude', '250');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(250);
});

it('replaces the offer with a later fix’s altitude', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  expect(has(t, offer('313 m'))).toBe(true);
  mockPosition.mockResolvedValue(withAltitude(100.2));
  await press(t, 'Use current position');
  expect(has(t, offer('313 m'))).toBe(false);
  expect(has(t, offer('100 m'))).toBe(true);
  expect(labelled(t, 'Altitude').props.value).toBe('');
});

it('offers nothing when the fix carries no altitude, and drops an offer about an earlier fix', async () => {
  mockPosition.mockResolvedValue({ found: true, latitude: 50.1, longitude: 14.4 });
  const t = await showSite();
  await press(t, 'Use current position');
  expect(textIn(t).some((line) => line.startsWith('Use GPS altitude'))).toBe(false);
  // No offer, so nothing to show: the group stays as it was.
  expect(has(t, 'Altitude')).toBe(false);

  mockPosition.mockResolvedValue(withAltitude(312.6));
  await press(t, 'Use current position');
  expect(has(t, offer('313 m'))).toBe(true);
  // A fix with none is a new position, and the old fix's height was about the old one.
  mockPosition.mockResolvedValue({ found: true, latitude: 50.2, longitude: 14.5 });
  await press(t, 'Use current position');
  expect(textIn(t).some((line) => line.startsWith('Use GPS altitude'))).toBe(false);
});

it('keeps the offer when a later press is refused', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  mockPosition.mockResolvedValue({ found: false, reason: 'denied' });
  await press(t, 'Use current position');
  // The position on the page is still the fix the offer came with.
  expect(textIn(t)).toContain('50.10000, 14.40000');
  expect(has(t, offer('313 m'))).toBe(true);
});

it('offers an imperial diver the altitude in feet, and saves whole metres', async () => {
  mockUnits.mockReturnValue('imperial');
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await press(t, 'Use current position');
  expect(has(t, offer('1026 ft'))).toBe(true);
  await press(t, offer('1026 ft'));
  expect(labelled(t, 'Altitude').props.value).toBe('1026');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBe(313);
});

it('hides the offer while the field already holds that value', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  await expand(t, 'The site');
  await type(t, 'Altitude', '313');
  await press(t, 'Use current position');
  expect(has(t, offer('313 m'))).toBe(false);
  // ...and only while: a different value brings it back, since it was never tapped.
  await type(t, 'Altitude', '300');
  expect(has(t, offer('313 m'))).toBe(true);
});

it('opens The site when the fix brings an offer, so the offer is not hidden', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const t = await showSite();
  expect(has(t, 'Altitude')).toBe(false);
  await press(t, 'Use current position');
  expect(has(t, 'Altitude')).toBe(true);
  expect(has(t, offer('313 m'))).toBe(true);
});

it('holds the offer still while a save is out', async () => {
  mockPosition.mockResolvedValue(withAltitude(312.6));
  const written = deferred<string>();
  mockAddSite.mockReturnValue(written.promise);
  const t = await showSite();
  await press(t, 'Use current position');
  await press(t, 'Save site');
  const pill = labelled(t, offer('313 m'));
  expect(pill.props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(pill)());
  expect(labelled(t, 'Altitude').props.value).toBe('');
  await act(async () => written.resolve('new-id'));
});

it('sets no altitude and offers none for a site created from a dive', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  // The dive's salinity, water body and entry open the group already. (A dive handed its pin over
  // until #39, and that pin never brought an altitude offer either.)
  expect(labelled(t, 'Altitude').props.value).toBe('');
  await press(t, 'Save site');
  expect(mockAddSite.mock.calls[0]?.[0].altitudeM).toBeNull();
});

it('forgets the wreck’s name and year once Wreck is taken off', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  await press(t, 'Site type: Wreck');
  await type(t, 'Wreck name', 'Teti');
  await type(t, 'Year sunk', '1930');
  await press(t, 'Site type: Wreck');
  await press(t, 'Site type: Reef');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(
    expect.objectContaining({ siteTypes: ['reef'], wreckName: null, wreckSunkYear: null }), 'private',
    undefined,
  );
});

// The server casts the column to `integer`: a whole year from a whole-number pad is the first
// guard, and `db/integers.ts`' rounding at the write the second.
it('takes only digits as the year sunk', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  await press(t, 'Site type: Wreck');
  await type(t, 'Year sunk', '19a3x0');
  expect(labelled(t, 'Year sunk').props.value).toBe('1930');
  // Four at most: a year, never a figure that only starts like one.
  await type(t, 'Year sunk', '1930.5');
  expect(labelled(t, 'Year sunk').props.value).toBe('1930');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ wreckSunkYear: 1930 }), 'private', undefined);
});

// Review Focus 2: the saved list is clean — no blank, no repeat by fold, nothing that folds to the
// site's own name — so search and the duplicate check never match a site against itself.
it('saves other names without blanks, repeats or the site’s own name', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Kamena vrata' });
  const t = await showSite();
  await expand(t, 'Other names');
  const typed = ['Stone Gate', 'stone gate', 'Kamená Vrata'];
  for (const [index, other] of typed.entries()) {
    await typeOtherName(t, index, other);
    await press(t, 'Add another name');
  }
  expect(otherNames(t)).toEqual([...typed, '']);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ altNames: ['Stone Gate'] }), 'private', undefined);
});

it('adds a row for another name', async () => {
  const t = await showSite();
  await expand(t, 'Other names');
  expect(otherNames(t)).toEqual(['']);
  // A place's name, as the page's own *Name* takes one.
  expect(labelled(t, 'Other name').props).toMatchObject({ autoCapitalize: 'sentences', autoCorrect: false });
  await typeOtherName(t, 0, 'Stone Gate');
  await press(t, 'Add another name');
  expect(otherNames(t)).toEqual(['Stone Gate', '']);
});

// The pill shows *+ Add a name*; a screen reader hears the act without the glyph, which VoiceOver
// would otherwise read as "plus" (`back.anyLabel` is the precedent).
it('says + Add a name to a screen reader without the plus', async () => {
  const t = await showSite();
  await expand(t, 'Other names');
  const pill = labelled(t, 'Add another name');
  expect(pill.props.accessibilityRole).toBe('button');
  expect(textOf(pill)).toBe('+ Add a name');
  expect(has(t, '+ Add a name')).toBe(false);
});

it('saves every new fact of a centre', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await type(t, 'Address', ' Otok Vis, Kut 12 ');
  await type(t, 'Description', 'Family centre in Kut bay.');
  await expand(t, 'Contact');
  await type(t, 'Website', 'https://nautica-vis.example');
  await type(t, 'Phone', '+385 21 555 0123');
  await type(t, 'Email', 'dive@nautica-vis.example');
  await type(t, 'Opening hours', 'Daily 8–18, closed Nov–Mar');
  await expand(t, 'Services');
  await press(t, 'Services: Nitrox');
  await press(t, 'Services: Air');
  await press(t, 'Training agencies: Other');
  await press(t, 'Training agencies: PADI');
  await press(t, 'Save centre');
  expect(mockAddCenter).toHaveBeenCalledWith(
    {
      name: 'Nautica Vis',
      latitude: null,
      longitude: null,
      website: 'https://nautica-vis.example',
      address: 'Otok Vis, Kut 12',
      phone: '+385 21 555 0123',
      email: 'dive@nautica-vis.example',
      openingHours: 'Daily 8–18, closed Nov–Mar',
      description: 'Family centre in Kut bay.',
      services: ['air', 'nitrox'],
      agencies: ['padi', 'other'],
    }, 'private',
    undefined,
    undefined,
  );
});

// It is the shop's number, email and address, not the diver's, and everyone reads them: each opts
// out of AutoFill in so many words, since saying nothing still lets Android's Autofill offer the
// diver's own by the field's input type.
it('offers the phone keypad and the email keyboard, and fills in neither from the diver’s own details', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await expand(t, 'Contact');
  const optOut = { textContentType: 'none', autoComplete: 'off', importantForAutofill: 'no' };
  const phone = labelled(t, 'Phone');
  expect(phone.props).toMatchObject({ keyboardType: 'phone-pad', ...optOut });
  const email = labelled(t, 'Email');
  expect(email.props).toMatchObject({
    keyboardType: 'email-address',
    autoCapitalize: 'none',
    autoCorrect: false,
    ...optOut,
  });
  expect(labelled(t, 'Address').props).toMatchObject(optOut);
});

// What is saved is what is on screen: from Save until a question or a failure hands them back,
// nothing new on the page can change underneath the check or the write.
it('holds the new fields still while saving', async () => {
  const checked = deferred<SiteTwin[]>();
  mockTwins.mockReturnValue(checked.promise);
  const site = await showSite();
  await expand(site, 'The site');
  await press(site, 'Site type: Wreck');
  await expand(site, 'Other names');
  await press(site, 'Save site');
  for (const field of ['Description', 'Site depth', 'Altitude', 'Wreck name', 'Year sunk', 'Other name']) {
    expect([field, labelled(site, field).props.editable]).toEqual([field, false]);
  }
  for (const control of ['Site type: Reef', 'Suitable for: Advanced', 'Add another name']) {
    expect([control, labelled(site, control).props.accessibilityState]).toEqual([
      control,
      expect.objectContaining({ disabled: true }),
    ]);
  }
  await press(site, 'Add another name');
  expect(otherNames(site)).toEqual(['']);
  await act(async () => checked.resolve([]));
  await cleanup();

  const written = deferred<string>();
  mockAddCenter.mockReturnValue(written.promise);
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const centre = await showCenter();
  await expand(centre, 'Contact');
  await expand(centre, 'Services');
  await press(centre, 'Save centre');
  for (const field of ['Address', 'Description', 'Website', 'Phone', 'Email', 'Opening hours']) {
    expect([field, labelled(centre, field).props.editable]).toEqual([field, false]);
  }
  for (const control of ['Services: Air', 'Training agencies: PADI']) {
    expect([control, labelled(centre, control).props.accessibilityState]).toEqual([
      control,
      expect.objectContaining({ disabled: true }),
    ]);
  }
  await act(async () => written.resolve('new-centre-id'));
});

// --- The caps every phone's catalogue is held to (#59) --------------------------------------------

const LONG = 'Bow at 18 m, stern at 34 m; expect current on the outer side.\n'.repeat(100);

it('saves a description of 2,000 characters whole', async () => {
  const atCap = LONG.slice(0, 2000);
  const t = await showSite();
  await type(t, 'Description', atCap);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ description: atCap }), 'private', undefined);
});

// `maxLength` stops typing and pasting on a device; the test renderer does not, and neither does a
// paste on every platform, so Save holds the text to the same caps.
it('cuts a longer description at 2,000 characters when it saves', async () => {
  const t = await showSite();
  await type(t, 'Description', LONG.slice(0, 5000));
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ description: LONG.slice(0, 2000) }), 'private', undefined);
});

it('counts an emoji at the cap as one character and never saves half of it', async () => {
  const t = await showSite();
  await type(t, 'Description', `${'d'.repeat(1999)}😀 and more`);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ description: `${'d'.repeat(1999)}😀` }), 'private', undefined);
});

it('holds every one-line field of a site to 255 characters', async () => {
  const t = await showSite();
  await expand(t, 'The site');
  await press(t, 'Site type: Wreck');
  await expand(t, 'Other names');
  expect(labelled(t, 'Name').props.maxLength).toBe(255);
  expect(labelled(t, 'Wreck name').props.maxLength).toBe(255);
  expect(inputsLabelled(t, 'Other name').map((n) => n.props.maxLength)).toEqual([255]);
});

it('holds every one-line field of a centre to 255 characters, and its description to 2,000', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await expand(t, 'Contact');
  for (const label of ['Name', 'Address', 'Website', 'Phone', 'Email', 'Opening hours']) {
    expect([label, labelled(t, label).props.maxLength]).toEqual([label, 255]);
  }
  expect(labelled(t, 'Description').props.maxLength).toBe(2000);
});

const OVER_CAP = 'x'.repeat(300);

it('cuts a site’s one-line fields at 255 characters when it saves', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: `Lom ${OVER_CAP}` });
  const t = await showSite();
  // The picker's search takes any length; the page holds what it is handed to the cap.
  expect(labelled(t, 'Name').props.value).toHaveLength(255);
  await expand(t, 'The site');
  await press(t, 'Site type: Wreck');
  await type(t, 'Wreck name', OVER_CAP);
  await expand(t, 'Other names');
  await typeOtherName(t, 0, OVER_CAP);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(
    expect.objectContaining({
      name: `Lom ${OVER_CAP}`.slice(0, 255),
      wreckName: OVER_CAP.slice(0, 255),
      altNames: [OVER_CAP.slice(0, 255)],
    }), 'private',
    undefined,
  );
});

it('cuts a centre’s one-line fields at 255 characters when it saves', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await expand(t, 'Contact');
  for (const label of ['Website', 'Phone', 'Email', 'Opening hours']) await type(t, label, OVER_CAP);
  await press(t, 'Save centre');
  expect(mockAddCenter.mock.calls[0]?.[0]).toEqual(
    expect.objectContaining({
      website: OVER_CAP.slice(0, 255),
      phone: OVER_CAP.slice(0, 255),
      email: OVER_CAP.slice(0, 255),
      openingHours: OVER_CAP.slice(0, 255),
    }),
  );
});

// The address asks the geocoder for a country (#31), so it is typed on its own, with the answer
// awaited, as that suite's own tests do.
it('cuts a centre’s address at 255 characters when it saves', async () => {
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const t = await showCenter();
  await type(t, 'Address', OVER_CAP);
  await act(async () => {});
  await press(t, 'Save centre');
  expect(mockAddCenter.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ address: OVER_CAP.slice(0, 255) }));
});

// Cut first, then cleaned (#95's review): what the server would hold is what is compared.
it('saves two other names that differ only past 255 characters once', async () => {
  const t = await showSite();
  await expand(t, 'Other names');
  await typeOtherName(t, 0, `${'y'.repeat(255)}A`);
  await press(t, 'Add another name');
  await typeOtherName(t, 1, `${'y'.repeat(255)}B`);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ altNames: ['y'.repeat(255)] }), 'private', undefined);
});

it('drops an other name that is the name itself once both are cut', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'n'.repeat(300) });
  const t = await showSite();
  await expand(t, 'Other names');
  await typeOtherName(t, 0, `${'n'.repeat(255)} and more`);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ name: 'n'.repeat(255), altNames: [] }), 'private', undefined);
});

it('never saves a value its cut leaves ending in a space', async () => {
  const t = await showSite();
  await type(t, 'Description', `${'d'.repeat(1999)} tail`);
  await expand(t, 'The site');
  await press(t, 'Site type: Wreck');
  await type(t, 'Wreck name', `${'w'.repeat(254)} tail`);
  await expand(t, 'Other names');
  await typeOtherName(t, 0, `${'o'.repeat(254)} tail`);
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(
    expect.objectContaining({ description: 'd'.repeat(1999), wreckName: 'w'.repeat(254), altNames: ['o'.repeat(254)] }), 'private',
    undefined,
  );
});

it('offers another name until there are ten', async () => {
  const t = await showSite();
  await expand(t, 'Other names');
  for (let rows = 1; rows < 10; rows += 1) {
    expect([rows, has(t, 'Add another name')]).toEqual([rows, true]);
    await press(t, 'Add another name');
  }
  expect(otherNames(t)).toHaveLength(10);
  expect(has(t, 'Add another name')).toBe(false);
});

// --- The country, asked once ----------------------------------------------------------------------

// The *Country* row asked the geocoder about the position on screen; Save hands that answer on with
// the point it is for, rather than `addSite` asking the same question again (up to four seconds more
// of waiting offline).
it('Save hands on the country the page shows for the position it saves', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  mockCountry.mockResolvedValue('HR');
  const t = await showSite();
  await locateAt(t);
  expect(rowValue(t, 'Country')).toBe('HR');
  await press(t, 'Save site');
  expect(mockCountry).toHaveBeenCalledTimes(1);
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ latitude: 43.06, longitude: 16.18 }), 'private', {
    ...pin,
    country: 'HR',
  });
});

it('a centre hands on the country shown for the position it asked for', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Ponorka' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockPosition.mockResolvedValue({ found: true, latitude: 43.1, longitude: 16.2 });
  mockCountry.mockResolvedValue('HR');
  const t = await showCenter();
  await press(t, 'Use current position');
  expect(rowValue(t, 'Country')).toBe('HR');
  await press(t, 'Save centre');
  expect(mockAddCenter).toHaveBeenCalledWith(
    expect.objectContaining({ latitude: 43.1, longitude: 16.2 }), 'private',
    { latitude: 43.1, longitude: 16.2, country: 'HR' },
    undefined,
  );
});

// An answer about an earlier position is not an answer about the position that replaced it, and
// one still on its way is not on screen: either way `addSite` asks for itself.
it('hands on nothing while the position on screen has no answer yet', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const forPhone = deferred<string | null>();
  mockCountry.mockImplementation(async (latitude) => (latitude === 50.1 ? forPhone.promise : 'HR'));
  const t = await showSite();
  await locateAt(t);
  expect(rowValue(t, 'Country')).toBe('HR');
  await locateAt(t, { latitude: 50.1, longitude: 14.4 });
  expect(rowValue(t, 'Country')).toBe('—');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ latitude: 50.1, longitude: 14.4 }), 'private', undefined);
  await act(async () => forPhone.resolve('CZ'));
});

// --- The country from an address (a centre with no pin; issue #31) --------------------------------

/** Types an address and leaves the box, as a diver does. */
async function enterAddress(t: RenderResult, text: string) {
  await type(t, 'Address', text);
  await fireEvent(labelled(t, 'Address'), 'blur');
}

it('looks the country up from the address once it is entered, and says where it came from', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockAddressCountry.mockResolvedValue('HR');
  const t = await showCenter();
  expect(rowValue(t, 'Country')).toBe('—');
  await enterAddress(t, ' Otok Vis, Kut 12 ');
  expect(mockAddressCountry).toHaveBeenCalledWith('Otok Vis, Kut 12');
  expect(rowValue(t, 'Country')).toBe('HR · from the address');
});

it('does not look an address up while the centre has a position', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockPosition.mockResolvedValue({ found: true, latitude: 43.1, longitude: 16.2 });
  mockCountry.mockResolvedValue('SI');
  mockAddressCountry.mockResolvedValue('HR');
  const t = await showCenter();
  await press(t, 'Use current position');
  await enterAddress(t, 'Otok Vis, Kut 12');
  expect(mockAddressCountry).not.toHaveBeenCalled();
  expect(rowValue(t, 'Country')).toBe('SI');
});

it('forgets an answer about an address since changed', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockAddressCountry.mockResolvedValue('HR');
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await type(t, 'Address', 'Piran 3');
  expect(rowValue(t, 'Country')).toBe('—');
});

// Nothing to see once the page has closed, so what this pins is that nothing is logged: the
// suite-wide console check's to enforce (#61).
it('drops an address answer that lands after the page has closed', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const answer = deferred<string | null>();
  mockAddressCountry.mockReturnValue(answer.promise);
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await t.unmount();
  await act(async () => answer.resolve('HR'));
});

it('keeps the answer for the address in the box when a slower one for an earlier address lands last', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const first = deferred<string | null>();
  mockAddressCountry.mockImplementation(async (address) => (address === 'Otok Vis, Kut 12' ? first.promise : 'SI'));
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await enterAddress(t, 'Piran 3');
  await act(async () => first.resolve('HR'));
  expect(rowValue(t, 'Country')).toBe('SI · from the address');
});

it('hands the address answer to addCenter with the address it is for', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockAddressCountry.mockResolvedValue('HR');
  const t = await showCenter();
  await enterAddress(t, ' Otok Vis, Kut 12 ');
  await press(t, 'Save centre');
  expect(mockAddCenter).toHaveBeenCalledWith(
    expect.objectContaining({ address: 'Otok Vis, Kut 12', latitude: null, longitude: null }), 'private',
    undefined,
    { address: 'Otok Vis, Kut 12', country: 'HR' },
  );
});

it('Save waits for an address lookup still out instead of asking again', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const answer = deferred<string | null>();
  mockAddressCountry.mockReturnValue(answer.promise);
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await press(t, 'Save centre');
  expect(mockAddCenter).not.toHaveBeenCalled();
  await act(async () => answer.resolve('HR'));
  expect(mockAddressCountry).toHaveBeenCalledTimes(1);
  expect(mockAddCenter).toHaveBeenCalledWith(expect.anything(), 'private', undefined, { address: 'Otok Vis, Kut 12', country: 'HR' });
});

// As a site's twin check: `‹ Back` while Save waits is a way off, and a community row cannot be
// deleted once written (§5), so the answer landing after it writes nothing.
it('‹ Back while Save waits for the address lookup writes nothing', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  const answer = deferred<string | null>();
  mockAddressCountry.mockReturnValue(answer.promise);
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await press(t, 'Save centre');
  await press(t, 'Go back');
  // The address was typed, so the page is asked about, and the question takes the waiting save back.
  await act(async () => guard().onAsk!());
  await act(async () => answer.resolve('HR'));
  expect(mockAddCenter).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('hands on no address answer once the address has changed', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
  mockRequest.mockReturnValue(request({ kind: 'center' }));
  mockAddressCountry.mockResolvedValue('HR');
  const t = await showCenter();
  await enterAddress(t, 'Otok Vis, Kut 12');
  await type(t, 'Address', 'Piran 3');
  await press(t, 'Save centre');
  expect(mockAddCenter).toHaveBeenCalledWith(expect.anything(), 'private', undefined, undefined);
});

it('never asks a site’s country from anything but its pin', async () => {
  const t = await showSite();
  expect(has(t, 'Address')).toBe(false);
  await press(t, 'Save site');
  expect(mockAddressCountry).not.toHaveBeenCalled();
});

// --- The page itself ----------------------------------------------------------------------------

it('‹ Back goes back without saving anything', async () => {
  const t = await showSite();
  expect(textIn(t)).toContain('‹ Back');
  await press(t, 'Go back');
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockAddSite).not.toHaveBeenCalled();
  expect(mockComplete).not.toHaveBeenCalled();
});

// §0.1's sweep: every colour on the page is the sheet's.
it('paints nothing of its own', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  mockTwins.mockResolvedValue([twin('Lom Leština', 's-twin')]);
  const t = await showSite();
  await expand(t, 'Other names');
  await press(t, 'Save site');
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// --- #53: the water body sets the salinity, here as on the dive form ---

const diveInTheOcean: DiveContext = { ...diveAt, salinity: 'salt', waterBody: 'ocean' };

it('draws Water body before Salinity before Entry', async () => {
  mockRequest.mockReturnValue(request({ dive: diveAt }));
  const t = await showSite();
  const lines = textIn(t);

  expect(lines.indexOf('Water body')).toBeLessThan(lines.indexOf('Salinity'));
  expect(lines.indexOf('Salinity')).toBeLessThan(lines.indexOf('Entry'));
});

it('hides Salinity for an ocean dive and saves salt', async () => {
  // Stored before #53 with a fresh nobody could see past an ocean: the site does not inherit it.
  mockRequest.mockReturnValue(request({ dive: { ...diveInTheOcean, salinity: 'fresh' } }));
  const t = await showSite();

  expect(has(t, 'Salinity: Salt')).toBe(false);
  expect(textIn(t)).not.toContain('Salinity');
  await press(t, 'Save site');
  expect(mockAddSite).toHaveBeenCalledWith(expect.objectContaining({ salinity: 'salt', waterBody: 'ocean' }), 'private', undefined);
});

it('brings Fresh, from the water body, when the diver taps Lake on an ocean dive’s site', async () => {
  mockRequest.mockReturnValue(request({ dive: diveInTheOcean }));
  const t = await showSite();

  await press(t, 'Water body: Lake');

  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).toMatchObject({ selected: true });
  expect(count(t, 'from the water body')).toBe(1);
});

it('starts on Fresh, from the water body, for a dive that named a lake and no salinity', async () => {
  mockRequest.mockReturnValue(request({ dive: { ...diveAt, salinity: null } }));
  const t = await showSite();

  expect(labelled(t, 'Salinity: Fresh').props.accessibilityState).toMatchObject({ selected: true });
  expect(count(t, 'from the water body')).toBe(1);

  // A salinity the diver chooses is theirs, and says so by saying nothing.
  await press(t, 'Salinity: Salt');
  expect(count(t, 'from the water body')).toBe(0);
});

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('says from the water body in Czech', async () => {
    mockRequest.mockReturnValue(request({ dive: diveInTheOcean }));
    const t = await showSite();

    await press(t, 'Vodní plocha: Jezero');

    expect(count(t, 'podle vodní plochy')).toBe(1);
  });

  it('titles the page and words the save button in Czech', async () => {
    const t = await showSite();
    expect(textIn(t)).toContain('Nová potápěčská lokalita');
    expect(has(t, 'Uložit lokalitu')).toBe(true);
    expect(textIn(t)).not.toContain('New dive site');
  });

  it('words a match’s distance in Czech', async () => {
    mockRequest.mockReturnValue(request({ dive: diveAt }));
    mockTwins.mockResolvedValue([
      twin('Lom Leština', 's-twin', { country: 'HR', point: { latitude: 43.0611, longitude: 16.18 } }),
    ]);
    const t = await showSite();
    mockPosition.mockResolvedValue({ found: true, ...pin });
    await press(t, 'Použít aktuální polohu');
    await press(t, 'Uložit lokalitu');
    expect(textIn(t)).toContain('Nemysleli jste „Lom Leština“?');
    expect(textIn(t)).toContain('HR · 120 m odtud');
  });

  it('says where an address’s country came from in Czech', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    mockAddressCountry.mockResolvedValue('HR');
    const t = await showCenter();
    await type(t, 'Adresa', 'Otok Vis, Kut 12');
    await fireEvent(labelled(t, 'Adresa'), 'blur');
    expect(rowValue(t, 'Země')).toBe('HR · z adresy');
  });

  it('says which other name a guess came through in Czech', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Kamena vrat' });
    mockTwins.mockResolvedValue([twin('Stone Gate', 's-stone', { alsoCalled: 'Kamena vrata' }), twin('Lom Leština', 's-twin')]);
    const t = await showSite();
    await press(t, 'Uložit lokalitu');
    expect(textIn(t)).toContain('Nemysleli jste „Stone Gate“ (jiným názvem Kamena vrata)?');
    expect(textIn(t)).toContain('Nemysleli jste „Lom Leština“?');
  });

  it('offers the GPS altitude in Czech', async () => {
    mockPosition.mockResolvedValue({ found: true, latitude: 50.1, longitude: 14.4, altitude: 312.6 });
    const t = await showSite();
    await press(t, 'Použít aktuální polohu');
    expect(textOf(labelled(t, 'Použít výšku z GPS · 313 m'))).toBe('Použít výšku z GPS · 313 m');
  });

  it('says another name in Czech', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Stone Gate' });
    mockTwins.mockResolvedValue([
      twin('Kamena vrata', 's-kamena', { relation: { kind: 'otherName', alias: 'Kamena vrata', name: 'Stone Gate' } }),
    ]);
    const t = await showSite();
    await press(t, 'Uložit lokalitu');
    expect(textIn(t)).toContain('„Kamena vrata“ je jiný název pro Stone Gate.');
  });

  it('names the new fields and groups in Czech', async () => {
    const site = await showSite();
    expect(textIn(site)).toContain('Popis');
    expect(textIn(site)).toContain('uvidí ho všichni');
    expect(textIn(site)).toContain('Lokalita');
    expect(textIn(site)).toContain('Jiné názvy');
    await press(site, 'Rozbalit Jiné názvy');
    expect(textIn(site)).toContain('+ Přidat název');
    expect(textOf(labelled(site, 'Přidat další název'))).toBe('+ Přidat název');
    await cleanup();

    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const centre = await showCenter();
    expect(textIn(centre)).toContain('Kontakt');
    expect(textIn(centre)).toContain('Služby');
    await press(centre, 'Rozbalit Služby');
    expect(textIn(centre)).toContain('Výcvikové agentury');
  });
});

// --- Opened from a pin on the picker's map (#30) -----------------------------------------------

it('starts on the position it was opened with', async () => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Kut', latitude: '43.09847', longitude: '16.24955' });
  mockCountry.mockResolvedValue('HR');
  const t = await showSite();
  await act(async () => {});
  expect(textIn(t)).toContain('43.09847, 16.24955');
  expect(mockCountry).toHaveBeenCalledWith(43.09847, 16.24955);
});

/** #30's review focus: a route param is text anyone can type into a link. */
it.each([
  ['not a number', { latitude: 'abc', longitude: '16.2' }],
  ['off the earth', { latitude: '95', longitude: '16.2' }],
  ['half a point', { latitude: '43.1' }],
])('starts empty on a point that is not one (%s)', async (_, point) => {
  mockParams.mockReturnValue({ token: 'tok', name: 'Kut', ...point });
  const t = await showSite();
  await act(async () => {});
  expect(textIn(t)).toContain('asks the phone where you are');
  expect(mockCountry).not.toHaveBeenCalled();
});

// --- Choose on map (#30) ------------------------------------------------------------------------

describe('Choose on map (#30)', () => {
  const placed = { latitude: 43.08416, longitude: 16.26286 };
  const mockOpenPlacing = openPositionPicker as jest.MockedFunction<typeof openPositionPicker>;
  /** The request the page handed the placing screen, the last time it opened it. */
  const placingRequest = () => mockOpenPlacing.mock.calls[mockOpenPlacing.mock.calls.length - 1]?.[0] as PositionPickRequest;

  async function placeOnMap(t: RenderResult, at = placed) {
    await press(t, 'Choose on map');
    await act(async () => {
      placingRequest().onPlace(at);
      // Placing goes back as it hands over, and this page is focused again.
      mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0]?.();
    });
  }

  it('offers Choose on map under Use current position', async () => {
    const t = await showSite();
    const lines = textIn(t);
    expect(lines.indexOf('Choose on map')).toBeGreaterThan(lines.indexOf('Use current position'));
    expect(lines).toContain('drop a pin where it is');
  });

  it('opens placing on the page’s own pin, named for the place', async () => {
    const t = await showSite();
    await locateAt(t);
    await press(t, 'Choose on map');
    expect(mockOpenPlacing).toHaveBeenCalledWith(expect.objectContaining({ kind: 'site', name: 'Lom Leštinka', start: pin }));
  });

  it('takes a placed position, says it was pinned on the map, and drops the altitude offer', async () => {
    mockPosition.mockResolvedValue({ found: true, latitude: 50.1, longitude: 14.4, altitude: 312.6 });
    mockCountry.mockResolvedValue('HR');
    const t = await showSite();
    await press(t, 'Use current position');
    expect(has(t, 'Use GPS altitude · 313 m')).toBe(true);
    await placeOnMap(t);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Pinned on the map', '43.08416, 16.26286', 'asks the phone where you are']));
    expect(has(t, 'Use GPS altitude · 313 m')).toBe(false);
    expect(mockCountry).toHaveBeenLastCalledWith(placed.latitude, placed.longitude);
  });

  // A second tap before the placing screen is up would stack two of them (final review), as a
  // second *Create* would stack two create pages; back on the page, it opens again.
  it('opens placing once for a double tap, and again once the page is back', async () => {
    const t = await showSite();
    await press(t, 'Choose on map');
    await press(t, 'Choose on map');
    expect(mockOpenPlacing).toHaveBeenCalledTimes(1);
    const focused = mockFocusEffect.mock.calls[mockFocusEffect.mock.calls.length - 1]?.[0];
    await act(async () => {
      focused?.();
    });
    await press(t, 'Choose on map');
    expect(mockOpenPlacing).toHaveBeenCalledTimes(2);
  });

  it('goes back to Choose on map after Use current position', async () => {
    const t = await showSite();
    await placeOnMap(t);
    await locateAt(t);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Choose on map', 'drop a pin where it is']));
    expect(textIn(t)).not.toContain('Pinned on the map');
  });

  it('says a page opened from a pin was pinned on the map', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Kut', latitude: '43.09847', longitude: '16.24955' });
    const t = await showSite();
    expect(textIn(t)).toEqual(expect.arrayContaining(['Pinned on the map', '43.09847, 16.24955']));
  });

  // Until #26 the browser's map was a sentence and the row was not offered there.
  it('offers Choose on map on the web too, now that the browser draws a real map (#26)', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      const t = await showSite();
      expect(textIn(t)).toContain('Choose on map');
    } finally {
      os.restore();
    }
  });
});

// --- Edit (#54) ---------------------------------------------------------------------------------

type PlaceRow = NonNullable<ReturnType<typeof usePlaceRow>['place']>;

/** A site row as the phone holds it: the diver's own (`me`), in review unless told. */
const siteRow = (over: Record<string, unknown> = {}) =>
  ({
    id: 'site-1',
    name: 'Blue Hole',
    latitude: 43.06,
    longitude: 16.18,
    description: 'A deep sinkhole.',
    entry: ['shore'],
    salinity: 'fresh',
    waterBody: 'lake',
    siteTypes: [],
    suitableFor: null,
    maxDepthM: 30,
    altitudeM: null,
    wreckName: null,
    wreckSunkYear: null,
    altNames: ['Modrá díra'],
    status: 'pending',
    rejectedAt: null,
    createdBy: 'me',
    dirty: false,
    ...over,
  }) as unknown as PlaceRow;

const centreRow = (over: Record<string, unknown> = {}) =>
  ({
    id: 'centre-1',
    name: 'Dive Shop',
    latitude: 43.06,
    longitude: 16.18,
    address: 'Harbour 1',
    website: null,
    phone: null,
    email: null,
    openingHours: null,
    description: null,
    services: [],
    agencies: [],
    status: 'pending',
    rejectedAt: null,
    createdBy: 'me',
    dirty: false,
    ...over,
  }) as unknown as PlaceRow;

/** Edit opens on the place as held (`usePlaceVersion`'s `publicPlace`); an own place has no version. */
const showEdit = (place: PlaceRow | null, kind: 'site' | 'center' = 'site', resolved = true) => {
  mockPlaceRow.mockReturnValue({ place, resolved });
  mockPlaceVersion.mockReturnValue({ version: null, publicPlace: place, states: new Map(), resolved });
  return render(<NewPlaceScreen kind={kind} mode="edit" id={place?.id ?? 'gone'} />);
};

const INREVIEW_LINE = 'In review. Others see it once we approve it.';
const LEAVE_LINE = 'It comes out of review. Only you see it.';
const ONLY_SHORT = 'Only you see it.';
const SHARE_LINE = 'Others see it once it’s checked. Until then only you do, and you can change anything.';

it('edit opens filled in, titled Edit dive site, with Cancel and Save changes', async () => {
  signIn();
  const t = await showEdit(siteRow());
  expect(textIn(t)).toContain('Edit dive site');
  expect(textIn(t)).not.toContain('New dive site');
  expect(labelled(t, 'Name').props.value).toBe('Blue Hole');
  expect(labelled(t, 'Description').props.value).toBe('A deep sinkhole.');
  expect(labelled(t, 'Site depth').props.value).toBe('30');
  expect(textIn(t)).toContain('‹ Cancel');
  expect(has(t, 'Save changes')).toBe(true);
  expect(has(t, 'Save site')).toBe(false);
  expect(saveButton(t, 'Save changes').props.accessibilityState).toMatchObject({ disabled: false });

  await press(t, 'Leave without saving');
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockEditSite).not.toHaveBeenCalled();
});

it('a centre edits under its own title with its fields filled in', async () => {
  signIn();
  const t = await showEdit(centreRow(), 'center');
  expect(textIn(t)).toContain('Edit centre');
  expect(labelled(t, 'Name').props.value).toBe('Dive Shop');
  expect(labelled(t, 'Address').props.value).toBe('Harbour 1');
  await press(t, 'Save changes');
  expect(mockEditCenter).toHaveBeenCalledWith(
    'centre-1',
    expect.objectContaining({ name: 'Dive Shop', address: 'Harbour 1', latitude: 43.06, longitude: 16.18 }),
    null,
    // The *Country* row's answer for the pin on screen, handed on as Save does when adding.
    { latitude: 43.06, longitude: 16.18, country: null },
    undefined,
  );
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('edit opens on, and saves, the place as held — never the diver’s version laid over it (#55)', async () => {
  signIn();
  const held = siteRow({ status: 'private' });
  // What the place's pages read: the same row with a version of the diver's laid over it.
  mockPlaceRow.mockReturnValue({ place: siteRow({ status: 'private', name: 'My Blue Hole', maxDepthM: 41 }), resolved: true });
  mockPlaceVersion.mockReturnValue({
    version: { id: 'site-1', kind: 'site', fields: { name: 'My Blue Hole', max_depth_m: 41 }, waiting: {} },
    publicPlace: held,
    states: new Map([
      ['name', 'yours'],
      ['max_depth_m', 'yours'],
    ]),
    resolved: true,
  });
  const t = await render(<NewPlaceScreen kind="site" mode="edit" id="site-1" />);
  expect(labelled(t, 'Name').props.value).toBe('Blue Hole');
  expect(labelled(t, 'Site depth').props.value).toBe('30');
  // The Suggest page's lines are not Edit's: Edit changes the place itself.
  expect(textIn(t)).not.toContain('yours');
  await press(t, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.objectContaining({ name: 'Blue Hole', maxDepthM: 30 }), null, expect.anything());
  expect(mockSaveOwn).not.toHaveBeenCalled();
  expect(mockQueue).not.toHaveBeenCalled();
});

it('in review the chips say Everyone with the review line; Only me shows the leave line and saving takes it out', async () => {
  signIn();
  const t = await showEdit(siteRow());
  expect(labelled(t, 'Who sees it: Everyone').props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t)).toContain(INREVIEW_LINE);

  // Unchanged chips keep the status: the write carries no sharing.
  await press(t, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.objectContaining({ name: 'Blue Hole' }), null, expect.anything());
  expect(router.back).toHaveBeenCalledTimes(1);
  await cleanup();

  const out = await showEdit(siteRow());
  await press(out, 'Who sees it: Only me');
  expect(textIn(out)).toContain(LEAVE_LINE);
  expect(textIn(out)).not.toContain(INREVIEW_LINE);
  await press(out, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), 'private', expect.anything());
});

it('a place that is only yours shows Only me, and Everyone sends it to review', async () => {
  signIn();
  const t = await showEdit(siteRow({ status: 'private' }));
  expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t)).toContain('Only you see it. You can share it later from its page.');
  await press(t, 'Who sees it: Everyone');
  expect(textIn(t)).toContain(SHARE_LINE);
  await press(t, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), 'pending', expect.anything());
});

it('a place not added shows Only me with only who sees it, and Everyone sends it to review even for a trusted diver', async () => {
  signIn();
  mockTrusted.mockReturnValue(true);
  const t = await showEdit(siteRow({ status: 'private', rejectedAt: '2026-12-01T10:00:00.000Z' }));
  expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
  expect(textIn(t)).toContain(ONLY_SHORT);
  await press(t, 'Who sees it: Everyone');
  expect(textIn(t)).toContain(SHARE_LINE);
  expect(textIn(t)).not.toContain('Others see it as soon as it syncs.');
  await press(t, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), 'pending', expect.anything());
});

it('Everyone with no position keeps Save quiet in edit too', async () => {
  signIn();
  const t = await showEdit(siteRow({ status: 'private', latitude: null, longitude: null }));
  await press(t, 'Who sees it: Everyone');
  expect(textIn(t)).toContain('Others need to know where it is. Add its position above, or choose Only me.');
  expect(saveButton(t, 'Save changes').props.accessibilityState).toMatchObject({ disabled: true });
  await act(async () => onPressOf(saveButton(t, 'Save changes'))());
  expect(mockEditSite).not.toHaveBeenCalled();
});

it('no near-match offer in edit', async () => {
  signIn();
  mockTwins.mockResolvedValue([sameName('Blue Hole', 'other')]);
  const t = await showEdit(siteRow());
  await press(t, 'Save changes');
  expect(mockTwins).not.toHaveBeenCalled();
  expect(mockEditSite).toHaveBeenCalledTimes(1);
  expect(mockAddSite).not.toHaveBeenCalled();
});

it("a guest's edit has no chips and keeps the status", async () => {
  const t = await showEdit(siteRow({ status: 'private', createdBy: null, dirty: true }));
  expect(textIn(t)).not.toContain('Who sees it');
  expect(has(t, 'Who sees it: Everyone')).toBe(false);
  await press(t, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), null, expect.anything());
});

it("a guest's place from a build ≤ 16 saves, and stays active", async () => {
  // Such a build stored the guest's place `active`, and a guest never pushes, so the row is still
  // dirty. The page reads it *in review* and offers Edit; the repository must take the save. The
  // write goes through the real repository here, on a database of its own, as `editSite` hands it on.
  const local = createTestDb();
  const made = await createDiveSite(local, { name: 'Blue Hole', latitude: 43.06, longitude: 16.18 }, 'pending');
  await local.update(diveSites).set({ status: 'active' }).where(eq(diveSites.id, made.id));
  const [legacy] = await local.select().from(diveSites).where(eq(diveSites.id, made.id));
  mockEditSite.mockImplementation(async (id, facts, sharing, known) => {
    await updateDiveSite(local, id, { ...facts, country: known?.country ?? null }, sharing);
  });

  const t = await showEdit(legacy as unknown as PlaceRow);
  await type(t, 'Name', 'Blue Hole North');
  await press(t, 'Save changes');

  expect(textIn(t)).not.toContain("Couldn't save that just now. Nothing on the dive has changed.");
  expect(router.back).toHaveBeenCalledTimes(1);
  const [saved] = await local.select().from(diveSites).where(eq(diveSites.id, made.id));
  expect(saved).toMatchObject({ name: 'Blue Hole North', status: 'active', dirty: true });
});

it('a failed edit says so and stays', async () => {
  signIn();
  mockEditSite.mockRejectedValue(new Error('no such site'));
  const t = await showEdit(siteRow());
  await press(t, 'Save changes');
  expect(textIn(t)).toContain("Couldn't save that just now. Nothing on the dive has changed.");
  expect(router.back).not.toHaveBeenCalled();
});

it('a place that is public, someone else’s, missing or still being read is never a form', async () => {
  signIn();
  for (const place of [siteRow({ status: 'active', createdBy: 'me' }), siteRow({ status: 'pending', createdBy: 'someone-else' }), null]) {
    const t = await showEdit(place);
    expect(textIn(t)).toContain('Site not found.');
    expect(has(t, 'Save changes')).toBe(false);
    expect(has(t, 'Name')).toBe(false);
    await cleanup();
  }

  const reading = await showEdit(null, 'site', false);
  expect(textIn(reading)).not.toContain('Site not found.');
  expect(has(reading, 'Save changes')).toBe(false);
  await cleanup();

  const centre = await showEdit(centreRow({ status: 'active' }), 'center');
  expect(textIn(centre)).toContain('Centre not found.');
  expect(has(centre, 'Save changes')).toBe(false);
});

it('an unanswered geocode keeps the stored country of an unmoved position; a moved one asks again', async () => {
  signIn();
  mockCountry.mockResolvedValue(null);
  const t = await showEdit(siteRow({ country: 'HR' }));
  await press(t, 'Save changes');
  expect(mockCountry).not.toHaveBeenCalled();
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), null, { latitude: 43.06, longitude: 16.18, country: 'HR' });
  await cleanup();

  const moved = await showEdit(siteRow({ country: 'HR' }));
  await locateAt(moved, { latitude: 10, longitude: 20 });
  expect(mockCountry).toHaveBeenCalledWith(10, 20);
  await press(moved, 'Save changes');
  expect(mockEditSite).toHaveBeenLastCalledWith('site-1', expect.anything(), null, { latitude: 10, longitude: 20, country: null });
});

it('a centre keeps its country too: by its pin, or by its address when it has no pin', async () => {
  signIn();
  const pinned = await showEdit(centreRow({ country: 'EG' }), 'center');
  await press(pinned, 'Save changes');
  expect(mockEditCenter).toHaveBeenLastCalledWith('centre-1', expect.anything(), null, { latitude: 43.06, longitude: 16.18, country: 'EG' }, undefined);
  await cleanup();

  const pinless = await showEdit(centreRow({ country: 'EG', latitude: null, longitude: null, status: 'private' }), 'center');
  await press(pinless, 'Save changes');
  expect(mockAddressCountry).not.toHaveBeenCalled();
  expect(mockEditCenter).toHaveBeenLastCalledWith('centre-1', expect.anything(), null, undefined, { address: 'Harbour 1', country: 'EG' });
});

// --- Suggest a correction (#54, strip 5; #55, strips 1, 2, 4 and 6) -----------------------------

/** A public place somebody else made. */
const publicSite = (over: Record<string, unknown> = {}) => siteRow({ status: 'active', createdBy: 'someone-else', country: 'HR', ...over });
const publicCentre = (over: Record<string, unknown> = {}) => centreRow({ status: 'active', createdBy: 'someone-else', country: 'HR', ...over });

/** What `usePlaceVersion` answers beside the place: the place as held, the diver's version, its states. */
interface Own {
  publicPlace?: PlaceRow;
  version?: OwnVersion | null;
  states?: ReadonlyMap<OwnField, OwnFieldState>;
}

/**
 * The Suggest page on `place` as the diver sees it (`usePlaceRow`), with `own` as `usePlaceVersion`
 * answers it — by default the same place as held, and no version of the diver's.
 */
const showSuggest = (place: PlaceRow | null, kind: 'site' | 'center' = 'site', resolved = true, own: Own = {}) => {
  mockPlaceRow.mockReturnValue({ place, resolved });
  mockPlaceVersion.mockReturnValue({
    version: own.version ?? null,
    publicPlace: own.publicPlace ?? place,
    states: own.states ?? new Map(),
    resolved,
  });
  return render(<NewPlaceScreen kind={kind} mode="suggest" id={place?.id ?? 'gone'} />);
};

/**
 * A public site with a version of the diver's: their own name, and their description, which they also
 * suggested and which still waits for approval; their own pin too. The page opens on the overlay.
 */
const MY_PIN = { latitude: 43.1, longitude: 16.2 };
const myVersion: OwnVersion = {
  id: 'site-1',
  kind: 'site',
  fields: { name: 'My Blue Hole', description: 'Mine.', ...MY_PIN },
  waiting: { description: 'sug-1' },
};
const showMine = (kind: 'site' | 'center' = 'site') =>
  kind === 'site'
    ? showSuggest(publicSite({ name: 'My Blue Hole', description: 'Mine.', ...MY_PIN }), 'site', true, {
        publicPlace: publicSite(),
        version: myVersion,
        states: new Map<OwnField, OwnFieldState>([
          ['name', 'yours'],
          ['description', 'waiting'],
          ['position', 'yours'],
        ]),
      })
    : showSuggest(publicCentre({ name: 'My Shop' }), 'center', true, {
        publicPlace: publicCentre(),
        version: { id: 'centre-1', kind: 'center', fields: { name: 'My Shop' }, waiting: {} },
        states: new Map<OwnField, OwnFieldState>([['name', 'yours']]),
      });

const HEAD = 'What you change shows for you at once.';
const GUEST_HEAD = 'Only you see your changes, on this phone. Sign in to suggest them to everyone.';
const EVERYONE_LINE = 'Others see them once we accept them. Only what you change is sent, with your note.';
const ONLY_ME_SITE = 'Only you see them. Nothing is sent, and the site stays as it is for everyone else.';
const ONLY_ME_CENTRE = 'Only you see them. Nothing is sent, and the centre stays as it is for everyone else.';
const NOTHING = 'Change something or write a note to send it.';
const NOTHING_MINE = 'Change something to save it.';

// The same button on the two pages that change a place (#153): its word stays, whichever it is.
it('Save changes and Send suggestion turn the ring before their own words', async () => {
  signIn();
  const edited = deferred<void>();
  mockEditSite.mockReturnValue(edited.promise);
  const edit = await showEdit(siteRow());
  await press(edit, 'Save changes');
  expect(ringsIn(saveButton(edit, 'Save changes'))).toBe(1);
  await act(async () => edited.resolve());
  await cleanup();

  const own = deferred<void>();
  mockSaveOwn.mockReturnValue(own.promise);
  const suggest = await showSuggest(publicSite());
  await type(suggest, 'Name', 'Blue Hole, Dahab');
  await press(suggest, 'Send suggestion');
  expect(ringsIn(saveButton(suggest, 'Send suggestion'))).toBe(1);
  await act(async () => own.resolve());
});

describe('suggest a correction', () => {
  beforeEach(() => {
    mockQueue.mockResolvedValue('q1');
    // Nothing is left over from another test's *sent*.
    takeSuggestionSent('site-1');
    takeSuggestionSent('centre-1');
  });

  it('puts the note first, then the place’s fields filled in, with no near-match check', async () => {
    signIn();
    const t = await showSuggest(publicSite());
    const lines = textIn(t);
    expect(lines).toContain('Suggest a correction');
    expect(lines).toContain('‹ Cancel');
    expect(lines).toContain(HEAD);
    expect(lines.indexOf('Note')).toBeGreaterThan(-1);
    expect(lines.indexOf('Note')).toBeLessThan(lines.indexOf('Name'));
    expect(lines).toContain('only Ponor reads it');
    // An empty note reads *Not set*, as every empty row does (#5) — no longer *optional*.
    expect(labelled(t, 'Note').props.placeholder).toBeUndefined();
    expect(labelled(t, 'Note').props.accessibilityValue).toEqual({ text: 'Not set' });
    expect(labelled(t, 'Name').props.value).toBe('Blue Hole');
    expect(labelled(t, 'Site depth').props.value).toBe('30');
    // The create page's chips are not this page's.
    expect(textIn(t)).not.toContain('Who sees it');
    expect(has(t, 'Save changes')).toBe(false);
  });

  it('a signed-in diver sees Everyone chosen under Who sees your changes, with its line', async () => {
    signIn();
    const t = await showMine();
    expect(textIn(t)).toContain(HEAD);
    expect(textIn(t)).toContain('Who sees your changes');
    expect(labelled(t, 'Who sees your changes: Everyone').props.accessibilityState).toMatchObject({ selected: true });
    expect(labelled(t, 'Who sees your changes: Only me').props.accessibilityState).toMatchObject({ selected: false });
    expect(textIn(t)).toContain(EVERYONE_LINE);
    expect(has(t, 'Note')).toBe(true);
    expect(textIn(t)).toContain('everyone can read it');
    expect(has(t, 'Send suggestion')).toBe(true);
    // The chips sit at the foot, after every field.
    const lines = textIn(t);
    expect(lines.indexOf('Who sees your changes')).toBeGreaterThan(lines.indexOf('Country'));
  });

  it('Only me hides the Note and "everyone can read it" and reads Save for me', async () => {
    signIn();
    const t = await showMine();
    await press(t, 'Who sees your changes: Only me');
    expect(labelled(t, 'Who sees your changes: Only me').props.accessibilityState).toMatchObject({ selected: true });
    expect(textIn(t)).toContain(ONLY_ME_SITE);
    expect(textIn(t)).not.toContain(EVERYONE_LINE);
    expect(has(t, 'Note')).toBe(false);
    expect(textIn(t)).not.toContain('only Ponor reads it');
    expect(textIn(t)).not.toContain('everyone can read it');
    expect(has(t, 'Save for me')).toBe(true);
    expect(has(t, 'Send suggestion')).toBe(false);
    expect(textIn(t)).toContain(NOTHING_MINE);
    expect(textIn(t)).not.toContain(NOTHING);

    // And back: the note and the caption return.
    await press(t, 'Who sees your changes: Everyone');
    expect(has(t, 'Note')).toBe(true);
    expect(textIn(t)).toContain('everyone can read it');
    expect(has(t, 'Send suggestion')).toBe(true);
  });

  it('a guest gets the form with no chips, no Note, the guest’s head and Save for me', async () => {
    const t = await showMine();
    expect(textIn(t)).not.toContain('Site not found.');
    expect(textIn(t)).toContain('Suggest a correction');
    expect(textIn(t)).toContain(GUEST_HEAD);
    expect(textIn(t)).not.toContain(HEAD);
    expect(textIn(t)).not.toContain('Who sees your changes');
    expect(has(t, 'Who sees your changes: Everyone')).toBe(false);
    expect(has(t, 'Note')).toBe(false);
    expect(textIn(t)).not.toContain('everyone can read it');
    expect(labelled(t, 'Name').props.value).toBe('My Blue Hole');
    expect(has(t, 'Save for me')).toBe(true);
    expect(textIn(t)).toContain(NOTHING_MINE);

    await type(t, 'Name', 'Blue Eye');
    await press(t, 'Save for me');
    expect(mockSaveOwn).toHaveBeenCalledWith(expect.anything(), 'site', 'site-1', { name: 'Blue Eye' }, publicSite());
    expect(mockQueue).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(takeSuggestionSent('site-1')).toBe('saved');
  });

  it('an unchanged field of the diver’s says yours, a changed one says was …', async () => {
    signIn();
    const t = await showMine();
    expect(count(t, 'yours')).toBe(1);
    expect(count(t, 'yours · waiting for approval')).toBe(1);
    expect(count(t, 'your position')).toBe(1);
    // In the *was* line's place and style, under the field it is about.
    const lines = textIn(t);
    expect(lines.indexOf('yours')).toBeGreaterThan(lines.indexOf('Name'));
    expect(lines.indexOf('yours')).toBeLessThan(lines.indexOf('Description'));
    const line = allNodes(t).find((n) => n.type === 'Text' && textOf(n) === 'yours');
    expect(stylesOf(line as Node)).toContain(styles.suggestionWas);
    // A field that is the public one says nothing.
    expect(textIn(t).some((text) => text.startsWith('was '))).toBe(false);

    await type(t, 'Name', 'Blue Eye');
    expect(textIn(t)).toContain('was My Blue Hole');
    expect(count(t, 'yours')).toBe(0);
    expect(count(t, 'yours · waiting for approval')).toBe(1);

    await locateAt(t, { latitude: 44, longitude: 15 });
    expect(count(t, 'your position')).toBe(0);
    expect(textIn(t)).toContain('was 43.10000, 16.20000');
  });

  it('a waiting position says so, and a centre’s field its state', async () => {
    signIn();
    const waiting = await showSuggest(publicSite(MY_PIN), 'site', true, {
      publicPlace: publicSite(),
      version: { id: 'site-1', kind: 'site', fields: MY_PIN, waiting: { latitude: 's', longitude: 's' } },
      states: new Map<OwnField, OwnFieldState>([['position', 'waiting']]),
    });
    expect(count(waiting, 'your position · waiting for approval')).toBe(1);
    await cleanup();

    const centre = await showMine('center');
    expect(count(centre, 'yours')).toBe(1);
    expect(labelled(centre, 'Name').props.value).toBe('My Shop');
  });

  it('a country of the diver’s says so under the Country row, until a moved pin answers another', async () => {
    signIn();
    const t = await showSuggest(publicSite({ country: 'SI' }), 'site', true, {
      publicPlace: publicSite(),
      version: { id: 'site-1', kind: 'site', fields: { country: 'SI' }, waiting: {} },
      states: new Map<OwnField, OwnFieldState>([['country', 'yours']]),
    });
    expect(rowValue(t, 'Country')).toBe('SI');
    expect(count(t, 'yours')).toBe(1);
    const lines = textIn(t);
    expect(lines.indexOf('yours')).toBeGreaterThan(lines.indexOf('Country'));

    mockCountry.mockResolvedValue('HR');
    await locateAt(t, { latitude: 44, longitude: 15 });
    expect(rowValue(t, 'Country')).toBe('HR');
    expect(count(t, 'yours')).toBe(0);
  });

  it('Only me saves the version and queues nothing', async () => {
    signIn();
    const t = await showMine();
    await type(t, 'Note', 'Not sent.');
    await press(t, 'Who sees your changes: Only me');
    await type(t, 'Name', 'Blue Eye');
    await press(t, 'Save for me');
    expect(mockSaveOwn).toHaveBeenCalledTimes(1);
    expect(mockSaveOwn).toHaveBeenCalledWith(expect.anything(), 'site', 'site-1', { name: 'Blue Eye' }, publicSite());
    expect(mockQueue).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(takeSuggestionSent('site-1')).toBe('saved');
  });

  it('Everyone saves the version and queues only the fields that differ from the public value, with the note', async () => {
    signIn();
    const t = await showMine();
    // Back to the public name, and a depth of the diver's own: only the depth is news to anyone.
    await type(t, 'Name', 'Blue Hole');
    await type(t, 'Site depth', '41');
    await type(t, 'Note', 'Measured on the line.');
    await press(t, 'Send suggestion');
    expect(mockSaveOwn).toHaveBeenCalledWith(expect.anything(), 'site', 'site-1', { name: 'Blue Hole', max_depth_m: 41 }, publicSite());
    expect(mockQueue).toHaveBeenCalledTimes(1);
    expect(mockQueue).toHaveBeenCalledWith(expect.anything(), {
      kind: 'site',
      placeId: 'site-1',
      fields: { max_depth_m: 41 },
      note: 'Measured on the line.',
    });
    // The version first: a retry after a failed queue writes it again as nothing new.
    expect(mockSaveOwn.mock.invocationCallOrder[0]).toBeLessThan(mockQueue.mock.invocationCallOrder[0] ?? 0);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(takeSuggestionSent('site-1')).toBe('sent');
  });

  it('Everyone that only sets fields back to public queues nothing and reports saved', async () => {
    signIn();
    const t = await showMine();
    await type(t, 'Name', 'Blue Hole');
    // The public pin, as a pair: nothing of the position is suggested either.
    await locateAt(t, { latitude: 43.06, longitude: 16.18 });
    await press(t, 'Send suggestion');
    expect(mockSaveOwn).toHaveBeenCalledWith(
      expect.anything(),
      'site',
      'site-1',
      { name: 'Blue Hole', latitude: 43.06, longitude: 16.18 },
      publicSite(),
    );
    expect(mockQueue).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(takeSuggestionSent('site-1')).toBe('saved');
  });

  it('a moved position is suggested as a pair, never one half', async () => {
    signIn();
    const t = await showMine();
    // The public latitude, the diver's own longitude: the pin is still not the public one.
    await locateAt(t, { latitude: 43.06, longitude: 16.5 });
    await press(t, 'Send suggestion');
    expect(mockQueue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fields: { latitude: 43.06, longitude: 16.5 } }));
  });

  it('the button is quiet until a field changed; with Everyone a note alone opens it', async () => {
    signIn();
    const t = await showMine();
    expect(textIn(t)).toContain(NOTHING);
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => onPressOf(saveButton(t, 'Send suggestion'))());
    expect(mockSaveOwn).not.toHaveBeenCalled();
    expect(mockQueue).not.toHaveBeenCalled();

    await type(t, 'Note', 'The entry is from the north.');
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: false });
    // A note is not a change of the diver's own: with Only me it opens nothing.
    await press(t, 'Who sees your changes: Only me');
    expect(textIn(t)).toContain(NOTHING_MINE);
    expect(saveButton(t, 'Save for me').props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => onPressOf(saveButton(t, 'Save for me'))());
    expect(mockSaveOwn).not.toHaveBeenCalled();
    await type(t, 'Name', 'Blue Eye');
    expect(textIn(t)).not.toContain(NOTHING_MINE);
    expect(saveButton(t, 'Save for me').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('Send is quiet until a field changed or a note is written, and says why', async () => {
    signIn();
    const t = await showSuggest(publicSite());
    expect(textIn(t)).toContain(NOTHING);
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => onPressOf(saveButton(t, 'Send suggestion'))());
    expect(mockQueue).not.toHaveBeenCalled();

    await type(t, 'Note', 'The entry is from the north.');
    expect(textIn(t)).not.toContain(NOTHING);
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: false });
    await type(t, 'Note', '  ');
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: true });
    await type(t, 'Name', 'Blue Eye');
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('Send queues only what changed with the note, saves it as the diver’s, marks it sent and closes', async () => {
    signIn();
    const t = await showSuggest(publicSite());
    await type(t, 'Name', 'Blue Eye');
    await type(t, 'Note', 'Local name.');
    await press(t, 'Send suggestion');
    expect(mockSaveOwn).toHaveBeenCalledWith(expect.anything(), 'site', 'site-1', { name: 'Blue Eye' }, publicSite());
    expect(mockQueue).toHaveBeenCalledTimes(1);
    expect(mockQueue).toHaveBeenCalledWith(expect.anything(), { kind: 'site', placeId: 'site-1', fields: { name: 'Blue Eye' }, note: 'Local name.' });
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(mockEditSite).not.toHaveBeenCalled();
    expect(takeSuggestionSent('site-1')).toBe('sent');
  });

  it('a note alone is a suggestion with no fields and no version; a moved position goes as a pair with its country', async () => {
    signIn();
    const t = await showSuggest(publicSite());
    await type(t, 'Note', 'It is closed in winter.');
    await press(t, 'Send suggestion');
    expect(mockQueue).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ fields: {}, note: 'It is closed in winter.' }));
    // Nothing changed, so nothing of the diver's to keep.
    expect(mockSaveOwn).not.toHaveBeenCalled();
    expect(takeSuggestionSent('site-1')).toBe('sent');
    await cleanup();

    mockCountry.mockResolvedValue('SI');
    const moved = await showSuggest(publicSite());
    await locateAt(moved, { latitude: 46, longitude: 14 });
    // The old position is said under the Position card, as the page shows a position.
    expect(textIn(moved).filter((line) => line.startsWith('was '))).toHaveLength(1);
    await press(moved, 'Send suggestion');
    expect(mockQueue).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ fields: { latitude: 46, longitude: 14, country: 'SI' }, note: null }));
    expect(mockSaveOwn).toHaveBeenLastCalledWith(expect.anything(), 'site', 'site-1', { latitude: 46, longitude: 14, country: 'SI' }, publicSite());
  });

  it('an untouched altitude that is not a whole figure is not a change, in either unit system', async () => {
    signIn();
    const t = await showSuggest(publicSite({ altitudeM: 412.5, maxDepthM: 30.48 }));
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: true });
    expect(textIn(t).some((line) => line.startsWith('was '))).toBe(false);
    await cleanup();

    mockUnits.mockReturnValue('imperial');
    const imperial = await showSuggest(publicSite({ altitudeM: 412.5, maxDepthM: 30.48 }));
    await type(imperial, 'Note', 'Check the entry.');
    await press(imperial, 'Send suggestion');
    expect(mockQueue).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ fields: {}, note: 'Check the entry.' }));
    mockUnits.mockReturnValue('metric');
  });

  it('a field the page hides is never proposed as cleared', async () => {
    signIn();
    const t = await showSuggest(publicSite({ wreckSunkYear: 1944, wreckName: 'Maria', siteTypes: [] }));
    await type(t, 'Note', 'x');
    await press(t, 'Send suggestion');
    expect(mockQueue).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ fields: {} }));
  });

  it('measures against the row as the page opened, not one a pull changed meanwhile', async () => {
    signIn();
    const t = await showSuggest(publicSite());
    const pulled = publicSite({ name: 'Blue Hole (renamed)', description: 'Pulled.' });
    mockPlaceRow.mockReturnValue({ place: pulled, resolved: true });
    mockPlaceVersion.mockReturnValue({ version: null, publicPlace: pulled, states: new Map(), resolved: true });
    await t.rerender(<NewPlaceScreen kind="site" mode="suggest" id="site-1" />);
    expect(saveButton(t, 'Send suggestion').props.accessibilityState).toMatchObject({ disabled: true });
    await type(t, 'Note', 'x');
    await press(t, 'Send suggestion');
    expect(mockQueue).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ fields: {} }));
  });

  it('a failed write says so and stays', async () => {
    signIn();
    mockQueue.mockRejectedValue(new Error('disk'));
    const t = await showSuggest(publicSite());
    await type(t, 'Note', 'Spelling');
    await press(t, 'Send suggestion');
    expect(textIn(t)).toContain("Couldn't save that just now. Nothing on the dive has changed.");
    expect(router.back).not.toHaveBeenCalled();
    expect(takeSuggestionSent('site-1')).toBeNull();
    await cleanup();

    mockSaveOwn.mockRejectedValue(new Error('disk'));
    const mine = await showSuggest(publicSite());
    await press(mine, 'Who sees your changes: Only me');
    await type(mine, 'Name', 'Blue Eye');
    await press(mine, 'Save for me');
    expect(textIn(mine)).toContain("Couldn't save that just now. Nothing on the dive has changed.");
    expect(router.back).not.toHaveBeenCalled();
    expect(takeSuggestionSent('site-1')).toBeNull();
  });

  // R18: with *Everyone*, the diver's version saved and the suggestion not queued is not "nothing has
  // changed" — the change is theirs already. The page stays; pressing again queues it, the version's
  // write then a no-op.
  it('a version saved but a suggestion not kept to send says so, and pressing again sends it', async () => {
    signIn();
    mockQueue.mockRejectedValueOnce(new Error('disk'));
    const t = await showSuggest(publicSite());
    await type(t, 'Name', 'Blue Eye');
    await press(t, 'Send suggestion');
    expect(mockSaveOwn).toHaveBeenCalledTimes(1);
    expect(textIn(t)).toContain("Saved for you. The suggestion wasn't sent — press Send suggestion again.");
    expect(textIn(t)).not.toContain("Couldn't save that just now. Nothing on the dive has changed.");
    expect(router.back).not.toHaveBeenCalled();
    expect(takeSuggestionSent('site-1')).toBeNull();

    await press(t, 'Send suggestion');
    expect(mockSaveOwn).toHaveBeenCalledTimes(2);
    expect(mockSaveOwn).toHaveBeenLastCalledWith(expect.anything(), 'site', 'site-1', { name: 'Blue Eye' }, publicSite());
    expect(mockQueue).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'site', placeId: 'site-1', fields: { name: 'Blue Eye' } }),
    );
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(takeSuggestionSent('site-1')).toBe('sent');
  });

  it('a centre suggests under its own words and wire names', async () => {
    signIn();
    const t = await showSuggest(publicCentre(), 'center');
    expect(textIn(t)).toContain(HEAD);
    expect(textIn(t)).toContain(EVERYONE_LINE);
    await expand(t, 'Contact');
    await type(t, 'Opening hours', 'Daily 9-17');
    await press(t, 'Who sees your changes: Only me');
    expect(textIn(t)).toContain(ONLY_ME_CENTRE);
    await press(t, 'Who sees your changes: Everyone');
    await press(t, 'Send suggestion');
    expect(mockQueue).toHaveBeenCalledWith(expect.anything(), { kind: 'center', placeId: 'centre-1', fields: { opening_hours: 'Daily 9-17' }, note: null });
    expect(mockSaveOwn).toHaveBeenCalledWith(expect.anything(), 'center', 'centre-1', { opening_hours: 'Daily 9-17' }, publicCentre());
  });

  it('is never a form for a place in review, a missing place, or one still being read', async () => {
    signIn();
    for (const place of [siteRow({ status: 'pending' }), publicSite({ status: 'hidden' }), null]) {
      const t = await showSuggest(place);
      expect(textIn(t)).toContain('Site not found.');
      expect(has(t, 'Send suggestion')).toBe(false);
      await cleanup();
    }
    const reading = await showSuggest(null, 'site', false);
    expect(textIn(reading)).not.toContain('Site not found.');
    await cleanup();

    // The place as held not read yet: no form, and no answer either.
    mockPlaceRow.mockReturnValue({ place: publicSite(), resolved: true });
    mockPlaceVersion.mockReturnValue({ version: null, publicPlace: null, states: new Map(), resolved: false });
    const holding = await render(<NewPlaceScreen kind="site" mode="suggest" id="site-1" />);
    expect(has(holding, 'Send suggestion')).toBe(false);
    expect(textIn(holding)).not.toContain('Site not found.');
    await cleanup();

    const centre = await showSuggest(centreRow(), 'center');
    expect(textIn(centre)).toContain('Centre not found.');
  });

  it('says nothing for a guest or a diver until the session has answered', async () => {
    mockUseAuthSession.mockReturnValue({ session: null, resolved: false });
    const t = await showSuggest(publicSite());
    expect(has(t, 'Save for me')).toBe(false);
    expect(has(t, 'Send suggestion')).toBe(false);
    expect(textIn(t)).not.toContain('Site not found.');
  });

  it('words the page in Czech', async () => {
    signIn();
    setActiveLanguage('cs');
    try {
      const t = await showMine();
      expect(textIn(t)).toContain('Co změníte, uvidíte hned.');
      expect(textIn(t)).toContain('Kdo uvidí vaše změny');
      expect(textIn(t)).toContain('Ostatní je uvidí, až je přijmeme. Odešle se jen to, co změníte, a vaše poznámka.');
      expect(count(t, 'vaše verze')).toBe(1);
      expect(count(t, 'vaše verze · čeká na schválení')).toBe(1);
      expect(count(t, 'vaše poloha')).toBe(1);
      await press(t, 'Kdo uvidí vaše změny: Jen já');
      expect(textIn(t)).toContain('Uvidíte je jen vy. Nic se neodešle a ostatním lokalita zůstane, jak je.');
      expect(textIn(t)).toContain('Něco změňte, ať je co uložit.');
      expect(has(t, 'Uložit pro sebe')).toBe(true);
      await cleanup();

      mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
      const guest = await showMine('center');
      expect(textIn(guest)).toContain('Změny uvidíte jen vy, v tomto telefonu. Navrhnout je všem můžete po přihlášení.');
      await cleanup();

      signIn();
      const centre = await showMine('center');
      await press(centre, 'Kdo uvidí vaše změny: Jen já');
      expect(textIn(centre)).toContain('Uvidíte je jen vy. Nic se neodešle a ostatním centrum zůstane, jak je.');
    } finally {
      // Unmounted first: a language change repaints whatever is still on screen.
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

// --- A suspended diver (#57, §6.6) --------------------------------------------------------------

describe('a suspended diver', () => {
  const SUSPENDED_LINE = en.translation.newPlace.sharing.suspended.replace('{{address}}', SUPPORT_EMAIL);
  const SUGGEST_SUSPENDED_LINE = en.translation.suggest.sharing.suspended.replace('{{address}}', SUPPORT_EMAIL);

  beforeEach(() => {
    mockSuspended.mockReturnValue(true);
    signIn();
  });

  it('New dive site: Everyone is quiet and shut, Only me is chosen, and the line is in ink', async () => {
    const t = await showSite();
    const everyone = labelled(t, 'Who sees it: Everyone');
    expect(everyone.props.accessibilityState).toMatchObject({ selected: false, disabled: true });
    expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
    expect(textIn(t)).toContain(SUSPENDED_LINE);
    expect(textIn(t)).not.toContain('Others need to know where it is. Add its position above, or choose Only me.');
    await fireEvent.press(everyone);
    expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('New dive centre says the same, and saving writes private', async () => {
    const t = await showCenter();
    expect(textIn(t)).toContain(SUSPENDED_LINE);
    await press(t, 'Save centre');
    expect(mockAddCenter).toHaveBeenLastCalledWith(expect.anything(), 'private', undefined, undefined);
  });

  it('a form opened on an Everyone wish (an Edit of a place in review) shows Only me', async () => {
    const t = await showEdit(siteRow());
    expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
    expect(labelled(t, 'Who sees it: Everyone').props.accessibilityState).toMatchObject({ disabled: true });
    expect(textIn(t)).toContain(SUSPENDED_LINE);
  });

  it('the Suggest page shows Only me, its own line, and sends nothing', async () => {
    const t = await showSuggest(publicSite());
    expect(labelled(t, 'Who sees your changes: Only me').props.accessibilityState).toMatchObject({ selected: true });
    expect(labelled(t, 'Who sees your changes: Everyone').props.accessibilityState).toMatchObject({ disabled: true });
    expect(textIn(t)).toContain(SUGGEST_SUSPENDED_LINE);
  });

  it('a suspension that arrives while the form is open turns Everyone into Only me', async () => {
    mockSuspended.mockReturnValue(false);
    const t = await showSite();
    expect(labelled(t, 'Who sees it: Everyone').props.accessibilityState).toMatchObject({ selected: true });
    mockSuspended.mockReturnValue(true);
    await t.rerender(<NewPlaceScreen kind="site" />);
    expect(labelled(t, 'Who sees it: Only me').props.accessibilityState).toMatchObject({ selected: true });
    expect(labelled(t, 'Who sees it: Everyone').props.accessibilityState).toMatchObject({ selected: false, disabled: true });
  });
});

// --- Leaving it half-written (#143) ---------------------------------------------------------------

describe('what there is to lose', () => {
  // The picker hands the typed name over, the map a pin, the dive its water: none of it is this page's.
  it('is nothing on a page as it opened, whatever it was handed', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Lom Leštinka', latitude: '43.06', longitude: '16.18' } as never);
    mockRequest.mockReturnValue(request({ dive: diveAt }));
    await showSite();
    expect(guard()).toMatchObject({ dirty: false, subject: 'site', editing: false });
  });

  it.each<[string, (t: RenderResult) => Promise<void>]>([
    ['a name', (t) => type(t, 'Name', 'Lom Leština')],
    ['a position', (t) => locateAt(t)],
    ['another name', async (t) => {
      await expand(t, 'Other names');
      await typeOtherName(t, 0, 'Leština');
    }],
    ['a type', async (t) => {
      await expand(t, 'The site');
      await press(t, 'Site type: Wreck');
    }],
  ])('is %s', async (_name, put) => {
    const t = await showSite();
    await put(t);
    expect(guard().dirty).toBe(true);
  });

  it('goes again when the field is put back', async () => {
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await type(t, 'Name', 'Lom Leštinka');
    expect(guard().dirty).toBe(false);
    // A second empty row for another name holds nothing.
    await expand(t, 'Other names');
    await press(t, 'Add another name');
    expect(guard().dirty).toBe(false);
  });

  it('is a centre’s contact too', async () => {
    mockParams.mockReturnValue({ token: 'tok', name: 'Nautica Vis' });
    mockRequest.mockReturnValue(request({ kind: 'center' }));
    const t = await showCenter();
    expect(guard()).toMatchObject({ dirty: false, subject: 'center' });
    await type(t, 'Address', 'Otok Vis, Kut 12');
    expect(guard().dirty).toBe(true);
  });

  // Who sees a place that does not exist yet is not work; on a place that does, it is a change.
  it('is who sees it only where that changes a place', async () => {
    mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } }, resolved: true } as never);
    const created = await showSite();
    await press(created, 'Who sees it: Only me');
    expect(guard().dirty).toBe(false);
    const edited = await showEdit(siteRow());
    expect(guard()).toMatchObject({ dirty: false, editing: true });
    await press(edited, 'Who sees it: Only me');
    expect(guard().dirty).toBe(true);
  });

  it('is a suggestion’s note', async () => {
    mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } }, resolved: true } as never);
    const t = await showSuggest(publicSite());
    expect(guard()).toMatchObject({ dirty: false, subject: 'site', editing: true });
    await type(t, 'Note', 'The pin is in a field.');
    expect(guard().dirty).toBe(true);
  });
});

describe('leaving it', () => {
  it('goes freely once it is saved, before the screens close', async () => {
    mockLeaveFreely.mockImplementationOnce(() => expect(mockComplete).not.toHaveBeenCalled());
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await press(t, 'Save site');
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  it('goes freely once a correction is saved', async () => {
    mockLeaveFreely.mockImplementationOnce(() => expect(router.back).not.toHaveBeenCalled());
    const t = await showSuggest(publicSite());
    await type(t, 'Name', 'Blue Hole North');
    await press(t, 'Save for me');
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  // *‹ Back* asks, and *Keep editing* must leave a page that can still be saved.
  it('is as it was after a ‹ Back that was taken back', async () => {
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await press(t, 'Go back');
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(mockLeaveFreely).not.toHaveBeenCalled();
    await press(t, 'Save site');
    expect(mockAddSite).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  // *What you've filled in won't be saved* has to be true while it is on screen, and a place shared
  // with everyone cannot be taken back (§5).
  it('takes back a save that was still waiting, and can be saved again', async () => {
    const checked = deferred<SiteTwin[]>();
    mockTwins.mockReturnValueOnce(checked.promise);
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await press(t, 'Save site');
    expect(ringsIn(saveButton(t))).toBe(1);
    await act(async () => guard().onAsk!());
    await act(async () => checked.resolve([]));
    expect(mockAddSite).not.toHaveBeenCalled();
    await press(t, 'Save site');
    expect(mockAddSite).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  // Once the row is being written there is nothing to take back, and a second one must not follow it.
  it('does not take back a save that is writing', async () => {
    const written = deferred<string>();
    mockAddSite.mockReturnValue(written.promise);
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await press(t, 'Save site');
    await act(async () => guard().onAsk!());
    await act(async () => onPressOf(saveButton(t))());
    await act(async () => written.resolve('new-id'));
    expect(mockAddSite).toHaveBeenCalledTimes(1);
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  // *Use this site* on a near-match's page closes this one under it: that was the answer.
  it('is decided once the pick it was opened for has been answered', async () => {
    await showSite();
    expect(guard().decided!()).toBe(false);
    (placePickSettled as jest.Mock).mockReturnValueOnce(true);
    expect(guard().decided!()).toBe(true);
    expect(placePickSettled).toHaveBeenCalledWith('tok');
  });

  // A browser's Forward opens the page again after the picker under it has closed, which settled the
  // token without an answer. What is typed then is asked about like anything else (#177).
  it('is not decided by a pick that was over before the page opened', async () => {
    mockRequest.mockReturnValue(null);
    (placePickSettled as jest.Mock).mockReturnValue(true);
    try {
      await showSite();
      expect(guard().decided!()).toBe(false);
    } finally {
      (placePickSettled as jest.Mock).mockReturnValue(false);
    }
  });

  // Edit and Suggest answer no pick, so they have no token, and a picker opened by a bare address and
  // closed again settles that very one for good (review of PR #172).
  it('is never decided on a page that was opened for no pick', async () => {
    (placePickSettled as jest.Mock).mockReturnValue(true);
    try {
      mockParams.mockReturnValue({});
      mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } }, resolved: true } as never);
      await showEdit(siteRow());
      expect(guard().decided!()).toBe(false);
    } finally {
      (placePickSettled as jest.Mock).mockReturnValue(false);
    }
  });
});

// #177: reloaded in the browser, or opened by its address, the page has nothing under it. A bare
// `router.back()` did nothing there: *‹ Back* was dead, and a saved page stood there saving for good.
describe('with nothing under the page', () => {
  beforeEach(() => {
    (router.canGoBack as jest.Mock).mockReturnValue(false);
    // The request a token stood for went with the reload.
    mockRequest.mockReturnValue(null);
  });

  /** Where the page went, once, and never by a `back` that has nowhere to go. */
  const leftFor = (href: string) => {
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(href);
    expect(router.back).not.toHaveBeenCalled();
  };

  it('‹ Back opens the directory of the new place’s kind', async () => {
    await press(await showSite(), 'Go back');
    leftFor('/sites');
    await cleanup();
    (router.replace as jest.Mock).mockClear();
    await press(await showCenter(), 'Go back');
    leftFor('/centers');
  });

  // With something typed the diver is asked first, so the way out still has to reach the router.
  it('‹ Back opens it with something typed, too', async () => {
    const t = await showSite();
    await type(t, 'Name', 'Lom');
    await press(t, 'Go back');
    leftFor('/sites');
    expect(mockLeaveFreely).not.toHaveBeenCalled();
  });

  it('a new site saved opens the sites, freely', async () => {
    mockLeaveFreely.mockImplementationOnce(() => expect(router.replace).not.toHaveBeenCalled());
    await press(await showSite(), 'Save site');
    expect(mockAddSite).toHaveBeenCalledTimes(1);
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    leftFor('/sites');
  });

  it('a new centre saved opens the centres', async () => {
    await press(await showCenter(), 'Save centre');
    expect(mockAddCenter).toHaveBeenCalledTimes(1);
    leftFor('/centers');
  });

  it('Edit opens the place, on Cancel and once saved', async () => {
    signIn();
    await press(await showEdit(siteRow()), 'Leave without saving');
    leftFor('/site/site-1');
    await cleanup();
    (router.replace as jest.Mock).mockClear();
    await press(await showEdit(centreRow(), 'center'), 'Save changes');
    expect(mockEditCenter).toHaveBeenCalledTimes(1);
    leftFor('/center/centre-1');
  });

  it('Suggest opens the place, on Cancel and once saved', async () => {
    await press(await showSuggest(publicCentre(), 'center'), 'Leave without saving');
    leftFor('/center/centre-1');
    await cleanup();
    (router.replace as jest.Mock).mockClear();
    mockLeaveFreely.mockImplementationOnce(() => expect(router.replace).not.toHaveBeenCalled());
    const t = await showSuggest(publicSite());
    await type(t, 'Name', 'Blue Hole North');
    await press(t, 'Save for me');
    expect(mockLeaveFreely).toHaveBeenCalledTimes(1);
    leftFor('/site/site-1');
  });

  it('a place that cannot be edited is left for its own page', async () => {
    const t = await showEdit(null, 'center');
    expect(textIn(t)).toContain('Centre not found.');
    await press(t, 'Go back');
    leftFor('/center/gone');
  });
});

// #154: the arrows over the keys visit every text field on the page, in the order it is drawn. A field
// added to the page and not to its list would be stepped over without a word.
describe('the arrows over the keys', () => {
  beforeEach(() => (useKeyboardShown as jest.Mock).mockReturnValue(true));
  afterEach(() => (useKeyboardShown as jest.Mock).mockReturnValue(false));

  const walks = async (t: RenderResult, fields: string[]) => {
    expect(drawnFields(t)).toEqual(fields);
    expect(await walkedFields(t, 'Next field', 0)).toEqual(fields);
    expect(await walkedFields(t, 'Previous field', fields.length - 1)).toEqual([...fields].reverse());
  };

  it('walk a new site’s fields, a wreck’s and its other names included', async () => {
    const t = await showSite();
    await walks(t, ['Name', 'Description']);
    await expand(t, 'The site');
    await press(t, 'Site type: Wreck');
    await expand(t, 'Other names');
    await press(t, 'Add another name');
    await walks(t, ['Name', 'Description', 'Site depth', 'Altitude', 'Wreck name', 'Year sunk', 'Other name', 'Other name']);
  });

  it('walk a new centre’s fields', async () => {
    const t = await showCenter();
    await expand(t, 'Contact');
    await walks(t, ['Name', 'Address', 'Description', 'Website', 'Phone', 'Email', 'Opening hours']);
  });
});

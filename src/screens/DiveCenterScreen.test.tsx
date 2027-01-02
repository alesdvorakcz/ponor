// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records: a `jest.mock()`
// factory may only close over out-of-scope identifiers starting with `mock`/`require`, and
// every `jest.mock()` call is hoisted above every import regardless.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, within, type RenderResult } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { useDiveCenters, type DiveCenterListState } from '../db/useDiveCenters';
import { useMissing } from '../db/useMissing';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { type ProfilePoint } from '../domain/profile';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { type Dive, type DiveCenter, type DiveSite, type OwnVersion } from '../domain/types';
import { en } from '../i18n/en';
import { setActiveLanguage } from '../i18n';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { setPlaceSharing } from '../db/catalogue';
import { useTrusted } from '../db/useTrusted';
import { dropOwnField } from '../db/placeVersions';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { fieldStates, overlayCenter } from '../domain/ownVersion';
import { markSuggestionSent } from '../domain/suggestion';
import { unnamedCenter, unnamedSite } from '../format/display';
import { completePlacePick, placePickRequest, type PlacePickRequest } from '../navigation/placePick';
import { openAddressInMaps } from '../platform/mapsLink';
import { outsideLink } from '../platform/outsideLink';
import { outsideLink as webOutsideLink } from '../platform/outsideLink.web';
import { openContactUrl } from '../platform/openContact';
import { openWebsite } from '../platform/openWebsite';
import { setTextSize } from '../testing/textSize';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles, OWN_VERSION_HIT_SLOP, OWN_VERSION_HIT_SLOP_UNDER_CONTROL, screenBottomInset } from '../theme/styles';
import { usePlaceReviews } from '../hooks/useReviews';
import { placeReviews, someonesReview } from '../testing/reviewFixtures';
import DiveCenterScreen from './DiveCenterScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// #54: who is looking, whether the server trusts them and the one write the card's *Share* asks for,
// each at its own seam — `usePlaceViewer`, `useTrusted` and `setPlaceSharing` have suites of their own.
jest.mock('../cloud/usePlaceViewer', () => ({ usePlaceViewer: jest.fn() }));
// #43: what other divers say, at its own seam (`useReviews.test.tsx`).
jest.mock('../hooks/useReviews', () => ({ usePlaceReviews: jest.fn(() => ({ kind: 'failed', again: jest.fn() })) }));
jest.mock('../db/useTrusted', () => ({ useTrusted: jest.fn() }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/catalogue', () => ({ setPlaceSharing: jest.fn() }));
// The hand-back registry at its own seam, as the site page's suite mocks it.
jest.mock('../navigation/placePick', () => ({
  placePickRequest: jest.fn(),
  completePlacePick: jest.fn(),
  firstParam: jest.requireActual('../navigation/placePick').firstParam,
  depthParam: jest.requireActual('../navigation/placePick').depthParam,
}));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
// #55: the place as held beside the diver's version and its fields' states, and the one write *Use the
// public version* makes — `usePlaceVersion.test.ts` and `placeVersions.test.ts` prove the read and the write.
jest.mock('../db/usePlaceVersion', () => ({ usePlaceVersion: jest.fn() }));
jest.mock('../db/placeVersions', () => ({
  ...jest.requireActual('../db/placeVersions'),
  dropOwnField: jest.fn(),
}));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
// Whether the place was looked for by itself and not found; `useMissing.test.ts` owns the rule.
jest.mock('../db/useMissing', () => ({ useMissing: jest.fn((_kind: string, _id: string, asks: boolean) => asks) }));
// Task 6's row sparkline map — its own hook, mocked on its own for the same reason `useDives`
// above is: a live database read this screen must be renderable without.
jest.mock('../db/useDiveSampleShapes', () => ({ useDiveSampleShapes: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
let mockUnder: { key: string; name: string }[] = [];
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
  // The page's one focus effect (the *Suggestion sent* line) runs once, on mount, in a test.
  useFocusEffect: (callback: () => void) => jest.requireActual('react').useEffect(callback, [callback]),
  // The page's place in the stack (`useLogDive`, #157): a test puts a dive form under it.
  useRootNavigationState: () => ({ routes: [{ state: { routes: [...mockUnder, { key: 'here', name: 'this page' }] } }] }),
  useRoute: () => ({ key: 'here' }),
}));
// The seam, not the platform: `platform/openWebsite.ts` owns what may be handed to the outside
// world and is tested on its own. Mocking it here is what lets this file assert *which* string
// this screen hands over, without a browser — the shape `confirmDestructive` is mocked in.
// The phone's own, unless a test asks for the browser's twin (#15).
jest.mock('../platform/outsideLink', () => ({ outsideLink: jest.fn(jest.requireActual('../platform/outsideLink').outsideLink) }));
jest.mock('../platform/openWebsite', () => ({
  ...jest.requireActual('../platform/openWebsite'),
  openWebsite: jest.fn(async () => {}),
}));

// The same seam for what a phone number, an email and an address hand to the device: the rules
// are `openContact.test.ts`'s and `mapsLink.test.ts`'s, and this file asserts which string the
// screen hands over.
jest.mock('../platform/openContact', () => ({
  ...jest.requireActual('../platform/openContact'),
  openContactUrl: jest.fn(async () => {}),
}));
jest.mock('../platform/mapsLink', () => ({
  ...jest.requireActual('../platform/mapsLink'),
  openAddressInMaps: jest.fn(),
}));

const mockUseDiveCenters = useDiveCenters as jest.MockedFunction<typeof useDiveCenters>;
const mockViewer = usePlaceViewer as jest.MockedFunction<typeof usePlaceViewer>;
const mockTrusted = useTrusted as jest.MockedFunction<typeof useTrusted>;
const mockSetSharing = setPlaceSharing as jest.MockedFunction<typeof setPlaceSharing>;
const GUEST = { signedIn: false, userId: null };
const ME = { signedIn: true, userId: 'u1' };
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.MockedFunction<typeof useDiveSampleShapes>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;
const mockOpenWebsite = openWebsite as jest.MockedFunction<typeof openWebsite>;
const mockOpenContactUrl = openContactUrl as jest.MockedFunction<typeof openContactUrl>;
const mockOpenAddressInMaps = openAddressInMaps as jest.MockedFunction<typeof openAddressInMaps>;
const mockPlaceVersion = usePlaceVersion as jest.MockedFunction<typeof usePlaceVersion>;
const mockDropOwnField = dropOwnField as jest.MockedFunction<typeof dropOwnField>;

/**
 * **A centre in the shape M2o actually writes: a name and nothing else.**
 *
 * §2.3 is explicit — *"a centre inherits its name alone — the form's pin is where the diver
 * entered the water, so writing it to a centre files a dive site as the shop's address"* — and
 * the country is derived from a pin, so a centre created by this app has neither. Every richer
 * field below is opted into by the one test that is about it. **A fixture full of complete
 * centres would never exercise the common case**, which is the case this page has to be worth
 * opening for.
 */
const centre = (over: Partial<DiveCenter> = {}): DiveCenter => ({
  id: 'c1',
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

function catalogueState(centers: DiveCenter[], over: Partial<DiveCenterListState> = {}): DiveCenterListState {
  return { centers, resolved: true, error: undefined, ...over };
}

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

function sitesState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

beforeEach(() => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre()]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseDiveSites.mockReturnValue(sitesState([]));
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockUseUnitSystem.mockReturnValue('metric');
  mockParams.mockReturnValue({ id: 'c1' });
  mockOpenWebsite.mockClear();
  mockOpenContactUrl.mockClear();
  mockOpenAddressInMaps.mockClear();
  mockViewer.mockReturnValue(GUEST);
  mockTrusted.mockReturnValue(false);
  mockSetSharing.mockReset();
  mockSetSharing.mockResolvedValue(undefined);
  (router.push as jest.Mock).mockClear();
  // A place the diver keeps no version of: the page as it was before #55.
  mockPlaceVersion.mockReturnValue({ version: null, publicPlace: null, states: new Map(), resolved: true });
  mockDropOwnField.mockReset();
  mockDropOwnField.mockResolvedValue(undefined);
});

function allNodes(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function labelled(t: RenderResult, label: string) {
  const node = allNodes(t).find((n) => n.props?.accessibilityLabel === label);
  if (node === undefined) throw new Error(`the centre page rendered nothing labelled ${label}`);
  return node;
}

const show = () => render(<DiveCenterScreen />);

/** A dive with this centre, in the shape a real logbook holds: the id pairs it, the snapshot
 * says what it was called (§6). */
const withPonorka = (over: Partial<Dive> = {}) =>
  dive({ centerId: 'c1', centerName: 'Ponorka', maxDepthM: 18.2, waterTempC: 21, ...over });

// Task 6's row sparkline: a small hand-rolled series, enough to prove the wiring reaches the
// row at all — `ProfileSparkline.test.tsx` and `DiveRow.test.tsx` already own the real fixture.
const SERIES: ProfilePoint[] = [
  { t: 0, v: 5 },
  { t: 30, v: 12 },
  { t: 60, v: 3 },
];

// Task 6's whole reason for calling out the wiring by name: a `samples` prop that nothing
// ever passes draws nothing, forever. This proves the map `useDiveSampleShapes()` hands back
// actually reaches this page's own dive list.
// Task 6 review, Finding 6: a second dive with NO entry in `shapes` — without it, a screen
// that passed every row the same constant series would pass this test just as well as one
// that genuinely looks the series up by id.
it("passes each dive its own series from useDiveSampleShapes() through to its row's sparkline", async () => {
  mockUseDives.mockReturnValue(
    divesState([withPonorka({ id: 'has-series' }), withPonorka({ id: 'no-series' })]),
  );
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await show();
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
});

// --- The centre with only a name, which is the common case by design (§2.3) ----------------

/**
 * **The guard this whole screen turns on.** A centre that is a name and nulls — still the common
 * one, since the create page's position and website are optional (issue #19) — has no
 * catalogue facts to draw, so the page is worth opening only because of the half the catalogue
 * does not hold — the diver's own dives with them, which nothing else in the app lists.
 *
 * Written against the default fixture deliberately: a suite whose centres all had a country and
 * a website would pass with this branch broken and never say so.
 */
it('is worth opening for a centre that has nothing but a name', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka(), withPonorka({ maxDepthM: 12, waterTempC: 24 })]));
  const t = await show();
  const text = textIn(t);
  expect(text).toContain('Ponorka');
  expect(text).toContain('2 dives · deepest 18.2 m · 21–24 °C');
  expect(text).toContain('Your dives with them · 2');
  // ...and the dives themselves, not merely a count of them.
  expect(text).toContain('18.2');
});

// A heading with nothing under it is the shape §0.6 refuses on the dive detail, and it is the
// one this branch would produce: a "Contact" cluster over zero rows.
it('draws no catalogue cluster for a centre with no catalogue facts', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka()]));
  const text = textIn(await show());
  expect(text).not.toContain('Contact');
  expect(text).not.toContain('Country');
  expect(text).not.toContain('Website');
});

// --- What the catalogue knows, when it knows anything --------------------------------------

it('shows the country and the website when the row carries them', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([centre({ country: 'HR', website: 'https://ponorka.example' })]),
  );
  const text = textIn(await show());
  expect(text).toContain('Contact');
  expect(text).toContain('Country');
  expect(text).toContain('HR');
  expect(text).toContain('Website');
  expect(text).toContain('https://ponorka.example');
});

it('opens an address the app will actually open, and hands over exactly what it showed', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ website: 'https://ponorka.example' })]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Open https://ponorka.example'));
  expect(mockOpenWebsite).toHaveBeenCalledWith('https://ponorka.example');
});

/**
 * **A value that is not an address is a fact, not a control** — the row shows it and cannot be
 * pressed. `platform/openWebsite.ts` owns the rule; what this pins is that the screen *asks*
 * rather than assuming every stored `website` is one, which is the difference between a row a
 * diver reads and a dead control (§0.6).
 */
it('shows a website that is not an address as plain text, with nothing to press', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ website: 'ponorka.example' })]));
  const t = await show();
  expect(textIn(t)).toContain('ponorka.example');
  expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Open ponorka.example')).toBe(false);
});

// --- Which dives the page claims -----------------------------------------------------------

/**
 * `divesWithCenter` owns the rule and states it; what this screen has to get right is that it
 * asks that question rather than a looser one. A dive at another centre with the same name is
 * the one a looser rule would let through.
 */
it('lists the dives that were with this centre and no others', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      withPonorka({ maxDepthM: 18.2 }),
      dive({ centerId: 'c2', centerName: 'Ponorka', maxDepthM: 30.5 }),
      dive({ centerName: 'Aqua Split', maxDepthM: 22.4 }),
    ]),
  );
  const text = textIn(await show());
  expect(text).toContain('1 dive · deepest 18.2 m · 21 °C');
  expect(text).toContain('18.2');
  expect(text).not.toContain('30.5');
  expect(text).not.toContain('22.4');
  expect(text).not.toContain('11.1');
});

// #40: a dive written before diving is an ordinary dive, so the page counts it.
it('counts a dive with this centre dated ahead, like any other', async () => {
  mockUseDives.mockReturnValue(
    divesState([withPonorka({ maxDepthM: 18.2 }), withPonorka({ date: '2099-01-01', maxDepthM: 31.1 })]),
  );
  expect(textIn(await show())).toContain('2 dives · deepest 31.1 m · 21 °C');
});

// An unpaired dive belongs by its folded name, which is every dive logged before M2o (§2.3).
it('counts a dive that named the centre by hand', async () => {
  mockUseDives.mockReturnValue(divesState([dive({ centerName: 'ponorka', maxDepthM: 9.4 })]));
  expect(textIn(await show())).toContain('1 dive · deepest 9.4 m');
});

// #166: a centre never dived with has no line, as a site's page since #93 — most centres at release
// are ones the diver has never been to, and *0 dives* under each name said nothing.
it('says nothing about dives at a centre never dived with', async () => {
  const text = textIn(await show());
  expect(text.join(' ')).not.toMatch(/0 dives|Your dives/);
});

it('says nothing about dives once the last one is deleted', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka()]));
  const t = await show();
  expect(textIn(t)).toContain('1 dive · deepest 18.2 m · 21 °C');
  mockUseDives.mockReturnValue(divesState([]));
  await t.rerender(<DiveCenterScreen />);
  // The button at the foot says the word; nothing above it does.
  expect(textIn(t).at(-1)).toBe('Log a dive');
  expect(textIn(t).slice(0, -1).join(' ')).not.toMatch(/dive/);
});

/**
 * **Your dives with them, as a site's page has its own** (#166, the owner's call of 2026-12-15): the
 * two latest, newest first, then from the third a row to the page of them all.
 */
const seven = () =>
  Array.from({ length: 7 }, (_, i) => withPonorka({ id: `p${i}`, date: `2026-05-${String(18 - i).padStart(2, '0')}` }));
const diveRows = (t: RenderResult) => allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').diveRow));

it('shows the two latest dives with them and a row to all seven', async () => {
  mockUseDives.mockReturnValue(divesState(seven()));
  const t = await show();
  expect(textIn(t)).toContain('Your dives with them · 7');
  expect(diveRows(t)).toHaveLength(2);
  await fireEvent.press(t.getByText('All 7 dives with them'));
  expect(router.push).toHaveBeenCalledWith('/center/c1/dives');
});

it('shows two dives and no row to all of them', async () => {
  mockUseDives.mockReturnValue(divesState(seven().slice(0, 2)));
  const t = await show();
  expect(diveRows(t)).toHaveLength(2);
  expect(t.queryByText(/^All 2/)).toBeNull();
});

it('opens a dive from its row', async () => {
  const one = withPonorka();
  mockUseDives.mockReturnValue(divesState([one]));
  const t = await show();
  const styles = makeStyles('light');
  const row = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.diveRow));
  expect(row).toBeDefined();
  await fireEvent.press(row!);
  expect(String((router.push as jest.Mock).mock.calls[0]?.[0])).toBe(`/dive/${one.id}`);
});

/**
 * **The page's parts stand against each other in the column** (#169): its head, its dives' section and
 * its credit. A `gap` in its content would part them: the 20 that parts the groups of Settings and the
 * form stood between the dives here until #169. The dives' own rows are `PlaceDivesSection`'s to keep
 * together, and its suite says so for both kinds of place.
 */
it('stands the page’s parts in the column with no gap, its title on the screens’ line', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka(), withPonorka({ date: '2026-08-02' })]));
  const t = await show();
  const [list] = allNodes(t).filter((n) => n.props?.contentContainerStyle !== undefined);
  const content = StyleSheet.flatten(list?.props.contentContainerStyle as never) as Record<string, unknown>;
  expect(content.gap).toBeUndefined();
  expect(content.rowGap).toBeUndefined();
  // The centre's name keeps the line every other screen's title lands on.
  expect(content.paddingTop).toBe(StyleSheet.flatten(makeStyles('light').siteContent)?.paddingTop);
});

// --- The four states of a centre that is not here ------------------------------------------

/**
 * §10: a screen with no answer must not state one. `useLiveQuery` hands back `[]` on the renders
 * before its query returns, so *"Centre not found"* said unconditionally would be a claim about
 * a database nothing has yet asked — the defect `DiveDetailScreen`'s own not-found branch
 * records at length.
 */
it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { resolved: false }));
  expect(textIn(await show())).toEqual(['‹ Back']);
});

it('says the centre is not here once it has looked', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toContain('Centre not found.');
});

// #181: a link from the website opens a page in a browser that has never opened the app. The centre is
// not missing there, it is on its way, and it opens by itself when it comes.
it.each([
  ['running', 'Downloading dive sites and centres…'],
  ['failed', 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.'],
  // Not asked yet: neither is known.
  ['unread', null],
] as const)('does not say that a centre is not here while the first download is %s', async (download, says) => {
  jest.mocked(useCatalogueDownload).mockReturnValue(download);
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  const text = textIn(await show());
  jest.mocked(useCatalogueDownload).mockReturnValue('done');
  expect(text).toEqual(['‹ Back', ...(says === null ? [] : [says])]);
});

// The list is read again a moment after the last page of the download, and until then lacks what that brought.
it('does not say so before the centre itself was looked for', async () => {
  jest.mocked(useMissing).mockReturnValueOnce(false);
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toEqual(['‹ Back']);
  expect(useMissing).toHaveBeenLastCalledWith('center', expect.any(String), true);
});

// A failed read must never read as "not found": one is a broken device, the other is a centre
// that is genuinely gone (an admin merged or hid it, `pickable` in db/catalogue.ts).
it('reports a failed catalogue read rather than a missing centre', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain(catalogueUnreadable());
  expect(text).not.toContain('Centre not found.');
});

// The way out is on both branches, for `DiveDetailScreen`'s stated reason: a page reached by an
// unknown id is more of a dead end than a real one, not less.
it('offers the way out whether or not the centre is here', async () => {
  expect(textIn(await show())).toContain('‹ Back');
  mockUseDiveCenters.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toContain('‹ Back');
});

// --- The logbook underneath it --------------------------------------------------------------

/**
 * The centre is readable and the logbook is not, which is a different failure from either of the
 * two above and gets the sentence four other screens say about the same event
 * (`logbookUnreadable`, domain/logbook.ts). The page still names the centre: what failed is the
 * half about the diver, not the half about the shop.
 */
// With a dive in hand: `useLiveQuery` keeps its last rows when a later read fails, so a page can hold
// dives and an error at once — and since #166 no dives draws no line anyway, so only a dive tests this.
const SUMMARY = /\d+ dives? ·/;

it('names the centre and reports the logbook failure under it', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka()], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain('Ponorka');
  expect(text).toContain(logbookUnreadable());
  // No summary line: its figures would add up a logbook that could not be read. The section keeps
  // the rows it last read, under their count, as a site's page has done since #93.
  expect(text.join(' ')).not.toMatch(SUMMARY);
});

it('says nothing about a logbook it has not read yet', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka()], { resolved: false }));
  const text = textIn(await show());
  expect(text).toContain('Ponorka');
  expect(text.join(' ')).not.toMatch(SUMMARY);
});

// --- Naming, units and paint -----------------------------------------------------------------

// `dive_centers.name` is nullable in both databases (§6), so a row with none can arrive by pull.
// A heading a screen reader announces as nothing is worse than one it announces as unnamed, and
// it must be the words the rest of the app uses.
it('calls an unnamed centre what the rest of the app calls one', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ name: null })]));
  expect(textIn(await show())).toContain(unnamedCenter());
});

it('reads the summary in the diver’s own units', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  mockUseDives.mockReturnValue(divesState([withPonorka()]));
  expect(textIn(await show()).join(' ')).toContain('60 ft');
});

// §0.1's sweep: the depth palette reaches this screen exactly where it reaches every other one —
// on a `DiveRow`'s own depth, beside its own number — and nothing else is painted.
it('paints nothing of its own', async () => {
  mockUseDives.mockReturnValue(divesState([withPonorka()]));
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});

// **...and none on a row whose sparkline actually draws** (review, Finding 6). The sweep above
// renders with no entry in `shapes` at all, so the sparkline Task 6 put in every row had never
// met this guard on this screen — exactly the latent exposure `DivesScreen`'s own equivalent
// test (`draws none on a list whose rows have a shape to draw`) closed there.
it('paints nothing of its own on a row whose sparkline actually draws', async () => {
  mockUseDives.mockReturnValue(
    divesState([withPonorka({ id: 'has-series' }), withPonorka({ id: 'no-series' })]),
  );
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await show();
  // The sweep below is worthless if nothing drew: an empty shapes map would make it pass for
  // the reason the sweep above does.
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// The title is the screen's own, in the app's one heading treatment — not a borrowed one.
it('sets its heading in the treatment every other screen title uses', async () => {
  const t = await show();
  const styles = makeStyles('light');
  const heading = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.centerHeading));
  expect(heading?.children).toEqual(['Ponorka']);
});


// ---------------------------------------------------------------------------------------
// Czech (M3h)
// ---------------------------------------------------------------------------------------

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('names its cluster, its rows and its way out in Czech', async () => {
    mockUseDiveCenters.mockReturnValue(
      catalogueState([centre({ country: 'CZ', website: 'https://ponorka.example' })]),
    );
    const said = textIn(await show());
    expect(said).toContain('Kontakt');
    expect(said).toContain('Země');
    expect(said).toContain('Web');
    expect(said).toContain('‹ Zpět');
    expect(said).not.toContain('Website');
  });

  it('names its dives and the row to all of them in Czech', async () => {
    mockUseDives.mockReturnValue(divesState(seven()));
    const said = textIn(await show());
    expect(said).toContain('Vaše ponory · 7');
    expect(said).toContain('Všech 7 ponorů s nimi');
  });

  // Czech counts 2–4 in a form of their own (*few*), as the site's row does (`site.allDivesHere`).
  it('says all three dives in Czech’s own form for two to four', async () => {
    mockUseDives.mockReturnValue(divesState(seven().slice(0, 3)));
    expect(textIn(await show())).toContain('Všechny 3 ponory s nimi');
  });

  it('says a centre it cannot find is not there, in Czech', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([]));
    expect(textIn(await show())).toContain('Centrum nenalezeno.');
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
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ country: 'CZ' })]));
    const t = await show();
    expect(textIn(t)).toContain('Country');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Země');
    expect(textIn(t)).not.toContain('Country');
  });
});

// --- Show on map (issue #21) -------------------------------------------------------------------
//
// The dive detail's card, on a centre's page as the design canvas draws it. §2.3 gives a centre no
// position of its own, so the card appears only for one somebody placed — a catalogue that
// surveyed it, or a diver setting its position from the create page (issue #19; the map page since #162).

it('offers the centre on the map, with its position under the words', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ latitude: 43.0611, longitude: 16.1834 })]));
  const t = await show();
  expect(textIn(t)).toContain('Show on map');
  expect(textIn(t)).toContain('43.06110, 16.18340');
});

it('pushes the map pointed at this centre', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ latitude: 43.0611, longitude: 16.1834 })]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Show on map'));
  // `over: 'page'`: the map is pushed over this page, so a link back to it from the map goes back.
  expect(router.push).toHaveBeenCalledWith({ pathname: '/center/[id]/map', params: { id: 'c1', over: 'page' } });
});

it('offers no map for a centre with no position, which is every centre this app creates', async () => {
  const t = await show();
  expect(textIn(t)).not.toContain('Show on map');
});

it('puts the card under the page’s own lines and above the centre’s facts', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([centre({ country: 'Croatia', latitude: 43.0611, longitude: 16.1834 })]),
  );
  const lines = textIn(await show());
  expect(lines.indexOf('Show on map')).toBeGreaterThan(lines.indexOf('Ponorka'));
  expect(lines.indexOf('Show on map')).toBeLessThan(lines.indexOf('Contact'));
});

// A centre the diver has not dived with has no line under its name, and the card then sat against
// the name (#161, found on the simulator): the line's 8 below it stay when the line does not.
it('keeps the summary line’s space under the name when there is no summary', async () => {
  const styles = makeStyles('light');
  const drawn = (t: RenderResult, style: object) => allNodes(t).some((n) => [n.props?.style].flat(5).includes(style));
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ latitude: 43.0611, longitude: 16.1834 })]));
  const none = await show();
  expect(drawn(none, styles.centerSummary)).toBe(false);
  expect(drawn(none, styles.centerSummaryGap)).toBe(true);
  expect(styles.centerSummaryGap.height).toBe(styles.centerSummary.paddingBottom);
  await cleanup();

  mockUseDives.mockReturnValue(divesState([withPonorka()]));
  const dived = await show();
  expect(drawn(dived, styles.centerSummary)).toBe(true);
  expect(drawn(dived, styles.centerSummaryGap)).toBe(false);
});

// --- What a centre says about itself (#31) -----------------------------------------------------

const nautica = (over: Partial<DiveCenter> = {}) =>
  centre({
    name: 'Nautica Vis',
    address: 'Otok Vis, Kut 12',
    phone: '+385 21 555 0123',
    email: 'dive@nautica-vis.example',
    openingHours: 'Mon–Sat 8–18',
    website: 'https://nautica-vis.example',
    country: 'HR',
    services: ['air', 'nitrox'],
    agencies: ['padi', 'other'],
    description: 'A small shop on the quay.\nBoats leave at nine.',
    ...over,
  });

it('puts the description under the page’s own lines and above the map card', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica({ latitude: 43.0611, longitude: 16.1834 })]));
  mockUseDives.mockReturnValue(divesState([withPonorka({ centerName: 'Nautica Vis', centerId: 'c1' })]));
  const t = await show();
  const lines = textIn(t);
  const description = 'A small shop on the quay.\nBoats leave at nine.';
  expect(lines.indexOf(description)).toBeGreaterThan(lines.indexOf('Nautica Vis'));
  expect(lines.indexOf(description)).toBeGreaterThan(lines.findIndex((line) => line.startsWith('1 dive')));
  expect(lines.indexOf(description)).toBeLessThan(lines.indexOf('Show on map'));
  // Whole, with its newline, and in the description's own style.
  const styles = makeStyles('light');
  const node = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.centerDescription));
  expect(node).toBeDefined();
  expect(node?.props.numberOfLines).toBeUndefined();
});

it('draws no description for blank text', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica({ description: '  \n ' })]));
  const t = await show();
  const styles = makeStyles('light');
  expect(allNodes(t).some((n) => [n.props?.style].flat(5).includes(styles.centerDescription))).toBe(false);
});

// #15: react-native-web leaves Enter on a link to the browser, which opens only a real one.
it('gives a browser a real link for each of the four, and a tab only to a page', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  (outsideLink as jest.Mock).mockImplementation(webOutsideLink);
  try {
    const t = await show();
    const links = allNodes(t).filter((n) => n.props?.accessibilityRole === 'link');
    expect(links.map((n) => [n.props.href, n.props.hrefAttrs?.target])).toEqual([
      // Jest is an iPhone, so the map is Apple's; a browser's is OpenStreetMap (platform/mapsLink.ts).
      ['https://maps.apple.com/?q=Otok%20Vis%2C%20Kut%2012', '_blank'],
      ['tel:+385215550123', undefined],
      ['mailto:dive@nautica-vis.example', undefined],
      ['https://nautica-vis.example', '_blank'],
    ]);
  } finally {
    (outsideLink as jest.Mock).mockImplementation(jest.requireActual('../platform/outsideLink').outsideLink);
  }
});

it('opens the address in the device’s maps', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Show Otok Vis, Kut 12 on a map'));
  expect(mockOpenAddressInMaps).toHaveBeenCalledWith('Otok Vis, Kut 12');
});

it('calls the number', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Call +385 21 555 0123'));
  expect(mockOpenContactUrl).toHaveBeenCalledWith('tel:+385215550123');
});

it('writes to the email address', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Write to dive@nautica-vis.example'));
  expect(mockOpenContactUrl).toHaveBeenCalledWith('mailto:dive@nautica-vis.example');
});

it('shows a number or an address it cannot open as text, with nothing to press', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([nautica({ phone: 'ask at the bar', email: 'x@y.example?bcc=z@w.example' })]),
  );
  const t = await show();
  expect(textIn(t)).toContain('ask at the bar');
  expect(textIn(t)).toContain('x@y.example?bcc=z@w.example');
  const links = allNodes(t).filter((n) => n.props?.accessibilityRole === 'link');
  const labels = links.map((n) => n.props.accessibilityLabel);
  expect(labels.some((label) => String(label).startsWith('Call'))).toBe(false);
  expect(labels.some((label) => String(label).startsWith('Write to'))).toBe(false);
  // Pressing the text itself opens nothing: no ancestor of it is a handler that reaches `openURL`.
  for (const text of ['ask at the bar', 'x@y.example?bcc=z@w.example']) {
    const node = allNodes(t).find((n) => n.type === 'Text' && n.children.includes(text));
    expect(node).toBeDefined();
    await fireEvent.press(node!);
  }
  expect(mockOpenContactUrl).not.toHaveBeenCalled();
});

it('shows the number in the figure face and the address, email and hours in the name face', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  const t = await show();
  const styles = makeStyles('light');
  const withStyle = (key: 'centerFactFigure' | 'centerFactValue') =>
    allNodes(t)
      .filter((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(styles[key]))
      .flatMap((n) => n.children);
  expect(withStyle('centerFactFigure')).toEqual(['+385 21 555 0123']);
  expect(withStyle('centerFactValue')).toEqual(
    expect.arrayContaining(['Otok Vis, Kut 12', 'dive@nautica-vis.example', 'Mon–Sat 8–18']),
  );
});

it('lists contact, then services and agencies as lines of text', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  mockUseDives.mockReturnValue(divesState([withPonorka({ centerName: 'Nautica Vis' })]));
  const lines = textIn(await show());
  const order = ['Contact', 'Services', 'Your dives with them · 1'].map((heading) => lines.indexOf(heading));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(lines).toEqual(expect.arrayContaining(['Air · Nitrox', 'PADI · Other', 'Agencies']));
  // Contact rows in the canvas's order.
  const rows = ['Address', 'Phone', 'Email', 'Opening hours', 'Website', 'Country'].map((l) => lines.indexOf(l));
  expect(rows.every((i) => i >= 0)).toBe(true);
  expect(rows).toEqual([...rows].sort((a, b) => a - b));
});

it('draws no services cluster for a centre with none', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica({ services: [], agencies: [] })]));
  expect(textIn(await show())).not.toContain('Services');
});

it('reads a service this build does not know as a word, and skips what is not a string', async () => {
  mockUseDiveCenters.mockReturnValue(
    catalogueState([nautica({ services: ['freediving', 3, null] as never, agencies: [] })]),
  );
  const lines = textIn(await show());
  expect(lines).toContain('Freediving');
  expect(lines.join(' ')).not.toContain('vocabulary.');
});

// #69: a blank token is a string and still not a word. It left `Nitrox · ` ending on a separator,
// and a list of nothing else drew the *Agencies* label over an empty value.
it('skips a blank service or agency, and drops a list left with none', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica({ services: ['nitrox', '', '  '] as never, agencies: [''] as never })]));
  const lines = textIn(await show());
  expect(lines).toContain('Nitrox');
  expect(lines).not.toContain('Agencies');
});

it('words its links in Czech', async () => {
  setActiveLanguage('cs');
  try {
    mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
    const t = await show();
    labelled(t, 'Zavolat na +385 21 555 0123');
    labelled(t, 'Napsat na dive@nautica-vis.example');
    labelled(t, 'Ukázat Otok Vis, Kut 12 na mapě');
    expect(textIn(t)).toContain('Agentury');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

/**
 * **OpenStreetMap is credited where a centre came from it** (#93, the owner's call: in this PR) —
 * the site page's credit line and rule (`creditLines`, `CreditLines`), at the page's foot, after
 * the diver's own dives. Known from the server-authored `source`, never from a missing creator: a
 * centre a diver added carries none.
 */
const OSM_CREDIT = 'Place data © OpenStreetMap contributors, ODbL.';

it('ends an OpenStreetMap centre’s page with the credit, after its dives', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ source: 'osm' })]));
  mockUseDives.mockReturnValue(divesState([dive({ centerId: 'c1', centerName: 'Ponorka' })]));
  const lines = textIn(await show());
  expect(lines).toContain(OSM_CREDIT);
  // The last line of the page itself, above the button fixed under it (#157).
  expect(lines.slice(-2)).toEqual([OSM_CREDIT, 'Log a dive']);
});

it('credits nobody on a centre a diver added', async () => {
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ source: null, createdBy: 'u1' })]));
  expect(textIn(await show())).not.toContain(OSM_CREDIT);
  // Nor on one with no creator: a null creator is a departed diver's place too, not OpenStreetMap's.
  mockUseDiveCenters.mockReturnValue(catalogueState([centre({ source: null, createdBy: null })]));
  expect(textIn(await show())).not.toContain(OSM_CREDIT);
});

it('credits OpenStreetMap in Czech', async () => {
  setActiveLanguage('cs');
  try {
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ source: 'osm' })]));
    expect(textIn(await show())).toContain('Data o místě © přispěvatelé OpenStreetMap, ODbL.');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

// --- #54: where the place stands, sharing it, and the top row's word -------------------------

describe('a center’s state and the top row', () => {
  // Android reports no `onDismiss`, so the ⋯ sheet's rows act at once here; the iOS wait for the fade is
  // `PlaceTopWord.test.tsx`'s, which has the Modal mock that holds it back.
  let platform: { restore: () => void };
  beforeEach(() => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
  });
  afterEach(() => platform.restore());
  const mine = (over: Partial<DiveCenter> = {}) =>
    centre({ createdBy: 'u1', status: 'private', latitude: 47.5, longitude: 8.1, ...over });
  const press = async (name: string) => fireEvent.press(screen.getByRole('button', { name }));

  it('shows an own center in review with its card and Edit', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveCenters.mockReturnValue(catalogueState([mine({ status: 'pending' })]));
    await show();
    expect(screen.getByText('In review')).toBeTruthy();
    await press('Edit');
    expect(router.push).toHaveBeenCalledWith('/center/c1/edit');
    expect(screen.queryByRole('button', { name: 'Suggest a correction' })).toBeNull();
  });

  it('shows a public center Suggest a correction and no card', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ country: 'HR' })]));
    await show();
    expect(screen.queryByText('In review')).toBeNull();
    expect(screen.queryByText('Only yours')).toBeNull();
    await press('More actions');
    expect(screen.getByRole('button', { name: 'Report this centre' })).toBeTruthy();
    // The sheet's meta line names the country, not its code.
    expect(screen.getByText('Croatia')).toBeTruthy();
    await press('Suggest a correction');
    expect(router.push).toHaveBeenCalledWith('/center/c1/suggest');
  });

  it('asks before sharing, then the card reads In review', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveCenters.mockReturnValue(catalogueState([mine()]));
    const view = await show();
    expect(screen.getByText('Only yours')).toBeTruthy();
    await press('Share with the community');
    expect(mockSetSharing).not.toHaveBeenCalled();
    expect(screen.getByText(en.translation.newPlace.sharing.center.everyone)).toBeTruthy();
    // The sheet's action is the last button of that name: the card's own sits before the modal.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Share with the community' }).at(-1)!);
    expect(mockSetSharing).toHaveBeenCalledWith(expect.anything(), 'center', 'c1', 'pending');
    mockUseDiveCenters.mockReturnValue(catalogueState([mine({ status: 'pending' })]));
    await view.rerender(<DiveCenterScreen />);
    expect(screen.getByText('In review')).toBeTruthy();
  });

  it('says in the sheet that a trusted diver’s center goes public on sync', async () => {
    mockViewer.mockReturnValue(ME);
    mockTrusted.mockReturnValue(true);
    mockUseDiveCenters.mockReturnValue(catalogueState([mine()]));
    await show();
    await press('Share with the community');
    expect(screen.getByText(en.translation.newPlace.sharing.center.trusted)).toBeTruthy();
  });

  it('keeps Share quiet without a position and writes nothing', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveCenters.mockReturnValue(catalogueState([mine({ latitude: null, longitude: null })]));
    await show();
    await press('Share with the community');
    expect(screen.getByText(en.translation.placeState.shareNeedsPosition.center)).toBeTruthy();
    expect(mockSetSharing).not.toHaveBeenCalled();
  });

  it('shows a declined center its note and no Share', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveCenters.mockReturnValue(
      catalogueState([mine({ rejectedAt: '2026-12-01T00:00:00.000Z', rejectionNote: 'No water here.' })]),
    );
    await show();
    expect(screen.getByText('Not added to the community')).toBeTruthy();
    expect(screen.getByText('No water here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share with the community' })).toBeNull();
  });

  it('sends a guest who presses Share to the sign-in sheet', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([mine({ dirty: true })]));
    await show();
    await press('Share with the community');
    expect(screen.getByText(en.translation.placeState.guestShare)).toBeTruthy();
    await press('Sign in or create an account');
    expect(router.push).toHaveBeenCalledWith('/account');
    expect(mockSetSharing).not.toHaveBeenCalled();
  });

  it('opens the Suggest page for a guest too (#55): their changes stay theirs', async () => {
    await show();
    await press('More actions');
    await press('Suggest a correction');
    expect(router.push).toHaveBeenCalledWith('/center/c1/suggest');
    expect(screen.queryByRole('button', { name: 'Sign in or create an account' })).toBeNull();
  });

  it('opens the report page for a signed-in diver, and the sign-in sheet for a guest (#57)', async () => {
    mockViewer.mockReturnValue(ME);
    await show();
    await press('More actions');
    await press('Report this centre');
    expect(router.push).toHaveBeenCalledWith('/center/c1/report');
    (router.push as jest.Mock).mockClear();
    mockViewer.mockReturnValue(GUEST);
    await show();
    await press('More actions');
    await press('Report this centre');
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
  });
});

// --- #55: a line under each field that is the diver's (strip 3's pick A) ------------------------

/** The diver's version laid over `publicCentre`, as the page's two reads hand it over (the real overlay
 * and `fieldStates`). */
function withVersion(version: OwnVersion | null, publicCentre: DiveCenter = nautica()) {
  mockUseDiveCenters.mockReturnValue(catalogueState([overlayCenter(publicCentre, version)]));
  mockPlaceVersion.mockReturnValue({
    version,
    publicPlace: publicCentre,
    states: version === null ? new Map() : fieldStates('center', publicCentre, version, []),
    resolved: true,
  });
}

const mineOf = (fields: Record<string, unknown>, waiting: Record<string, string> = {}): OwnVersion => ({
  id: 'c1',
  kind: 'center',
  fields,
  waiting,
});

/** The brief's centre: the diver's own opening hours, and a phone number suggested and waiting. */
const NAUTICA_MINE = mineOf({ opening_hours: 'Daily 7–20', phone: '+385 21 555 9999' }, { phone: 'sg-1' });

const centreLines = (t: RenderResult) => {
  const wanted = makeStyles('light').ownVersionState;
  return allNodes(t)
    .filter((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(wanted))
    .map((n) => n.children.join(''));
};
const publicTexts = (t: RenderResult) => {
  const wanted = makeStyles('light').ownVersionPublic;
  return allNodes(t)
    .filter((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(wanted))
    .map((n) => n.children.join(''));
};
const openLine = (name: string) => fireEvent.press(screen.getByRole('button', { name: `${name}, Public version` }));

describe('the diver’s own version on the centre’s page', () => {
  it('each field that is the diver’s has its line inside its row, under the value', async () => {
    withVersion(NAUTICA_MINE);
    const t = await show();
    const lines = textIn(t);
    const after = (text: string) => lines[lines.indexOf(text) + 1];
    expect(after('+385 21 555 9999')).toBe('yours · waiting for approval');
    expect(after('Daily 7–20')).toBe('yours');
    expect(centreLines(t)).toEqual(['yours · waiting for approval', 'yours']);
  });

  it('draws the name, the description, the position and the services where they stand', async () => {
    withVersion(
      mineOf({
        name: 'Nautica, the quay shop',
        description: 'Our own words about the shop.',
        latitude: 43.05214,
        longitude: 16.20512,
        services: ['air'],
        country: 'IT',
      }),
      nautica({ latitude: 43.0512, longitude: 16.2048 }),
    );
    const t = await show();
    const lines = textIn(t);
    const after = (text: string) => lines[lines.indexOf(text) + 1];
    expect(after('Nautica, the quay shop')).toBe('yours');
    expect(after('Our own words about the shop.')).toBe('yours');
    expect(after('43.05214, 16.20512')).toBe('your position');
    expect(after('IT')).toBe('yours');
    expect(after('Air')).toBe('yours');
    await openLine('Position: your position');
    await openLine('Services: yours');
    await openLine('Country: yours');
    expect(publicTexts(t)).toEqual(['public 43.05120, 16.20480 · 110 m away', 'public HR', 'public Air · Nitrox']);
  });

  it('Public version opens the public value; an overwritten field offers Use the public version, a waiting one does not', async () => {
    withVersion(NAUTICA_MINE);
    const t = await show();
    await openLine('Phone: yours · waiting for approval');
    expect(publicTexts(t)).toEqual(['public +385 21 555 0123']);
    expect(screen.queryByRole('button', { name: 'Use the public version' })).toBeNull();
    await openLine('Opening hours: yours');
    expect(publicTexts(t)).toEqual(['public +385 21 555 0123', 'public Mon–Sat 8–18']);
    expect(screen.getAllByRole('button', { name: 'Use the public version' })).toHaveLength(1);
  });

  it('Use the public version drops the field and the line goes', async () => {
    withVersion(NAUTICA_MINE);
    const view = await show();
    await openLine('Opening hours: yours');
    await fireEvent.press(screen.getByRole('button', { name: 'Use the public version' }));
    expect(mockDropOwnField).toHaveBeenCalledWith(expect.anything(), 'center', 'c1', 'opening_hours');
    withVersion(mineOf({ phone: '+385 21 555 9999' }, { phone: 'sg-1' }));
    await view.rerender(<DiveCenterScreen />);
    expect(centreLines(view)).toEqual(['yours · waiting for approval']);
    expect(textIn(view)).toContain('Mon–Sat 8–18');
  });

  it('keeps the number a link to call, with its line beside it rather than inside it', async () => {
    withVersion(NAUTICA_MINE);
    const t = await show();
    await fireEvent.press(labelled(t, 'Call +385 21 555 9999'));
    expect(mockOpenContactUrl).toHaveBeenCalledWith('tel:+385215559999');
    const link = labelled(t, 'Call +385 21 555 9999');
    expect(link.queryAll((n) => n.props?.accessibilityRole === 'button')).toHaveLength(0);
  });

  // A later sibling's slop wins where it overlaps an earlier control's (review of Task 12): a line under
  // a link row takes none of the row's target; under a row that opens nothing its slop is even.
  it('leaves a link row above a line its whole target', async () => {
    withVersion(
      mineOf({ phone: '+385 21 555 9999', address: 'Kut 14', email: 'shop@nautica-vis.example', website: 'https://shop.example', opening_hours: 'Daily 7–20', latitude: 43.05, longitude: 16.2 }),
      nautica({ latitude: 43.0512, longitude: 16.2048 }),
    );
    await show();
    const slopOf = (name: string) => screen.getByRole('button', { name: `${name}, Public version` }).props.hitSlop;
    for (const name of ['Phone', 'Address', 'Email', 'Website']) expect(slopOf(`${name}: yours`)).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    expect(slopOf('Position: your position')).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    expect(slopOf('Opening hours: yours')).toEqual(OWN_VERSION_HIT_SLOP);
    await cleanup();
    // A number it cannot call is text, not a control: the line's slop is even.
    withVersion(mineOf({ phone: 'ask at the bar' }));
    await show();
    expect(slopOf('Phone: yours')).toEqual(OWN_VERSION_HIT_SLOP);
  });

  // The owner's call of 2026-12-09: an emptied field keeps its own row — plain, never a link, since there is
  // nothing to open — so its line stands under that row, not under the link above, and its slop is even.
  it('an emptied field’s line stands under its own plain row, its slop even', async () => {
    const slopOf = (name: string) => screen.getByRole('button', { name: `${name}, Public version` }).props.hitSlop;
    withVersion(mineOf({ phone: '', email: 'shop@nautica-vis.example', opening_hours: '', website: '', country: '' }));
    const t = await show();
    for (const name of ['Phone', 'Opening hours', 'Website', 'Country']) {
      expect(slopOf(`${name}: yours`)).toEqual(OWN_VERSION_HIT_SLOP);
      expect(labelled(t, `${name}, hidden`).props.accessibilityRole).toBeUndefined();
    }
    // The email's own line, under its link, still leaves the link its whole target.
    expect(slopOf('Email: yours')).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    // Nothing is handed out for a field that holds nothing: no number to call, no site to open.
    expect(allNodes(t).filter((n) => n.props?.accessibilityRole === 'link').map((n) => n.props.accessibilityLabel)).not.toContain(
      'Call +385 21 555 0123',
    );
  });

  it('a field the diver emptied keeps its row, (hidden) in its value’s place, and its line under it', async () => {
    withVersion(mineOf({ email: '', services: [], agencies: [] }));
    const t = await show();
    const lines = textIn(t);
    const styles = makeStyles('light');
    // The email's row between the phone's and the opening hours': its label, *(hidden)*, and its line.
    const email = lines.indexOf('Email');
    expect(email).toBeGreaterThan(lines.indexOf('+385 21 555 0123'));
    expect(lines.slice(email, email + 5)).toEqual(['Email', '(hidden)', 'yours', 'Public version', 'Opening hours']);
    // A row of its own on its own rule — the form's row, hairline on its top edge — heard as one thing,
    // with *(hidden)* muted, and its line straight after it.
    const row = allNodes(t).find((n) => n.type === 'View' && n.props?.accessibilityLabel === 'Email, hidden')!;
    expect(row).toBeDefined();
    expect([row.props.style].flat(5)).toContain(styles.formField);
    expect(styles.formField).toMatchObject({ borderTopWidth: 1 });
    expect(row.props.accessibilityRole).toBeUndefined();
    const hidden = allNodes(t).filter((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(styles.factHiddenValue));
    expect(hidden.map((n) => n.children.join(''))).toEqual(['(hidden)', '(hidden)', '(hidden)']);
    const siblings = row.parent!.children.filter((child) => typeof child !== 'string');
    const next = siblings[siblings.indexOf(row) + 1];
    expect(typeof next === 'string' ? undefined : [next?.props.style].flat(5)).toContain(styles.ownVersionLine);
    // Services keeps its section, each row with its own line.
    expect(lines.indexOf('Agencies')).toBeGreaterThan(lines.lastIndexOf('Services'));
    expect(labelled(t, 'Services, hidden')).toBeTruthy();
    expect(labelled(t, 'Agencies, hidden')).toBeTruthy();
    expect(centreLines(t)).toEqual(['yours', 'yours', 'yours']);
    // Its line opens the public value and offers it back.
    await openLine('Email: yours');
    expect(publicTexts(t)).toEqual(['public dive@nautica-vis.example']);
    await fireEvent.press(screen.getByRole('button', { name: 'Use the public version' }));
    expect(mockDropOwnField).toHaveBeenCalledWith(expect.anything(), 'center', 'c1', 'email');
  });

  it('an emptied description is (hidden) in the paragraph’s place, its line under it', async () => {
    withVersion(mineOf({ description: '' }));
    const t = await show();
    const lines = textIn(t);
    const styles = makeStyles('light');
    expect(allNodes(t).some((n) => [n.props?.style].flat(5).includes(styles.centerDescription))).toBe(false);
    const placeholder = allNodes(t).find((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(styles.descriptionHidden));
    expect(placeholder?.children).toEqual(['(hidden)']);
    expect(placeholder?.props.accessibilityLabel).toBe('Description, hidden');
    expect(lines[lines.indexOf('(hidden)') + 1]).toBe('yours');
    await openLine('Description: yours');
    expect(publicTexts(t)).toEqual(['public A small shop on the quay.\nBoats leave at nine.']);
  });

  it('a field equal to the public value has no line', async () => {
    withVersion(mineOf({ phone: ' +385 21 555 0123 ', services: ['nitrox', 'air'] }));
    const t = await show();
    expect(centreLines(t)).toEqual([]);
  });

  it('back from the Suggest page the sent line says sent or saved', async () => {
    withVersion(NAUTICA_MINE);
    markSuggestionSent('c1', 'saved');
    await show();
    expect(screen.getByText('Saved for you. Everyone else still sees the centre as it was.')).toBeTruthy();
    expect(screen.getByText('yours')).toBeTruthy();
    await cleanup();

    markSuggestionSent('c1', 'sent');
    await show();
    expect(
      screen.getByText('Suggestion sent. Thank you — you see your change now, everyone else once we accept it.'),
    ).toBeTruthy();
  });

  it('no line on a place with no version', async () => {
    withVersion(null);
    const t = await show();
    expect(centreLines(t)).toEqual([]);
    expect(screen.queryByRole('button', { name: /Public version/ })).toBeNull();
  });

  it('paints nothing of its own, a line opened', async () => {
    withVersion(NAUTICA_MINE);
    const t = await show();
    await openLine('Opening hours: yours');
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });

  describe('in Czech', () => {
    beforeEach(() => setActiveLanguage('cs'));
    afterEach(async () => {
      await cleanup();
      setActiveLanguage('en');
    });

    it('words the lines in Czech', async () => {
      withVersion(NAUTICA_MINE);
      const t = await show();
      expect(centreLines(t)).toEqual(['vaše verze · čeká na schválení', 'vaše verze']);
      await fireEvent.press(screen.getByRole('button', { name: 'Otevírací doba: vaše verze, Veřejná verze' }));
      expect(publicTexts(t)).toEqual(['veřejně Mon–Sat 8–18']);
      expect(screen.getByRole('button', { name: 'Použít veřejnou verzi' })).toBeTruthy();
    });
  });
});

// --- What a press does, said before it (#5) -------------------------------------------------

describe('the marks on a centre’s page (#5)', () => {
  const marksIn = (node: Parameters<typeof within>[0], id: string) =>
    within(node).queryAllByTestId(id, { includeHiddenElements: true });

  it('ends Address, Phone, Email and Website in ↗', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
    const t = await show();
    const links = allNodes(t).filter((n) => n.props?.accessibilityRole === 'link' && n.type === 'View');
    expect(links).toHaveLength(4);
    for (const link of links) {
      expect(marksIn(link, 'row-mark-out')).toHaveLength(1);
      expect(marksIn(link, 'row-mark-page')).toHaveLength(0);
    }
  });

  it('gives a phone it cannot call no ↗', async () => {
    mockUseDiveCenters.mockReturnValue(
      catalogueState([nautica({ phone: 'ask at the bar', address: null, email: null, website: null })]),
    );
    const t = await show();
    expect(textIn(t)).toContain('ask at the bar');
    expect(marksIn(t.root!, 'row-mark-out')).toHaveLength(0);
    expect(marksIn(t.root!, 'row-mark-page')).toHaveLength(0);
  });

  it('leaves Opening hours unmarked', async () => {
    mockUseDiveCenters.mockReturnValue(
      catalogueState([nautica({ address: null, phone: null, email: null, website: null })]),
    );
    const t = await show();
    expect(textIn(t)).toContain('Opening hours');
    expect(marksIn(t.root!, 'row-mark-out')).toHaveLength(0);
  });

  it('centres the ↗ on a one-line value and holds it to the first line of a wrapping one', () => {
    const styles = makeStyles('light');
    const line = styles.centerFactValue.lineHeight as number;
    // The padding makes the value's line a 48 row, so one line sits centred...
    expect((styles.centerLinkRow.paddingVertical as number) * 2 + line).toBe(48);
    expect(styles.centerFactFigure.lineHeight).toBe(line);
    // ...and the mark's box is exactly that line, held to the top, so it centres on the first line.
    expect(styles.centerLinkMark.height).toBe(line);
    expect(styles.centerLinkMark.alignSelf).toBe('flex-start');
    expect(styles.centerLinkMark.justifyContent).toBe('center');
  });

  it('fills a held link row with surface', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
    const t = await show();
    // Hold it the way a thumb does, then read the style React Native resolved for the held state.
    await fireEvent(labelled(t, 'Call +385 21 555 0123'), 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    const held = StyleSheet.flatten(labelled(t, 'Call +385 21 555 0123').props.style as never) as Record<string, unknown>;
    expect(held.backgroundColor).toBe(themeFor('light').surface);
  });
});

// --- Opened to be picked from (#161) --------------------------------------------------------------

describe('opened from a pick', () => {
  const pickRequest: PlacePickRequest = {
    kind: 'center',
    selected: null,
    dive: { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null },
    onPick: jest.fn(),
    onClear: jest.fn(),
  };
  const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
  const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;

  beforeEach(() => {
    mockComplete.mockClear();
    mockRequest.mockImplementation((token) => (token === 'tok' ? pickRequest : null));
    (router.back as jest.Mock).mockClear();
  });

  it('opened with a pick token it offers Use this centre, which completes the pick with the place and closes depth screens', async () => {
    mockParams.mockReturnValue({ id: 'c1', pick: 'tok', depth: '3' });
    const t = await show();
    expect(textIn(t)).toContain('Use this centre');
    expect(textIn(t)).not.toContain('Log a dive');
    await fireEvent.press(labelled(t, 'Use this centre'));
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'c1', name: 'Ponorka' }, 3);
  });

  it('without depth a centre page closes two screens', async () => {
    mockParams.mockReturnValue({ id: 'c1', pick: 'tok' });
    const t = await show();
    await fireEvent.press(labelled(t, 'Use this centre'));
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 'c1', name: 'Ponorka' }, 2);
  });

  it('lets one way off happen: Use this centre or ‹ Back, once', async () => {
    mockParams.mockReturnValue({ id: 'c1', pick: 'tok' });
    const t = await show();
    await fireEvent.press(labelled(t, 'Use this centre'));
    await fireEvent.press(labelled(t, 'Go back'));
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('without a live request it is the centre’s own page', async () => {
    mockParams.mockReturnValue({ id: 'c1', pick: 'gone' });
    const t = await show();
    expect(textIn(t)).not.toContain('Use this centre');
    expect(textIn(t)).toContain('Log a dive');
  });

  it('without a token it offers nothing to use', async () => {
    const t = await show();
    expect(textIn(t)).not.toContain('Use this centre');
  });
});

describe('a dive logged from the page (#157)', () => {
  const footer = (t: RenderResult) =>
    allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFooter));

  it.each([
    ['public, to a guest', {}, GUEST],
    ['public, to a signed-in diver', {}, ME],
    ['the diver’s own, waiting to be accepted', { createdBy: 'u1', status: 'pending' }, ME],
    ['the diver’s own, not accepted', { createdBy: 'u1', status: 'private', rejectedAt: '2026-08-16T00:00:00.000Z' }, ME],
    ['only on this phone', { status: 'private' }, GUEST],
  ] as const)('offers it at the foot of a centre that is %s', async (_state, over, viewer) => {
    mockViewer.mockReturnValue(viewer);
    mockUseDiveCenters.mockReturnValue(catalogueState([centre(over)]));
    const t = await show();
    const button = footer(t)?.queryAll((n) => n.props?.accessibilityRole === 'button') ?? [];
    expect(button.map((n) => n.props.accessibilityLabel)).toEqual(['Log a dive']);
    await fireEvent.press(button[0]!);
    expect((router.push as jest.Mock).mock.calls).toEqual([[{ pathname: '/dive/new', params: { center: 'c1' } }]]);
  });

  // Reached from the picker by way of the map: the dive this would start lies unsaved underneath.
  it('offers nothing over a dive that is being filled in', async () => {
    mockUnder = [{ key: 'form', name: 'dive/new' }, { key: 'map', name: 'center/[id]/map' }];
    try {
      const t = await show();
      expect(footer(t)).toBeUndefined();
      expect(textIn(t)).not.toContain('Log a dive');
      // With no foot under it, the content clears the home indicator itself.
      const content = allNodes(t).map((n) => StyleSheet.flatten(n.props?.contentContainerStyle)).find((style) => style !== undefined);
      expect(content?.paddingBottom).toBe(screenBottomInset(0));
    } finally {
      mockUnder = [];
    }
  });

  it('offers nothing while the catalogue is unread, or when the centre is not in it', async () => {
    mockUseDiveCenters.mockReturnValue(catalogueState([], { resolved: false }));
    expect(footer(await show())).toBeUndefined();
    await cleanup();
    mockUseDiveCenters.mockReturnValue(catalogueState([]));
    expect(footer(await show())).toBeUndefined();
  });

  it('speaks Czech', async () => {
    setActiveLanguage('cs');
    try {
      expect(textIn(await show())).toContain('Zaznamenat ponor');
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

describe('where the centre goes (#196)', () => {
  /** A site so many hundredths of a degree north of the centre, which is about 1.1 km each. */
  const site = (id: string, north: number, over: Partial<DiveSite> = {}): DiveSite => ({
    id,
    name: id,
    country: 'EG',
    latitude: 28.5 + north / 100,
    longitude: 34.5,
    salinity: null,
    waterBody: null,
    entry: [],
    maxDepthM: null,
    minDepthM: null,
    siteTypes: [],
    suitableFor: null,
    altNames: [],
    description: null,
    wreckName: null,
    wreckSunkYear: null,
    altitudeM: null,
    regionId: null,
    research: null,
    notice: null,
    source: null,
    pictures: [],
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
  const SIX = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((name, at) => site(name, at + 1));
  const goingTo = (sites: readonly DiveSite[], over: Partial<DiveCenter> = {}) => {
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ latitude: 28.5, longitude: 34.5, siteIds: sites.map(({ id }) => id), ...over })]));
    mockUseDiveSites.mockReturnValue(sitesState([...sites]));
  };
  const at = (text: readonly string[], ...words: string[]) => words.map((word) => text.indexOf(word));
  /** The press a row's name stands in. */
  const rowOf = (t: RenderResult, name: string) => {
    const row = allNodes(t).find((n) => n.props?.accessibilityRole === 'button' && within(n).queryByText(name) !== null);
    if (row === undefined) throw new Error(`nothing to press says ${name}`);
    return row;
  };

  it('lists the sites with their depth and how far they are, between the services and the diver’s dives', async () => {
    goingTo([site('Lighthouse', 2, { minDepthM: 5, maxDepthM: 30 }), site('Eel Garden', 10)], { services: ['boat'] });
    mockUseDives.mockReturnValue(divesState([withPonorka()]));
    const text = textIn(await show());
    expect(text).toEqual(expect.arrayContaining(['Where it goes · 2', 'Lighthouse', '5–30 m', '2.2 km', 'Eel Garden', '11 km']));
    const order = at(text, 'Boat dives', 'Where it goes · 2', 'Lighthouse', 'Eel Garden', 'Your dives with them · 1');
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
  });

  it('puts the diver’s own sites first and counts every dive there, in ink on a muted line', async () => {
    goingTo([site('Lighthouse', 2), site('Canyon', 10, { maxDepthM: 30 })]);
    // One with this centre, one with another: both are the diver's dives at the site.
    mockUseDives.mockReturnValue(divesState([withPonorka({ siteId: 'Canyon' }), dive({ siteId: 'Canyon', centerId: 'c2' })]));
    const t = await show();
    const count = allNodes(t).find((n) => n.type === 'Text' && n.children[0] === '2 of your dives');
    expect(count).toBeDefined();
    const styles = makeStyles('light');
    expect(StyleSheet.flatten(count?.props.style).color).toBe(themeFor('light').fg);
    expect(styles.pickerRowMeta.color).toBe(themeFor('light').fgMuted);
    const [canyon, lighthouse] = at(textIn(t), 'Canyon', 'Lighthouse');
    expect(canyon).toBeLessThan(lighthouse as number);
  });

  it('opens the site’s page from its row', async () => {
    goingTo([site('Lighthouse', 2)]);
    const t = await show();
    await fireEvent.press(rowOf(t, 'Lighthouse'));
    expect(router.push).toHaveBeenCalledWith('/site/Lighthouse');
  });

  it('shows five whole, and from six the first five until Show all is pressed', async () => {
    goingTo(SIX.slice(0, 5));
    expect(textIn(await show())).not.toContain('Show all 5');
    await cleanup();

    goingTo(SIX);
    const t = await show();
    expect(textIn(t)).toEqual(expect.arrayContaining(['Where it goes · 6', 'Five', 'Show all 6']));
    expect(textIn(t)).not.toContain('Six');
    await fireEvent.press(rowOf(t, 'Show all 6'));
    expect(textIn(t)).toContain('Six');
    expect(textIn(t)).not.toContain('Show all 6');
  });

  it('says a banned site is banned, and counts only the sites this device may show', async () => {
    goingTo([site('Lighthouse', 2, { notice: 'prohibited', maxDepthM: 30 }), site('Canyon', 3, { research: 'unclear' })]);
    mockUseDiveCenters.mockReturnValue(catalogueState([centre({ latitude: 28.5, longitude: 34.5, siteIds: ['Lighthouse', 'hidden', 'Canyon'] })]));
    expect(textIn(await show())).toEqual(expect.arrayContaining(['Where it goes · 2', 'diving prohibited · 30 m', 'unconfirmed']));
  });

  it('says where the list is from at the foot, and nothing of it at a centre with no known sites', async () => {
    const source = 'Dive sites from the centre’s own website, or confirmed by us.';
    goingTo([site('Lighthouse', 2)], { source: 'osm' });
    const text = textIn(await show());
    const order = at(text, source, 'Place data © OpenStreetMap contributors, ODbL.');
    expect(order[0]).toBeGreaterThan(-1);
    expect(order[1]).toBeGreaterThan(order[0] as number);
    await cleanup();

    // Two sites stand beside it, and the page says nothing of them: what is near is not where it goes.
    goingTo([], { source: 'osm' });
    mockUseDiveSites.mockReturnValue(sitesState(SIX));
    const without = textIn(await show());
    expect(without.filter((word) => word.startsWith('Where it goes'))).toEqual([]);
    expect(without).not.toContain(source);
    expect(without).not.toContain('One');
  });

  it('waits for both reads, so no row changes its place', async () => {
    goingTo(SIX);
    mockUseDives.mockReturnValue(divesState([], { resolved: false }));
    expect(textIn(await show())).not.toContain('One');
    await cleanup();
    mockUseDives.mockReturnValue(divesState([]));
    mockUseDiveSites.mockReturnValue(sitesState(SIX, { resolved: false }));
    expect(textIn(await show())).not.toContain('One');
  });

  it('says the sites could not be read, which is not that nobody knows them', async () => {
    goingTo([site('Lighthouse', 2)]);
    mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('unreadable') }));
    expect(textIn(await show())).toContain(catalogueUnreadable());
    await cleanup();

    // A centre with no list has nothing that could not be read.
    goingTo([]);
    mockUseDiveSites.mockReturnValue(sitesState([], { error: new Error('unreadable') }));
    expect(textIn(await show())).not.toContain(catalogueUnreadable());
  });

  it('draws a site of which little is known: no name, no depth, no position', async () => {
    goingTo([site('Bare', 2, { name: null, latitude: null, longitude: null }), site('Dived', 3)]);
    mockUseDives.mockReturnValue(divesState([dive({ siteId: 'Dived' })]));
    const t = await show();
    const row = rowOf(t, unnamedSite());
    expect(within(row).queryAllByText(/./).map((node) => node.children.join(''))).toEqual([unnamedSite()]);
    // No depth to stand before the count, so no separator stands before it either.
    expect(within(rowOf(t, 'Dived')).queryByText(/·/)).toBeNull();
    expect(textIn(t)).toContain('1 of your dives');
    // Nothing on this page is chosen, so no row says whether it is.
    expect(row.props.accessibilityState?.selected).toBeUndefined();
  });

  it('draws the list without the counts when the logbook cannot be read', async () => {
    goingTo([site('Lighthouse', 2)]);
    mockUseDives.mockReturnValue(divesState([], { error: new Error('unreadable') }));
    const text = textIn(await show());
    expect(text).toEqual(expect.arrayContaining(['Where it goes · 1', 'Lighthouse', logbookUnreadable()]));
  });

  it('gives the distance in miles to a diver who reads feet', async () => {
    mockUseUnitSystem.mockReturnValue('imperial');
    goingTo([site('Lighthouse', 10)]);
    expect(textIn(await show())).toContain('6.9 mi');
  });

  it('speaks Czech, in each of its plurals', async () => {
    setActiveLanguage('cs');
    try {
      goingTo(SIX, { source: 'osm' });
      const dives = (id: string, n: number) => Array.from({ length: n }, () => dive({ siteId: id }));
      mockUseDives.mockReturnValue(divesState([...dives('One', 1), ...dives('Two', 3), ...dives('Three', 5)]));
      expect(textIn(await show())).toEqual(
        expect.arrayContaining(['Kam jezdí · 6', '1 váš ponor', '3 vaše ponory', '5 vašich ponorů', 'Zobrazit všech 6', 'Lokality podle webu centra, nebo potvrzené námi.']),
      );
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

// #200: at a large text size a row is a column, so a third child would be a third line: the ↗ stood alone
// under the address. It goes under the label with the value it follows.
it('keeps a link’s ↗ with its value at a large text size', async () => {
  setTextSize(3.571);
  const large = makeStyles('light', 3.571);
  mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
  const t = await show();
  const rows = allNodes(t).filter((n) => n.props?.style === large.centerLinkRow);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.children).toHaveLength(2);
    const end = allNodes(t).find((n) => n.parent === row && n.props?.style === large.formFieldEnd);
    expect(end?.queryAll((n) => n.props?.testID === 'row-mark-out')).toHaveLength(1);
  }
});

describe('what other divers say (#43)', () => {
  it('stands after the services and before where the centre goes', async () => {
    (usePlaceReviews as jest.Mock).mockReturnValue({
      kind: 'ready',
      data: placeReviews({ rating: { average: 4.4, divers: 11 }, counts: { words: 1, stars: 0 }, reviews: [someonesReview({ divesWith: 4 })] }),
      again: jest.fn(),
    });
    mockUseDiveCenters.mockReturnValue(catalogueState([nautica()]));
    await render(<DiveCenterScreen />);
    expect(usePlaceReviews).toHaveBeenLastCalledWith('center', 'c1');
    const headings = ['Services', 'Reviews · 1', /^Each one says how many dives/u].map((text) => screen.getAllByText(text)[0]);
    expect(headings.every((node) => node !== undefined)).toBe(true);
    const all = screen.getAllByText(/./u);
    const at = headings.map((node) => all.indexOf(node!));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', again: jest.fn() });
  });
});

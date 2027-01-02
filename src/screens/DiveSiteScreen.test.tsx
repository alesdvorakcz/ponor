// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason every screen suite in this repo records: a `jest.mock()` factory
// may only close over out-of-scope identifiers starting with `mock`/`require`, and every
// `jest.mock()` call is hoisted above every import regardless.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, within, type RenderResult } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { useMissing } from '../db/useMissing';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { type ProfilePoint } from '../domain/profile';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { SITE_DEFAULT_FIELDS, type SiteDefaultField } from '../domain/siteDefaults';
import { parseSiteDetails, type SiteDetails } from '../domain/siteDetails';
import { type SiteDetailsState } from '../domain/sitePage';
import { type Dive, type DiveRegion, type DiveSite, type OwnVersion } from '../domain/types';
import { usePlaceReviews } from '../hooks/useReviews';
import { useSiteDetails } from '../hooks/useSiteDetails';
import { openWebsite } from '../platform/openWebsite';
import { en } from '../i18n/en';
import * as wideLayout from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { usePlaceViewer } from '../cloud/usePlaceViewer';
import { setPlaceSharing } from '../db/catalogue';
import { markSuggestionSent } from '../domain/suggestion';
import { dropOwnField } from '../db/placeVersions';
import { usePlaceVersion } from '../db/usePlaceVersion';
import { fieldStates, overlaySite } from '../domain/ownVersion';
import { useTrusted } from '../db/useTrusted';
import { completePlacePick, placePickRequest, type PlacePickRequest } from '../navigation/placePick';
import { unnamedSite } from '../format/display';
import { NO_FIGURES, placeReviews, someonesReview } from '../testing/reviewFixtures';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles, OWN_VERSION_HIT_SLOP, OWN_VERSION_HIT_SLOP_UNDER_CONTROL, screenBottomInset } from '../theme/styles';
import DiveSiteScreen from './DiveSiteScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// #54: who is looking, whether the server trusts them and the one write the card's *Share* asks for,
// each at its own seam — `usePlaceViewer`, `useTrusted` and `setPlaceSharing` have suites of their own.
jest.mock('../cloud/usePlaceViewer', () => ({ usePlaceViewer: jest.fn() }));
jest.mock('../db/useTrusted', () => ({ useTrusted: jest.fn() }));
jest.mock('../db/useSuspended', () => ({ useSuspended: jest.fn(() => false) }));
jest.mock('../db/catalogue', () => ({ setPlaceSharing: jest.fn() }));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
// #55: the place as held beside the diver's version and its fields' states, and the one write *Use the
// public version* makes — `usePlaceVersion.test.ts` and `placeVersions.test.ts` prove the read and the write.
jest.mock('../db/usePlaceVersion', () => ({ usePlaceVersion: jest.fn() }));
jest.mock('../db/placeVersions', () => ({
  ...jest.requireActual('../db/placeVersions'),
  dropOwnField: jest.fn(),
}));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
// Whether the place was looked for by itself and not found; `useMissing.test.ts` owns the rule.
jest.mock('../db/useMissing', () => ({ useMissing: jest.fn((_kind: string, _id: string, asks: boolean) => asks) }));
// Task 6's row sparkline map — its own hook, mocked on its own for the same reason `useDives`
// above is: a live database read this screen must be renderable without.
jest.mock('../db/useDiveSampleShapes', () => ({ useDiveSampleShapes: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
// #93: the rich document and the region list are reads of their own, each at its own seam —
// `useSiteDetails.test.tsx` and `useDiveRegions.test.ts` prove the reads.
jest.mock('../hooks/useSiteDetails', () => ({ useSiteDetails: jest.fn() }));
// #43: what other divers say, at its own seam (`useReviews.test.tsx`).
jest.mock('../hooks/useReviews', () => ({ usePlaceReviews: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../platform/openWebsite', () => ({
  ...jest.requireActual('../platform/openWebsite'),
  openWebsite: jest.fn(),
}));
// The hand-back registry at its own seam, as the picker's and the create page's suites mock it:
// `placePick.test.ts` proves what completing does to the form and the stack.
jest.mock('../navigation/placePick', () => ({
  placePickRequest: jest.fn(),
  completePlacePick: jest.fn(),
  firstParam: jest.requireActual('../navigation/placePick').firstParam,
  depthParam: jest.requireActual('../navigation/placePick').depthParam,
}));
let mockUnder: { key: string; name: string }[] = [];
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
  // The page's one focus effect (the *Suggestion sent* line) runs once, on mount, in a test.
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
  // The page's place in the stack (`useLogDive`, #157): a test puts a dive form under it.
  useRootNavigationState: () => ({ routes: [{ state: { routes: [...mockUnder, { key: 'here', name: 'this page' }] } }] }),
  useRoute: () => ({ key: 'here' }),
  useIsFocused: () => true,
}));
jest.mock('../platform/pictures', () => ({ keptPicture: jest.fn(() => 'file:///cache/photos/teti.webp'), fetchPicture: jest.fn(), dropPicture: jest.fn() }));

const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockViewer = usePlaceViewer as jest.MockedFunction<typeof usePlaceViewer>;
const mockTrusted = useTrusted as jest.MockedFunction<typeof useTrusted>;
const mockSetSharing = setPlaceSharing as jest.MockedFunction<typeof setPlaceSharing>;
const GUEST = { signedIn: false, userId: null };
const ME = { signedIn: true, userId: 'u1' };
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.MockedFunction<typeof useDiveSampleShapes>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;
const mockRequest = placePickRequest as jest.MockedFunction<typeof placePickRequest>;
const mockComplete = completePlacePick as jest.MockedFunction<typeof completePlacePick>;
const mockUseSiteDetails = useSiteDetails as jest.MockedFunction<typeof useSiteDetails>;
const mockUseDiveRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;
const mockOpenWebsite = openWebsite as jest.MockedFunction<typeof openWebsite>;
const mockPlaceVersion = usePlaceVersion as jest.MockedFunction<typeof usePlaceVersion>;
const mockDropOwnField = dropOwnField as jest.MockedFunction<typeof dropOwnField>;

/** The region list a phone holds, as `useDiveRegions` hands it over. */
function regionsState(regions: DiveRegion[]) {
  return { regions, byId: new Map(regions.map((region) => [region.id, region])), resolved: true, error: undefined };
}

/**
 * **A site in the shape §2.3 actually writes: a name, and whatever the dive that created it
 * happened to carry.**
 *
 * The default here is the barest of those — a name and nothing else — because that is the row a
 * page has to be worth opening for, and because a fixture full of complete sites would never
 * exercise the branch where the catalogue knows nothing. Every richer field is opted into by the
 * test that is about it. Note `maxDepthM` is null by default in a way the others are not merely
 * by convention: §2.3 refuses to seed it from a dive at all.
 */
const rock = (over: Partial<DiveSite> = {}): DiveSite => ({
  id: 's1',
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

function catalogueState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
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

beforeEach(() => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock()]));
  mockUseDives.mockReturnValue(divesState([]));
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockUseUnitSystem.mockReturnValue('metric');
  mockParams.mockReturnValue({ id: 's1' });
  (router.push as jest.Mock).mockClear();
  (router.back as jest.Mock).mockClear();
  mockRequest.mockReset();
  mockComplete.mockReset();
  // A place research has not reached, the server answered and has nothing: the page as it was
  // before #93, which every test below that is not about research reads.
  mockUseSiteDetails.mockReturnValue({ kind: 'fresh', details: null });
  (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', again: jest.fn() });
  mockUseDiveRegions.mockReturnValue(regionsState([]));
  mockOpenWebsite.mockReset();
  mockViewer.mockReturnValue(GUEST);
  mockTrusted.mockReturnValue(false);
  mockSetSharing.mockReset();
  mockSetSharing.mockResolvedValue(undefined);
  // A place the diver keeps no version of: the page as it was before #55.
  mockPlaceVersion.mockReturnValue({ version: null, publicPlace: null, states: new Map(), resolved: true });
  mockDropOwnField.mockReset();
  mockDropOwnField.mockResolvedValue(undefined);
});

// Task 6's row sparkline: a small hand-rolled series, enough to prove the wiring reaches the
// row at all — `ProfileSparkline.test.tsx` and `DiveRow.test.tsx` already own the real fixture.
const SERIES: ProfilePoint[] = [
  { t: 0, v: 5 },
  { t: 30, v: 12 },
  { t: 60, v: 3 },
];

function allNodes(t: RenderResult) {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

const show = () => render(<DiveSiteScreen />);

/** A dive at this site, in the shape a real logbook holds: the id pairs it, the snapshot says
 * what it was called (§6). */
const atKotelna = (over: Partial<Dive> = {}) =>
  dive({ siteId: 's1', siteName: 'Kotelna', maxDepthM: 18.2, waterTempC: 12, ...over });

// --- The site with only a name, which §5 makes the minimum a row can be ---------------------

/**
 * **The guard this whole screen turns on.** A site that is a name and nothing else has no
 * catalogue facts to draw, so the page is worth opening only because of the half the catalogue
 * does not hold — the diver's own dives here, which nothing else in the app lists (the logbook
 * groups by trip, the Map by mark, Stats by logbook).
 *
 * Written against the default fixture deliberately: a suite whose sites all carried five facts
 * would pass with this branch broken and never say so.
 */
it('is worth opening for a site that has nothing but a name', async () => {
  mockUseDives.mockReturnValue(divesState([atKotelna(), atKotelna({ maxDepthM: 12, waterTempC: 8 })]));
  const t = await show();
  const text = textIn(t);
  expect(text).toContain('Kotelna');
  expect(text).toContain('2 dives · deepest 18.2 m · 8–12 °C');
  expect(text).toContain('Your dives here · 2');
  // ...and the dives themselves, not merely a count of them.
  expect(text).toContain('18.2');
});

// A heading with nothing under it is the shape §0.6 refuses on the dive detail: a cluster over zero
// rows, and a note about rows that are not there.
it('draws no cluster and no note for a site the catalogue knows nothing else about', async () => {
  mockUseDives.mockReturnValue(divesState([atKotelna()]));
  const text = textIn(await show());
  expect(text).not.toContain('The site');
  expect(text).not.toContain('Country');
  expect(text).not.toContain('Site depth');
  expect(text.join(' ')).not.toContain('when you change a dive’s site to this one');
});

// --- What the catalogue knows, in one cluster with a note (§6, §2.1; the owner's pick C) ------

/** The note under *The site*, or `undefined` when the page draws none. */
function noteIn(t: RenderResult): string | undefined {
  return textIn(t).find((line) => line.includes('when you change a dive’s site to this one'));
}

/**
 * **One *The site* cluster, and a note under it naming the rows that do something** — the owner's
 * pick C on the board *#31 · Site defaults, altitude offer* (2026-11-17). What changing a dive's
 * site to this one will write is said once, under the cluster, by naming the things it fills — since
 * issue #6 the salinity row and the water body and ways in tiles, each by the label it is drawn with.
 */
it('puts what a site gives a new dive among its facts, and says which rows those are', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([rock({ country: 'CZ', maxDepthM: 42, entry: ['shore'], salinity: 'fresh', waterBody: 'quarry' })]),
  );
  const t = await show();
  const lines = textIn(t);
  expect(lines).toContain('The site');
  expect(lines).not.toContain('Site defaults');
  expect(lines).toContain('42 m');
  // The salinity as its own row; the water body and the way in as tiles; no shared *Water* row.
  expect(labelsIn(t)).toContain('Salinity');
  expect(lines).toContain('Fresh');
  expect(lines).not.toContain('Water');
  expect(lines).not.toContain('Fresh · Quarry');
  expect(tileWordsIn(t)).toEqual([
    ['Quarry', 'Water body'],
    ['Shore', 'Entry'],
  ]);
  expect(noteIn(t)).toBe(
    'Salinity, Water body and Entry fill in when you change a dive’s site to this one, over anything already there.',
  );
  // The note closes the cluster: under its last row.
  expect(lines.indexOf(noteIn(t)!)).toBeGreaterThan(lines.indexOf('Fresh'));
});

/**
 * **`max_depth_m` is the SITE's depth and it is not any dive's**, which is the distinction §6
 * draws, §2.3 protects by refusing to seed the column from a dive, and M2o's report records as the
 * one that bit. This is the only screen in the app that shows both figures at once, inches apart,
 * so it is the only place that distinction can be read — or misread.
 *
 * Asserted as the pair rather than as either figure alone: a page that labelled the site's depth
 * `Depth`, or that fed the summary line the site's number, would still show two plausible metres.
 */
it('says the site’s own depth and the diver’s deepest dive here as two different figures', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ maxDepthM: 42 })]));
  mockUseDives.mockReturnValue(divesState([atKotelna({ maxDepthM: 18.2 })]));
  const text = textIn(await show());
  expect(text).toContain('1 dive · deepest 18.2 m · 12 °C');
  expect(text).toContain('Site depth');
  // A place's own depth is a catalogue figure, never padded to a gauge's decimal (#93).
  expect(text).toContain('42 m');
  expect(text).not.toContain('Depth');
});

/**
 * **The note is decided by the prefill's own reading** (`fillsIn`: `siteDefaultValue`, and for
 * salinity `salinityFor`), field by field — so each of `SITE_DEFAULT_FIELDS` on its own must put its
 * row in the note, and the page and the prefill cannot disagree. (A salinity with no water body is
 * the site's own answer, so it is named here; an ocean site's is not — see the ocean tests below.) Iterated over that list rather than over hand-written fields, so a fourth default
 * added to `domain/siteDefaults.ts` is asked about here too (and fails to compile below until it is
 * given a site that holds it).
 */
it.each(SITE_DEFAULT_FIELDS)('names the row a site’s %s fills in, and only that row', async (field) => {
  const only: Record<SiteDefaultField, { site: Partial<DiveSite>; row: string }> = {
    entry: { site: { entry: ['boat'] }, row: 'Entry' },
    salinity: { site: { salinity: 'salt' }, row: 'Salinity' },
    waterBody: { site: { waterBody: 'ocean' }, row: 'Water body' },
  };
  mockUseDiveSites.mockReturnValue(catalogueState([rock(only[field].site)]));
  expect(noteIn(await show())).toBe(
    `${only[field].row} fills in when you change a dive’s site to this one, over anything already there.`,
  );
});

/** Every labelled row on screen, read off the label style rather than off the text. */
function labelsIn(t: RenderResult): string[] {
  const styles = makeStyles('light');
  return allNodes(t)
    .filter((n) => [n.props?.style].flat(5).includes(styles.factLabel))
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** The words on each tile of *The site*, value first (issue #6). */
function tileWordsIn(t: RenderResult): string[][] {
  const styles = makeStyles('light');
  return allNodes(t)
    .filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(styles.conditionTile))
    .map((tile) => tile.queryAll((n) => n.type === 'Text').flatMap((n) => n.children).filter((c): c is string => typeof c === 'string'));
}

// Issue #6, the owner's call: the water body and the ways in are tiles with their drawings, as the
// site's types are; salinity has no shape to draw and is the one row left of the three.
it('draws the water body and the ways in as tiles, and the salinity as the one row', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: ['boat'], salinity: 'salt', waterBody: 'ocean' })]));
  const t = await show();
  expect(labelsIn(t)).toEqual(['Salinity']);
  expect(textIn(t)).toContain('Salt');
  expect(tileWordsIn(t)).toEqual([
    ['Ocean', 'Water body'],
    ['Boat', 'Entry'],
  ]);
});

it('draws the water body as a tile with no salinity row when the site records only the body', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ waterBody: 'lake' })]));
  const t = await show();
  expect(labelsIn(t)).toEqual([]);
  expect(tileWordsIn(t)).toEqual([['Lake', 'Water body']]);
});

/**
 * **A `null` column means the catalogue does not know, not that the answer is empty** — that
 * module's own rule — so the row is absent rather than drawn as a dash, and the note names only the
 * rows that are there.
 */
it('omits a row the catalogue has no opinion about, and leaves it out of the note', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: 'CZ', entry: ['shore'] })]));
  const t = await show();
  const lines = textIn(t);
  expect(lines).toContain('Entry');
  expect(lines).not.toContain('Water');
  expect(lines).not.toContain('—');
  expect(noteIn(t)).toBe('Entry fills in when you change a dive’s site to this one, over anything already there.');
});

/**
 * **A site's entry is a set** (#31). The page draws it whatever its size; the note names it only
 * when the prefill would write it — exactly one way in (`siteDefaultValue`, §2.1). Several ways in
 * are left to the diver (#63), so the note must not promise them.
 */
it('names one way in in the note', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: ['boat'], salinity: 'salt', waterBody: 'ocean' })]));
  const t = await show();
  expect(textIn(t)).toContain('Boat');
  // An ocean's salt is the ocean's, and the form draws no Salinity row for it (#53), so the note
  // names the water body and the way in, not the salt the site also records.
  expect(noteIn(t)).toBe('Water body and Entry fill in when you change a dive’s site to this one, over anything already there.');
});

it('draws two ways in as two Entry tiles, and names only the water in the note', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([rock({ entry: ['shore', 'boat'], salinity: 'salt', waterBody: 'ocean' })]),
  );
  const t = await show();
  const lines = textIn(t);
  expect(lines.indexOf('Entry')).toBeGreaterThan(lines.indexOf('The site'));
  expect(tileWordsIn(t)).toEqual([
    ['Ocean', 'Water body'],
    ['Shore', 'Entry'],
    ['Boat', 'Entry'],
  ]);
  expect(noteIn(t)).toBe('Water body fills in when you change a dive’s site to this one, over anything already there.');
});

// PR #81's review: the note is read off the prefill's own rule (`salinityFor`), which answers the
// ocean first — so an ocean site never promises a salinity, even one recorded as fresh elsewhere,
// and a site with a salinity but no water body still names it, since it fills every dive but one in
// the ocean, where the ocean decides.
it('names no Salinity for an ocean site, whatever salinity it records', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ salinity: 'fresh', waterBody: 'ocean' })]));
  expect(noteIn(await show())).toBe('Water body fills in when you change a dive’s site to this one, over anything already there.');
});

it('names a salinity the site records for its own water body, and one with no water body', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ salinity: 'salt', waterBody: 'lake' })]));
  expect(noteIn(await show())).toBe('Salinity and Water body fill in when you change a dive’s site to this one, over anything already there.');
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ salinity: 'salt' })]));
  expect(noteIn(await show())).toBe('Salinity fills in when you change a dive’s site to this one, over anything already there.');
});

it('draws several ways in with no note when nothing else fills in a dive', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: ['shore', 'boat'] })]));
  const t = await show();
  expect(tileWordsIn(t)).toEqual([
    ['Shore', 'Entry'],
    ['Boat', 'Entry'],
  ]);
  expect(noteIn(t)).toBeUndefined();
});

it('draws no entry row for a site that records none', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: [], salinity: 'salt' })]));
  const lines = textIn(await show());
  expect(lines).toContain('Salt');
  expect(lines).not.toContain('Entry');
});

// Since #93 the country is the line under the name, not a row: a site that knows only where it is
// names its country there and draws no cluster at all.
it('names the country under the name, and draws no cluster, when it knows only the place', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: 'CZ' })]));
  const t = await show();
  expect(textIn(t)).toEqual(['‹ Back', 'Kotelna', 'Czechia', 'Log a dive']);
  expect(noteIn(t)).toBeUndefined();
});

/** The canvas draws the note as a note about the rows, not a sentence of the page: muted mono. */
it('draws the note in its own muted mono', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: ['boat'] })]));
  const t = await show();
  const styles = makeStyles('light');
  const note = noteIn(t);
  expect(note).toBeDefined();
  const node = allNodes(t).find((n) => n.type === 'Text' && n.children[0] === note);
  expect(node).toBeDefined();
  expect(styles.siteFactsNoteText).toBeDefined();
  expect([node?.props.style].flat(5)).toContain(styles.siteFactsNoteText);
});

// --- Which dives the page claims -------------------------------------------------------------

/**
 * `divesAtSite` owns the rule and states it; what this screen has to get right is that it asks
 * that question rather than a looser one. A dive at another site with the same name, a dive whose
 * CENTRE is called Kotelna are the two a looser rule would let through.
 */
it('lists the dives that were at this site and no others', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      atKotelna({ maxDepthM: 18.2 }),
      dive({ siteId: 's2', siteName: 'Kotelna', maxDepthM: 30.5 }),
      dive({ siteName: 'Divoká Šárka', maxDepthM: 22.4 }),
      dive({ centerName: 'Kotelna', maxDepthM: 27.7 }),
    ]),
  );
  const text = textIn(await show());
  expect(text).toContain('1 dive · deepest 18.2 m · 12 °C');
  expect(text).toContain('18.2');
  expect(text).not.toContain('30.5');
  expect(text).not.toContain('22.4');
  expect(text).not.toContain('27.7');
  expect(text).not.toContain('11.1');
});

// #40: a dive written before diving is an ordinary dive, so the page counts it.
it('counts a dive here dated ahead, like any other', async () => {
  mockUseDives.mockReturnValue(
    divesState([atKotelna({ maxDepthM: 18.2 }), atKotelna({ date: '2099-01-01', maxDepthM: 31.1 })]),
  );
  expect(textIn(await show())).toContain('2 dives · deepest 31.1 m · 12 °C');
});

/**
 * **An unpaired dive belongs by its folded name**, which is what makes this page worth having at
 * all: §2.3 started publishing sites in M2o, so a diver who has been here forty times and then
 * added the site from dive forty-one has one paired dive and thirty-nine that are not.
 */
it('counts a dive that named the site by hand', async () => {
  mockUseDives.mockReturnValue(divesState([dive({ siteName: 'kotelna', maxDepthM: 9.4 })]));
  expect(textIn(await show())).toContain('1 dive · deepest 9.4 m');
});

// Task 6's whole reason for calling out the wiring by name: a `samples` prop that nothing
// ever passes draws nothing, forever. This proves the map `useDiveSampleShapes()` hands back
// actually reaches this page's own dive list.
// Task 6 review, Finding 6: a second dive with NO entry in `shapes` — without it, a screen
// that passed every row the same constant series would pass this test just as well as one
// that genuinely looks the series up by id.
it("passes each dive its own series from useDiveSampleShapes() through to its row's sparkline", async () => {
  mockUseDives.mockReturnValue(
    divesState([dive({ id: 'has-series', siteId: 's1' }), dive({ id: 'no-series', siteId: 's1' })]),
  );
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await show();
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
});

// #93 (the owner's call, 2026-12-04): a place the diver has not dived says nothing about it — no
// *0 dives* line and no section — as the board's thin and marked pages draw it.
it('says nothing about the diver’s dives at a place with none', async () => {
  const text = textIn(await show());
  expect(text).not.toContain('0 dives');
  expect(text.some((line) => line.startsWith('Your dives'))).toBe(false);
});

it('opens a dive from its row', async () => {
  const one = atKotelna();
  mockUseDives.mockReturnValue(divesState([one]));
  const t = await show();
  const styles = makeStyles('light');
  const row = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.diveRow));
  expect(row).toBeDefined();
  await fireEvent.press(row!);
  expect(String((router.push as jest.Mock).mock.calls[0]?.[0])).toBe(`/dive/${one.id}`);
});

// --- The four states of a site that is not here ----------------------------------------------

/**
 * §10: a screen with no answer must not state one. `useLiveQuery` hands back `[]` on the renders
 * before its query returns, so *"Site not found"* said unconditionally would be a claim about a
 * database nothing has yet asked.
 */
it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  expect(textIn(await show())).toEqual(['‹ Back']);
});

it('says the site is not here once it has looked', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toContain('Site not found.');
  // #93: and asks the server nothing about a place this phone does not hold.
  expect(mockUseSiteDetails).toHaveBeenLastCalledWith(undefined);
});

/**
 * **A merged site is exactly this branch** (§5, M2r). `db/catalogue.ts`'s `pickable` hands back
 * live, `status = 'active'` rows only, so a duplicate an admin folded away never reaches this
 * screen's list and the page says so — rather than being shown beside its survivor, or reading
 * `merged_into` here, which the pull's own repoint makes unnecessary.
 *
 * The fixture is a real merged row rather than an empty catalogue, so this cannot pass merely
 * because the hook returned nothing.
 */
it('does not open a page for a site an admin merged away', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ id: 's-survivor', name: 'Kotelna' })]));
  mockParams.mockReturnValue({ id: 's-merged' });
  const text = textIn(await show());
  expect(text).toContain('Site not found.');
  expect(text).not.toContain('Kotelna');
});

// #181: a link from the website opens a page in a browser that has never opened the app. The site is
// not missing there, it is on its way, and it opens by itself when it comes.
it.each([
  ['running', 'Downloading dive sites and centres…'],
  ['failed', 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.'],
  // Not asked yet: neither is known.
  ['unread', null],
] as const)('does not say that a site is not here while the first download is %s', async (download, says) => {
  jest.mocked(useCatalogueDownload).mockReturnValue(download);
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  const text = textIn(await show());
  jest.mocked(useCatalogueDownload).mockReturnValue('done');
  expect(text).toEqual(['‹ Back', ...(says === null ? [] : [says])]);
});

// The list is read again a moment after the last page of the download, and until then lacks what that brought.
it('does not say so before the site itself was looked for', async () => {
  jest.mocked(useMissing).mockReturnValueOnce(false);
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toEqual(['‹ Back']);
  expect(useMissing).toHaveBeenLastCalledWith('site', expect.any(String), true);
});

// A failed read must never read as "not found": one is a broken device, the other is a site that
// is genuinely gone.
it('reports a failed catalogue read rather than a missing site', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain(catalogueUnreadable());
  expect(text).not.toContain('Site not found.');
});

// The way out is on both branches, for `DiveDetailScreen`'s stated reason: a page reached by an
// unknown id is more of a dead end than a real one, not less.
it('offers the way out whether or not the site is here', async () => {
  expect(textIn(await show())).toContain('‹ Back');
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  expect(textIn(await show())).toContain('‹ Back');
});

/**
 * **Asserted through the cold-deep-link branch, because the ordinary one cannot fail.**
 * `leaveTo` pops the stack when there is history, and every exit in the app pops the same way — so
 * a press with `canGoBack()` true proves only that something was called, and a back control wired
 * to `backToDives` would satisfy it. The fallback is the only branch that names a route
 * (`navigation/leaveScreen.ts`, whose own suite pins the pair for all five exits).
 */
it('leaves for the sites directory rather than for the map', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  const t = await show();
  const back = allNodes(t).find((n) => n.props?.accessibilityLabel === 'Go back');
  expect(back).toBeDefined();
  await fireEvent.press(back!);
  expect(router.replace).toHaveBeenCalledWith('/sites');
});

// --- The logbook underneath it ------------------------------------------------------------------

/**
 * The site is readable and the logbook is not, which is a different failure from either of the two
 * above and gets the sentence five other screens say about the same event (`logbookUnreadable`,
 * domain/logbook.ts). The page still names the site and still says what the catalogue knows: what
 * failed is the half about the diver.
 */
it('names the site and reports the logbook failure under it', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: 'CZ' })]));
  mockUseDives.mockReturnValue(divesState([], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain('Kotelna');
  expect(text).toContain(logbookUnreadable());
  expect(text).toContain('Czechia');
  // No summary: "0 dives" over an unreadable logbook is a figure with nothing behind it.
  expect(text).not.toContain('0 dives');
});

it('says nothing about a logbook it has not read yet', async () => {
  mockUseDives.mockReturnValue(divesState([], { resolved: false }));
  const text = textIn(await show());
  expect(text).toContain('Kotelna');
  expect(text).not.toContain('0 dives');
});

// --- Naming, units and paint ----------------------------------------------------------------

// `dive_sites.name` is nullable in both databases (§6), so a row with none can arrive by pull. A
// heading a screen reader announces as nothing is worse than one it announces as unnamed, and it
// must be the words the rest of the app uses.
it('calls an unnamed site what the rest of the app calls one', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: null })]));
  expect(textIn(await show())).toContain(unnamedSite());
});

/** Both depths follow the diver's own system — the summary's, which is a dive's, and the
 * cluster's, which is the site's. Two conversions, one setting. */
it('reads both depths in the diver’s own units', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ maxDepthM: 42 })]));
  mockUseDives.mockReturnValue(divesState([atKotelna()]));
  const said = textIn(await show()).join(' ');
  expect(said).toContain('60 ft');
  expect(said).toContain('138 ft');
  expect(said).not.toContain(' m');
});

// §0.1's sweep: the depth palette reaches this screen exactly where it reaches every other one —
// on a `DiveRow`'s own depth, beside its own number — and nothing else is painted.
it('paints nothing of its own', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([rock({ country: 'CZ', maxDepthM: 42, entry: ['shore'], salinity: 'fresh' })]),
  );
  mockUseDives.mockReturnValue(divesState([atKotelna()]));
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});

// **...and none on a row whose sparkline actually draws** (review, Finding 6). The sweep above
// renders with no entry in `shapes` at all, so the sparkline Task 6 put in every row had never
// met this guard on this screen — exactly the latent exposure `DivesScreen`'s own equivalent
// test (`draws none on a list whose rows have a shape to draw`) closed there.
it('paints nothing of its own on a row whose sparkline actually draws', async () => {
  mockUseDives.mockReturnValue(
    divesState([dive({ id: 'has-series', siteId: 's1' }), dive({ id: 'no-series', siteId: 's1' })]),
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

// 34 on 37 since #267: a place's name is what its page is known by, with a picture or without one.
it('sets the place’s name in the largest letters the app has', async () => {
  const t = await show();
  const styles = makeStyles('light');
  const heading = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.placeName));
  expect(heading?.children).toEqual(['Kotelna']);
  expect(styles.placeName).toMatchObject({ fontSize: 34, lineHeight: 37 });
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

  /** The page's cluster and the note under it, which is the one sentence §2.1 has to say here —
   * that picking this site OUTRANKS carry-over rather than merely filling in. Czech conjugates the
   * reflexive verb alike for one row and two, so one sentence serves both. */
  it('names its cluster, its rows and its note in Czech', async () => {
    mockUseDiveSites.mockReturnValue(
      catalogueState([rock({ country: 'HR', maxDepthM: 42, entry: ['shore'], salinity: 'salt', waterBody: 'ocean' })]),
    );
    const t = await show();
    const said = textIn(t);
    expect(said).toContain('Lokalita');
    // The country is the line under the name (#93), in Czech, and no longer a row.
    expect(said).toContain('Chorvatsko');
    expect(said).not.toContain('Země');
    expect(said).toContain('Hloubka lokality');
    expect(said).toContain('Slanost');
    expect(said).toContain('Slaná');
    expect(said).toContain('‹ Zpět');
    expect(tileWordsIn(t)).toEqual([
      ['Oceán', 'Vodní plocha'],
      ['Břeh', 'Vstup'],
    ]);
    expect(said).toContain(
      'Vodní plocha a Vstup se vyplní, když u ponoru změníte lokalitu na tuto, místo toho, co tam už bylo.',
    );
    expect(said).not.toContain('Site depth');
  });

  it('names one row in the note in Czech', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ entry: ['shore', 'boat'], salinity: 'salt' })]));
    const t = await show();
    expect(tileWordsIn(t)).toEqual([
      ['Břeh', 'Vstup'],
      ['Loď', 'Vstup'],
    ]);
    expect(textIn(t)).toContain('Slanost se vyplní, když u ponoru změníte lokalitu na tuto, místo toho, co tam už bylo.');
  });

  it('says a site it cannot find is not there, in Czech', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    expect(textIn(await show())).toContain('Lokalita nenalezena.');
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
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: 'HR', maxDepthM: 20 })]));
    const t = await show();
    expect(textIn(t)).toContain('Croatia');
    expect(textIn(t)).toContain('Site depth');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Chorvatsko');
    expect(textIn(t)).toContain('Hloubka lokality');
    expect(textIn(t)).not.toContain('Croatia');
  });
});

// --- Show on map (issue #21) -------------------------------------------------------------------
//
// The dive detail's card, on a site's page as the design canvas draws it: Ponor's own map pointed
// at this site. Where the map then opens and what it selects is `MapScreen.test.tsx`'s; this page
// only has to offer it, for a site that has a position, and push the right route.

/** The card, by what a screen reader hears — the label is the card's own, not this page's. */
function mapCard(t: RenderResult) {
  return allNodes(t).find((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === 'Show on map');
}

it('offers the site on the map, with its position under the words', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ latitude: 49.72134, longitude: 16.20311 })]));
  const t = await show();
  expect(mapCard(t)).toBeDefined();
  expect(textIn(t)).toContain('49.72134, 16.20311');
});

it('pushes the map pointed at this site', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ latitude: 49.72134, longitude: 16.20311 })]));
  const t = await show();
  await fireEvent.press(mapCard(t)!);
  // `over: 'page'`: the map is pushed over this page, so a link back to it from the map goes back.
  expect(router.push).toHaveBeenCalledWith({ pathname: '/site/[id]/map', params: { id: 's1', over: 'page' } });
});

// §5 asks a new site for a name and nothing else, so this is the ordinary site, not an edge.
it('offers no map for a site with no position', async () => {
  const t = await show();
  expect(mapCard(t)).toBeUndefined();
  expect(textIn(t)).not.toContain('Show on map');
});

it('puts the card under the page’s own lines and above the site’s facts', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([rock({ country: 'Czechia', maxDepthM: 20, latitude: 49.72134, longitude: 16.20311 })]),
  );
  const lines = textIn(await show());
  expect(lines.indexOf('Show on map')).toBeGreaterThan(lines.indexOf('Kotelna'));
  expect(lines.indexOf('Show on map')).toBeLessThan(lines.indexOf('The site'));
});

// --- What a site says about itself (#31) -------------------------------------------------------

const teti = (over: Partial<DiveSite> = {}) =>
  rock({
    name: 'Kamena vrata',
    siteTypes: ['wreck', 'wall'],
    suitableFor: 'advanced',
    maxDepthM: 34,
    altitudeM: 312.6,
    wreckName: 'Teti',
    wreckSunkYear: 1930,
    altNames: ['Teti wreck'],
    country: 'HR',
    description: 'A wreck on a wall.\n\nCurrent on the east side.',
    ...over,
  });

it('puts the description under the page’s own lines and above the map card', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ latitude: 43.0611, longitude: 16.1834 })]));
  mockUseDives.mockReturnValue(divesState([atKotelna({ siteName: 'Kamena vrata', siteId: 's1' })]));
  const t = await show();
  const lines = textIn(t);
  const description = 'A wreck on a wall.\n\nCurrent on the east side.';
  expect(lines.indexOf(description)).toBeGreaterThan(lines.indexOf('Kamena vrata'));
  expect(lines.indexOf(description)).toBeGreaterThan(lines.findIndex((line) => line.startsWith('1 dive')));
  expect(lines.indexOf(description)).toBeLessThan(lines.indexOf('Show on map'));
  expect(lines.indexOf('Show on map')).toBeLessThan(lines.indexOf('The site'));
});

it('shows the site’s facts in the canvas’s order, each only when filled', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([teti({ entry: ['shore', 'boat'], salinity: 'salt', waterBody: 'ocean' })]),
  );
  const t = await show();
  // The site's types lead the cluster as tiles since issue #6, so they are no longer a labelled row.
  // No *Country* since #93: the line under the name says it.
  const labels = ['Suitable for', 'Site depth', 'Altitude', 'Wreck', 'Salinity', 'Other names'];
  // The rows as drawn, label by label, so the order is the cluster's and not the text's at large.
  expect(labelsIn(t)).toEqual(labels);
  const lines = textIn(t);
  for (const value of ['Wreck', 'Wall', 'Advanced', '34 m', '313 m', 'Teti · sunk 1930', 'Salt', 'Ocean', 'Shore', 'Boat', 'Teti wreck', 'Croatia']) {
    expect(lines).toContain(value);
  }
});

// Issue #6: the site's types are tiles with their drawings, as the dive detail's conditions are,
// where #31 printed them as one line. A token this build does not know keeps its word, undrawn.
it('shows the site’s types as tiles with their drawings, not as a line of text', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti()]));
  const t = await show();
  const styles = makeStyles('light');
  const tiles = allNodes(t).filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(styles.conditionTile));
  expect(tiles.map((tile) => tile.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)[0])).toEqual(['Wreck', 'Wall']);
  for (const tile of tiles) expect(tile.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
  expect(textIn(t)).not.toContain('Wreck · Wall');
  expect(labelsIn(t)).not.toContain('Site type');
});

// Final review, Critical #1: a list from another client's build may hold a number or a null (#31
// guards `formatPlaceTokens` for exactly this, display.test.ts). The tiles must skip them, not crash
// the page every diver who pulls that site would open; and a repeated token must not collide.
it('skips a site type that is not a word, and survives a repeated one', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ siteTypes: ['wreck', 3, null, 'wreck'] as never })]));
  const t = await show();
  const styles = makeStyles('light');
  const tiles = allNodes(t).filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(styles.conditionTile));
  expect(tiles).toHaveLength(2);
  // Inside the tiles only: the page also has a *Wreck* fact row, for the ship's name.
  expect(tiles.map((tile) => tile.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)[0])).toEqual(['Wreck', 'Wreck']);
});

// PR #66 review, finding 1: `formatPlaceTokens` refused a value that is not a list at all, and the
// tiles that replaced its rows must too. `jsonArray` degrades a bad column to `[]`, but the page
// re-checks rather than trusting `$type<>`, as `toDive` does (db/schema.ts).
it('draws no tiles from a site type or way in that is not a list, and still draws the page', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([teti({ siteTypes: null as never, entry: { boat: true } as never, salinity: 'salt', waterBody: 'ocean' })]),
  );
  const t = await show();
  expect(tileWordsIn(t)).toEqual([['Ocean', 'Water body']]);
  expect(labelsIn(t)).toContain('Salinity');
  expect(labelsIn(t)).toContain('Other names');
});

// #69: a blank string is a string, so the guard above let it through, and it drew a tile with no
// word. The page reads its lists through the guard `formatPlaceTokens` uses, so the two agree.
it('draws no tile for a blank site type or way in', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([teti({ siteTypes: ['wreck', '', '  '] as never, entry: ['', 'shore', '  '] as never, waterBody: null })]),
  );
  const t = await show();
  expect(tileWordsIn(t).map(([word]) => word)).toEqual(['Wreck', 'Shore']);
  // PR #72's review, finding 5: one way in drawn means one way in to the prefill, and the note
  // names it, so the page and the prefill read the same set.
  expect(noteIn(t)).toBe('Entry fills in when you change a dive’s site to this one, over anything already there.');
});

// PR #72's review, finding 2: a word stored with spaces around it is still that word, with its
// drawing, as the prefill reads it (`stated` trims), not an unknown word on an undrawn tile.
it('draws a site type or way in stored with spaces around it as the word it is', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ siteTypes: [' wreck'] as never, entry: ['boat '] as never })]));
  const t = await show();
  const styles = makeStyles('light');
  const tiles = allNodes(t).filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(styles.conditionTile));
  expect(tileWordsIn(t).map(([word]) => word)).toEqual(['Wreck', 'Boat']);
  for (const tile of tiles) expect(tile.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
});

it('keeps an unknown site type as a word on an undrawn tile', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ siteTypes: ['wall', 'cavern'] as never })]));
  const t = await show();
  const styles = makeStyles('light');
  const tiles = allNodes(t).filter((n) => n.type === 'View' && [n.props?.style].flat(5).includes(styles.conditionTile));
  expect(tiles).toHaveLength(2);
  expect(tiles[1]!.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(0);
});

it('draws only the facts the site has', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ wreckSunkYear: 1930 })]));
  const lines = textIn(await show());
  expect(lines).toContain('Wreck');
  expect(lines).toContain('sunk 1930');
  for (const label of ['Site type', 'Suitable for', 'Site depth', 'Altitude', 'Salinity', 'Water body', 'Entry', 'Other names', 'Country']) {
    expect(lines).not.toContain(label);
  }
});

it('shows an altitude in the diver’s unit, signed below sea level, and in ink like the depth', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ altitudeM: -430 })]));
  const t = await show();
  expect(textIn(t)).toContain('-1411 ft');
  const value = allNodes(t).find((n) => n.type === 'Text' && n.children[0] === '-1411 ft');
  const depth = allNodes(t).find((n) => n.type === 'Text' && n.children[0] === '112 ft');
  // No band colour: it is drawn exactly as the site depth beside it is.
  expect(value).toBeDefined();
  expect(value?.props.style).toEqual(depth?.props.style);
});

it('shows an altitude of sea level, which is an answer and not an absence', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ altitudeM: 0 })]));
  const lines = textIn(await show());
  expect(lines).toContain('Altitude');
  expect(lines).toContain('0 m');
});

it('shows a type this build does not know as a word', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ siteTypes: ['wall', 'cavern'] as never })]));
  const lines = textIn(await show());
  // One tile per type since issue #6, so each is its own word rather than one line.
  expect(lines).toContain('Wall');
  expect(lines).toContain('Cavern');
  expect(lines.join(' ')).not.toContain('vocabulary.');
});

it('draws a long description whole', async () => {
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i} of what a diver wrote.`).join('\n');
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ description: long })]));
  const t = await show();
  const styles = makeStyles('light');
  const node = allNodes(t).find((n) => [n.props?.style].flat(5).includes(styles.siteDescription));
  expect(node?.children).toEqual([long]);
  expect(node?.props.numberOfLines).toBeUndefined();
});

it('draws no description for blank text', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ description: ' \n ' })]));
  const t = await show();
  const styles = makeStyles('light');
  expect(allNodes(t).some((n) => [n.props?.style].flat(5).includes(styles.siteDescription))).toBe(false);
});

it('puts the note under the whole cluster and above the diver’s own dives', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti({ entry: ['shore'], salinity: 'salt', waterBody: 'ocean' })]));
  mockUseDives.mockReturnValue(divesState([atKotelna()]));
  const t = await show();
  const lines = textIn(t);
  const note = lines.indexOf(noteIn(t)!);
  expect(lines.indexOf('Other names')).toBeLessThan(note);
  expect(lines.indexOf('Your dives here · 1')).toBeGreaterThan(note);
  expect(lines.filter((line) => line === 'The site')).toHaveLength(1);
});

it('says a site depth in ink, as the page always has', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([teti()]));
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
});

describe('the new facts in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('names its labels and says the year as a year', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([teti()]));
    const lines = textIn(await show());
    for (const label of ['Typ lokality', 'Vhodné pro', 'Hloubka lokality', 'Vrak', 'Jiné názvy']) {
      expect(lines).toContain(label);
    }
    expect(lines).toContain('Chorvatsko');
    expect(lines).toContain('Teti · potopen roku 1930');
  });
});

// --- Opened from a near-match on *New dive site* (owner's call, PR #35) -------------------------

describe('opened from a near-match', () => {
  const pickRequest: PlacePickRequest = {
    kind: 'site',
    selected: null,
    dive: { entry: [], salinity: null, waterBody: null, siteId: null, diveId: null },
    onPick: jest.fn(),
    onClear: jest.fn(),
  };
  const labelled = (t: RenderResult, label: string) => allNodes(t).find((n) => n.props?.accessibilityLabel === label);

  beforeEach(() => {
    mockParams.mockReturnValue({ id: 's1', pick: 'tok' });
    mockRequest.mockImplementation((token) => (token === 'tok' ? pickRequest : null));
  });

  it('offers Use this site, which picks it and closes this page, the create page and the picker', async () => {
    const t = await show();
    expect(textIn(t)).toContain('Use this site');
    expect(textIn(t)).not.toContain('Log a dive');
    await fireEvent.press(labelled(t, 'Use this site')!);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's1', name: 'Kotelna' }, 3);
  });

  // The pick's dismiss and a `‹ Back` landing during it would pop the dive form too, and a second
  // `‹ Back` would leave the create page as well as this one.
  it('lets one way off happen: Use this site or ‹ Back, once', async () => {
    const t = await show();
    await fireEvent.press(labelled(t, 'Use this site')!);
    await fireEvent.press(labelled(t, 'Go back')!);
    await fireEvent.press(labelled(t, 'Use this site')!);
    expect(mockComplete).toHaveBeenCalledTimes(1);
    expect(router.back).not.toHaveBeenCalled();

    await cleanup();
    mockComplete.mockClear();
    const again = await show();
    await fireEvent.press(labelled(again, 'Go back')!);
    await fireEvent.press(labelled(again, 'Go back')!);
    await fireEvent.press(labelled(again, 'Use this site')!);
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(mockComplete).not.toHaveBeenCalled();
  });

  // The page closes as many screens as the one that opened it says (`depth`); a near-match's page
  // is opened one deeper than the create page, which is three screens above the form with none.
  it('a site page from a pick closes its depth', async () => {
    mockParams.mockReturnValue({ id: 's1', pick: 'tok', depth: '2' });
    const t = await show();
    await fireEvent.press(labelled(t, 'Use this site')!);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's1', name: 'Kotelna' }, 2);

    await cleanup();
    mockComplete.mockClear();
    mockParams.mockReturnValue({ id: 's1', pick: 'tok' });
    const bare = await show();
    await fireEvent.press(labelled(bare, 'Use this site')!);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's1', name: 'Kotelna' }, 3);
  });

  it('a site with no name is picked as none, as the picker picks one', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: null })]));
    const t = await show();
    await fireEvent.press(labelled(t, 'Use this site')!);
    expect(mockComplete).toHaveBeenCalledWith('tok', { id: 's1', name: '' }, 3);
  });

  // Nothing to answer: the request was settled or lost to a reload, so the page is just the site's.
  it('offers nothing to use when the registry no longer holds the request', async () => {
    mockRequest.mockReturnValue(null);
    const t = await show();
    expect(textIn(t)).not.toContain('Use this site');
    expect(textIn(t)).toContain('Log a dive');
  });

  it('offers nothing to use when it was not opened from a near-match', async () => {
    mockParams.mockReturnValue({ id: 's1' });
    const t = await show();
    expect(textIn(t)).not.toContain('Use this site');
    // And `‹ Back` is the page's own, unclaimed: each press leaves.
    await fireEvent.press(labelled(t, 'Go back')!);
    await fireEvent.press(labelled(t, 'Go back')!);
    expect(router.back).toHaveBeenCalledTimes(2);
  });

  it('paints nothing of its own', async () => {
    const t = await show();
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });

  it('words the button in Czech', async () => {
    setActiveLanguage('cs');
    try {
      const t = await show();
      expect(textIn(t)).toContain('Použít tuto lokalitu');
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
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
  ] as const)('offers it at the foot of a site that is %s', async (_state, over, viewer) => {
    mockViewer.mockReturnValue(viewer);
    mockUseDiveSites.mockReturnValue(catalogueState([rock(over)]));
    const t = await show();
    const button = footer(t)?.queryAll((n) => n.props?.accessibilityRole === 'button') ?? [];
    expect(button.map((n) => n.props.accessibilityLabel)).toEqual(['Log a dive']);
    await fireEvent.press(button[0]!);
    expect((router.push as jest.Mock).mock.calls).toEqual([[{ pathname: '/dive/new', params: { site: 's1' } }]]);
  });

  // Reached from the picker by way of the map: the dive this would start lies unsaved underneath.
  it('offers nothing over a dive that is being filled in', async () => {
    mockUnder = [{ key: 'form', name: 'dive/new' }, { key: 'map', name: 'site/[id]/map' }];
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

  it('offers nothing while the catalogue is unread, or when the site is not in it', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
    expect(footer(await show())).toBeUndefined();
    await cleanup();
    mockUseDiveSites.mockReturnValue(catalogueState([]));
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

// ---------------------------------------------------------------------------------------
// The researched page (#93, spec 2026-12-04-site-page-design, *The page, top to bottom*)
// ---------------------------------------------------------------------------------------

const BALI: DiveRegion = {
  id: 'r-bali',
  name: 'Bali',
  countries: ['ID'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
};

/** A Liberty-like place: an OpenStreetMap wreck research verified, in Bali. */
const liberty = (over: Partial<DiveSite> = {}) =>
  rock({
    name: 'Liberty wreck',
    country: 'ID',
    regionId: 'r-bali',
    source: 'osm',
    research: 'verified',
    description: 'A cargo ship lying off a black-sand beach.',
    minDepthM: 5,
    maxDepthM: 30,
    siteTypes: ['wreck', 'reef'],
    waterBody: 'ocean',
    entry: ['shore'],
    suitableFor: 'advanced',
    wreckSunkYear: 1942,
    altNames: ['Liberty'],
    latitude: -8.27,
    longitude: 115.59,
    ...over,
  });

/** Its researched document as `site_details` returns it, read by the app's own parser. */
function libertyDetails(over: Record<string, unknown> = {}): SiteDetails {
  const details = parseSiteDetails({
    site_id: 's1',
    history: { text: 'Torpedoed in 1942 and beached here.', sources: [1, 2, 5] },
    highlights: [
      { text: 'A whole hull to swim along from the beach.', sources: [2, 3] },
      { text: 'Fish schools in the holds.', sources: [3] },
    ],
    hazards: [{ text: 'Surge over the entry stones.', sources: [4] }],
    conditions: {
      visibility_min_m: 10,
      visibility_max_m: 25,
      current: 'mild',
      best_months: [4, 5, 6, 7, 8, 9, 10],
      water_temp_min_c: 23,
      water_temp_max_c: 28,
    },
    variants: [
      { field: 'visibility_max_m', values: [{ value: 40, sources: [2] }, { value: 25, sources: [3] }] },
      { field: 'water_temp_max_c', values: [{ value: 29, sources: [2] }, { value: 28, sources: [3] }] },
      { field: 'min_depth_m', values: [{ value: 5, sources: [1] }, { value: 9, sources: [2] }] },
      { field: 'max_depth_m', values: [{ value: 28, sources: [3] }, { value: 35, sources: [4] }] },
    ],
    source_level: { text: 'Fine for any level; the deep stern wants experience.', sources: [2, 3] },
    notice_text: null,
    field_sources: {
      description: [1, 2, 3, 4],
      visibility_min_m: [2, 3],
      visibility_max_m: [2, 3],
      current: [3],
      best_months: [3],
      water_temp_min_c: [2, 3],
      water_temp_max_c: [2, 3],
      site_types: [2, 3, 4, 6, 7],
      entry: [2, 3, 4],
      water_body: [5],
      suitable_for: [2, 3, 4, 6],
      min_depth_m: [1, 2, 3, 4, 6],
      max_depth_m: [1, 2, 3, 4, 6],
      wreck_sunk_year: [1, 2, 5],
      alt_name: [1, 6],
    },
    sources: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      n,
      kind: 'article',
      url: `https://example.org/source-${n}`,
      title: `Source ${n}`,
      publisher: 'Example',
      read_at: '2026-12-01',
    })),
    researched_at: '2026-12-01T12:00:00.000Z',
    research_version: 1,
    updated_at: '2026-12-01T12:00:00.000Z',
    ...over,
  });
  if (details === null) throw new Error('the fixture is no document');
  return details;
}

const fresh = (details: SiteDetails | null): SiteDetailsState => ({ kind: 'fresh', details });

/** The strings drawn in one of the sheet's styles, in the page's order. */
function textsIn(t: RenderResult, style: keyof ReturnType<typeof makeStyles>): string[] {
  const wanted = makeStyles('light')[style];
  return allNodes(t)
    .filter((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(wanted))
    .map((n) => n.children.filter((c): c is string => typeof c === 'string').join(''));
}

function nodesIn(t: RenderResult, style: keyof ReturnType<typeof makeStyles>) {
  const wanted = makeStyles('light')[style];
  return allNodes(t).filter((n) => [n.props?.style].flat(5).includes(wanted));
}

/** The raised numbers after a text, as drawn. */
const refsIn = (t: RenderResult) => textsIn(t, 'sourceRefText');

describe('a researched place', () => {
  beforeEach(() => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseDiveRegions.mockReturnValue(regionsState([BALI]));
    mockUseSiteDetails.mockReturnValue(fresh(libertyDetails()));
  });

  it('asks for the document of the place it shows', async () => {
    await show();
    expect(mockUseSiteDetails).toHaveBeenCalledWith('s1');
  });

  it('puts its sections in the board’s order, each under its heading', async () => {
    mockUseDives.mockReturnValue(divesState([atKotelna({ siteName: 'Liberty wreck' })]));
    const lines = textIn(await show());
    const order = [
      'Liberty wreck',
      'Indonesia · Bali',
      '1 dive · deepest 18.2 m · 12 °C',
      'A cargo ship lying off a black-sand beach.',
      'Show on map',
      'Conditions',
      'What to expect',
      'Hazards',
      'The site',
      'History',
      'Your dives here · 1',
      'Sources',
    ];
    const at = order.map((line) => lines.indexOf(line));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('closes Conditions with one Sources line, the union of the rows it shows', async () => {
    const t = await show();
    const lines = textsIn(t, 'sectionSources');
    expect(lines[0]).toBe('Sources 2 · 3');
    // The Site section's line follows, after its note.
    expect(lines[1]).toBe('Sources 1 · 2 · 3 · 4 · 5 · 6 · 7');
    expect(lines).toHaveLength(2);
  });

  it('draws the conditions rows, each led by its glyph', async () => {
    const t = await show();
    expect(labelsIn(t)).toEqual(
      expect.arrayContaining(['Visibility', 'Current', 'Water', 'Suitable for', 'Site depth', 'Wreck', 'Other names']),
    );
    const lines = textIn(t);
    for (const value of ['10–25 m', 'Mild', '23–28 °C', 'Best months']) expect(lines).toContain(value);
    // Visibility, current, water and the months: four glyphs in the label's own muted ink.
    const led = nodesIn(t, 'detailLabelLed');
    expect(led).toHaveLength(4);
    for (const row of led) expect(row.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
  });

  it('draws the best months as a strip of twelve, the chosen ones in ink, named for a screen reader', async () => {
    const t = await show();
    expect(textsIn(t, 'monthStripInitial')).toHaveLength(12);
    expect(nodesIn(t, 'monthStripInitialOn')).toHaveLength(7);
    expect(nodesIn(t, 'monthStripBarOn')).toHaveLength(7);
    const strip = allNodes(t).find(
      (n) => n.props?.accessibilityLabel === 'April, May, June, July, August, September, October',
    );
    expect(strip).toBeDefined();
  });

  it('raises the description’s source numbers after it', async () => {
    const t = await show();
    const description = nodesIn(t, 'siteDescription')[0]!;
    expect(description.queryAll((n) => n.type === 'Text' && n.children.includes('1,2,3,4'))).toHaveLength(1);
    expect(description.props.accessibilityLabel).toBe('A cargo ship lying off a black-sand beach. sources 1, 2, 3, 4');
  });

  it('raises each highlight’s, hazard’s and the history’s own numbers', async () => {
    expect(refsIn(await show())).toEqual(['1,2,3,4', '2,3', '3', '4', '1,2,5']);
  });

  it('gives a disputed row its variants line, a site depth’s two ends apart', async () => {
    const t = await show();
    const lines = textsIn(t, 'variantLine');
    expect(lines).toContain('sources give 10–40 m');
    expect(lines).toContain('sources give 23–29 °C');
    expect(lines).toContain('sources give 5–9 m … 28–35 m');
    // Under the rows it is about.
    const text = textIn(t);
    expect(text.indexOf('sources give 5–9 m … 28–35 m')).toBe(text.indexOf('5–30 m') + 1);
  });

  it('names a disputed water body under the tiles, and lists a disputed wreck year under its row', async () => {
    mockUseSiteDetails.mockReturnValue(
      fresh(
        libertyDetails({
          variants: [
            { field: 'water_body', values: [{ value: 'ocean', sources: [5] }, { value: 'lake', sources: [6] }] },
            { field: 'wreck_sunk_year', values: [{ value: 1942, sources: [1] }, { value: 1943, sources: [5] }] },
          ],
        }),
      ),
    );
    const t = await show();
    expect(textsIn(t, 'tileVariantLine')).toEqual(['Water body: sources give Ocean, Lake']);
    const text = textIn(t);
    expect(text.indexOf('sources give 1942, 1943')).toBe(text.indexOf('sunk 1942') + 1);
  });

  it('says a site depth as its range and no Country row', async () => {
    const t = await show();
    expect(textIn(t)).toContain('5–30 m');
    expect(labelsIn(t)).not.toContain('Country');
  });

  it('puts the sources’ own wording under Suitable for', async () => {
    const t = await show();
    const text = textIn(t);
    const sentence = 'Fine for any level; the deep stern wants experience.';
    expect(text.indexOf(sentence)).toBe(text.indexOf('Advanced') + 1);
    expect(textsIn(t, 'variantLine')).toContain(sentence);
  });

  it('stands Suitable for with an empty value when only the sources word it', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty({ suitableFor: null })]));
    const t = await show();
    expect(labelsIn(t)).toContain('Suitable for');
    // The label, a value with nothing in it, and the sentence under it, in that row.
    const row = nodesIn(t, 'siteFactRow').find((node) =>
      node.queryAll((n) => n.type === 'Text').some((n) => n.children.includes('Suitable for')),
    )!;
    const value = row.queryAll((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(makeStyles('light').siteFactValue));
    expect(value).toHaveLength(1);
    expect(value[0]!.children.filter((c) => c !== '')).toEqual([]);
    const label = textIn(t).indexOf('Suitable for');
    expect(textIn(t)[label + 1]).toBe('Fine for any level; the deep stern wants experience.');
  });

  it('lists the numbered sources at the foot, then the credit', async () => {
    const t = await show();
    const rows = nodesIn(t, 'sourceRow');
    expect(rows).toHaveLength(7);
    expect(textsIn(t, 'sourceRowNumber')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(textsIn(t, 'sourceRowTitle')[0]).toBe('Source 1');
    expect(textsIn(t, 'sourceRowMeta')[0]).toBe('Example · read 1 Dec 2026');
    expect(textsIn(t, 'creditText')).toEqual([
      "Researched 1 Dec 2026 from 7 sources. The texts are Ponor's own words.",
      'Place data © OpenStreetMap contributors, ODbL.',
    ]);
  });

  it('opens a source with an address through openWebsite, and marks it so', async () => {
    const t = await show();
    const row = nodesIn(t, 'sourceRow')[1]!;
    expect(row.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
    await fireEvent.press(row);
    expect(mockOpenWebsite).toHaveBeenCalledWith('https://example.org/source-2');
  });

  it('draws a source with no address as a row that opens nothing and carries no ↗', async () => {
    const details = libertyDetails({
      sources: [{ n: 1, kind: 'diver', url: null, title: 'A diver’s correction', publisher: null, read_at: null }],
    });
    mockUseSiteDetails.mockReturnValue(fresh(details));
    const t = await show();
    const row = nodesIn(t, 'sourceRow')[0]!;
    expect(row.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(0);
    expect(row.props.accessibilityRole).toBeUndefined();
    await fireEvent.press(row);
    expect(mockOpenWebsite).not.toHaveBeenCalled();
  });

  it('opens the Sites directory on its region from the line under the name', async () => {
    const t = await show();
    const line = nodesIn(t, 'siteRegionLine')[0]!;
    expect(line.props.accessibilityRole).toBe('button');
    expect(line.props.accessibilityHint).toBe('Shows the dive sites in this region');
    // §0.5's floor through slop: the 26 pt line and its slop make 48.
    const { top, bottom } = line.props.hitSlop as { top: number; bottom: number };
    const box = makeStyles('light').siteRegionLine;
    const lineHeight = makeStyles('light').siteRegion.lineHeight as number;
    expect((box.paddingVertical as number) * 2 + lineHeight + top + bottom).toBeGreaterThanOrEqual(48);
    await fireEvent.press(line);
    expect(router.push).toHaveBeenCalledWith('/sites?region=r-bali');
  });

  it('adds the saved copy’s line to the credit when the page could not ask for a fresh one', async () => {
    mockUseSiteDetails.mockReturnValue({
      kind: 'copy',
      details: libertyDetails(),
      fetchedAt: '2026-12-04T12:00:00.000Z',
      offline: true,
    });
    const t = await show();
    expect(textsIn(t, 'creditText')).toEqual([
      "Researched 1 Dec 2026 from 7 sources. The texts are Ponor's own words.",
      'Place data © OpenStreetMap contributors, ODbL.',
      "Saved on this phone 4 Dec 2026 · couldn't be refreshed",
    ]);
    // The whole page is there, from the copy.
    expect(textIn(t)).toContain('Conditions');
    expect(refsIn(t)).toContain('1,2,3,4');
  });

  it('shows a copy while the fresh one is on its way, without the could-not-refresh line', async () => {
    mockUseSiteDetails.mockReturnValue({ kind: 'copy', details: libertyDetails(), fetchedAt: '2026-12-04T12:00:00.000Z', offline: false });
    const t = await show();
    expect(textIn(t)).toContain('Conditions');
    expect(textsIn(t, 'creditText')).toHaveLength(2);
  });

  it('never draws a number the list lacks, from a document of another build', async () => {
    mockUseSiteDetails.mockReturnValue(
      fresh(
        libertyDetails({
          field_sources: { description: [1, 9], current: [9], visibility_min_m: 'two' },
          highlights: [{ text: 'A hull.', sources: [8] }],
        }),
      ),
    );
    const t = await show();
    // The description keeps its 1 and loses the 9; the highlight's lone 8 draws nothing.
    expect(refsIn(t)).toEqual(['1', '4', '1,2,5']);
    // `current`'s only source is the missing 9, and a non-list is no field at all: no line points
    // at nothing, and the rows still stand.
    expect(textsIn(t, 'sectionSources')).toEqual([]);
    expect(textIn(t)).toContain('Mild');
  });

  it('paints nothing of its own, the glyphs and the month strip included', async () => {
    mockUseDives.mockReturnValue(divesState([atKotelna({ siteName: 'Liberty wreck' })]));
    expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
    await cleanup();
    expect(unexpectedGraphics(await render(<DiveSiteScreen />), 'light')).toEqual([]);
  });
});

describe('what other divers say (#43)', () => {
  const said = (over: Parameters<typeof placeReviews>[0]) => (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'ready', data: placeReviews(over), again: jest.fn() });
  const FIGURES = {
    visibilityM: { low: 8, high: 30, dives: 58 },
    visibility: null,
    current: { value: 1, dives: 61 },
    waterTempC: { low: 14, high: 26, dives: 74 },
    waterByMonth: [null, null, null, { average: 15.2, dives: 4 }, null, null, { average: 23.6, dives: 70 }, null, null, null, null, null],
  };

  it('stands after the hazards and before the site, and its figures inside Conditions under the sources’', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseDiveRegions.mockReturnValue(regionsState([BALI]));
    mockUseSiteDetails.mockReturnValue(fresh(libertyDetails({ variants: [{ field: 'visibility_max_m', values: [{ value: 40, sources: [2] }, { value: 25, sources: [3] }] }] })));
    said({ site: FIGURES, counts: { words: 1, stars: 0 }, reviews: [someonesReview()] });
    const t = await show();
    const lines = textIn(t);
    const at = ['Conditions', 'Water by month', 'Best months', 'What to expect', 'Hazards', 'Reviews · 1', 'The site'].map((line) => lines.indexOf(line));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The sources' own disagreement first, then the divers, each on its own line of the one note.
    expect(textsIn(t, 'variantLine')).toEqual(
      expect.arrayContaining([expect.stringMatching(/^sources give .*\ndivers: 8–30 m · 58 dives$/u), 'divers: mostly light · 61 dives', 'divers: 14–26 °C · 74 dives', '°C · 74 dives']),
    );
    expect(t.getByLabelText('April 15 °C, July 24 °C')).toBeTruthy();
  });

  it('makes the section from divers alone at a site research has not reached', async () => {
    said({ site: FIGURES });
    const t = await show();
    const lines = textIn(t);
    for (const line of ['Conditions', '8–30 m', 'from divers · 58 dives', 'Mostly light', '14–26 °C']) expect(lines).toContain(line);
    expect(textsIn(t, 'sectionSources')).toEqual([]);
    expect(lines).not.toContain('Reviews');
  });

  it('draws neither where there is nothing, or where nothing came', async () => {
    said({ site: NO_FIGURES });
    for (const line of ['Conditions', 'Reviews']) expect(textIn(await show())).not.toContain(line);
    await cleanup();
    (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', again: jest.fn() });
    for (const line of ['Conditions', 'Reviews']) expect(textIn(await show())).not.toContain(line);
  });

  it('says that what stood here was lost, when the read after a block failed', async () => {
    const again = jest.fn();
    (usePlaceReviews as jest.Mock).mockReturnValue({ kind: 'failed', lost: true, again });
    const t = await show();
    expect(textIn(t)).toContain('The reviews couldn’t be loaded.');
    await fireEvent.press(t.getByLabelText('Try again'));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('asks only about a place everybody sees', async () => {
    await show();
    expect(usePlaceReviews).toHaveBeenLastCalledWith('site', 's1');
    mockViewer.mockReturnValue(ME);
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ status: 'private', createdBy: 'u1' })]));
    await show();
    expect(usePlaceReviews).toHaveBeenLastCalledWith('site', undefined);
  });
});

describe('a place research has not reached', () => {
  const lom = () =>
    rock({ name: 'lom', country: 'CZ', regionId: 'r-cel', source: 'osm', waterBody: 'quarry', latitude: 49.9, longitude: 17.6 });

  it('is a short page: its line, the map, The site, and the OpenStreetMap credit alone', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([lom()]));
    mockUseDiveRegions.mockReturnValue(regionsState([{ ...BALI, id: 'r-cel', name: 'Central European Lakes and Quarries' }]));
    const t = await show();
    const lines = textIn(t);
    expect(lines).toContain('Czechia · Central European Lakes and Quarries');
    for (const heading of ['Conditions', 'What to expect', 'Hazards', 'History', 'Sources']) {
      expect(lines).not.toContain(heading);
    }
    expect(lines).toContain('The site');
    expect(textsIn(t, 'creditText')).toEqual(['Place data © OpenStreetMap contributors, ODbL.']);
    expect(lines).not.toContain('0 dives');
    expect(textsIn(t, 'quietLine')).toEqual([]);
  });
});

describe('the marks', () => {
  it('shows an unconfirmed place’s card with our own sentence, and no quiet line', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ research: 'unclear', source: 'osm' })]));
    mockUseSiteDetails.mockReturnValue({ kind: 'unavailable' });
    const t = await show();
    expect(textsIn(t, 'noticeCardTitle')).toEqual(['Unconfirmed place']);
    expect(textsIn(t, 'noticeCardText')).toEqual([
      "We couldn't confirm that divers dive at this exact spot. Check with a local centre before you go.",
    ]);
    expect(nodesIn(t, 'noticeCardBox')[0]!.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
    expect(textsIn(t, 'quietLine')).toEqual([]);
    expect(textsIn(t, 'creditText')).toEqual(['Place data © OpenStreetMap contributors, ODbL.']);
  });

  it('shows two cards for a grave that is also unconfirmed, the notice first', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ notice: 'sensitive', research: 'unclear' })]));
    mockUseSiteDetails.mockReturnValue(
      fresh(libertyDetails({ notice_text: { text: 'Crew members lie in the wreck.', sources: [2, 9] } })),
    );
    const t = await show();
    expect(textsIn(t, 'noticeCardTitle')).toEqual(['Grave or memorial', 'Unconfirmed place']);
    // The sentence with its own raised numbers — the 2 the list has, never the 9 it lacks.
    expect(textsIn(t, 'noticeCardText')[0]).toBe('Crew members lie in the wreck.');
    expect(refsIn(t)[0]).toBe('2');
    expect(textsIn(t, 'noticeCardText')[1]).toBe(
      "We couldn't confirm that divers dive at this exact spot. Check with a local centre before you go.",
    );
  });

  it('shows a prohibited place’s card with its name alone before the document arrives', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ notice: 'prohibited' })]));
    mockUseSiteDetails.mockReturnValue({ kind: 'loading' });
    const t = await show();
    expect(textsIn(t, 'noticeCardTitle')).toEqual(['Diving prohibited']);
    expect(textsIn(t, 'noticeCardText')).toEqual([]);
  });

  // §6: a notice word is stored and never checked; one this build does not know draws nothing
  // rather than a raw key on a card.
  it('draws no card for a notice word this build does not know', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ notice: 'closed' as never })]));
    const t = await show();
    expect(nodesIn(t, 'noticeCard')).toEqual([]);
    expect(textIn(t).join(' ')).not.toContain('site.mark');
  });

  it('puts the cards under the name and before the description', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ notice: 'prohibited', description: 'A lake shore.' })]));
    const lines = textIn(await show());
    expect(lines.indexOf('Diving prohibited')).toBeGreaterThan(lines.indexOf('Kotelna'));
    expect(lines.indexOf('Diving prohibited')).toBeLessThan(lines.indexOf('A lake shore.'));
  });
});

describe('before and without the document', () => {
  it('says the detail could not be loaded on a known place never opened whose fetch failed, and draws no numbers', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseSiteDetails.mockReturnValue({ kind: 'unavailable' });
    const t = await show();
    expect(textsIn(t, 'quietLine')).toEqual(["History, conditions and sources couldn't be loaded right now."]);
    expect(refsIn(t)).toEqual([]);
    expect(textsIn(t, 'sectionSources')).toEqual([]);
    expect(textsIn(t, 'variantLine')).toEqual([]);
    expect(textIn(t)).toContain('A cargo ship lying off a black-sand beach.');
    expect(textIn(t)).not.toContain('Conditions');
  });

  // A notice alone is detail known to exist (a banned place research calls no dive site, #93).
  it('says the detail could not be loaded on a notice-only place whose fetch failed', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ notice: 'prohibited', research: null })]));
    mockUseSiteDetails.mockReturnValue({ kind: 'unavailable' });
    const t = await show();
    expect(textsIn(t, 'quietLine')).toEqual(["History, conditions and sources couldn't be loaded right now."]);
    expect(textsIn(t, 'noticeCardTitle')).toEqual(['Diving prohibited']);
    expect(textsIn(t, 'noticeCardText')).toEqual([]);
  });

  it('says nothing while the document is on its way', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseSiteDetails.mockReturnValue({ kind: 'loading' });
    const t = await show();
    expect(textsIn(t, 'quietLine')).toEqual([]);
    for (const heading of ['Conditions', 'What to expect', 'Hazards', 'History', 'Sources']) {
      expect(textIn(t)).not.toContain(heading);
    }
    expect(refsIn(t)).toEqual([]);
  });

  it('says nothing about loading on a place not known to have detail', async () => {
    mockUseSiteDetails.mockReturnValue({ kind: 'unavailable' });
    expect(textsIn(await show(), 'quietLine')).toEqual([]);
  });
});

describe('a place a diver added on this phone', () => {
  it('has no credit, and a line under its name that opens nothing', async () => {
    mockUseDiveSites.mockReturnValue(
      catalogueState([rock({ dirty: true, country: 'CZ', regionId: null, source: null, maxDepthM: 12 })]),
    );
    const t = await show();
    expect(textsIn(t, 'creditText')).toEqual([]);
    const line = nodesIn(t, 'siteRegionLine')[0]!;
    expect(textIn(t)).toContain('Czechia');
    expect(line.props.accessibilityRole).toBeUndefined();
    await fireEvent.press(line);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('reads a region with no country alone, and opens the directory on it', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: null, regionId: 'r-red' })]));
    mockUseDiveRegions.mockReturnValue(regionsState([{ ...BALI, id: 'r-red', name: 'Red Sea', countries: ['EG'] }]));
    const t = await show();
    const line = nodesIn(t, 'siteRegionLine')[0]!;
    expect(textsIn(t, 'siteRegion')).toEqual(['Red Sea']);
    expect(line.props.accessibilityRole).toBe('button');
    await fireEvent.press(line);
    expect(router.push).toHaveBeenCalledWith('/sites?region=r-red');
  });

  it('draws no line under its name with neither a country nor a region', async () => {
    const t = await show();
    expect(nodesIn(t, 'siteRegionLine')).toEqual([]);
  });
});

describe('the diver’s dives here', () => {
  const three = () => [
    atKotelna({ id: 'd3', date: '2026-06-03', maxDepthM: 27.4 }),
    atKotelna({ id: 'd2', date: '2026-06-02', maxDepthM: 18.9 }),
    atKotelna({ id: 'd1', date: '2026-06-01', maxDepthM: 22.1 }),
  ];

  it('shows the two latest and a row to all of them from the third on', async () => {
    mockUseDives.mockReturnValue(divesState(three()));
    const t = await show();
    expect(textIn(t)).toContain('Your dives here · 3');
    expect(nodesIn(t, 'diveRow')).toHaveLength(2);
    expect(textIn(t)).toContain('27.4');
    expect(textIn(t)).not.toContain('22.1');
    const all = nodesIn(t, 'allRow')[0]!;
    expect(textsIn(t, 'allRowLabel')).toEqual(['All 3 dives here']);
    await fireEvent.press(all);
    expect(router.push).toHaveBeenCalledWith('/site/s1/dives');
  });

  it('has no such row for two', async () => {
    mockUseDives.mockReturnValue(divesState(three().slice(0, 2)));
    const t = await show();
    expect(nodesIn(t, 'diveRow')).toHaveLength(2);
    expect(nodesIn(t, 'allRow')).toEqual([]);
  });
});

describe('the researched page in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseDiveRegions.mockReturnValue(regionsState([BALI]));
    mockUseSiteDetails.mockReturnValue({ kind: 'copy', details: libertyDetails(), fetchedAt: '2026-12-04T12:00:00.000Z', offline: true });
  });
  afterEach(async () => {
    await cleanup();
    setActiveLanguage('en');
  });

  it('heads its sections and declines its counts in Czech', async () => {
    mockUseDives.mockReturnValue(
      divesState([atKotelna({ id: 'a' }), atKotelna({ id: 'b' }), atKotelna({ id: 'c' })]),
    );
    const t = await show();
    const lines = textIn(t);
    for (const line of ['Indonésie · Bali', 'Podmínky', 'Co vás čeká', 'Nebezpečí', 'Lokalita', 'Historie', 'Vaše ponory · 3', 'Zdroje', 'Voda', 'Nejlepší měsíce', 'Slabý']) {
      expect(lines).toContain(line);
    }
    expect(textsIn(t, 'allRowLabel')).toEqual(['Všechny 3 ponory tady']);
    expect(textsIn(t, 'sectionSources')[0]).toBe('Zdroje 2 · 3');
    expect(textsIn(t, 'variantLine')).toContain('zdroje uvádějí 5–9 m … 28–35 m');
    expect(textsIn(t, 'monthStripInitial')).toEqual(['L', 'Ú', 'B', 'D', 'K', 'Č', 'Č', 'S', 'Z', 'Ř', 'L', 'P']);
    expect(textsIn(t, 'creditText')).toEqual([
      'Prozkoumáno 1. 12. 2026 · 7 zdrojů. Texty jsou vlastními slovy Ponoru.',
      'Data o místě © přispěvatelé OpenStreetMap, ODbL.',
      'Uloženo v telefonu 4. 12. 2026 · nepodařilo se obnovit',
    ]);
  });

  it('says all of five or more in the other form', async () => {
    mockUseDives.mockReturnValue(divesState(['a', 'b', 'c', 'd', 'e'].map((id) => atKotelna({ id }))));
    expect(textsIn(await show(), 'allRowLabel')).toEqual(['Všech 5 ponorů tady']);
  });
});

// --- #54: where the place stands, sharing it, and the top row's word -------------------------

describe('a site’s state and the top row', () => {
  // Android reports no `onDismiss`, so the ⋯ sheet's rows act at once here; the iOS wait for the fade is
  // `PlaceTopWord.test.tsx`'s, which has the Modal mock that holds it back.
  let platform: { restore: () => void };
  beforeEach(() => {
    platform = jest.replaceProperty(Platform, 'OS', 'android');
  });
  afterEach(() => platform.restore());
  const mine = (over: Partial<DiveSite> = {}) =>
    rock({ createdBy: 'u1', status: 'private', latitude: 47.5, longitude: 8.1, ...over });
  const press = async (name: string) => fireEvent.press(screen.getByRole('button', { name }));

  it('shows an own site in review with its card and Edit', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveSites.mockReturnValue(catalogueState([mine({ status: 'pending' })]));
    await show();
    expect(screen.getByText('In review')).toBeTruthy();
    await press('Edit');
    expect(router.push).toHaveBeenCalledWith('/site/s1/edit');
    expect(screen.queryByRole('button', { name: 'Suggest a correction' })).toBeNull();
  });

  it('shows a public site Suggest a correction and no card', async () => {
    mockViewer.mockReturnValue(ME);
    await show();
    expect(screen.queryByText('In review')).toBeNull();
    expect(screen.queryByText('Only yours')).toBeNull();
    await press('More actions');
    expect(screen.getByRole('button', { name: 'Report this site' })).toBeTruthy();
    await press('Suggest a correction');
    expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
  });

  it('shows the sent line once, after a suggestion, and not on the next visit', async () => {
    mockViewer.mockReturnValue(ME);
    const sent = 'Suggestion sent. Thank you — you see your change now, everyone else once we accept it.';
    await show();
    expect(screen.queryByText(sent)).toBeNull();
    await cleanup();

    markSuggestionSent('s1', 'sent');
    await show();
    expect(screen.getByText(sent)).toBeTruthy();
    await cleanup();

    await show();
    expect(screen.queryByText(sent)).toBeNull();
    await cleanup();

    // A suggestion for another place is not this one's to say.
    markSuggestionSent('elsewhere', 'sent');
    await show();
    expect(screen.queryByText(sent)).toBeNull();
  });

  it('asks before sharing, then the card reads In review', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveSites.mockReturnValue(catalogueState([mine()]));
    const view = await show();
    expect(screen.getByText('Only yours')).toBeTruthy();
    await press('Share with the community');
    expect(mockSetSharing).not.toHaveBeenCalled();
    expect(screen.getByText(en.translation.newPlace.sharing.site.everyone)).toBeTruthy();
    // The sheet's action is the last button of that name: the card's own sits before the modal.
    await fireEvent.press(screen.getAllByRole('button', { name: 'Share with the community' }).at(-1)!);
    expect(mockSetSharing).toHaveBeenCalledWith(expect.anything(), 'site', 's1', 'pending');
    mockUseDiveSites.mockReturnValue(catalogueState([mine({ status: 'pending' })]));
    await view.rerender(<DiveSiteScreen />);
    expect(screen.getByText('In review')).toBeTruthy();
  });

  it('says in the sheet that a trusted diver’s site goes public on sync', async () => {
    mockViewer.mockReturnValue(ME);
    mockTrusted.mockReturnValue(true);
    mockUseDiveSites.mockReturnValue(catalogueState([mine()]));
    await show();
    await press('Share with the community');
    expect(screen.getByText(en.translation.newPlace.sharing.site.trusted)).toBeTruthy();
  });

  it('keeps Share quiet without a position and writes nothing', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveSites.mockReturnValue(catalogueState([mine({ latitude: null, longitude: null })]));
    await show();
    await press('Share with the community');
    expect(screen.getByText(en.translation.placeState.shareNeedsPosition.site)).toBeTruthy();
    expect(mockSetSharing).not.toHaveBeenCalled();
  });

  it('shows a declined site its note and no Share', async () => {
    mockViewer.mockReturnValue(ME);
    mockUseDiveSites.mockReturnValue(
      catalogueState([mine({ rejectedAt: '2026-12-01T00:00:00.000Z', rejectionNote: 'No water here.' })]),
    );
    await show();
    expect(screen.getByText('Not added to the community')).toBeTruthy();
    expect(screen.getByText('No water here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share with the community' })).toBeNull();
  });

  it('sends a guest who presses Share to the sign-in sheet', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([mine({ dirty: true })]));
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
    expect(router.push).toHaveBeenCalledWith('/site/s1/suggest');
    expect(screen.queryByRole('button', { name: 'Sign in or create an account' })).toBeNull();
  });

  it('opens the report page for a signed-in diver, and the sign-in sheet for a guest (#57)', async () => {
    mockViewer.mockReturnValue(ME);
    await show();
    await press('More actions');
    await press('Report this site');
    expect(router.push).toHaveBeenCalledWith('/site/s1/report');
  });

  it('a guest’s Report opens the sign-in sheet (#57)', async () => {
    await show();
    await press('More actions');
    await press('Report this site');
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText('Reports come from signed-in divers.')).toBeTruthy();
    await press('Sign in or create an account');
    expect(router.push).toHaveBeenCalledWith('/account');
  });
});

// --- #55: a line under each field that is the diver's (strip 3's pick A, strip 3b's pick A) ------

/**
 * The diver's version laid over `publicSite`, as the page's two reads hand it over: the overlaid row
 * (`useDiveSites`) and the place as held beside the version and its fields' states (`usePlaceVersion`)
 * — the real overlay and `fieldStates`, so a test cannot hand the page a state the app would not.
 */
function withVersion(version: OwnVersion | null, publicSite: DiveSite = liberty()) {
  mockUseDiveSites.mockReturnValue(catalogueState([overlaySite(publicSite, version)]));
  mockPlaceVersion.mockReturnValue({
    version,
    publicPlace: publicSite,
    states: version === null ? new Map() : fieldStates('site', publicSite, version, []),
    resolved: true,
  });
}

const mineOf = (fields: Record<string, unknown>, waiting: Record<string, string> = {}): OwnVersion => ({
  id: 's1',
  kind: 'site',
  fields,
  waiting,
});

/** The brief's version: a name, a description, the position, a way in, and a site depth waiting. */
const LIBERTY_MINE = mineOf(
  {
    name: 'Liberty, the stern',
    country: 'TL',
    description: 'Our own words: the stern lies deepest.',
    latitude: -8.27094,
    longitude: 115.59032,
    entry: ['boat'],
    max_depth_m: 18,
  },
  { max_depth_m: 'sg-1' },
);

const lineTexts = (t: RenderResult) => textsIn(t, 'ownVersionState');
const openLine = (name: string) => fireEvent.press(screen.getByRole('button', { name: `${name}, Public version` }));

describe('the diver’s own version on the page', () => {
  beforeEach(() => {
    mockUseDiveRegions.mockReturnValue(regionsState([BALI]));
    mockUseSiteDetails.mockReturnValue(fresh(libertyDetails()));
  });

  it('each field that is the diver’s has its line where it is drawn', async () => {
    withVersion(LIBERTY_MINE);
    const t = await show();
    const lines = textIn(t);
    const after = (text: string) => lines[lines.indexOf(text) + 1];
    // The name under the name, in the head.
    expect(after('Liberty, the stern')).toBe('yours');
    // The country under the region line, named.
    expect(after('Timor-Leste · Bali')).toBe('Country · yours');
    // The description under its paragraph.
    expect(after('Our own words: the stern lies deepest.')).toBe('yours');
    // The position under Show on map.
    expect(after('-8.27094, 115.59032')).toBe('your position');
    // The ways in under the tiles, named, before the first row.
    expect(lines.indexOf('Entry · yours')).toBeGreaterThan(lines.lastIndexOf('Boat'));
    expect(lines.indexOf('Entry · yours')).toBeLessThan(lines.indexOf('Suitable for'));
    // Inside the fact row, under its value: the diver's site depth, waiting for approval.
    expect(after('5–18 m')).toBe('yours · waiting for approval');
    // …the line right after the row's own box, before the next row: the row's next sibling.
    const depthRow = nodesIn(t, 'siteFactRow').find(
      (node) => node.type === 'View' && node.queryAll((n) => n.type === 'Text').some((n) => n.children.includes('Site depth')),
    )!;
    const siblings = depthRow.parent!.children.filter((child) => typeof child !== 'string');
    const next = siblings[siblings.indexOf(depthRow) + 1];
    expect(typeof next === 'string' ? undefined : [next?.props.style].flat(5)).toContain(makeStyles('light').ownVersionLine);
    expect(typeof next === 'string' ? [] : next!.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toContain(
      'yours · waiting for approval',
    );
    expect(lineTexts(t)).toEqual([
      'yours',
      'Country · yours',
      'yours',
      'your position',
      'Entry · yours',
      'yours · waiting for approval',
    ]);
  });

  it('gives every field the diver can make theirs a line, each in its place', async () => {
    const publicSite = liberty({ salinity: 'salt', altitudeM: 0, wreckName: 'USAT Liberty' });
    withVersion(
      mineOf({
        name: 'Liberty, the stern',
        country: 'TL',
        salinity: 'fresh',
        water_body: 'lake',
        entry: ['boat'],
        max_depth_m: 18,
        altitude_m: 12,
        site_types: ['reef'],
        suitable_for: 'open_water',
        alt_names: ['The Liberty'],
        description: 'Our own words.',
        wreck_name: 'Liberty',
        wreck_sunk_year: 1943,
        latitude: -8.27094,
        longitude: 115.59032,
      }),
      publicSite,
    );
    const t = await show();
    expect(lineTexts(t)).toEqual([
      'yours',
      'Country · yours',
      'yours',
      'your position',
      'Site type · yours',
      'Water body · yours',
      'Entry · yours',
      'yours',
      'yours',
      'yours',
      'Wreck name · yours',
      'Year sunk · yours',
      'yours',
      'yours',
    ]);
  });

  // The final review of #55: a version holding a value its field cannot hold (a hand-written row, another
  // build's) once crashed the page. Such a value reads public, with no line.
  it('a value that does not fit its field reads public, with no line', async () => {
    withVersion(mineOf({ country: 5, alt_names: null, entry: 'boat', name: 'Liberty, the stern' }));
    const t = await show();
    expect(textIn(t)).toContain('Indonesia · Bali');
    expect(textIn(t)).toContain('Liberty');
    expect(lineTexts(t)).toEqual(['yours']);
  });

  // A later sibling's slop wins where it overlaps an earlier control's (review of Task 12): a line
  // straight under the region line or *Show on map* takes nothing above it; elsewhere it is even.
  it('leaves the control above a line its whole target', async () => {
    withVersion(LIBERTY_MINE);
    await show();
    const slopOf = (name: string) => screen.getByRole('button', { name: `${name}, Public version` }).props.hitSlop;
    expect(slopOf('Country: yours')).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    expect(slopOf('Position: your position')).toEqual(OWN_VERSION_HIT_SLOP_UNDER_CONTROL);
    expect(slopOf('Name: yours')).toEqual(OWN_VERSION_HIT_SLOP);
    expect(slopOf('Site depth: yours · waiting for approval')).toEqual(OWN_VERSION_HIT_SLOP);
    await cleanup();
    // With no region the line under the name is only words, and the country's line is even.
    mockUseDiveRegions.mockReturnValue(regionsState([]));
    await show();
    expect(slopOf('Country: yours')).toEqual(OWN_VERSION_HIT_SLOP);
  });

  // The owner's call of 2026-12-09: an emptied description is *(hidden)* in the paragraph's place, so its
  // line stands under that, never straight under the region line — and its slop is even.
  it('an emptied description’s line stands under its placeholder, its slop even', async () => {
    const slopOf = (name: string) => screen.getByRole('button', { name: `${name}, Public version` }).props.hitSlop;
    withVersion(mineOf({ description: '' }));
    const t = await show();
    const lines = textIn(t);
    // The figures stand between the two since #267.
    expect(lines.indexOf('(hidden)')).toBeGreaterThan(lines.indexOf('Indonesia · Bali'));
    expect(lines[lines.indexOf('(hidden)') - 1]).not.toBe('Indonesia · Bali');
    expect(slopOf('Description: yours')).toEqual(OWN_VERSION_HIT_SLOP);
  });

  it('Public version opens the public value; the position adds its distance', async () => {
    withVersion(LIBERTY_MINE);
    const t = await show();
    await openLine('Name: yours');
    await openLine('Country: yours');
    await openLine('Description: yours');
    await openLine('Position: your position');
    await openLine('Entry: yours');
    await openLine('Site depth: yours · waiting for approval');
    expect(textsIn(t, 'ownVersionPublic')).toEqual([
      'public Liberty wreck',
      'public Indonesia',
      'public A cargo ship lying off a black-sand beach.',
      'public -8.27000, 115.59000 · 110 m away',
      'public Shore',
      'public 5–30 m',
    ]);
  });

  it('says — for a field the public place has none of', async () => {
    withVersion(mineOf({ altitude_m: 12 }));
    const t = await show();
    await openLine('Altitude: yours');
    expect(textsIn(t, 'ownVersionPublic')).toEqual(['public —']);
  });

  it('an overwritten field offers Use the public version, a waiting one does not', async () => {
    withVersion(LIBERTY_MINE);
    await show();
    await openLine('Site depth: yours · waiting for approval');
    expect(screen.queryByRole('button', { name: 'Use the public version' })).toBeNull();
    await openLine('Entry: yours');
    expect(screen.getAllByRole('button', { name: 'Use the public version' })).toHaveLength(1);
  });

  it('Use the public version drops the field and the line goes', async () => {
    withVersion(LIBERTY_MINE);
    const view = await show();
    await openLine('Entry: yours');
    await fireEvent.press(screen.getByRole('button', { name: 'Use the public version' }));
    expect(mockDropOwnField).toHaveBeenCalledWith(expect.anything(), 'site', 's1', 'entry');
    // The live read answers with the version as written.
    const { entry: _entry, ...rest } = LIBERTY_MINE.fields;
    withVersion(mineOf(rest, LIBERTY_MINE.waiting));
    await view.rerender(<DiveSiteScreen />);
    expect(lineTexts(view)).not.toContain('Entry · yours');
    expect(textIn(view)).toContain('Shore');

    // The position goes as a pair.
    await openLine('Position: your position');
    await fireEvent.press(screen.getByRole('button', { name: 'Use the public version' }));
    expect(mockDropOwnField).toHaveBeenLastCalledWith(expect.anything(), 'site', 's1', 'position');
  });

  // The owner's call of 2026-12-09: a field the diver emptied keeps its row — its label, *(hidden)* in
  // muted ink where the value would be — and the ordinary line under it, on the row's own rule.
  it('a field the diver emptied keeps its row, (hidden) in its value’s place, and its line under it', async () => {
    withVersion(mineOf({ description: null, alt_names: [], suitable_for: null }));
    const t = await show();
    const lines = textIn(t);
    const styles = makeStyles('light');
    // The description: *(hidden)* in the paragraph's place, under the head and above the map, its line under it.
    expect(nodesIn(t, 'siteDescription')).toHaveLength(0);
    expect(textsIn(t, 'descriptionHidden')).toEqual(['(hidden)']);
    const placeholder = lines.indexOf('(hidden)');
    expect(placeholder).toBeGreaterThan(lines.indexOf('Indonesia · Bali'));
    expect(placeholder).toBeLessThan(lines.indexOf('Show on map'));
    expect(lines[placeholder + 1]).toBe('yours');
    expect(screen.getByLabelText('Description, hidden')).toBeTruthy();
    // The rows stay in The site, in its order, each its label and *(hidden)*, muted, and its line under it.
    expect(labelsIn(t)).toEqual(expect.arrayContaining(['Suitable for', 'Other names']));
    expect(textsIn(t, 'factHiddenValue')).toEqual(['(hidden)', '(hidden)']);
    expect(lines[lines.indexOf('Suitable for') + 1]).toBe('(hidden)');
    expect(lines[lines.indexOf('Suitable for') + 2]).toBe('yours');
    expect(lines.indexOf('Suitable for')).toBeGreaterThan(lines.indexOf('The site'));
    expect(lineTexts(t)).toEqual(['yours', 'yours', 'yours']);
    // A row of its own, on the row's own rule, heard as one thing — and its line the row's next sibling.
    const row = nodesIn(t, 'siteFactRow').find((node) => node.type === 'View' && node.props.accessibilityLabel === 'Suitable for, hidden')!;
    expect(row).toBeDefined();
    expect(screen.getByLabelText('Other names, hidden')).toBeTruthy();
    const siblings = row.parent!.children.filter((child) => typeof child !== 'string');
    const next = siblings[siblings.indexOf(row) + 1];
    expect(typeof next === 'string' ? undefined : [next?.props.style].flat(5)).toContain(styles.ownVersionLine);
    // Not a control: the only presses are the lines'.
    expect(row.props.onPress).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Suitable for: yours, Public version' }).props.hitSlop).toEqual(OWN_VERSION_HIT_SLOP);
    // Its line opens the public value and offers it back.
    await openLine('Description: yours');
    await openLine('Suitable for: yours');
    expect(textsIn(t, 'ownVersionPublic')).toEqual(['public A cargo ship lying off a black-sand beach.', 'public Advanced']);
    expect(screen.getAllByRole('button', { name: 'Use the public version' })).toHaveLength(2);
  });

  it('a wreck emptied in both fields keeps its row, with both fields’ named lines', async () => {
    withVersion(mineOf({ wreck_name: '', wreck_sunk_year: null }), liberty({ wreckName: 'USAT Liberty' }));
    const t = await show();
    const lines = textIn(t);
    expect(screen.getByLabelText('Wreck, hidden')).toBeTruthy();
    // The row's label (the last *Wreck*: the first is the site type's tile), then each field's line.
    const wreck = lines.lastIndexOf('Wreck');
    expect(lines.slice(wreck, wreck + 2)).toEqual(['Wreck', '(hidden)']);
    expect(lineTexts(t)).toEqual(['Wreck name · yours', 'Year sunk · yours']);
    expect(lines.indexOf('Wreck name · yours')).toBe(wreck + 2);
  });

  it('keeps The site for a field emptied when nothing else is left in it', async () => {
    withVersion(mineOf({ entry: [] }), rock({ entry: ['shore'] }));
    const t = await show();
    expect(textIn(t)).toContain('The site');
    expect(lineTexts(t)).toEqual(['Entry · yours']);
  });

  it('draws no line for a field the page does not draw for another reason', async () => {
    // A pin no map can show: the overlay takes the pair, the page draws no card, and so no line.
    withVersion(mineOf({ latitude: 200, longitude: 115.59 }));
    const t = await show();
    expect(textIn(t)).not.toContain('Show on map');
    expect(lineTexts(t)).toEqual([]);
  });

  it('a field equal to the public value has no line', async () => {
    withVersion(mineOf({ name: ' Liberty wreck ', entry: ['shore'], max_depth_m: 30 }));
    const t = await show();
    expect(lineTexts(t)).toEqual([]);
    expect(screen.queryByRole('button', { name: /Public version/ })).toBeNull();
  });

  it('a field that is yours shows no source numbers, no sources give …, no sources’ wording, and leaves the section’s Sources line', async () => {
    withVersion(
      mineOf({
        description: 'Our own words.',
        site_types: ['reef'],
        entry: ['boat'],
        suitable_for: 'open_water',
        max_depth_m: 18,
        wreck_sunk_year: 1943,
        alt_names: ['The Liberty'],
      }),
    );
    const t = await show();
    // No numbers after the diver's description; the other texts keep theirs.
    const description = nodesIn(t, 'siteDescription')[0]!;
    expect(description.props.accessibilityLabel ?? 'Our own words.').toBe('Our own words.');
    expect(refsIn(t)).toEqual(['2,3', '3', '4', '1,2,5']);
    // No *sources give …* under the diver's site depth; Conditions keep theirs.
    const variants = textsIn(t, 'variantLine');
    expect(variants).not.toContain('sources give 5–9 m … 28–35 m');
    expect(variants).toContain('sources give 10–40 m');
    // No sources' wording under the diver's Suitable for.
    expect(textIn(t)).not.toContain('Fine for any level; the deep stern wants experience.');
    // The Site's Sources line keeps only the water body's.
    expect(textsIn(t, 'sectionSources')).toEqual(['Sources 2 · 3', 'Sources 5']);
  });

  describe('a disputed water body and wreck year', () => {
    beforeEach(() => {
      mockUseSiteDetails.mockReturnValue(
        fresh(
          libertyDetails({
            variants: [
              { field: 'water_body', values: [{ value: 'ocean', sources: [5] }, { value: 'lake', sources: [6] }] },
              { field: 'wreck_sunk_year', values: [{ value: 1942, sources: [1] }, { value: 1943, sources: [5] }] },
            ],
          }),
        ),
      );
    });

    it('drops the water body’s line for the diver’s, and keeps the public year’s marks under their own wreck name', async () => {
      withVersion(mineOf({ water_body: 'lake', wreck_name: 'USAT Liberty' }));
      const t = await show();
      expect(textsIn(t, 'tileVariantLine')).toEqual([]);
      // Research says nothing of the name: the year it describes keeps its *sources give …* in the row,
      // and the name's line follows it.
      const lines = textIn(t);
      expect(lines.indexOf('sources give 1942, 1943')).toBe(lines.indexOf('USAT Liberty · sunk 1942') + 1);
      expect(lines.indexOf('Wreck name · yours')).toBe(lines.indexOf('sources give 1942, 1943') + 1);
      // …and its numbers stay on the Sources line (5 is the year's; the water body's 5 went with it).
      expect(textsIn(t, 'sectionSources')[1]).toBe('Sources 1 · 2 · 3 · 4 · 5 · 6 · 7');
    });

    it('drops the year’s sources give … and its numbers when the year is the diver’s', async () => {
      withVersion(mineOf({ water_body: 'lake', wreck_sunk_year: 1943 }));
      const t = await show();
      expect(textIn(t)).not.toContain('sources give 1942, 1943');
      expect(textsIn(t, 'sectionSources')[1]).toBe('Sources 1 · 2 · 3 · 4 · 6 · 7');
    });
  });

  it('says nothing of research beside a field until the diver’s version is read', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockPlaceVersion.mockReturnValue({ version: null, publicPlace: null, states: new Map(), resolved: false });
    const t = await show();
    const description = nodesIn(t, 'siteDescription')[0]!;
    expect(description.queryAll((n) => n.type === 'Text' && n.children.includes('1,2,3,4'))).toHaveLength(0);
    expect(textsIn(t, 'sectionSources')).toEqual(['Sources 2 · 3']);
    expect(lineTexts(t)).toEqual([]);
  });

  it('back from the Suggest page the sent line says sent or saved', async () => {
    withVersion(LIBERTY_MINE);
    markSuggestionSent('s1', 'saved');
    await show();
    expect(screen.getByText('Saved for you. Everyone else still sees the site as it was.')).toBeTruthy();
    // The lines already show under it.
    expect(screen.getByText('Entry · yours')).toBeTruthy();
    await cleanup();

    markSuggestionSent('s1', 'sent');
    await show();
    expect(
      screen.getByText('Suggestion sent. Thank you — you see your change now, everyone else once we accept it.'),
    ).toBeTruthy();
  });

  it('no line on a place with no version', async () => {
    withVersion(null);
    const t = await show();
    expect(lineTexts(t)).toEqual([]);
    expect(nodesIn(t, 'ownVersionLine')).toHaveLength(0);
    // Research's marks stand as #93 drew them.
    expect(refsIn(t)).toEqual(['1,2,3,4', '2,3', '3', '4', '1,2,5']);
  });

  it('paints nothing of its own, every line opened', async () => {
    withVersion(LIBERTY_MINE);
    const t = await show();
    await openLine('Entry: yours');
    await openLine('Site depth: yours · waiting for approval');
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });

  describe('in Czech', () => {
    beforeEach(() => setActiveLanguage('cs'));
    afterEach(async () => {
      await cleanup();
      setActiveLanguage('en');
    });

    it('words the lines in Czech', async () => {
      withVersion(LIBERTY_MINE);
      const t = await show();
      expect(lineTexts(t)).toEqual([
        'vaše verze',
        'Země · vaše verze',
        'vaše verze',
        'vaše poloha',
        'Vstup · vaše verze',
        'vaše verze · čeká na schválení',
      ]);
      await fireEvent.press(screen.getByRole('button', { name: 'Poloha: vaše poloha, Veřejná verze' }));
      expect(textsIn(t, 'ownVersionPublic')).toEqual(['veřejně -8.27000, 115.59000 · 110 m odtud']);
      expect(screen.getByRole('button', { name: 'Použít veřejnou verzi' })).toBeTruthy();
    });
  });
});

// --- What a press does, said before it (#5) -------------------------------------------------

describe('the marks on a site’s page (#5)', () => {
  const marksIn = (node: Parameters<typeof within>[0], id: string) =>
    within(node).queryAllByTestId(id, { includeHiddenElements: true });
  /** Hold it the way a thumb does, then read the style React Native resolved for the held state. */
  const held = async (t: RenderResult, pick: () => ReturnType<typeof allNodes>[number]) => {
    await fireEvent(pick(), 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    return StyleSheet.flatten(pick().props.style as never) as Record<string, unknown>;
  };
  const three = () => [
    atKotelna({ id: 'd3', date: '2026-06-03' }),
    atKotelna({ id: 'd2', date: '2026-06-02' }),
    atKotelna({ id: 'd1', date: '2026-06-01' }),
  ];

  it('ends the region line in a line-size › when it has a region', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([liberty()]));
    mockUseDiveRegions.mockReturnValue(regionsState([BALI]));
    const t = await show();
    const line = nodesIn(t, 'siteRegionLine')[0]!;
    expect(marksIn(line, 'row-mark-page')).toHaveLength(1);
    expect(marksIn(line, 'row-mark-out')).toHaveLength(0);
  });

  it('leaves a region line without a region unmarked', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ country: 'CZ', regionId: null })]));
    const t = await show();
    const line = nodesIn(t, 'siteRegionLine')[0]!;
    expect(line).toBeDefined();
    expect(marksIn(line, 'row-mark-page')).toHaveLength(0);
  });

  it('ends All N dives here in ›', async () => {
    mockUseDives.mockReturnValue(divesState(three()));
    const t = await show();
    expect(marksIn(nodesIn(t, 'allRow')[0]!, 'row-mark-page')).toHaveLength(1);
  });

  it('leaves the site’s own dive rows unmarked', async () => {
    mockUseDives.mockReturnValue(divesState(three()));
    const t = await show();
    for (const row of nodesIn(t, 'diveRow')) expect(marksIn(row, 'row-mark-page')).toHaveLength(0);
  });

  it('fills a held row with surface and dims a held ⋯', async () => {
    mockUseDives.mockReturnValue(divesState(three()));
    const t = await show();
    expect((await held(t, () => nodesIn(t, 'allRow')[0]!)).backgroundColor).toBe(themeFor('light').surface);
    // A public site's top word is the ⋯ since #57; it dims as a bare glyph.
    expect((await held(t, () => nodesIn(t, 'detailMore')[0]!)).opacity).toBe(0.7);
  });
});

/** #267, board b267. What the picture itself draws is `PicturePage.test.tsx`'s. */
describe('the place’s own picture and figures', () => {
  const PICTURE = { file: 'teti.webp', width: 1320, height: 1152, top: 370, preview: null, kind: 'photo', year: 1930, author: 'A. Photographer', licence: 'CC BY 4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Teti.jpg' };

  it('puts the picture and its credit over the name, and opens whose it is', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ pictures: [PICTURE] })]));
    const t = await show();
    const lines = textIn(t);
    expect(lines.indexOf('1930 · A. Photographer · CC BY 4.0')).toBeLessThan(lines.indexOf('Kotelna'));
    await fireEvent.press(screen.getByLabelText('Picture of Kotelna. 1930 · A. Photographer · CC BY 4.0'));
    expect(textIn(t)).toContain('Wikimedia Commons');
  });

  it('has the bar’s words light over it in the light theme too, and in the page’s ink without it', async () => {
    const back = (tree: RenderResult) => StyleSheet.flatten(tree.root!.queryAll((n) => n.type === 'Text' && n.children[0] === '‹ Back')[0]!.props.style).color;
    // A phone: in a wider window the picture is a card under a bar of the page's own.
    const layout = jest.spyOn(wideLayout, 'useWindowLayout').mockReturnValue({ wide: false, rail: 'none', pane: 393 });
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ pictures: [PICTURE] })]));
    expect(back(await show())).toBe(themeFor('dark').fg);
    mockUseDiveSites.mockReturnValue(catalogueState([rock()]));
    expect(back(await show())).toBe(themeFor('light').fgMuted);
    layout.mockRestore();
  });

  it('has no frame and no credit at a place without a picture', async () => {
    const t = await show();
    expect(screen.queryByLabelText(/^Picture of/)).toBeNull();
    expect(textIn(t)).toContain('Kotelna');
  });

  it('says the figures under the name and before the description', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ minDepthM: 16, maxDepthM: 30, wreckSunkYear: 1911, entry: ['boat'], description: 'A wreck on sand.' })]));
    const lines = textIn(await show());
    const at = ['Kotelna', '16–30', '1911', 'Boat', 'A wreck on sand.'].map((line) => lines.indexOf(line));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
  });
});

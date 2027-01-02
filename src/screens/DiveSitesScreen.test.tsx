import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, within, type RenderResult } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload } from '../cloud/catalogueDownload';
import { searchSites } from '../cloud/searchSites';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { applyPulledDiveSites } from '../db/catalogue';
import { useDiveRegions, type DiveRegionListState } from '../db/useDiveRegions';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { assignDiveNumbers } from '../domain/diveNumber';
import { dive } from '../domain/diveFixture';
import { catalogueUnreadable } from '../domain/logbook';
import { type Dive, type DiveRegion, type DiveSite } from '../domain/types';
import { setActiveLanguage } from '../i18n';
import { unnamedSite } from '../format/display';
import { LIVE_SEARCH_DELAY_MS } from '../hooks/useCatalogueSupplement';
import { countedLogbook } from '../testing/countedLogbook';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import DiveSitesScreen from './DiveSitesScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn() }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));
// The two halves of the online supplement, mocked at their own seams: the RPC client (whose own
// suite proves what it asks and what it refuses) and the catalogue write (whose rule —
// `applyPulledRows`, clean and only where it may safely replace — is db/dirty.ts's). What is left
// for this file to state is that this screen wires the one to the other, through the hook the
// centres directory shares.
// How the first download is going, and the engine the notice asks: each has a suite of its own.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
jest.mock('../cloud/searchSites', () => ({ searchSites: jest.fn(async () => []) }));
jest.mock('../db/catalogue', () => ({ applyPulledDiveSites: jest.fn(async () => []) }));
// `db/client` is a native module (expo-sqlite) and `cloud/supabase` builds a real client with a
// token-refresh timer; neither is anything this screen decides, and both are only ever handed on
// to the two mocks above.
jest.mock('../db/client', () => ({ db: {} }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));

const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockDownload = useCatalogueDownload as jest.MockedFunction<typeof useCatalogueDownload>;
const mockUseDiveRegions = useDiveRegions as jest.MockedFunction<typeof useDiveRegions>;
const mockParams = useLocalSearchParams as jest.MockedFunction<typeof useLocalSearchParams>;
const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;
const mockUseAuthSession = useAuthSession as jest.MockedFunction<typeof useAuthSession>;
const mockSearchSites = searchSites as jest.MockedFunction<typeof searchSites>;
const mockApply = applyPulledDiveSites as jest.MockedFunction<typeof applyPulledDiveSites>;

/** A site in the barest shape §5 allows: a name and nothing else. Everything richer is opted into
 * by the test that is about it. */
let seq = 0;
const rock = (over: Partial<DiveSite> = {}): DiveSite => ({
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

function catalogueState(sites: DiveSite[], over: Partial<DiveSiteListState> = {}): DiveSiteListState {
  return { sites, resolved: true, error: undefined, ...over };
}

const region = (id: string, name: string): DiveRegion => ({
  id,
  name,
  countries: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
});
const RED_SEA = region('r-red', 'Red Sea');
const BALI = region('r-bali', 'Bali');

function regionsState(regions: DiveRegion[], over: Partial<DiveRegionListState> = {}): DiveRegionListState {
  return { regions, byId: new Map(regions.map((r) => [r.id, r])), resolved: true, error: undefined, ...over };
}

function divesState(dives: Dive[], over: Partial<DiveListState> = {}): DiveListState {
  return { dives, numbers: assignDiveNumbers(dives, 0), resolved: true, error: undefined, settingsError: undefined, ...over };
}

beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  mockDownload.mockReturnValue('done');
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  mockUseDiveRegions.mockReturnValue(regionsState([RED_SEA, BALI]));
  mockParams.mockReturnValue({});
  (router.setParams as jest.Mock).mockClear();
  mockUseDives.mockReturnValue(divesState([]));
  mockUseUnitSystem.mockReturnValue('metric');
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  mockSearchSites.mockResolvedValue([]);
  mockSearchSites.mockClear();
  (syncEngine.request as jest.Mock).mockClear();
  mockApply.mockClear();
  (router.push as jest.Mock).mockClear();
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
  if (node === undefined) throw new Error(`the sites directory rendered nothing labelled ${label}`);
  return node;
}

/** The rows a diver would read, top to bottom — the names, in the order they are drawn. */
function rowNames(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => typeof n.props?.accessibilityLabel === 'string' && String(n.props.accessibilityLabel).startsWith('Open '))
    .map((n) => String(n.props.accessibilityLabel).slice('Open '.length));
}

const show = () => render(<DiveSitesScreen />);

/** Types into the field the way a diver does — through the real `TextInput`, which is the
 * responder gate a device consults. */
async function type(t: RenderResult, text: string) {
  await fireEvent.changeText(labelled(t, 'Search sites'), text);
}

// --- The directory itself ---------------------------------------------------------------------

/**
 * **It opens on the whole catalogue**, which is the one behavioural difference from
 * `SearchScreen`: that screen clears its list on arrival because the list it would otherwise show
 * is the logbook the diver has just left.
 */
it('opens on every site the device holds, in a stable order', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([rock({ name: 'Železná' }), rock({ name: 'divoká šárka' }), rock({ name: 'Kotelna' })]),
  );
  const t = await show();
  expect(rowNames(t)).toEqual(['divoká šárka', 'Kotelna', 'Železná']);
  expect(textIn(t)).toContain('3 sites');
});

/**
 * **The row's second line is the catalogue's five facts and the diver's own count** — the axis on
 * which this directory differs from the centres one, because §6 gives a site four facts a centre
 * does not have. `formatSiteRow` owns the words.
 */
it('says what the catalogue knows and how many dives the diver has there', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      rock({ id: 's-kot', name: 'Kotelna', country: 'CZ', entry: ['shore'], salinity: 'fresh', waterBody: 'quarry', maxDepthM: 42 }),
    ]),
  );
  // A logbook with dives that are NOT this site's in it, deliberately: a row counting
  // `dives.length` would read "4 dives" and satisfy any fixture where every dive was this site's.
  // Two belong (one paired, one named by hand) and two do not.
  mockUseDives.mockReturnValue(
    divesState([
      dive({ siteId: 's-kot', siteName: 'Kotelna' }),
      dive({ siteName: 'kotelna' }),
      dive({ siteName: 'Divoká Šárka' }),
      dive({ centerName: 'Kotelna' }),
    ]),
  );
  expect(textIn(await show())).toContain('CZ · Shore · Fresh · Quarry · 42.0 m · 2 dives');
});

/**
 * **The logbook is read once, however many rows are drawn and whatever is typed** (#184). Each row
 * used to walk the whole logbook, again on every keystroke: with 500 dives paired by name that was
 * most of the time the list took to answer a letter.
 */
it('reads the logbook once for all its rows, and not again as the diver types', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState(Array.from({ length: 8 }, (_, i) => rock({ name: `Reef ${i}` }))));
  const { dives, reads } = countedLogbook('site', 20);
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  expect(rowNames(t)).toHaveLength(8);
  expect(reads()).toBe(20);

  await type(t, 'r');
  await type(t, 're');
  expect(rowNames(t)).toHaveLength(8);
  expect(reads()).toBe(20);
});

// A changed logbook arrives as a new array, and the counts must be that one's.
it('counts a dive logged or synced while the directory is open', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ id: 's-kot', name: 'Kotelna', country: 'CZ' })]));
  const first = dive({ siteId: 's-kot' });
  mockUseDives.mockReturnValue(divesState([first]));
  const t = await show();
  expect(textIn(t)).toContain('CZ · 1 dive');

  mockUseDives.mockReturnValue(divesState([dive({ siteName: 'kotelna' }), first]));
  await t.rerender(<DiveSitesScreen />);
  expect(textIn(t)).toContain('CZ · 2 dives');
});

it('reads the row in the diver’s own units', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ maxDepthM: 42 })]));
  expect(textIn(await show())).toContain('138 ft');
});

/**
 * **A site the diver has never dived shows no count**, which is the standing rule of
 * `format/display.ts` doing real work: most rows in a community catalogue are places this diver
 * has never been, and a column of `0 dives` would say the same nothing on every row.
 */
it('draws no second line at all for a site with nothing behind either half', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna' })]));
  const text = textIn(await show());
  expect(text).toContain('Kotelna');
  expect(text).not.toContain('0 dives');
});

it('calls an unnamed site what the rest of the app calls one', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: null })]));
  expect(rowNames(await show())).toEqual([unnamedSite()]);
});

/**
 * **A row is the board's** (#182, strip 8 of #93): at least 56, the name with its second line 3 under
 * it, and the rows tight, each on its own hairline. Three things made it 120: the list's `gap` of 20,
 * a 48 box around the name, and 10 before the second line.
 */
it('draws its rows as the board does: tight, the two lines 3 apart', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna', country: 'HR' }), rock({ name: 'Zlatolist' })]));
  const t = await show();
  const [list] = allNodes(t).filter((n) => n.props?.contentContainerStyle !== undefined);
  expect(StyleSheet.flatten(list?.props.contentContainerStyle as never)).not.toHaveProperty('gap');
  const row = labelled(t, 'Open Kotelna');
  expect(StyleSheet.flatten(row.props.style as never)).toMatchObject({
    minHeight: 56,
    gap: 3,
    paddingVertical: 10,
    borderTopWidth: 1,
  });
  // Two lines of text and nothing round either, so no box of its own can grow the row again.
  expect(row.children.map((child) => (typeof child === 'string' ? child : child.type))).toEqual(['Text', 'Text']);
});

it('opens a site from its row', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ id: 's-kot', name: 'Kotelna' })]));
  const t = await show();
  await fireEvent.press(labelled(t, 'Open Kotelna'));
  expect(String((router.push as jest.Mock).mock.calls[0]?.[0])).toBe('/site/s-kot');
});

/** The way out lands on Search, which is the page that opens this one (#160). Asserted
 * through the cold-deep-link branch: with history to pop, every exit in the app pops the same way,
 * so `router.back()` alone would be satisfied by a control wired to any of them. */
it('offers a way out, and a cold link lands on Search', async () => {
  (router.canGoBack as jest.Mock).mockReturnValueOnce(false);
  const t = await show();
  await fireEvent.press(labelled(t, 'Close sites'));
  expect(router.replace).toHaveBeenCalledWith('/search');
});

// --- Searching ----------------------------------------------------------------------------------

// The fold is `foldForMatching`'s on both sides, which is why `zelezna` finds `Železná` here for
// the same reason it does in the logbook and on the server (§2.3, M2j).
it('filters the list as the diver types, accents folded', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Železná' }), rock({ name: 'Kotelna' })]));
  const t = await show();
  await type(t, 'zelez');
  expect(rowNames(t)).toEqual(['Železná']);
  expect(textIn(t)).toContain('1 site');
});

// #260. A list handed fewer rows after a scroll stays scrolled, so it opened at its end; and in a browser the
// jump that follows is a scroll, which dismisses the keyboard: the first letter landed and the rest went
// nowhere. Jest cannot scroll, and sees the one thing that prevents it: a new word, a new list.
it('gives every word a list of its own, and keeps it while the word is the same', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Barjak' }), rock({ name: 'Teti' })]));
  const t = await show();
  const list = () => {
    const [node] = t.root ? t.root.queryAll((n) => n.props?.keyboardDismissMode !== undefined) : [];
    if (!node) throw new Error('no list');
    return node;
  };
  const whole = list();
  await type(t, ' ');
  expect(list()).toBe(whole);
  await type(t, 'b');
  const found = list();
  expect(found).not.toBe(whole);
  await type(t, 'b ');
  expect(list()).toBe(found);
  await type(t, 'ba');
  expect(list()).not.toBe(found);
});

/**
 * #31: `browseCatalogue` finds a site by any name it goes by, so this list does too — and a row
 * named nothing like what was typed says which of its names matched, in the picker's own words
 * (`picker.alsoCalled`, through `alsoCalled` and `withAlsoCalled`: one owner of the sentence).
 */
it('says which other name a searched site was found by', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      rock({ name: 'Kamena vrata', altNames: ['Stone Gate'], country: 'HR', entry: ['boat'] }),
      rock({ name: 'Kotelna' }),
    ]),
  );
  const t = await show();
  // Nothing typed: the line is the catalogue's facts, as it always was.
  expect(textIn(t)).toContain('HR · Boat');
  expect(textIn(t).join(' ')).not.toContain('also called');

  await type(t, 'stone');
  expect(rowNames(t)).toEqual(['Kamena vrata']);
  expect(textIn(t)).toContain('also called Stone Gate · HR · Boat');

  // Found by its own name, the row needs no explanation.
  await type(t, 'kamena');
  expect(textIn(t)).toContain('HR · Boat');
  expect(textIn(t).join(' ')).not.toContain('also called');
});

/** With nothing else to say, the other name is the whole line rather than a line with a gap. */
it('lets the other name stand alone on a row with nothing else to say', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kamena vrata', altNames: ['Stone Gate'] })]));
  const t = await show();
  await type(t, 'gate');
  expect(textIn(t)).toContain('also called Stone Gate');
});

it('says when nothing matches, which is not the same as having none', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna' })]));
  const t = await show();
  await type(t, 'blue hole');
  expect(textIn(t)).toContain('No sites match your search.');
  expect(textIn(t).join(' ')).not.toContain('No dive sites yet');
});

// --- Marks and regions (#93) ---------------------------------------------------------------------

/** Research's mark leads a row's line: the directory has no provenance word to stand after. */
it('says in review or only yours for the signed-in diver\u2019s own places, and nothing for a guest\u2019s view of the community\u2019s', async () => {
  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'me' } } as never, resolved: true });
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      rock({ name: 'Alfa', country: 'CZ', createdBy: 'me', status: 'pending' }),
      rock({ name: 'Beta', country: 'CZ', createdBy: 'me', status: 'private' }),
      rock({ name: 'Gama', country: 'CZ', createdBy: 'someone', status: 'active' }),
    ]),
  );
  const text = textIn(await show());
  expect(text).toContain('in review · CZ');
  expect(text).toContain('only yours · CZ');
  expect(text).toContain('CZ');
});

it('says a place is unconfirmed or diving prohibited, first in its line', async () => {
  mockUseDiveSites.mockReturnValue(
    catalogueState([
      rock({ name: 'Mew Stone', country: 'GB', research: 'unclear' }),
      rock({ name: 'Brixham Harbour Wall', country: 'GB', notice: 'prohibited' }),
      rock({ name: 'Memorial', country: 'GB', notice: 'sensitive' }),
    ]),
  );
  const text = textIn(await show());
  expect(text).toContain('unconfirmed · GB');
  expect(text).toContain('diving prohibited · GB');
  expect(text.join(' ')).not.toContain('Grave');
});

describe('the region filter', () => {
  const sites = () => [
    rock({ id: 's-abu', name: 'Abu Dabab', country: 'EG', regionId: 'r-red' }),
    rock({ id: 's-bro', name: 'Brothers', country: 'EG', regionId: 'r-red' }),
    rock({ id: 's-tul', name: 'Tulamben', country: 'ID', regionId: 'r-bali' }),
    rock({ id: 's-kot', name: 'Kotelna', country: 'CZ' }),
  ];

  it('offers every region under the title, and the pill opens the list of them', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    const said = textIn(t);
    expect(said).toContain('Region');
    expect(said).toContain('All');
    expect(rowNames(t)).toEqual(['Abu Dabab', 'Brothers', 'Kotelna', 'Tulamben']);
    await fireEvent.press(labelled(t, 'Region: All'));
    expect(router.push).toHaveBeenCalledWith('/regions');
  });

  it('narrows the list and its count to the region the route names', async () => {
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    expect(rowNames(t)).toEqual(['Abu Dabab', 'Brothers']);
    expect(textIn(t)).toContain('2 sites');
    // The pill is the region's name now, inverted, with its own way to clear it.
    expect(textIn(t)).toContain('Red Sea');
    expect(textIn(t)).not.toContain('All');
  });

  it('reads an empty region as no filter at all', async () => {
    mockParams.mockReturnValue({ region: '' });
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    expect(rowNames(t)).toHaveLength(4);
    expect(textIn(t)).toContain('All');
  });

  it('clears the filter with the pill’s ×, a 48 pt target of its own', async () => {
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    const clear = labelled(t, 'Show every region');
    await fireEvent.press(clear);
    expect(router.setParams).toHaveBeenCalledWith({ region: '' });
    // And the name itself opens the list, to choose another.
    await fireEvent.press(labelled(t, 'Region: Red Sea'));
    expect(router.push).toHaveBeenCalledWith('/regions');
  });

  // The review of Task 8: a region in the route says nothing until the region list has answered —
  // no pill (it would read *Region*, announced "Region: Region"), no rows, no count.
  it('says nothing about a region in the route before the region list answers', async () => {
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveRegions.mockReturnValue(regionsState([], { resolved: false }));
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    const said = textIn(t);
    expect(said).not.toContain('Region');
    expect(said).not.toContain('All');
    expect(said.join(' ')).not.toMatch(/\d+ sites?/);
    expect(said.join(' ')).not.toContain('No sites');
    expect(rowNames(t)).toEqual([]);
    expect(allNodes(t).some((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Region:'))).toBe(false);
  });

  // ...and a region it cannot name, once it has answered, is no filter at all: the plain pill and
  // the whole directory, never a pill reading *Region*.
  it('reads a region the phone cannot name as no filter', async () => {
    mockParams.mockReturnValue({ region: 'r-gone' });
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    expect(rowNames(t)).toEqual(['Abu Dabab', 'Brothers', 'Kotelna', 'Tulamben']);
    expect(textIn(t)).toContain('4 sites');
    labelled(t, 'Region: All');
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Region: Region')).toBe(false);
    expect(allNodes(t).some((n) => n.props?.accessibilityLabel === 'Show every region')).toBe(false);
  });

  // A filtered region with nothing typed and nothing in it was not a search, so the sentence says so.
  it('says a region holds no sites rather than that a search found none', async () => {
    mockParams.mockReturnValue({ region: 'r-empty' });
    mockUseDiveRegions.mockReturnValue(regionsState([RED_SEA, BALI, region('r-empty', 'Azores')]));
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    expect(rowNames(t)).toEqual([]);
    expect(textIn(t)).toContain('No sites in this region.');
    expect(textIn(t).join(' ')).not.toContain('match your search');
    // Typed inside a region and found nothing: that is a search.
    mockParams.mockReturnValue({ region: 'r-red' });
    const u = await show();
    await type(u, 'zzz');
    expect(textIn(u)).toContain('No sites match your search.');
  });

  // A long name gives way to the × rather than pushing it off a narrow screen or a large type size.
  it('lets a long region name truncate beside its ×', async () => {
    const long = region('r-eu', 'Central European Lakes and Quarries');
    mockParams.mockReturnValue({ region: 'r-eu' });
    mockUseDiveRegions.mockReturnValue(regionsState([long]));
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna', regionId: 'r-eu' })]));
    const t = await show();
    const name = allNodes(t).find((n) => n.type === 'Text' && n.children.includes('Central European Lakes and Quarries'));
    expect(name?.props.numberOfLines).toBe(1);
    const sheet = makeStyles('light');
    expect(sheet.regionPillInverted.flexShrink).toBe(1);
    expect(sheet.regionPillName.flexShrink).toBe(1);
    // A fixed 48 x 48 box that declares no shrink (React Native's default is 0), so it never gives way.
    expect(sheet.regionPillClear).toMatchObject({ width: 48, height: 48 });
    expect(sheet.regionPillClear).not.toHaveProperty('flexShrink');
  });

  it('searches inside the filter', async () => {
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    await type(t, 'bro');
    expect(rowNames(t)).toEqual(['Brothers']);
    expect(textIn(t)).toContain('1 site');
    await type(t, 'kotelna');
    expect(rowNames(t)).toEqual([]);
  });

  // Strip 8, *with search*: typing a region's name finds the places in it, in the alphabet's order.
  it('finds the places in a region by its name', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    await type(t, 'RED SEA');
    expect(rowNames(t)).toEqual(['Abu Dabab', 'Brothers']);
    await type(t, 'blue sea');
    expect(rowNames(t)).toEqual([]);
  });
});

// --- What a press does, said before it (#5) -----------------------------------------------------

describe('the marks in the directory (#5)', () => {
  const sheet = makeStyles('light');
  const theme = themeFor('light');
  const marksIn = (node: Parameters<typeof within>[0], id: string) =>
    within(node).queryAllByTestId(id, { includeHiddenElements: true });
  const allMarksIn = (node: Parameters<typeof within>[0]) =>
    ['row-mark-page', 'row-mark-out', 'row-mark-fold'].flatMap((id) => marksIn(node, id));
  const sites = () => [rock({ name: 'Abu Dabab', regionId: 'r-red' }), rock({ name: 'Kotelna' })];

  // The pill opens the region list, a page: a small › inside it, after *All*. Chosen, the pill
  // carries only its name and its × — the plain pill's › already says where it goes (the owner's call).
  it('marks the plain Region pill with a line-size ›, and the chosen one with none', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const plain = await show();
    const [all] = marksIn(labelled(plain, 'Region: All'), 'row-mark-page');
    expect(all).toBeDefined();
    expect(StyleSheet.flatten(all!.props.style as never)).toMatchObject({ width: sheet.pageMarkLine.width });
    expect(StyleSheet.flatten(all!.props.style as never)).toMatchObject({
      borderRightColor: theme.fgMuted,
      borderBottomColor: theme.fgMuted,
    });
    // After the words: the last thing in the pill.
    const pill = labelled(plain, 'Region: All').queryAll((n) => [n.props?.style].flat(5).includes(sheet.regionPill))[0]!;
    expect(within(pill).queryAllByText('All')).toHaveLength(1);
    expect(marksIn(pill, 'row-mark-page')).toHaveLength(1);
    await cleanup();

    mockParams.mockReturnValue({ region: 'r-red' });
    const chosen = await show();
    expect(allMarksIn(labelled(chosen, 'Region: Red Sea'))).toHaveLength(0);
    expect(allMarksIn(labelled(chosen, 'Show every region'))).toHaveLength(0);
    expect(unexpectedGraphics(chosen, 'light')).toHaveLength(0);
  });

  // A page that is one list opens the thing on every row, and says so by being one (pick 2 B).
  it('leaves the site rows unmarked', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const t = await show();
    expect(rowNames(t)).toEqual(['Abu Dabab', 'Kotelna']);
    for (const name of rowNames(t)) expect(allMarksIn(labelled(t, `Open ${name}`))).toHaveLength(0);
  });

  // Everything answers the finger: a site row on `bg` fills `surface`; the plain pill, already on
  // `surface`, fills `border`; the inverted pill's two halves dim, as every inverted control does.
  it('fills a held row and a held pill, and dims the chosen pill’s halves', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState(sites()));
    const plain = await show();
    expect(heldStyleOf(labelled(plain, 'Open Kotelna')).backgroundColor).toBe(theme.surface);
    const pillOf = () => labelled(plain, 'Region: All').queryAll((n) => [n.props?.style].flat(5).includes(sheet.regionPill))[0]!;
    expect(StyleSheet.flatten(pillOf().props.style as never).backgroundColor).toBe(theme.surface);
    // Held the way a thumb holds it, on the host view that takes the touch.
    const host = allNodes(plain).find((n) => typeof n.type === 'string' && n.props?.accessibilityLabel === 'Region: All')!;
    await fireEvent(host, 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    expect(StyleSheet.flatten(pillOf().props.style as never).backgroundColor).toBe(theme.border);
    await cleanup();

    mockParams.mockReturnValue({ region: 'r-red' });
    const chosen = await show();
    expect(heldStyleOf(labelled(chosen, 'Region: Red Sea')).opacity).toBe(0.7);
    expect(heldStyleOf(labelled(chosen, 'Show every region')).opacity).toBe(0.7);
  });
});

// --- The online supplement (§2.3's "live search adds anything newer when online") ---------------

describe('the live supplement', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Lets the debounce fire and the two promises behind it settle. */
  async function settle() {
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS);
    });
    await act(async () => {});
  }

  /**
   * **`search_sites` finally has a caller**, five milestones after it was written (M2j) and a
   * standing item in both M3c's and M3e's reports.
   *
   * The rows go into the device's catalogue, not into a second list on screen: the function renders
   * with `public.sync_site`, so a row from it is byte-for-byte a pulled row, and the live query
   * re-renders with it. There is no merge-by-id on this screen and no "local or remote" state on
   * any row.
   */
  it('asks the server and hands what comes back to the catalogue', async () => {
    const row = { id: 's-remote', name: 'Železná' } as never;
    mockSearchSites.mockResolvedValue([row]);
    const t = await show();
    // **Accented and capitalised on purpose.** The query goes over the wire RAW — the server folds
    // it with `public.name_fold`, and a client that pre-folded would fold twice and diverge
    // silently (§2.3). A lowercase ASCII query would be identical to its own fold and would let a
    // client-side fold through unnoticed.
    await type(t, 'Železná');
    await settle();
    expect(mockSearchSites).toHaveBeenCalledWith(expect.anything(), 'Železná');
    expect(mockApply).toHaveBeenCalledWith(expect.anything(), [row]);
  });

  /**
   * **The pause is real**, which is the half a "how many calls" test cannot see: with the delay at
   * zero the cleanup of each keystroke's effect still cancels the one before it, so the count stays
   * at one either way. What separates the two is whether anything is asked *before* the diver has
   * stopped typing.
   */
  it('waits for the diver to stop typing before it asks anything', async () => {
    const t = await show();
    await type(t, 'kot');
    await act(async () => {
      jest.advanceTimersByTime(LIVE_SEARCH_DELAY_MS - 1);
    });
    expect(mockSearchSites).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockSearchSites).toHaveBeenCalledTimes(1);
  });

  // `search_sites` raises when it is given neither a query nor a position, so an empty field is a
  // call that would only ever be an error — and the whole catalogue is already on screen.
  it('never asks for an empty query', async () => {
    const t = await show();
    await type(t, 'kot');
    await type(t, '   ');
    await settle();
    expect(mockSearchSites).not.toHaveBeenCalled();
  });

  /**
   * §1: the app runs offline. `searchSites` answers `[]` for every way of failing and this screen
   * says nothing about it — a notice under a search field that fired on every keystroke made out of
   * signal is the message with no gesture beneath it §0.6 objects to four times.
   */
  it('says nothing when the supplement fails, and keeps the device’s own rows on screen', async () => {
    mockSearchSites.mockRejectedValue(new Error('offline'));
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna' })]));
    const t = await show();
    await type(t, 'kot');
    await settle();
    expect(rowNames(t)).toEqual(['Kotelna']);
    expect(textIn(t).join(' ')).not.toContain('Couldn');
  });
});

// --- The four states, kept apart ------------------------------------------------------------------

// §10: a screen with no answer must not state one. An unread catalogue and an empty one are the
// same `[]`.
it('states nothing about a catalogue it has not read yet', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  const text = textIn(await show()).join(' ');
  expect(text).not.toContain('No dive sites yet');
  expect(text).not.toContain('0 sites');
});

it('reports a failed read rather than an empty directory', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
  const text = textIn(await show());
  expect(text).toContain(catalogueUnreadable());
  expect(text.join(' ')).not.toContain('No dive sites yet');
});

/**
 * **One sentence for a guest and a signed-in diver alike** (#28). Until #28 a guest could not read
 * the catalogue and was told so; now a guest's phone downloads it too, so what an empty directory
 * waits for is the same for both — the next sync. That a guest's *own* new site stays on the phone
 * until they sign in is said where it is created, not here.
 */
const EMPTY_SITES =
  'No dive sites yet. On a dive, tap “Site” and type a name to find or create one; your next sync brings the community’s.';

it('says why it is empty, and says the same to a guest as to a signed-in diver (#28)', async () => {
  const guest = textIn(await show()).join(' ');
  expect(guest).toContain(EMPTY_SITES);
  expect(guest).not.toContain('until you sign in');

  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
  const member = textIn(await show()).join(' ');
  expect(member).toContain(EMPTY_SITES);
});

/**
 * **Until the first download is done, an empty list is not an empty catalogue** (#106). *Your next sync
 * brings the community's* was said while that sync ran, and after it had failed. The Map has told the two
 * apart since #158; these are its words.
 */
describe('before the whole catalogue has been here once (#106)', () => {
  const DOWNLOADING = 'Downloading dive sites and centres…';
  const FAILED = 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.';
  const NONE = /No dive sites yet|No sites match|next sync/;
  const line = (t: RenderResult) => allNodes(t).filter((n) => [n.props?.style].flat(5).includes(makeStyles('light').siteSummary)).flatMap((n) => n.children);

  it.each(['guest', 'member'] as const)('says to a %s that it is on its way, where the count will stand', async (who) => {
    if (who === 'member') mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
    mockDownload.mockReturnValue('running');
    const t = await show();
    expect(line(t)).toEqual([DOWNLOADING]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(textIn(t)).not.toContain('Try again');
  });

  it('counts what has landed so far, then all of it', async () => {
    mockDownload.mockReturnValue('running');
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' }), rock({ name: 'Kotelna' })]));
    const t = await show();
    expect(line(t)).toEqual(['2 sites\u00A0· downloading…']);
    mockDownload.mockReturnValue('done');
    await t.rerender(<DiveSitesScreen />);
    expect(line(t)).toEqual(['2 sites']);
  });

  it('does not say that nothing matches a search while more is coming', async () => {
    mockDownload.mockReturnValue('running');
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' })]));
    const t = await show();
    await fireEvent.changeText(labelled(t, 'Search sites'), 'zenobia');
    expect(line(t)).toEqual([DOWNLOADING]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
  });

  it.each(['guest', 'member'] as const)('says to a %s that it failed, and asks again when pressed', async (who) => {
    if (who === 'member') mockUseAuthSession.mockReturnValue({ session: { user: { id: 'u1' } } as never, resolved: true });
    mockDownload.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockResolvedValueOnce({ kind: 'failed' });
    const t = await show();
    expect(textIn(t)).toContain(FAILED);
    expect(line(t)).toEqual([]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(syncEngine.request).not.toHaveBeenCalled();
    await fireEvent.press(labelled(t, 'Try again'));
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
  });

  it('says so over the part that came, which it still counts', async () => {
    mockDownload.mockReturnValue('failed');
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' })]));
    const t = await show();
    expect(textIn(t)).toContain(FAILED);
    expect(line(t)).toEqual(['1 site']);
    expect(rowNames(t)).toEqual(['Vis']);
  });

  // The card brings no gap of its own: under a title with no count it is told to (review of PR #258).
  it('keeps the card off the title, and under a count leaves the gap to the count', async () => {
    const card = (t: RenderResult) => allNodes(t).find((n) => [n.props?.style].flat(5).includes(makeStyles('light').downloadNotice));
    const gap = (t: RenderResult) => StyleSheet.flatten(card(t)?.props.style)?.marginTop;
    mockDownload.mockReturnValue('failed');
    const bare = await show();
    expect(card(bare)).toBeDefined();
    expect(gap(bare)).toBe(makeStyles('light').downloadNoticeLeading.marginTop);
    await cleanup();
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' })]));
    const counted = await show();
    expect(card(counted)).toBeDefined();
    expect(gap(counted)).toBeUndefined();
  });

  it.each(['running', 'failed'] as const)('says nothing of a region’s list before the region has a name (%s)', async (state) => {
    mockDownload.mockReturnValue(state);
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveRegions.mockReturnValue(regionsState([], { resolved: false }));
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis', regionId: 'r-red' })]));
    const t = await show();
    expect(line(t)).toEqual([]);
    expect(textIn(t)).not.toContain(FAILED);
  });

  // §10: no answer, no statement. The one about the download may come after the one about the list.
  it('says nothing of an empty list before it knows whether one is under way', async () => {
    mockDownload.mockReturnValue('unread');
    const t = await show();
    expect(line(t)).toEqual([]);
    expect(textIn(t).join(' ')).not.toMatch(NONE);
    expect(textIn(t)).not.toContain(FAILED);
  });

  // A list that could not be read is not made readable by a download.
  it.each(['running', 'failed'] as const)('says only that the catalogue cannot be read when it cannot (%s)', async (state) => {
    mockDownload.mockReturnValue(state);
    mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('nope') }));
    const t = await show();
    expect(textIn(t)).toContain(catalogueUnreadable());
    expect(textIn(t)).not.toContain(FAILED);
    expect(line(t)).toEqual([]);
  });

  it('speaks Czech', async () => {
    mockDownload.mockReturnValue('running');
    setActiveLanguage('cs');
    try {
      expect(line(await show())).toEqual(['Stahuji lokality a centra…']);
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

// §0.1's sweep: nothing on this screen is painted from outside the sheet, and nothing here is a
// depth in the sense the palette encodes — the site's own depth is a catalogue fact on a row of
// text, which is the same ruling §0.6 gives an aggregate.
it('paints nothing of its own', async () => {
  mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Kotelna', country: 'CZ', maxDepthM: 42 })]));
  expect(unexpectedGraphics(await show(), 'light')).toEqual([]);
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

  it('says the same empty sentence to a guest in Czech (#28)', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([]));
    expect(textIn(await show()).join(' ')).toContain(
      'Zatím žádné potápěčské lokality. U ponoru klepněte na „Lokalita“ a napište název — lokalitu najdete, nebo vytvoříte novou. Další synchronizace stáhne ty komunitní.',
    );
  });

  it('says a region holds no sites in Czech', async () => {
    mockParams.mockReturnValue({ region: 'r-red' });
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis', regionId: 'r-bali' })]));
    expect(textIn(await show())).toContain('V tomto regionu nejsou žádné lokality.');
  });

  it('names the region pill in Czech', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis', regionId: 'r-red' })]));
    const said = textIn(await show());
    expect(said).toContain('Region');
    expect(said).toContain('Všechny');
  });

  it('heads the directory, counts it and prompts its search in Czech', async () => {
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' }), rock({ name: 'Kotelna' })]));
    const said = textIn(await show());
    expect(said).toContain('Potápěčské lokality');
    expect(said).toContain('2 lokality');
    expect(said).not.toContain('Dive sites');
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
    mockUseDiveSites.mockReturnValue(catalogueState([rock({ name: 'Vis' })]));
    const t = await show();
    expect(textIn(t)).toContain('Dive sites');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Potápěčské lokality');
    expect(textIn(t)).not.toContain('Dive sites');
  });
});

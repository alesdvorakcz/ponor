// The package's own official Jest mock — SearchScreen calls useSafeAreaInsets() to clear
// the home indicator under the bottom-anchored dock, gets a real SafeAreaProvider for free
// from expo-router's root layout in the app, and has none when rendered bare here. Imported
// first, and named `mock...`, for the babel-plugin-jest-hoist reason DiveFormScreen.test.tsx
// records: a jest.mock() factory may only close over out-of-scope identifiers starting with
// `mock`/`require`, and every jest.mock() call is hoisted above every import regardless.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { forgetAsking } from '../cloud/askedDownload';
import { useCatalogueDownload, useFirstLogbookDownload } from '../cloud/catalogueDownload';
import { syncEngine } from '../cloud/syncEngine';
import { useLogbookViewer } from '../cloud/useLogbookViewer';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useDiveRegions } from '../db/useDiveRegions';
import { useDiveSites } from '../db/useDiveSites';
import { applyPulledDiveCenters, applyPulledDiveSites } from '../db/catalogue';
import { searchCenters } from '../cloud/searchCenters';
import { searchSites } from '../cloud/searchSites';
import { useCatalogueSupplement } from '../hooks/useCatalogueSupplement';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { dive } from '../domain/diveFixture';
import { type ProfilePoint } from '../domain/profile';
import { makeStyles } from '../theme/styles';
import { catalogueUnreadable, logbookUnreadable } from '../domain/logbook';
import { setActiveLanguage } from '../i18n';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import SearchScreen from './SearchScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
// #160: the two lists the page offers while nothing is typed, and how far the first download is.
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(), useFirstLogbookDownload: jest.fn() }));
// The engine the failed download's card asks (#106); the card has a suite of its own.
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
jest.mock('../cloud/supabase', () => ({ cloud: { configured: false, missing: [] } }));
jest.mock('../db/client', () => ({ db: {} }));
// #165: what the page reads to find places as well.
jest.mock('../db/useDiveRegions', () => ({ useDiveRegions: jest.fn(() => ({ regions: [], byId: new Map(), resolved: true, error: undefined })) }));
jest.mock('../cloud/useLogbookViewer', () => ({ useLogbookViewer: jest.fn(() => ({ signedIn: false, userId: null })) }));
jest.mock('../cloud/usePlaceViewer', () => ({ usePlaceViewer: jest.fn(() => ({ signedIn: false, userId: null })) }));
jest.mock('../hooks/useCatalogueSupplement', () => ({ useCatalogueSupplement: jest.fn() }));
jest.mock('../cloud/searchSites', () => ({ searchSites: jest.fn() }));
jest.mock('../cloud/searchCenters', () => ({ searchCenters: jest.fn() }));
jest.mock('../db/catalogue', () => ({ applyPulledDiveSites: jest.fn(), applyPulledDiveCenters: jest.fn() }));
// Task 6's row sparkline map, mocked per module exactly as `useUnitSystem` below is: a live
// database read this screen must be renderable without, with a default so every pre-existing
// test — none of which has any opinion about samples — keeps getting back "nothing has a
// series" rather than `undefined`, which `shapes.get(...)` at the render cannot survive.
jest.mock('../db/useDiveSampleShapes', () => ({
  useDiveSampleShapes: jest.fn(() => ({ shapes: new Map(), resolved: true, error: undefined })),
}));
// M3m: this screen's dock now asks whether a keyboard is covering the bottom edge. Mocked so
// a test can raise one without a device — the hook's own behaviour is pinned in
// `useKeyboardShown.test.ts`, and what this file is about is what the dock does with the answer.
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
}));

const mockUseDives = useDives as jest.Mock;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.Mock;
const mockUseDiveSites = useDiveSites as jest.Mock;
const mockUseDiveCenters = useDiveCenters as jest.Mock;
const mockDownload = useCatalogueDownload as jest.Mock;
const mockLogbook = useFirstLogbookDownload as jest.Mock;
const mockLogbookViewer = useLogbookViewer as jest.Mock;
const mockKeyboardShown = useKeyboardShown as jest.Mock;
const mockRouterPush = router.push as jest.Mock;
const mockRouterBack = router.back as jest.Mock;
const mockCanGoBack = router.canGoBack as jest.Mock;

/**
 * The one place this file stubs `useDives()`, and deliberately `mockImplementation` rather
 * than `mockReturnValue` — the real hook hands back a brand-new object holding a brand-new
 * array on every render, and a stub that models one frozen object forever is the fiction
 * that hid an infinitely-looping screen behind 537 green tests (DiveFormScreen.test.tsx's
 * own `stubDives` records it in full).
 */
function stubDives(state: Partial<DiveListState>) {
  mockUseDives.mockImplementation(() => ({
    resolved: true,
    ...state,
    dives: [...(state.dives ?? [])],
    numbers: new Map(state.numbers ?? []),
  }));
}

/** The two tables the page reads beside the logbook. */
type Place = Record<string, unknown> & { id: string; name: string };
const row = (id: string, name: string, over: Record<string, unknown> = {}): Place => ({
  id, name, country: null, latitude: null, longitude: null, createdBy: null, dirty: false, status: 'active', rejectedAt: null,
  entry: [], salinity: null, waterBody: null, maxDepthM: null, siteTypes: [], altNames: [], research: null, notice: null, regionId: null, description: null, ...over,
});
/** The same, for the suites below where `row` is a row on the page. */
const place = row;
function stubPlaces(sites: Place[], centres: Place[], over: { resolved?: boolean; error?: Error } = {}) {
  mockUseDiveSites.mockImplementation(() => ({ sites, resolved: true, error: undefined, ...over }));
  mockUseDiveCenters.mockImplementation(() => ({ centers: centres, resolved: true, error: undefined, ...over }));
}
/** The same by how many rows each has, for what is only counted. */
function stubCatalogue(sites: number, centres: number, over: { resolved?: boolean; error?: Error } = {}) {
  const rows = (kind: string, count: number) => Array.from({ length: count }, (_, i) => row(`${kind}-${i}`, `${kind} ${i}`));
  stubPlaces(rows('site', sites), rows('centre', centres), over);
}

beforeEach(() => {
  // A press of *Try again* is the app's and not one card's (#106), so it outlives a test.
  forgetAsking();
  stubCatalogue(3, 2);
  mockDownload.mockReturnValue('done');
  mockLogbook.mockReturnValue('done');
  mockCanGoBack.mockImplementation(() => true);
  // Explicit rather than left to the factory's own default, for the reason this repo's other
  // suites give: `clearAllMocks` clears calls but not return values, so one test raising a
  // keyboard would otherwise leak it into every test declared after it.
  mockKeyboardShown.mockReturnValue(false);
});

afterEach(() => {
  mockUseDives.mockReset();
  // Put back, not reset, for the reason `DivesScreen.test.tsx` records for its own `useUnitSystem`
  // mock: this one's default IS the answer every pre-existing test here depends on silently, and
  // `mockReset()` would leave a later test's override leaking into whichever test runs next.
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockRouterPush.mockReset();
  mockRouterBack.mockReset();
  mockCanGoBack.mockReset();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function findField(t: RenderResult) {
  const [node] = t.root ? t.root.queryAll((n) => n.type === 'TextInput') : [];
  if (!node) throw new Error('SearchScreen did not render a search field');
  return node;
}

function findClose(t: RenderResult) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Close search') : [];
  if (!node) throw new Error('SearchScreen did not render a way out');
  return node;
}

/** The dock the field sits in — located by the one style only that wrapper wears, so a test
 * can read where it is without caring how many levels separate it from the field. */
function findDock(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').searchDock))
    : [];
  if (!node) throw new Error('SearchScreen did not render the search dock');
  return node;
}

// Task 6's row sparkline: a small hand-rolled series, enough to prove the wiring reaches the
// row at all — `ProfileSparkline.test.tsx` and `DiveRow.test.tsx` already own the real fixture.
const SERIES: ProfilePoint[] = [
  { t: 0, v: 5 },
  { t: 30, v: 12 },
  { t: 60, v: 3 },
];

const TWO_DIVES = {
  dives: [dive({ id: 'a', siteName: 'Blue Hole' }), dive({ id: 'b', siteName: 'Shark Reef' })],
  numbers: new Map([
    ['a', 1],
    ['b', 2],
  ]),
  error: undefined,
};

// DESIGN.md §3, measured off iOS 26 Messages by the owner: the field is anchored at the
// BOTTOM, where the keyboard rises, not under a header. This is the assertion that would
// fail if it drifted back up — the dock has to be the LAST child of the screen, after
// whatever fills the space above it, since that is what "anchored at the bottom" means in a
// flex column. Order in the tree, not a coordinate, because a coordinate is not something a
// test renderer produces.
it('anchors the field at the bottom of the screen, below the results', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  const dock = findDock(t);
  const siblings = dock.parent?.children ?? [];
  expect(siblings[siblings.length - 1]).toBe(dock);
  expect(siblings.length).toBeGreaterThan(1); // ...and there is genuinely something above it
});

// The dock clears the home indicator when the keyboard is DOWN — read off the device rather
// than guessed, since how much clearance that needs varies (an iPhone with a home button
// needs none; one with a Dynamic Island needs 34). Proven by rendering with two different
// insets and requiring the padding to move by exactly the difference: a hard-coded number
// would give the same wrong answer both times.
//
// **What is NOT asserted here, deliberately: that the dock rides above the keyboard.** That
// is `KeyboardAvoidingView`'s job and this renderer cannot see it — the component consumes
// its own `behavior` prop and renders a plain `View`, forwarding nothing a host-tree query
// could read (found by writing that query first and watching it come back empty against a
// correct screen; RNTL 14 has no composite-tree escape hatch either — no `UNSAFE_getByType`,
// and `root` holds host elements only). It is verified by using the app instead, which is
// the honest place for a native layout behaviour, and this comment exists so that absence
// reads as a decision rather than a gap.
it('clears the home indicator under the dock, by the device’s own inset', async () => {
  stubDives(TWO_DIVES);
  const paddingWithInset = async (bottom: number) => {
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 320, height: 640 }, insets: { top: 0, left: 0, right: 0, bottom } }}
      >
        <SearchScreen />
      </SafeAreaProvider>,
    );
    const style = [findDock(t).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
    return style.reduce(
      (acc: number | undefined, s) => (typeof s.paddingBottom === 'number' ? s.paddingBottom : acc),
      undefined,
    );
  };

  const flat = await paddingWithInset(0);
  const homeIndicator = await paddingWithInset(34);
  expect(flat).toBeGreaterThan(0); // still clear of the physical edge with no inset at all
  expect(homeIndicator).toBe(flat! + 34); // moves by exactly the inset — not clamped, not ignored
});

// The field takes focus on arrival: the diver has just pressed a magnifier, and a screen
// whose only purpose is this field must not ask for a second tap.
it('focuses the field on arrival', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  expect(findField(t).props.autoFocus).toBe(true);
});

// **The list clears on arrival**, exactly as Messages' does. A screen that opened showing
// every dive would look like the list the diver just left, and the first keystroke would
// appear to delete most of it. Both named dives are checked, so "shows nothing" cannot pass
// by rendering one of them.
it('shows a prompt rather than the whole logbook before anything is typed', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  const text = textIn(t).join(' ');
  expect(text).not.toContain('Blue Hole');
  expect(text).not.toContain('Shark Reef');
  expect(text.toLowerCase()).toContain('type a name to find a dive, a site or a centre');
});

// The whole point of the screen: typing narrows. `searchDives` itself is unit-tested in
// domain/search.test.ts; what is unproven without this is that this screen wires the field's
// value into it rather than leaving it inert.
it('narrows to matching dives as the diver types', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  const text = textIn(t).join(' ');
  expect(text).toContain('Blue Hole');
  expect(text).not.toContain('Shark Reef');
});

// Task 6's whole reason for calling out the wiring by name: a `samples` prop that nothing
// ever passes draws nothing, forever. This proves the map `useDiveSampleShapes()` hands back
// actually reaches the matching row.
// Task 6 review, Finding 6: `TWO_DIVES` above narrows to a single visible row once the field
// reads "Blue" ("Shark Reef" does not match), which cannot tell "this dive's series" apart
// from "any series" — a screen that passed every row the same constant would pass just as
// well. Two dives that BOTH match the search term, with only one carrying a series, is what
// makes this a real per-id test rather than a vacuous one.
it("passes each dive its own series from useDiveSampleShapes() through to its row's sparkline", async () => {
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' }), dive({ id: 'b', siteName: 'Blue Lagoon' })],
    numbers: new Map([['a', 1], ['b', 2]]),
    error: undefined,
  });
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map([['a', SERIES]]), resolved: true, error: undefined });
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
});

// **§0.1's sweep, on a row whose sparkline actually draws** (review, Finding 6). This screen had
// no `unexpectedGraphics` sweep at all until now — every other test here either has no query
// typed (no rows at all) or, like the wiring test above, was never checked against the guard —
// so the sparkline Task 6 put in every row had never met it here. Same treatment `DivesScreen`'s
// own equivalent test (`draws none on a list whose rows have a shape to draw`) got.
it('paints nothing of its own on a result row whose sparkline actually draws', async () => {
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' }), dive({ id: 'b', siteName: 'Blue Lagoon' })],
    numbers: new Map([['a', 1], ['b', 2]]),
    error: undefined,
  });
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map([['a', SERIES]]), resolved: true, error: undefined });
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  // The sweep below is worthless if nothing drew: an empty shapes map would make it pass for
  // the reason it would on every other test in this file.
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// Three states that read the same unless kept apart — the same discipline DivesScreen keeps
// for its own three. "Nothing typed yet" must never read as "nothing found".
it('says when a search matched nothing, distinctly from the prompt', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'no such site anywhere');
  const text = textIn(t).join(' ');
  expect(text.toLowerCase()).toContain('nothing matches your search');
  expect(text.toLowerCase()).not.toContain('type a name to find a dive, a site or a centre');
});

// ...and a failed read must never read as "nothing found" either. Asserted with a query
// typed, so the zero-results branch is the one it would otherwise have fallen into.
it('reports a failed read rather than showing it as an empty result', async () => {
  stubDives({ dives: [], numbers: new Map(), error: new Error('db gone') });
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  const text = textIn(t).join(' ');
  expect(text).toContain(logbookUnreadable());
  expect(text.toLowerCase()).not.toContain('no dives match');
});

// A whitespace-only query is not a search. Without the trim it would count as "asked",
// `searchDives` would match everything, and the screen would silently become the dive list.
it('treats a whitespace-only query as nothing typed', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), '   ');
  const text = textIn(t).join(' ');
  expect(text).not.toContain('Blue Hole');
  expect(text.toLowerCase()).toContain('type a name to find a dive, a site or a centre');
});

// A result opens the dive it names. Pressing a Text inside the row works because
// `fireEvent.press` climbs to the nearest ancestor with a handler — the same mechanism
// DiveRow.test.tsx's own note relies on.
it('opens a result’s own dive', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  const [row] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('Blue Hole')) : [];
  if (!row) throw new Error('no result row');
  await fireEvent.press(row);
  expect(mockRouterPush).toHaveBeenCalledWith('/dive/a');
});

// **Leaving is obvious**, which the owner named as one of the two things that matter here.
// Through `backToDives`, the one owner of leaving a screen stacked on the list — not a
// second copy of its canGoBack guard.
it('leaves through the × beside the field', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  expect(findClose(t).props.accessibilityRole).toBe('button');
  await fireEvent.press(findClose(t));
  expect(mockRouterBack).toHaveBeenCalledTimes(1);
});

// ...and the same control still works when there is no history to pop — a cold deep link to
// /search. `backToDives` owns that fallback; this proves the screen actually routes through
// it rather than calling `router.back()` itself, which would strand the diver.
it('leaves to the dives list when there is no history to pop', async () => {
  stubDives(TWO_DIVES);
  mockCanGoBack.mockImplementation(() => false);
  const t = await render(<SearchScreen />);
  await fireEvent.press(findClose(t));
  expect(mockRouterBack).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/');
});

// The keyboard is up for this screen's whole life. Scrolling the results is reading, so the
// keyboard should get out of the way; TAPPING one is opening a dive, so that tap must reach
// the row rather than being spent dismissing the keyboard. RN's defaults are the wrong way
// round on both counts ('none' and 'never'), which is why both are set explicitly.
it('dismisses the keyboard on scroll but not on a tap that opens a dive', async () => {
  stubDives(TWO_DIVES);
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'Blue');
  const [list] = t.root ? t.root.queryAll((n) => n.props?.keyboardDismissMode !== undefined) : [];
  if (!list) throw new Error('SearchScreen did not render the results list');
  expect(list.props.keyboardDismissMode).toBe('on-drag');
  expect(list.props.keyboardShouldPersistTaps).toBe('handled');
});


// ---------------------------------------------------------------------------------------
// One word over sites, dives and centres (#165)
// ---------------------------------------------------------------------------------------

describe('one search for everything', () => {
  const RAS: Place[] = [
    row('umm', 'Ras Umm Sid', { country: 'EG', maxDepthM: 40, entry: ['shore'], waterBody: 'ocean' }),
    row('nasrani', 'Ras Nasrani', { country: 'EG' }),
    row('galum', 'Ras Abu Galum', { country: 'EG', maxDepthM: 30, entry: ['shore'], waterBody: 'ocean' }),
    row('ghozlani', 'Ras Ghozlani', { country: 'EG' }),
    row('zaatar', "Ras Za'atar", { country: 'EG', research: 'unclear' }),
    row('thistle', 'SS Thistlegorm', { country: 'EG' }),
  ];
  const CENTRES = [row('rasta', 'Rasta Divers', { country: 'IT' })];
  const SHARM = {
    dives: [
      dive({ id: 'd1', date: '2026-05-18', siteId: 'umm', siteName: 'Ras Umm Sid', maxDepthM: 28.4 }),
      dive({ id: 'd2', date: '2026-05-16', siteId: 'umm', siteName: 'Ras Umm Sid', maxDepthM: 24.8 }),
    ],
    numbers: new Map([['d1', 48], ['d2', 47]]),
    error: undefined,
  };
  const typed = async (word: string) => {
    const t = await render(<SearchScreen />);
    await fireEvent.changeText(findField(t), word);
    return t;
  };
  /** The page from top to bottom: the headings and what stands under each, by the names. */
  const heads = (t: RenderResult) => textIn(t).filter((text) => /^(Sites|Dives|Centres) · \d+$/.test(text));
  const pressText = async (t: RenderResult, text: string, at = 0) => {
    const node = (t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(text)) : [])[at];
    if (!node) throw new Error(`nothing says ${text}`);
    await fireEvent.press(node);
  };
  beforeEach(() => {
    stubPlaces(RAS, CENTRES);
    stubDives(SHARM);
    (useDiveRegions as jest.Mock).mockReturnValue({ regions: [], byId: new Map(), resolved: true, error: undefined });
  });

  it('draws three counted groups, the sites first', async () => {
    const t = await typed('ras');
    expect(heads(t)).toEqual(['Sites · 5', 'Dives · 2', 'Centres · 1']);
    const text = textIn(t);
    expect(text.indexOf('Sites · 5')).toBeLessThan(text.indexOf('Dives · 2'));
    expect(text.indexOf('Dives · 2')).toBeLessThan(text.indexOf('Centres · 1'));
  });

  // §0.1: the deepest of a set takes no band colour; it is the one figure on the row, in ink.
  it('says of a dived site how often and when, and of any other what its list says', async () => {
    const t = await typed('ras');
    expect(textIn(t)).toContain('2 dives · last 18 May 2026');
    expect(textIn(t)).toContain('EG · Shore · Ocean · 30.0 m');
    const figure = (t.root ? t.root.queryAll((n) => n.type === 'Text' && [n.props.style].flat(5).includes(makeStyles('light').pickerRowFigure)) : [])[0];
    expect(figure?.children.join('')).toBe('28.4 m');
    expect(textIn(t)).toContain('IT');
  });

  it('opens a site, a dive and a centre, each on its own page', async () => {
    const t = await typed('ras');
    await pressText(t, 'Ras Abu Galum');
    await pressText(t, 'Rasta Divers');
    // The dived site leads its group, and its dives say its name as well.
    await pressText(t, 'Ras Umm Sid', 0);
    await pressText(t, 'Ras Umm Sid', 1);
    expect(mockRouterPush.mock.calls.flat()).toEqual(['/site/galum', '/center/rasta', '/site/umm', '/dive/d1']);
  });

  it('opens the rest of a group in place, under the word it was asked for', async () => {
    const t = await typed('ras');
    expect(textIn(t)).not.toContain("Ras Za'atar");
    const all = (t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Sites · 5: Show all 5') : [])[0];
    if (!all) throw new Error('no way to the rest of the sites');
    await fireEvent.press(all);
    expect(textIn(t)).toContain("Ras Za'atar");
    expect(textIn(t)).not.toContain('Show all 5');
    expect(mockRouterPush).not.toHaveBeenCalled();
    // Another word is another question, and its group begins at three again.
    await fireEvent.changeText(findField(t), 'ra');
    expect(textIn(t)).toContain('Show all 5');
    // And coming back to the first is asking it again.
    await fireEvent.changeText(findField(t), 'ras');
    expect(textIn(t)).toContain('Show all 5');
  });

  // The server's answer to the same word can bring a place the phone did not have.
  it('keeps a group that stood alone whole when another joins it', async () => {
    const buddy = { dives: Array.from({ length: 6 }, (_, i) => dive({ id: `d${i}`, date: '2026-05-18', siteName: 'Ras Umm Sid' })), numbers: new Map(), error: undefined };
    stubPlaces([], []);
    stubDives(buddy);
    const t = await typed('ras');
    expect(textIn(t).filter((text) => text === 'Ras Umm Sid')).toHaveLength(6);
    stubPlaces([row('new', 'Ras New')], []);
    await t.rerender(<SearchScreen />);
    expect(heads(t)).toEqual(['Sites · 1', 'Dives · 6']);
    expect(textIn(t).filter((text) => text === 'Ras Umm Sid')).toHaveLength(6);
  });

  // Found by the second look of the same review: a table that has not answered is not an empty one.
  it('takes no group for a lone one before every table has answered', async () => {
    const nine = { dives: Array.from({ length: 9 }, (_, i) => dive({ id: `d${i}`, date: '2026-05-18', siteName: 'Ras Umm Sid' })), numbers: new Map(), error: undefined };
    stubPlaces([], [], { resolved: false });
    stubDives(nine);
    const t = await typed('ras');
    expect(textIn(t)).toContain('Show all 9');
    stubPlaces(RAS, CENTRES);
    await t.rerender(<SearchScreen />);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Sites · 5', 'Show all 9']));
  });

  // A dive written ahead (#40) is not *dived here*, and the site's own list counts it all the same.
  it('says of a place with a dive written ahead what its list says', async () => {
    stubDives({ dives: [dive({ id: 'ahead', date: '2999-01-01', siteId: 'galum', siteName: 'Ras Abu Galum' })], numbers: new Map(), error: undefined });
    expect(textIn(await typed('galum'))).toContain('EG · Shore · Ocean · 30.0 m · 1 dive');
  });

  // Found by the independent review of PR #257. A list scrolled far down keeps its offset when it is handed
  // a shorter one, so a word would open on its last group; and scrolling it up by hand takes the focus out
  // of the field in a browser, where any scroll dismisses the keyboard. A list of its own for every word
  // does neither, and this is the one thing Jest can see of it: a new word, a new list.
  it('draws every word a list of its own, and keeps it while the word is the same', async () => {
    const t = await typed('ras');
    const list = () => (t.root ? t.root.queryAll((n) => n.props?.keyboardDismissMode !== undefined) : [])[0];
    const first = list();
    expect(first).toBeDefined();
    await fireEvent.changeText(findField(t), 'ras ');
    expect(list()).toBe(first);
    await fireEvent.changeText(findField(t), 'ras u');
    expect(list()).not.toBe(first);
  });

  it('draws only the groups that hold something', async () => {
    expect(heads(await typed('thistle'))).toEqual(['Sites · 1']);
  });

  it('finds a site by its region', async () => {
    (useDiveRegions as jest.Mock).mockReturnValue({ regions: [{ id: 'red', name: 'Red Sea', countries: ['EG'] }], byId: new Map(), resolved: true, error: undefined });
    stubPlaces([row('elph', 'Elphinstone', { regionId: 'red' })], []);
    expect(textIn(await typed('red sea'))).toContain('Elphinstone');
  });

  // §2.3: the server supplements the device, for both catalogues and with each one's own writer.
  it('asks the server about both catalogues, each with its own writer', async () => {
    await typed('ras');
    const asked = (useCatalogueSupplement as jest.Mock).mock.calls.filter(([word]) => word === 'ras').map(([, ...pair]) => pair);
    expect(asked).toEqual(expect.arrayContaining([[searchSites, applyPulledDiveSites], [searchCenters, applyPulledDiveCenters]]));
  });

  describe('with something missing', () => {
    // #158, and #106's rule for every search over the catalogue: until the download is done, "nothing"
    // is not known to be so.
    it.each([
      ['running', ['Downloading dive sites and centres…']],
      ['failed', ['Couldn’t download the dive sites and centres just now. Ponor will try again on its own.', 'Try again']],
    ] as const)('never says that nothing matches while the first download is %s', async (download, said) => {
      mockDownload.mockReturnValue(download);
      const t = await typed('nowhere');
      expect(textIn(t)).toEqual(['No dives match your search.', ...said]);
    });

    // #106: one failure, one answer, wherever it is read: under what was found, and where nothing was.
    it.each(['thistle', 'nowhere'])('asks for a failed download again from under the results of “%s”', async (word) => {
      mockDownload.mockReturnValue('failed');
      (syncEngine.request as jest.Mock).mockReset().mockResolvedValue({ kind: 'failed' });
      const t = await typed(word);
      const again = t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Try again')[0];
      expect(textIn(t).at(-1)).toBe('Try again');
      await fireEvent.press(again as never);
      expect(syncEngine.request).toHaveBeenCalledTimes(1);
    });

    // The second review of PR #258: a new word is a new list and a new card, and the press was forgotten with
    // the old one, its ring while the try was still out and its answer after that.
    it('remembers the press while the diver types on', async () => {
      let end: (outcome: { kind: 'failed' }) => void = () => undefined;
      (syncEngine.request as jest.Mock).mockReset().mockReturnValue(new Promise((done) => { end = done; }));
      mockDownload.mockReturnValue('failed');
      const t = await typed('now');
      const again = () => t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Try again')[0] as never as { props: { accessibilityState: object } };
      await fireEvent.press(again() as never);
      await fireEvent.changeText(findField(t), 'nowh');
      expect(again().props.accessibilityState).toEqual({ disabled: true, busy: true });
      await act(async () => end({ kind: 'failed' }));
      await waitFor(() => expect(textIn(t).join(' ')).toContain('Still couldn’t download'), { timeout: 4000 });
      await fireEvent.changeText(findField(t), '');
      expect(textIn(t).join(' ')).toContain('Still couldn’t download');
      expect(syncEngine.request).toHaveBeenCalledTimes(1);
    });

    // A new phone signed in with no signal: neither the places nor the dives ever came.
    it.each([
      ['failed', {}, 'Your logbook isn’t all here yet.'],
      ['done', { error: new Error('disk') }, null],
    ] as const)('offers the download and says what the logbook lacks (%s)', async (logbook, over, sentence) => {
      mockDownload.mockReturnValue('failed');
      mockLogbook.mockReturnValue(logbook);
      stubDives({ dives: [], numbers: new Map(), error: undefined, ...over });
      const said = textIn(await typed('nowhere'));
      expect(said.slice(-2)).toEqual(['Try again', sentence ?? logbookUnreadable()]);
      expect(said).not.toContain('No dives match your search.');
    });

    // A catalogue that cannot be read is not made readable by a download. Half of one still waits for it.
    it('offers no download over a catalogue that cannot be read, and does over half of one', async () => {
      stubPlaces([], [], { error: new Error('disk') });
      mockDownload.mockReturnValue('failed');
      expect(textIn(await typed('nowhere'))).toEqual(['No dives match your search.', catalogueUnreadable()]);
      for (const broken of [mockUseDiveSites, mockUseDiveCenters]) {
        await cleanup();
        stubPlaces([], []);
        broken.mockImplementation(() => ({ sites: [], centers: [], resolved: true, error: new Error('disk') }));
        const said = textIn(await typed('nowhere'));
        expect(said.slice(0, 2)).toEqual(['No dives match your search.', catalogueUnreadable()]);
        expect(said.at(-1)).toBe('Try again');
      }
    });

    it('says it under what was found, and keeps it in sight of a group that stands alone', async () => {
      mockDownload.mockReturnValue('running');
      stubPlaces([], []);
      stubDives({ dives: Array.from({ length: 9 }, (_, i) => dive({ id: `d${i}`, date: '2026-05-18', siteName: 'Ras Umm Sid' })), numbers: new Map(), error: undefined });
      const t = await typed('ras');
      expect(heads(t)).toEqual(['Dives · 9']);
      expect(textIn(t)).toContain('Show all 9');
      expect(textIn(t).at(-1)).toBe('Downloading dive sites and centres…');
    });

    it('says nothing before the tables have answered', async () => {
      stubPlaces([], [], { resolved: false });
      expect(textIn(await typed('nowhere'))).toEqual([]);
      await cleanup();
      stubPlaces([], []);
      mockDownload.mockReturnValue('unread');
      expect(textIn(await typed('nowhere'))).toEqual([]);
    });

    // A guest who signs in has the catalogue already, and their account's dives are still to come.
    it.each([
      ['running', 'Downloading your logbook…'],
      ['failed', 'Your logbook isn’t all here yet.'],
    ] as const)('never says that no dive matches while the logbook is %s', async (logbook, sentence) => {
      mockLogbook.mockReturnValue(logbook);
      expect(textIn(await typed('nowhere'))).toEqual([sentence]);
      await cleanup();
      const found = await typed('thistle');
      expect(heads(found)).toEqual(['Sites · 1']);
      expect(textIn(found).at(-1)).toBe(sentence);
    });

    it('says nothing before it is known whether the logbook is whole', async () => {
      mockLogbook.mockReturnValue('unread');
      expect(textIn(await typed('nowhere'))).toEqual([]);
    });

    it('finds the places when the logbook cannot be read, and says what is missing', async () => {
      stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
      const t = await typed('ras');
      expect(heads(t)).toEqual(['Sites · 5', 'Centres · 1']);
      expect(textIn(t).at(-1)).toBe(logbookUnreadable());
      await cleanup();
      expect(textIn(await typed('nowhere'))).toEqual([logbookUnreadable()]);
    });

    it('finds the dives when the catalogue cannot be read, and says what is missing', async () => {
      stubPlaces([], [], { error: new Error('disk') });
      const t = await typed('ras');
      expect(heads(t)).toEqual(['Dives · 2']);
      expect(textIn(t).at(-1)).toBe(catalogueUnreadable());
      await cleanup();
      expect(textIn(await typed('nowhere'))).toEqual(['No dives match your search.', catalogueUnreadable()]);
    });
  });

  it('names its groups and its field in Czech', async () => {
    setActiveLanguage('cs');
    try {
      const t = await typed('ras');
      expect(textIn(t)).toEqual(expect.arrayContaining(['Lokality · 5', 'Ponory · 2', 'Centra · 1', 'Zobrazit všech 5']));
      expect(findField(t).props.placeholder).toBe('Ponory, lokality a centra');
      await cleanup();
    } finally {
      setActiveLanguage('en');
    }
  });
});

// ---------------------------------------------------------------------------------------
// The two lists, while nothing is typed (#160)
// ---------------------------------------------------------------------------------------

describe('the way to the two lists', () => {
  const row = (t: RenderResult, label: string) => {
    const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
    if (!node) throw new Error(`no row labelled ${label}`);
    return node;
  };
  const labels = (t: RenderResult) =>
    (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) => String(n.props.accessibilityLabel));

  it('offers each list with its count, and opens it', async () => {
    stubDives(TWO_DIVES);
    stubCatalogue(4148, 4237);
    const t = await render(<SearchScreen />);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Browse', 'Dive sites', '4148', 'Dive centres', '4237']));
    await fireEvent.press(row(t, 'Dive sites: 4148 sites'));
    await fireEvent.press(row(t, 'Dive centres: 4237 centres'));
    expect(mockRouterPush.mock.calls).toEqual([['/sites'], ['/centers']]);
  });

  it('marks each as a row that opens a page', async () => {
    stubDives(TWO_DIVES);
    const t = await render(<SearchScreen />);
    for (const label of ['Dive sites: 3 sites', 'Dive centres: 2 centres']) {
      expect(row(t, label).queryAll((n) => n.props?.testID === 'row-mark-page')).toHaveLength(1);
    }
  });

  // What the diver added (#150): a row under the two, for a diver who has added something.
  describe('and to what the diver added', () => {
    const own = { createdBy: 'me', status: 'private' };
    beforeEach(() => {
      stubDives(TWO_DIVES);
      mockLogbookViewer.mockReturnValue({ signedIn: true, userId: 'me' });
      stubPlaces([place('a', 'Kamena vrata', own), place('b', 'Blue Hole')], [place('c', 'Dive Komorač', own)]);
    });
    afterEach(() => mockLogbookViewer.mockReturnValue({ signedIn: false, userId: null }));

    it('counts both kinds together, and opens the page', async () => {
      const t = await render(<SearchScreen />);
      expect(textIn(t).slice(0, 7)).toEqual(['Browse', 'Dive sites', '2', 'Dive centres', '1', 'Added by you', '2']);
      await fireEvent.press(row(t, 'Added by you: 1 site · 1 centre'));
      expect(mockRouterPush).toHaveBeenCalledWith('/added');
    });

    it('has no row for a diver who added nothing', async () => {
      stubPlaces([place('b', 'Blue Hole')], []);
      expect(textIn(await render(<SearchScreen />))).not.toContain('Added by you');
    });

    // The places of an account come down with its logbook, and the catalogue may be here long before.
    it.each(['running', 'failed', 'unread'] as const)('counts nothing while the logbook is %s', async (logbook) => {
      mockLogbook.mockReturnValue(logbook);
      expect(labels(await render(<SearchScreen />))).toContain('Added by you');
    });

    it('counts a guest’s whatever became of the catalogue’s download', async () => {
      mockLogbookViewer.mockReturnValue({ signedIn: false, userId: null });
      stubPlaces([place('a', 'Kamena vrata', { createdBy: null, dirty: true, status: 'private' })], []);
      mockDownload.mockReturnValue('failed');
      expect(labels(await render(<SearchScreen />))).toContain('Added by you: 1 site');
    });

    it('counts nothing before both tables have answered', async () => {
      stubPlaces([place('a', 'Kamena vrata', own)], [], { resolved: false });
      expect(labels(await render(<SearchScreen />))).toContain('Added by you');
    });

    it('counts nothing of a table that could not be read', async () => {
      stubPlaces([place('a', 'Kamena vrata', own)], [], { error: new Error('disk') });
      expect(labels(await render(<SearchScreen />))).toContain('Added by you');
    });
  });

  it('makes room for what was found once something is typed, and comes back when it is cleared', async () => {
    stubDives(TWO_DIVES);
    const t = await render(<SearchScreen />);
    await fireEvent.changeText(findField(t), 'Blue');
    expect(textIn(t)).not.toContain('Browse');
    await fireEvent.changeText(findField(t), '');
    expect(textIn(t)).toContain('Browse');
  });

  // §10: no answer, no statement. What has landed of a first download is not the catalogue's size, and
  // a table nobody has read, or could read, is not an empty one. The lists can be opened all the same.
  it.each([
    ['the first download is running', 'running', {}],
    ['the first download failed', 'failed', {}],
    ['the device has not been asked yet', 'unread', {}],
    ['the tables have not answered', 'done', { resolved: false }],
    ['the tables could not be read', 'done', { error: new Error('disk') }],
  ] as const)('states no count while %s', async (_, download, over) => {
    stubDives(TWO_DIVES);
    stubCatalogue(1200, 40, over);
    mockDownload.mockReturnValue(download);
    const t = await render(<SearchScreen />);
    expect(labels(t)).toEqual(expect.arrayContaining(['Dive sites', 'Dive centres']));
    expect(textIn(t).join(' ')).not.toMatch(/1200|40/);
    await fireEvent.press(row(t, 'Dive sites'));
    expect(mockRouterPush).toHaveBeenCalledWith('/sites');
  });

  // #158's words, said where a diver looks for a place. They replace the line about what a typed word
  // searches rather than joining it: it is the thing to know first.
  it.each([
    ['running', 'Downloading dive sites and centres…'],
    ['failed', 'Couldn’t download the dive sites and centres just now. Ponor will try again on its own.'],
  ] as const)('says how the first download is going: %s', async (download, sentence) => {
    stubDives(TWO_DIVES);
    mockDownload.mockReturnValue(download);
    const t = await render(<SearchScreen />);
    expect(textIn(t)).toContain(sentence);
    expect(textIn(t).join(' ')).not.toContain('Type a name to find a dive');
  });

  // #106: the lists are a page further, and the press is here.
  it('asks for a failed download again from the page itself', async () => {
    stubDives(TWO_DIVES);
    mockDownload.mockReturnValue('failed');
    (syncEngine.request as jest.Mock).mockReset().mockResolvedValue({ kind: 'failed' });
    const t = await render(<SearchScreen />);
    expect(syncEngine.request).not.toHaveBeenCalled();
    await fireEvent.press(row(t, 'Try again'));
    expect(syncEngine.request).toHaveBeenCalledTimes(1);
    expect(t.root?.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').downloadNoticeLeading))).toHaveLength(1);
    // The card is the sentence: it does not stand under it a second time.
    expect(textIn(t).filter((said) => said.startsWith('Couldn’t download'))).toHaveLength(1);
  });

  it.each(['running', 'done', 'unread'] as const)('has nothing to press while the download is %s', async (state) => {
    stubDives(TWO_DIVES);
    mockDownload.mockReturnValue(state);
    expect(textIn(await render(<SearchScreen />))).not.toContain('Try again');
  });

  // A logbook that cannot be read takes the dives away and not the lists, which are another table's.
  it('keeps the lists when the logbook cannot be read, and says so', async () => {
    stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
    const t = await render(<SearchScreen />);
    expect(textIn(t)).toEqual(expect.arrayContaining(['Dive sites', 'Dive centres', logbookUnreadable()]));
  });

  // The keyboard is up from the moment the page opens. A first press that only put it away would be a
  // row that does not answer. What the two props do is React Native's, and was seen on the simulator.
  it('keeps a first press on a row for the row, and not for the keyboard', async () => {
    stubDives(TWO_DIVES);
    const t = await render(<SearchScreen />);
    const [scroll] = t.root ? t.root.queryAll((n) => n.props?.keyboardDismissMode !== undefined) : [];
    expect(scroll?.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroll?.props.keyboardDismissMode).toBe('on-drag');
  });

  it('says it all in Czech', async () => {
    setActiveLanguage('cs');
    try {
      stubDives(TWO_DIVES);
      stubCatalogue(5, 2);
      const t = await render(<SearchScreen />);
      expect(textIn(t)).toEqual(expect.arrayContaining(['Procházet', 'Potápěčské lokality', 'Potápěčská centra']));
      expect(labels(t)).toEqual(expect.arrayContaining(['Potápěčské lokality: 5 lokalit', 'Potápěčská centra: 2 centra']));
      await cleanup();
    } finally {
      setActiveLanguage('en');
    }
  });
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

  /** The three states this screen keeps apart, said in Czech: nothing typed, nothing found,
   * and a logbook that would not open. The last is `logbookUnreadable`'s, shared with four
   * other screens. */
  it('keeps its three states apart in Czech', async () => {
    stubDives({ dives: [dive({ id: 'a', siteName: 'Vis' })], numbers: new Map() });
    const t = await render(<SearchScreen />);
    expect(textIn(t).join(' ')).toContain('Napište název a najdete ponor');

    await fireEvent.changeText(findField(t), 'nic takového');
    expect(textIn(t).join(' ')).toContain('Hledání nic neodpovídá.');
    await cleanup();

    stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
    const failed = await render(<SearchScreen />);
    expect(textIn(failed).join(' ')).toContain('Deník se nepodařilo otevřít.');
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
    stubDives({ dives: [dive({ id: 'a', siteName: 'Vis' })], numbers: new Map() });
    const t = await render(<SearchScreen />);
    expect(textIn(t).join(' ')).toContain('Type a name to find a dive');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t).join(' ')).toContain('Napište název a najdete ponor');
    expect(textIn(t).join(' ')).not.toContain('Type a name to find a dive');
  });
});

/**
 * M3m's second wave. The dock cleared the home indicator whether or not anything was covering
 * it, so with the keyboard up — which on this screen is *always*, the field takes focus on
 * arrival — the whole inset was spent on an indicator behind the keys, and the dock rode that
 * much higher than it should. `liftedBottomInset` (theme/styles.ts) is the rule now.
 */
it('stops clearing the home indicator once the keyboard is covering it', async () => {
  stubDives(TWO_DIVES);
  const paddingWhileKeyboard = async (shown: boolean) => {
    mockKeyboardShown.mockReturnValue(shown);
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 320, height: 640 }, insets: { top: 0, left: 0, right: 0, bottom: 34 } }}
      >
        <SearchScreen />
      </SafeAreaProvider>,
    );
    const style = [findDock(t).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
    return style.reduce(
      (acc: number | undefined, s) => (typeof s.paddingBottom === 'number' ? s.paddingBottom : acc),
      undefined,
    );
  };

  const keyboardDown = await paddingWhileKeyboard(false);
  const keyboardUp = await paddingWhileKeyboard(true);
  // The dock's own gap survives either way — it is what keeps the field off the keys.
  expect(keyboardUp).toBeGreaterThan(0);
  // ...and the 34 pt of indicator clearance is exactly what stops being spent.
  expect(keyboardDown).toBe(keyboardUp! + 34);
});

/**
 * **M3n, and this screen is where the fault was worst.** `DiveRow` used to withhold a logged
 * dive's date because "its trip header already states the day" — a reason belonging to
 * `DivesScreen` alone. Search has no headers at all, so two dives at one site came back as two
 * identical rows differing only by number and time of day, with the one fact that tells them
 * apart missing from the screen entirely. That is the case a diver searches in.
 */
it('dates each result, since nothing on this screen says when a dive was', async () => {
  stubDives({
    dives: [
      dive({ id: 'a', date: '2026-06-12', siteName: 'Marsa Shona', timeIn: '09:15' }),
      dive({ id: 'b', date: '2026-08-20', siteName: 'Marsa Shona', timeIn: '13:40' }),
    ],
    numbers: new Map([
      ['a', 7],
      ['b', 8],
    ]),
    error: undefined,
  });
  const t = await render(<SearchScreen />);
  await fireEvent.changeText(findField(t), 'marsa');

  const text = textIn(t).join(' ');
  // Both, and different: the two dates are what separate two results at one site.
  expect(text).toContain('12 Jun 2026');
  expect(text).toContain('20 Aug 2026');
});

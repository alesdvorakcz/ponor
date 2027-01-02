// The package's own official Jest mock. DivesScreen calls `useSafeAreaInsets()` again — the
// screen root's top clearance is read off the device (`screenTopInset`, theme/styles.ts) so
// that it clears a Dynamic Island rather than a notch — and the real hook throws without a
// Provider ancestor, which a bare render has none of. Imported first, and named `mock...`,
// for the babel-plugin-jest-hoist reason DiveFormScreen.test.tsx records: a jest.mock()
// factory may only close over out-of-scope identifiers starting with `mock`/`require`, and
// every jest.mock() call is hoisted above every import regardless.
//
// The mock reports zero insets unless a `SafeAreaProvider` supplies some, which is exactly
// what the tests below want: every pre-existing test renders bare and gets the app's own 48,
// unchanged, and only the two that care about the island wrap the screen in a provider that
// reports one.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, screen, waitFor, type RenderResult } from '@testing-library/react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { Alert, BackHandler, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { syncEngine } from '../cloud/syncEngine';
import { dismissSignInNotice, leaveSignInNotice, signInNotice } from '../cloud/signInNotice';
import { offersAccount } from '../cloud/accountOffer';
import { useAuthSession } from '../cloud/useAuthSession';
import { usePendingChanges } from '../cloud/usePendingChanges';
import { dive } from '../domain/diveFixture';
// The real numbering rule, not a stub: §2.5's numbers are computed, so a test that
// hand-wrote them would be asserting its own arithmetic rather than the app's.
import { assignDiveNumbers } from '../domain/diveNumber';
import { type ProfilePoint } from '../domain/profile';
import { reorderDivesForDate, softDeleteDive, type ReorderOutcome } from '../db/dives';
import { runExport } from '../cloud/logbookExport';
import {
  dismissExportNotice,
  exportPageInFront,
  exportPageOpened,
  exportReport,
  sayExport,
  type ExportReport,
} from '../db/exportNotice';
import { dismissImportNotice, importNotice, leaveImportNotice, type ImportReport } from '../db/importNotice';
import { beginLogbookAct, forgetLogbookAct } from '../db/logbookAct';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSampleShapes } from '../db/useDiveSampleShapes';
import { useUnitSystem } from '../db/useUnitSystem';
import { useWideLayout, useWindowLayout } from '../hooks/useWideLayout';
import { pressedAgain } from '../navigation/tabAgain';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { formatDiveCount, formatPendingChanges, NON_BREAKING_SPACE } from '../format/display';
import { setActiveLanguage } from '../i18n';
import { depthBandColor } from '../theme/depth';
import { themeFor } from '../theme/resolve';
import { makeStyles, screenBottomInset, screenTopInset } from '../theme/styles';
import { tokens } from '../theme/tokens';
import { logbookUnreadable } from '../domain/logbook';
import { missingBasicsById } from '../domain/unfinished';
import DivesScreen, { syncFailedMessage } from './DivesScreen';

// Jest hoists jest.mock() calls above the imports above at transform time regardless of
// where it sits textually, so it can live here without an import/first violation.
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
// Task 6's row sparkline map, mocked per module exactly as `useUnitSystem` below is: a live
// database read this screen must be renderable without, with a DEFAULT rather than a bare
// `jest.fn()` — unlike `useDives` above, nothing before this task ever called this hook, so
// every pre-existing test in this file renders with no opinion about it at all and must keep
// getting back "nothing has a series" rather than `undefined` (which `.get()` cannot survive).
jest.mock('../db/useDiveSampleShapes', () => ({
  useDiveSampleShapes: jest.fn(() => ({ shapes: new Map(), resolved: true, error: undefined })),
}));
// **`DiveDetailScreen`'s read, not this screen's** — mocked here because the wide (tablet)
// layout renders that component directly beside the list, so every hook it calls is a hook
// this file's tests mount. It reaches `expo-sqlite`'s `addDatabaseChangeListener` through
// `useLiveQuery`, which does not exist under Jest, so the three wide-layout tests below throw
// on render without this. Default `samples: null`: the pane draws no card, which is what those
// three tests were asserting about before the card existed and still are.
jest.mock('../db/useDiveSamples', () => ({
  useDiveSamples: jest.fn(() => ({ samples: null, resolved: true, error: undefined })),
}));
// The embedded detail's other live read — a dive's one site (#27's second review) — for the
// same reason: no `useLiveQuery` under Jest. No site, which is what a logged dive reads anyway.
jest.mock('../db/useDiveSite', () => {
  const useDiveSite = jest.fn((_id: string | null): unknown => null);
  return { useDiveSite, useDiveSiteRead: jest.fn((id: string | null) => ({ site: useDiveSite(id), resolved: true })) };
});
// The embedded detail resolves a dive's gear against the diver's own (#58); this diver owns none.
jest.mock('../db/useGearItems', () => ({
  useGearItems: jest.fn(() => ({ items: [], resolved: true, error: undefined })),
}));
// The unit preference (§3), mocked per module exactly as `useDives` is above and for the
// same reason: it is a live database read, and this screen must be renderable in either
// system without one. Left on its own default, `metric`, by every test that does not care
// — which is what keeps the existing assertions below reading in metres, unchanged.
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
// §7.5's three new dependencies of this screen, each mocked per module for the reason
// `useDives` above is: all three are live reads of something outside the screen — the dirty
// flags, the keychain, and the app's one sync engine — and this screen has to be renderable in
// every combination of them without any of the three.
//
// **The defaults are what a signed-out device with nothing owed looks like**, which is exactly
// what every pre-existing test in this file was rendering before M2h: no pending line, no
// refresh control, nothing changed. Only the tests that are about §7.5 move them.
jest.mock('../cloud/usePendingChanges', () => ({ usePendingChanges: jest.fn(() => 0) }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
// Issue #24's offer is `offersAccount`'s to decide (its own suite pins the three halves); here
// it is a switch, off unless a test turns it on, so every older test sees the screen it always did.
jest.mock('../cloud/accountOffer', () => ({ offersAccount: jest.fn(() => false) }));
jest.mock('../cloud/syncEngine', () => ({
  syncEngine: { request: jest.fn(), requestAfterSave: jest.fn(), runExclusive: jest.fn(), stop: jest.fn() },
}));

// DivesScreen calls this one directly (via ReorderControls.tsx's applyReorder), unlike
// every read, which goes through the mocked useDives() above — mocked separately so a
// reorder test can control exactly what ReorderOutcome it resolves with, without a real
// database.
jest.mock('../db/dives', () => ({ reorderDivesForDate: jest.fn(), softDeleteDive: jest.fn() }));
// `softDeleteDive` joins it for the wide layout below: the embedded DiveDetailScreen owns the
// delete, and Jest mocks a module once per test FILE regardless of which file under test does
// the importing. Left out, the embedded pane would call `undefined` and report a failed delete.
// A bare jest.fn() returns undefined, which is falsy — every pre-existing test below, none
// of which mentions wide layouts, is unaffected and keeps exercising the narrow layout.
// Only the wide-layout tests near the bottom of this file set this to true.
// One answer drives both hooks, as it does in the app: `useWideLayout` is `useWindowLayout`'s first
// field. A wide window has the rail unless a test says otherwise (a 13-inch iPad held upright).
jest.mock('../hooks/useWideLayout', () => {
  const isWideNow = jest.fn();
  const layout = () => (isWideNow() ? { wide: true, rail: 'full', pane: 1060 } : { wide: false, rail: 'none', pane: 393 });
  return { ...jest.requireActual('../hooks/useWideLayout'), useWideLayout: isWideNow, useWindowLayout: jest.fn(layout) };
});
// The rule itself, untouched and watched: the missing tag's memo is a claim about how often the
// screen asks it (#40's final review), which only a count of the calls can check.
jest.mock('../domain/unfinished', () => {
  const actual = jest.requireActual<typeof import('../domain/unfinished')>('../domain/unfinished');
  return { ...actual, missingBasicsById: jest.fn(actual.missingBasicsById) };
});
// Needed once this screen can embed DiveDetailScreen.tsx (the wide layout, below): that
// component imports both of these names from expo-router itself (see its own test file),
// and Jest mocks a module once per test FILE regardless of which file under test does the
// importing. `router` doubles as this screen's own real navigation call for the narrow
// layout (`openDive`/`logDive`).
const mockTabPress = new Set<() => void>();
const mockNavigation = {
  isFocused: jest.fn(() => true),
  addListener: jest.fn((event: string, heard: () => void) => {
    if (event === 'tabPress') mockTabPress.add(heard);
    return () => mockTabPress.delete(heard);
  }),
};
// What a press on *Share the file* asks for is asserted here; what comes of it is its own suite's (#216).
jest.mock('../cloud/logbookExport', () => ({
  ...jest.requireActual('../cloud/logbookExport'),
  runExport: jest.fn(),
}));
const mockRunExport = runExport as jest.Mock;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: jest.fn(),
  useIsFocused: jest.fn(() => true),
  // The navigator's own bar, under 600: it tells the screen of every press on its tab.
  useNavigation: jest.fn(() => mockNavigation),
}));

// Adapted from the brief's react-test-renderer-shaped example to the API the installed
// @testing-library/react-native@14 actually exposes — the same adaptation already used in
// DiveRow.test.tsx and DepthValue.test.tsx: `render` wraps its own `act()` and is async,
// its `root` is a `test-renderer` `TestInstance` exposing `queryAll(predicate)` rather than
// `findAllByType`, and its tree holds host elements only. Assertions are otherwise
// unchanged from the brief's own text.
function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function textIn(t: RenderResult): string[] {
  return textNodesOf(t)
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string')
    .map(words);
}

/**
 * A line read back with its non-breaking spaces normalised to ordinary ones.
 *
 * The summary line under the title sets every space INSIDE a figure as U+00A0 so it can only
 * wrap at a middot (§0.6, M1m — `formatLogbookSummary` owns that and display.test.ts pins it).
 * On screen and in a diff a U+00A0 is a space, so every assertion in this file about what the
 * screen SAYS reads through this: the alternative is expectations carrying invisible characters
 * that no reader can verify, failing for a reason none of them is about. Where a line may break
 * is not this file's claim to make.
 */
function words(line: string): string {
  return line.replaceAll(NON_BREAKING_SPACE, ' ');
}

/** The capsule's leading glyph — the magnifier that opens `/search`. Matched on the label
 * rather than the symbol because the label is what this screen decides and a screen reader
 * hears; which SF Symbol it draws is ActionCapsule.test.tsx's concern. It has ONE label now:
 * the glyph used to toggle between a magnifier and an × while the field lived on this
 * screen, and reports no state at all since the field moved to one of its own. */
function findSearchToggle(t: RenderResult) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Search') : [];
  if (!node) throw new Error('DivesScreen did not render a "Search" control');
  return node;
}

/** Every "Move ... up" / "Move ... down" control, in tree order. Matched by
 * prefix/suffix, not the exact label, because ReorderControls.tsx's `rowLabel`
 * now bakes each row's own site name and position into the label text (the
 * fix for this task's Minor finding) — see ReorderControls.test.tsx for
 * coverage of that label's actual content. */
function findAllMoveButtons(t: RenderResult, direction: 'up' | 'down') {
  return t.root
    ? t.root.queryAll(
        (n) =>
          typeof n.props?.accessibilityLabel === 'string' &&
          n.props.accessibilityLabel.startsWith('Move ') &&
          n.props.accessibilityLabel.endsWith(` ${direction}`),
      )
    : [];
}

/** Every DayStrip action currently reading "Reorder" (mode off) or "Done" (mode on), in
 * tree order — DayStrip.tsx always labels its one Pressable `Reorder ${date}` or
 * `Done reordering ${date}`, so matching that prefix finds the button regardless of
 * which day it belongs to (tests that care which day use the count/order instead, the
 * same way findAllMoveButtons's own callers do). M1c task 6: hand-ordering now goes
 * through this toggle first — no test below can reach a day's arrows without pressing it. */
function findDayStripAction(t: RenderResult, mode: 'Reorder' | 'Done') {
  const prefix = mode === 'Reorder' ? 'Reorder ' : 'Done reordering ';
  return t.root
    ? t.root.queryAll(
        (n) => n.props?.accessibilityRole === 'button' && typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(prefix),
      )
    : [];
}

/** Every node currently dimmed by DivesScreen.tsx's `reorderDimmed` style (opacity
 * 0.32) — styles.ts's own comment on that key: applied to every row that is not part of
 * the one active reorder day, once some day is active. */
function dimmedNodes(t: RenderResult) {
  return t.root
    ? t.root.queryAll((n) => {
        const style = [n.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[];
        return style.some((s) => s.opacity === 0.32);
      })
    : [];
}

/** Toggling a DayStrip changes the SectionList's own `data` length (a `reorderGroup`
 * entry replaces N separate `dive` entries, or back), which is enough of a reshape that
 * VirtualizedList schedules its own internal, low-priority cell-range update up to
 * `updateCellsBatchingPeriod` (default 50 ms) later. A test that toggles more than one
 * strip needs this flushed, inside act(), before the NEXT interaction — otherwise that
 * timer can fire between two un-act()-wrapped steps and log a "not wrapped in act(...)"
 * warning, or worse, bleed into whichever test runs next (this file already flags that
 * exact risk, for a different cause, in the concurrency test below). Every test that
 * presses at most one DayStrip toggle never reaches this path and does not need it. */
async function pressToggleAndSettle(node: NonNullable<RenderResult['root']>) {
  await fireEvent.press(node);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

/** The SectionList's own scrollable host node, found by the `onScroll` handler
 * `VirtualizedList` attaches to it internally.
 *
 * This screen used to set that prop itself, wiring `useHideOnScroll` to it so the floating
 * capsule could recede off the sticky trip headers it covered. The capsule floats again and
 * this screen still listens to the scroll for nothing at all — because the headers no longer
 * stick (M1k), which is what made the recede unnecessary rather than the capsule moving. So
 * the lookup is still worth having: it is what lets a test scroll the list and check that the
 * capsule did NOT move. */
function findScrollable(t: RenderResult) {
  const [node] = t.root ? t.root.queryAll((n) => typeof n.props?.onScroll === 'function') : [];
  if (!node) throw new Error('DivesScreen did not render a scrollable node');
  return node;
}

/** **Which of the list's rows are stuck to the top of its viewport**, read off the rendered
 * scroll node as `stickyHeaderIndices` — the EFFECT of `stickySectionHeadersEnabled` rather
 * than the prop.
 *
 * That distinction is the whole guarantee. RN resolves the prop inside SectionList as
 * `props.stickySectionHeadersEnabled ?? Platform.OS === 'ios'` (SectionList.js:244), so
 * omitting it is not "off", it is "on" everywhere this app has ever been looked at. Measured
 * on this tree, not assumed: with sticky headers the array is each header's index (`[1, 4]`
 * for two sections under a list header), with them off it is `[]`, and with the prop DELETED
 * it is `[1, 4]` again. Nothing about the source line looks different in the third case. */
function stickyIndices(t: RenderResult): unknown {
  return findScrollable(t).props.stickyHeaderIndices;
}

/** The screen's FLOATING CAPSULE — §3's search/`+` capsule on the branches that offer it, and
 * nothing else. Located by the one style its wrapper wears, which carries the whole of its
 * position (theme/styles.ts) rather than composing anything at the call site.
 *
 * Named `findFloatingRow` through three homes while the capsule floated the first time (a
 * strip at the bottom of the screen, then the same strip turned the other way up over the
 * list's first rows), then `findHeadingRow` while it shared the title's line, then `findBar`
 * while it sat in a pinned bar of its own. It floats again (M1k) — beside the title this
 * time, over a list whose headers no longer stick. */
function findCapsule(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').capsuleColumn))
    : [];
  if (!node) throw new Error('DivesScreen did not render its floating capsule');
  return node;
}

/** The one "Dives" the screen draws. Returns every match, not the first, because the count
 * is itself an assertion in more than one test below: the owner's call is that NO compact
 * title fades in as the large one scrolls away, so a second one appearing at any offset is a
 * defect and not a detail. */
function findTitles(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('Dives')) : [];
}

/** The "+" — now the capsule's trailing glyph rather than a 60 dp circle, and matched by
 * the same accessibilityLabel it carried as a circle, which EmptyState's differently
 * labelled primary action (rendered only on the empty-logbook branch, never alongside this
 * one) can never collide with. */
function findLogDive(t: RenderResult) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive') : [];
  if (!node) throw new Error('DivesScreen did not render the "+"');
  return node;
}

/** A DiveRow, found by its own number badge ("#<n>") rather than its site name: a
 * centre-less trip's TripHeader is titled after that same site name (domain/trips.ts's
 * `tripKeyOf`), so matching on the name would find the header FIRST — and pressing it would
 * silently do nothing, since it carries no press handler for `fireEvent.press` to climb to
 * (see fire-event.js's own `findEventHandler`: no handler found up the tree just returns,
 * it doesn't throw). "#<n>" is unique to DiveRow. Presses any Text node inside the row;
 * `fireEvent.press` climbs to the nearest ancestor with a press handler regardless of which
 * descendant it's called on (the same mechanism DiveRow.test.tsx's own top note relies on
 * for `fireEvent.press(t.root)`). Throws rather than returning undefined, matching
 * findSearchInput's contract above. */
function findRow(t: RenderResult, number: number) {
  const [node] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(`#${number}`)) : [];
  if (!node) throw new Error(`DivesScreen did not render a row numbered #${number}`);
  return node;
}

// Task 6's row sparkline: a small hand-rolled series is enough to prove the wiring reaches the
// row at all (below) — `ProfileSparkline.test.tsx` and `DiveRow.test.tsx` already own the real
// fixture and the shape-drawing rules.
const SERIES: ProfilePoint[] = [
  { t: 0, v: 5 },
  { t: 30, v: 12 },
  { t: 60, v: 3 },
];

const mockUseDives = useDives as jest.Mock;
/**
 * The one place this file stubs `useDives()`, and deliberately `mockImplementation` rather
 * than `mockReturnValue`.
 *
 * The real hook hands back a **brand-new object holding a brand-new array on every render**:
 * `composeDives`'s `toDives` is `rows.map(toDive).sort(...)` (db/dives.ts), and the wrapper
 * object is an object literal in `useDives`'s own return statement. A `mockReturnValue` stub
 * models the opposite contract — one object, referentially stable forever — and a screen
 * written against that fiction can loop infinitely in the real app while every test here
 * stays green (DiveFormScreen did exactly that). Spreading into a fresh array and a fresh
 * `Map` per call is what makes this stub model the hook's real worst case.
 */
function stubDives(state: Partial<DiveListState>) {
  mockUseDives.mockImplementation(() => ({
    // `resolved` defaults to TRUE — the read has answered — because that is what every test in
    // this file is about. It is spelled out rather than left `undefined` so this stub keeps
    // modelling a state the real hook can actually be in. See "the empty state is an answer,
    // not a default" below for what this screen does and does not key on it.
    resolved: true,
    ...state,
    dives: [...(state.dives ?? [])],
    numbers: new Map(state.numbers ?? []),
  }));
}

const mockReorderDivesForDate = reorderDivesForDate as jest.Mock;
const mockUseWideLayout = useWideLayout as jest.Mock;
const mockSoftDelete = softDeleteDive as jest.Mock;
// The wide layout embeds DiveDetailScreen, whose delete confirms through the platform Alert
// (§0.1: the red belongs to OS chrome). Spied once for the file; nothing else here calls it.
const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
afterEach(() => alertSpy.mockClear());
const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockUseDiveSampleShapes = useDiveSampleShapes as jest.Mock;
// §7.5's three, with the same "put back, not reset" treatment `useUnitSystem` above records:
// each of these has a *default* that every other test in this file depends on silently — a
// signed-out device, nothing pending, an engine nobody calls — and `mockReset()` would leave
// them returning `undefined`, which no render survives.
const mockPendingChanges = usePendingChanges as jest.Mock;
const mockAuthSession = useAuthSession as jest.Mock;
const mockOffersAccount = offersAccount as jest.Mock;
const mockSyncRequest = syncEngine.request as jest.Mock;
const mockSignedOut = () => mockAuthSession.mockReturnValue({ session: null, resolved: true });
const mockSignedIn = () =>
  mockAuthSession.mockReturnValue({ session: { user: { id: 'a-diver' } }, resolved: true });
const mockRouterPush = router.push as jest.Mock;
const mockRouterBack = router.back as jest.Mock;
const mockRouterReplace = router.replace as jest.Mock;
const mockUseLocalSearchParams = useLocalSearchParams as jest.Mock;

afterEach(() => {
  mockUseDives.mockReset();
  mockReorderDivesForDate.mockReset();
  mockUseWideLayout.mockReset();
  mockRouterPush.mockReset();
  mockUseLocalSearchParams.mockReset();
  // Put back, not reset: this mock's default IS its value (`metric`), and every test above
  // that reads a depth in metres depends on it silently. `mockReset()` would leave it
  // returning `undefined`, which no unit-formatting call site can survive — so the one test
  // that asks for imperial restores the default here rather than leaving the file's own
  // ordering to decide which suites still read in metres. Caught by that test leaking into
  // "shows no arrows until the day strip is switched on", eleven tests later.
  mockUseUnitSystem.mockReturnValue('metric');
  // Same "put back" treatment, and the same reason: nothing before Task 6 ever called this
  // hook, so every pre-existing test in this file renders with no opinion about it and must
  // keep getting back "nothing has a series" — `mockReset()` would leave it returning
  // `undefined`, which `shapes.get(...)` at the render below cannot survive.
  mockUseDiveSampleShapes.mockReturnValue({ shapes: new Map(), resolved: true, error: undefined });
  mockPendingChanges.mockReturnValue(0);
  mockSignedOut();
  mockSyncRequest.mockReset();
});

describe('the account offer on an empty logbook (issue #24)', () => {
  afterEach(() => mockOffersAccount.mockReturnValue(false));

  it('offers a guest an account, and opens the account screen from it', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    await render(<DivesScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Sign in or create an account' }));
    expect(mockRouterPush).toHaveBeenCalledWith('/account');
  });

  // One session read per screen (review of PR #52): the rule is asked of the read this screen
  // already makes for its pending line, never of a second subscription of its own.
  it('asks the offer rule of the one session read it already makes', async () => {
    const read = { session: null, resolved: true };
    mockAuthSession.mockReturnValue(read);
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    await render(<DivesScreen />);
    // The same object, not an equal one: a copy would be a read of its own in disguise.
    expect(mockOffersAccount.mock.calls.at(-1)?.[0]).toBe(read);
  });

  it('offers nothing when the hook says there is no guest to offer it to', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    const t = await render(<DivesScreen />);
    expect(textIn(t)).not.toContain('Better with an account');
    // ...and the first-run screen is otherwise whole.
    expect(textIn(t)).toContain('Log your first dive');
  });

  it('never offers an account over a logbook that has dives', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubDives({ dives: [dive({ id: 'd1', date: '2026-09-01', siteName: 'Blue Hole' })], numbers: new Map([['d1', 1]]) });
    const t = await render(<DivesScreen />);
    expect(textIn(t)).not.toContain('Better with an account');
  });
});

it('shows the empty state when there are no dives', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  expect(textIn(t).join(' ')).toContain('Log your first dive');
});

// Task 6's whole reason for calling out the wiring by name: a `samples` prop that nothing
// ever passes draws nothing, forever. This proves the map `useDiveSampleShapes()` hands back
// actually reaches the dive it names — the ordinary (single, not day-grouped) row path,
// `renderListEntry`'s `item.kind === 'dive'` branch — and not just any row at all.
it("passes each dive its own series from useDiveSampleShapes() through to its row's sparkline", async () => {
  const withSeries = dive({ id: 'has-series', date: '2026-09-01', siteName: 'Blue Hole' });
  const withoutSeries = dive({ id: 'no-series', date: '2026-08-01', siteName: 'Silfra' });
  stubDives({ dives: [withSeries, withoutSeries], numbers: new Map([['has-series', 1], ['no-series', 2]]) });
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
});

/**
 * M1f. `resolved` (useDives.ts) exists because `dives: []` means "no dives" and "not read yet"
 * at once, and every screen holding this hook asserted the first while the second was true.
 * **"You have no dives" is an answer**, and this screen's version of it is the loudest of the
 * five: `EmptyState` fills the whole screen to tell a diver with eleven logged dives that their
 * logbook is empty. Worse to see for a frame than any of the sentences, and it degrades the
 * same way under §7's sync — a diver whose data appears to have vanished is exactly the person
 * who goes hunting for a restore button.
 *
 * The pair below is one guard and needs both halves. Absent while there is no answer; PRESENT
 * the instant the answer is "no dives", because a gate that never opens — or opens on the wrong
 * polarity — leaves a first-run diver looking at a bar, a title and nothing else, with no way
 * to log anything at all. `EmptyState`'s action is the entire first-run experience (the test
 * below), and §3 gives this branch that full-size control in the thumb zone precisely because
 * it is the only way in.
 */
it('does not tell a diver their logbook is empty before it has been read', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
  const t = await render(<DivesScreen />);
  expect(textIn(t).join(' ')).not.toContain('Log your first dive');
  // The frame is still drawn, and it is the same frame: this screen names itself in every
  // state (`bar`'s own docblock), so the title does not move when the logbook lands under it.
  expect(textIn(t).join(' ')).toContain('Dives');
});

it('shows the empty state as soon as the read answers with no dives, rather than waiting for more', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: true });
  const t = await render(<DivesScreen />);
  expect(textIn(t).join(' ')).toContain('Log your first dive');
  // And it is the real control, not just the words: a gate that left the text but dropped the
  // action would read as fixed and be unusable.
  expect(
    (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).length,
  ).toBeGreaterThan(0);
});

// Review task 7, Important #4: EmptyState's primary action is the entire first-run
// experience, and a Pressable carries no accessibilityRole on its own — a screen reader
// user was never told this text was actionable. The empty-logbook branch renders nothing
// else (no fab, no search box — DivesScreen.tsx's early return), so any
// accessibilityRole="button" node found here is unambiguously EmptyState's own action.
it("announces the empty state's primary action as a button", async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  const buttons = t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : [];
  expect(buttons).toHaveLength(1);
});

it('surfaces a read error instead of rendering an empty logbook', async () => {
  stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
  const text = textIn(await render(<DivesScreen />)).join(' ');
  expect(text).not.toContain('Log your first dive');
  expect(text.toLowerCase()).toContain("couldn't");
});

// Review task 7, Important #3: a failed useDives() settings read used to be folded into
// the same fatal `error` as a failed dives read, blanking the entire logbook over what is
// only a display-preference failure — dive numbering, not the dives themselves. The dives
// must still render, and the diver must still be told something is wrong rather than shown
// a silently-reset dive count.
it('shows the dives and a settings notice, rather than blanking the logbook, when only the settings read fails', async () => {
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
    settingsError: new Error('settings unreadable'),
  });
  const text = textIn(await render(<DivesScreen />)).join(' ');
  expect(text).toContain('Blue Hole');
  expect(text).not.toContain(logbookUnreadable());
  expect(text.toLowerCase()).toContain("couldn't read your settings");
});

// The two failure modes are independent switches, not one accidentally standing in for the
// other: a failed DIVES read still blanks the logbook even when the settings read also
// failed alongside it — the fatal branch takes priority rather than the two colliding into
// some third, unspecified state.
it('still blanks the logbook for a failed dives read even when the settings read also failed', async () => {
  stubDives({
    dives: [],
    numbers: new Map(),
    error: new Error('disk'),
    settingsError: new Error('settings unreadable'),
  });
  const text = textIn(await render(<DivesScreen />)).join(' ');
  expect(text).toContain(logbookUnreadable());
  expect(text.toLowerCase()).not.toContain("couldn't read your settings");
});

// DESIGN.md §3 lists search as one of the Dives screen's jobs, and §3's note (owner's call,
// measured on iOS 26 Messages) splits that job in two: the TRIGGER is a magnifier in the
// top-right capsule, and the FIELD lives at the bottom of a screen of its own, on the
// keyboard. What belongs to THIS screen is therefore the trigger and nothing else — that it
// opens `/search`, and that no query, field or filter is left here.
//
// Everything the field itself does — narrowing the list, saying when nothing matched, the
// way out — moved with it to SearchScreen.test.tsx rather than being dropped. This file's
// own history is the reason to say so: two tests here asserted a search field that this
// screen no longer owns, and deleting them without a forwarding address would look like
// coverage quietly lost.
it('opens the search screen from the magnifier, and holds no search field of its own', async () => {
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' }), dive({ id: 'b', siteName: 'Shark Reef' })],
    numbers: new Map([
      ['a', 1],
      ['b', 2],
    ]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);

  expect(t.root?.queryAll((n) => n.type === 'TextInput')).toHaveLength(0);
  await fireEvent.press(findSearchToggle(t));
  expect(mockRouterPush).toHaveBeenCalledWith('/search');
  // ...and pressing it navigated rather than filtering in place: both dives are still here.
  const text = textIn(t).join(' ');
  expect(text).toContain('Blue Hole');
  expect(text).toContain('Shark Reef');
});

// --- DESIGN.md §0.6: the large title, and the capsule floating beside it ---
//
// **The capsule floats and the sticky trip header is what gave way** (§10, the owner's call,
// M1k). The arrangement before it was a pinned bar holding the capsule, with the title in the
// list's content below it — which put the large title a whole bar's height (56 pt) below every
// other screen's, the owner's own comparison being Settings. The capsule is an overlay again;
// the title takes the ordinary heading position; and the reason that is safe this time is that
// nothing sticks under it. A ROW passing beneath while scrolling is recoverable — you scroll
// on — and a STICKY header is not, because it parks there for a trip's whole scroll extent,
// which is exactly how `UNNAMED SITE`'s date range came to read `…16` on the simulator, twice.
//
// **No compact title.** Deliberate, not an omission — the tab bar already says which screen
// this is — so a second "Dives" appearing on scroll is a defect here and tested for as one.

// The treatment, tied to Settings' own rather than retyped: §4.1's "a second implementation
// is a defect, not a style preference" applies to what a screen calls itself as much as to
// anything else, and both read `screenHeading` through the same sheet. Asserted on the
// rendered node as well as on the two style entries — the entries agreeing proves nothing
// if the screen draws its title in some third style.
it('titles the screen, in the same treatment Settings gives its own title', async () => {
  stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
  const t = await render(<DivesScreen />);
  const styles = makeStyles('light');

  const [title] = findTitles(t);
  if (!title) throw new Error('DivesScreen rendered no title');
  expect([title.props.style].flat(5)).toContain(styles.divesTitle);

  const mine = styles.divesTitle as Record<string, unknown>;
  const settings = styles.settingsHeading as Record<string, unknown>;
  expect(mine.fontFamily).toBe(settings.fontFamily);
  expect(mine.fontSize).toBe(settings.fontSize);
  expect(mine.color).toBe(settings.color);
});

// §3's note: "search and `+` move to a top-right capsule" — and the arrangement that answers
// it now is an overlay carrying the capsule and NOTHING ELSE. Proven structurally, so a
// capsule that merely rendered somewhere near the top would fail: both glyphs must be genuine
// descendants of the float, and the title must not be — it belongs to the scroll content
// beneath, and a title inside the overlay is a pinned bar rebuilt under a new name.
it('seats both capsule glyphs in the floating overlay, and leaves the title out of it', async () => {
  stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
  const t = await render(<DivesScreen />);
  const capsule = findCapsule(t);

  expect(capsule.queryAll((n) => n.props?.accessibilityLabel === 'Search')).toHaveLength(1);
  expect(capsule.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive')).toHaveLength(1);
  expect(capsule.queryAll((n) => n.type === 'Text' && n.children.includes('Dives'))).toHaveLength(0);
});

// **The float is an overlay, and it is the LIST it overlays — not the screen.** Both halves
// are the arrangement: rendered inside `divesListArea`, whose top edge is the title's own, it
// sits beside the title at every state of the screen, including the one where a notice above
// the list has pushed the title down. Rendered against the screen root instead it would need
// the safe-area inset read a second time and would land on that notice.
//
// The render ORDER is the other half. An overlay written before the list is behind it: on iOS
// the later sibling paints on top, so a capsule moved above the SectionList is a capsule the
// first row can cover — which is the `…16` defect with the objects swapped.
it('floats the capsule over the list, inside the region the title heads', async () => {
  stubDives({
    dives: Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: `2026-08-${10 + i}`, siteName: `Site ${i}` })),
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  const styles = makeStyles('light');

  const [area] = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(styles.divesListArea)) : [];
  if (!area) throw new Error('DivesScreen rendered no list region');
  // The list and the capsule are both inside it, so the capsule is positioned against the
  // list's own top edge rather than against the screen's. **Containment is the assertion**:
  // moved out to be a sibling of the notices, the float still renders, still comes last, and
  // still holds no list — every weaker check passes while `top: 0` starts meaning the top of
  // the display and a notice gets a capsule dropped on it.
  expect(area.queryAll((n) => typeof n.props?.onScroll === 'function').length).toBeGreaterThan(0);
  const float = findCapsule(t);
  const siblings = area.children;
  // The float stands in the layer that is as wide as the list (#143), and the layer is the sibling.
  const layer = float.parent!;
  expect(siblings).toContain(layer);
  // Last, so nothing the list draws paints over it: on iOS the later sibling wins.
  expect(siblings.indexOf(layer)).toBe(siblings.length - 1);
  expect(siblings.length).toBeGreaterThan(1);
  // ...and the list is genuinely one of the earlier siblings rather than something nested
  // inside the float (which would make "last child" true and meaningless).
  expect(float.queryAll((n) => typeof n.props?.onScroll === 'function')).toHaveLength(0);
});

// **Sticky trip headers are off, and `false` is not the same as absent** (§10, M1k). This is
// the half of the arrangement that is not optional: a row passing under the floating capsule
// is recoverable, a header parked under it for a whole trip's scroll extent is the `…16`
// clipping, twice observed. Asserted as the EFFECT — `stickyHeaderIndices`, see the helper —
// because RN defaults the prop to on for iOS, so deleting the line leaves this screen sticky
// on the one platform the defect was seen on while the source reads as if it said nothing.
it('lets the trip headers scroll away rather than parking one under the capsule', async () => {
  stubDives({
    dives: Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: `2026-08-${10 + i}`, siteName: `Site ${i}` })),
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);

  expect(stickyIndices(t)).toEqual([]);
  // ...and there really are trip headers under this claim: with no sections the list would
  // hand down an empty array too, and this would be asserting nothing at all.
  const headers = t.root
    ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').tripHeader))
    : [];
  expect(headers.length).toBeGreaterThan(0);
});

// **The large title is inside the scroll view**, so it scrolls away with the logbook. A title
// rendered as a sibling of the list — which is what this screen did before the large-title
// arrangement, and what "a heading pinned above the list" would reintroduce at any point — is
// a descendant of no scrollable node and fails this.
it('puts the large title inside the scroll content, so it scrolls away with the list', async () => {
  stubDives({
    dives: Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: `2026-08-${10 + i}`, siteName: `Site ${i}` })),
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);

  const scrollable = findScrollable(t);
  expect(scrollable.queryAll((n) => n.type === 'Text' && n.children.includes('Dives'))).toHaveLength(1);
  // ...and it is genuinely the screen's ONE title, rather than a copy inside the list beside
  // a second one pinned above it.
  expect(findTitles(t)).toHaveLength(1);
});

// **No compact title, at any offset.** The owner chose this deliberately, so a later "it
// looked empty up there" fade-in has to fail a test rather than merely differ from a
// paragraph. The scroll is what makes it able to fail: a compact title that appeared only
// past a threshold would pass every assertion made at rest.
it('never fades a second, compact title in as the large one scrolls away', async () => {
  stubDives({
    dives: Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: `2026-08-${10 + i}`, siteName: `Site ${i}` })),
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  expect(findTitles(t)).toHaveLength(1);

  await fireEvent.scroll(findScrollable(t), { nativeEvent: { contentOffset: { y: 400 } } });

  expect(findTitles(t)).toHaveLength(1);
  expect(findCapsule(t).queryAll((n) => n.type === 'Text' && n.children.includes('Dives'))).toHaveLength(0);
});

// ...and the list still does not pay for the float, which is the half of M1k that is easiest
// to get backwards. Its contentContainer carried `paddingTop: 60` — the capsule's 48 plus the
// gap under it — when the capsule floated over the TOP of the content. It floats over the
// content again, but BESIDE the title rather than above it, so the clearance would be spent
// on nothing: a list that reintroduced it would open with a 60 px hole and would push the
// title further down than the pinned bar this replaces ever did.
it('reserves no clearance in the list for a capsule that floats beside the title, not above it', async () => {
  const styles = makeStyles('dark');
  const list = styles.listContent as Record<string, unknown>;
  const capsuleHeight = (styles.actionCapsulePlain as Record<string, unknown>).height;
  expect(typeof capsuleHeight).toBe('number');
  expect(list.paddingTop ?? 0).toBe(0);
  // The bottom allowance used to be here too, at 24, under a comment calling it "a last row's
  // breathing room above the tab bar" — the claim that turned out false, since a screen inside
  // `(tabs)` reports 83 (M1h). It is the device's now and composed at the call site, so the
  // sheet must hold nothing: this end of the assertion flipped from "some number" to "no
  // number", and the test below is what checks where the number actually comes from.
  expect(list.paddingBottom).toBeUndefined();
});

/** This screen's root View, found by the `screen` entry every screen root in the app wears —
 * which is itself part of what the test below checks: until M1k the Dives screen had a
 * `divesScreen` of its own, whose whole reason for existing was that its call site composed
 * no inset. */
function findRoot(t: RenderResult) {
  // `queryAll` walks DESCENDANTS only and never returns the instance it is called on, and the
  // screen root is exactly that instance — the same hole `unexpectedGraphics` records closing.
  const nodes = t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
  const node = nodes.find((n) => [n.props?.style].flat(5).includes(makeStyles('light').screen));
  if (!node) throw new Error('DivesScreen did not render a screen root');
  return node;
}

// **The clearance the owner measured**, as the value this screen actually composes rather
// than as the rule `styles.test.ts` pins next door. `SafeAreaProvider` reports the inset an
// iPhone 17 Pro does (62), and this screen's ROOT has to spend it (M1k): the pinned bar that
// used to spend it instead is what pushed the large title 56 pt below every other screen's,
// and before the bar this screen inherited a static 48 that landed the capsule at ~52 and
// crowded the Dynamic Island, where iOS 26's own Files and Photos put their trailing controls
// at 62. Composed at the call site, so a root that read the sheet and never the device would
// fail here while every stylesheet assertion still passed.
it('spends the device safe-area inset on the screen root, so the title clears a Dynamic Island', async () => {
  stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
  const t = await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } }}
    >
      <DivesScreen />
    </SafeAreaProvider>,
  );

  // The list's own view since #143, where the root holds the list and, in a wide window, a dive
  // beside it: each spends the inset for itself.
  const [root] = findRoot(t).queryAll((n) => n.props.testID === 'dives-list');
  if (!root) throw new Error('DivesScreen rendered no list');
  const style = [root.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  const paddingTop = style.map((s) => s.paddingTop).find((value) => value !== undefined);
  expect(paddingTop).toBe(screenTopInset(62));
  expect(paddingTop).toBe(62);
  // ...and the title is inside what that inset pushes down, which is the whole point of
  // spending it here: nothing else stands between the safe area and the first line of the
  // page. A root that composed the inset while the title sat in some pinned sibling above it
  // would satisfy every assertion above and be the arrangement this replaces.
  expect(root.queryAll((n) => n.type === 'Text' && n.children.includes('Dives'))).toHaveLength(1);
  // **And so is the list, which is the pinned bar's SECOND job inherited** (M1k). That bar
  // painted an opaque ground so nothing the list drew could be read behind it in the status
  // bar. Padding on the root does that structurally instead: the scroll view's frame begins
  // at the padding edge, so a row scrolling up is clipped there — the arrangement Settings and
  // the form have always had. A list hoisted out of this root would scroll under the clock.
  expect(root.queryAll((n) => typeof n.props?.onScroll === 'function').length).toBeGreaterThan(0);
});

/** The empty logbook's wrapper — `EmptyState`'s outer View — located by the base style only
 * it wears, exactly as `findCapsule` and `findRoot` above locate theirs and for the same
 * reason: its `paddingBottom` is composed in at the call site from the device's safe area, so
 * the base style is the half that is stable enough to match on. */
function findEmptyStateWrap(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').emptyStateWrap))
    : [];
  if (!node) throw new Error('DivesScreen did not render its empty state');
  return node;
}

// **The clearance the owner found on the device** (M1h), as the value this screen actually
// composes rather than as the arithmetic `styles.test.ts` pins next door. `emptyStateWrap`
// carried a flat `paddingBottom: 48`; a screen inside `(tabs)` reports 83 on an iPhone 17 Pro
// — 34 pt of home indicator plus a 49 pt `UITabBar` — so "Log your first dive" rendered
// UNDERNEATH the iOS 26 Liquid Glass bar, its label illegible through the material and only
// its left edge exposed. It still opened the form when that sliver was tapped, which is why
// nothing anywhere went red. §0.6 leaves the capsule off this branch on purpose, so that
// button is a first-run diver's ONLY way into the form: the hidden control was the one the
// screen exists for.
//
// **Rendered under two different devices, and required to follow both.** A single-device
// assertion is one a constant passes by accident — and 48 is precisely the constant that
// would have passed a check written against a phone with no tab bar. Asserted against
// `screenBottomInset` rather than against 83 and 48, so what this pins is that the screen
// asks the owner, not that someone retyped its arithmetic here. No unit test can see the tab
// bar itself; this is the closest a Jest tree gets, and the screenshot is the rest.
it('spends the device bottom inset on the empty state, so the first-run action clears the tab bar', async () => {
  const clearanceOn = async (bottom: number) => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}
      >
        <DivesScreen />
      </SafeAreaProvider>,
    );
    const style = [findEmptyStateWrap(t).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
    // LAST wins, the order RN resolves a style array in, so a base value in the sheet could
    // never be mistaken for the one the call site composed over it.
    const paddingBottom = style.reduce<unknown>((acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc), undefined);
    // No clearance anywhere on the wrapper is its own defect — the button flush against the
    // bottom edge — and it would otherwise reach the comparisons below as `undefined` and
    // read as a type error rather than as the failure it is.
    if (typeof paddingBottom !== 'number') throw new Error('EmptyState composed no bottom clearance');
    return paddingBottom;
  };

  // The phone the defect was found on, with the tab bar in front of the button.
  const underTabBar = await clearanceOn(83);
  // The browser, where the tab bar is a sibling below the screen and obscures nothing.
  const underNothing = await clearanceOn(0);

  // **The defect, stated as the rule and not as a number**: the button gives back at least
  // everything the device reports as obscured. This is the assertion the shipped 48 fails,
  // and it stays true whatever gap the call site composes on top — pinning the exact sum
  // would just be this test retyping the call site's own arithmetic and agreeing with it.
  expect(underTabBar).toBeGreaterThanOrEqual(83);
  // The floor still holds where the device reports nothing, so nothing moves in the browser.
  expect(underNothing).toBeGreaterThanOrEqual(screenBottomInset(0));
  // ...and the two devices genuinely disagree, which IS the rule: no one number can satisfy
  // both, so a constant — any constant, including a corrected one — fails here.
  expect(underTabBar).toBeGreaterThan(underNothing);
});

/** The list's `contentContainerStyle`, read off the scrollable host node rather than looked up
 * by style identity the way `findCapsule` and `findEmptyStateWrap` are. It is not a rendered View's
 * `style` at all — ScrollView keeps it as a prop and applies it to a content container of its
 * own — so the identity lookup those two use finds nothing here. */
function findListContentStyle(t: RenderResult) {
  return [findScrollable(t).props.contentContainerStyle].flat(5).filter(Boolean) as Record<string, unknown>[];
}

// **The populated list had the same defect as the empty state, and enough rows to show it**
// (M1h). `listContent` carried `paddingBottom: 24` under a comment calling it "a last row's
// breathing room above the tab bar"; a screen inside `(tabs)` reports 83, so the last dive
// scrolled to sat 59 pt INSIDE the bar — site name cut mid-word, duration line gone. This is
// the branch every returning diver sees, and nothing in 1400 tests could see it, because a
// tab bar is a fact about a real UITabBarController and not about a Jest tree.
//
// Pinned the same way the empty state's is, and for the same reason: two devices, and the
// clearance required to follow both. A constant satisfies neither pair.
it('spends the device bottom inset on the list, so the last dive clears the tab bar', async () => {
  const clearanceOn = async (bottom: number) => {
    stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}
      >
        <DivesScreen />
      </SafeAreaProvider>,
    );
    // LAST wins, as above.
    const paddingBottom = findListContentStyle(t).reduce<unknown>(
      (acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc),
      undefined,
    );
    // None at all is its own defect — the last row flush against the bottom of the display —
    // and it would otherwise reach the comparisons below as `undefined`.
    if (typeof paddingBottom !== 'number') throw new Error('DivesScreen composed no list clearance');
    return paddingBottom;
  };

  const underTabBar = await clearanceOn(83);
  const underNothing = await clearanceOn(0);

  // The rule: the list gives back at least everything the device reports as obscured. The
  // shipped 24 fails this, and so does any other number typed into the sheet.
  expect(underTabBar).toBeGreaterThanOrEqual(83);
  // The floor still holds where the device reports nothing, so the browser keeps its footing.
  expect(underNothing).toBeGreaterThanOrEqual(screenBottomInset(0));
  // ...and it tracks the device, which is what no constant can do.
  expect(underTabBar).toBeGreaterThan(underNothing);
});

// The capsule, and the title it floats beside, land in the list's own column, not the form's:
// §0.6's dive rows and trip headers are inset 16, so a title at any other inset would read as
// belonging to a different screen — and the capsule's trailing edge would stop lining up with
// the date ranges it floats near. Read off the sheet as a relation, so moving the list's
// inset moves both with it rather than silently splitting them.
it('aligns the capsule and the title to the same column the list rows use', async () => {
  const styles = makeStyles('dark');
  const inset = (styles.capsuleColumn as Record<string, unknown>).paddingHorizontal;
  expect(inset).toBe((styles.divesTitle as Record<string, unknown>).paddingHorizontal);
  expect(inset).toBe((styles.tripHeader as Record<string, unknown>).paddingHorizontal);
  expect(inset).toBe((styles.diveRow as Record<string, unknown>).paddingHorizontal);
});

// **The header's cap has to clear the capsule this screen ACTUALLY renders** (§0.6, M1m).
// theme/styles.ts derives the header's trailing inset from the capsule's own geometry — two
// glyph boxes, the hairline between them, the capsule's padding — and there is exactly one term
// it cannot derive, because it is a prop and not a style: how many glyphs are in there.
//
// §3 expects a third (M2's Map, M3's Stats, Calendar's view toggle), and adding one to
// `capsuleActions` widens the capsule by a glyph plus a hairline while touching no style at all.
// That is the summary line back under the glass, arriving with a feature rather than with an
// edit to this screen's layout — which is the same shape as the defect M1l found by looking and
// no test could see. So the count is read from the render and the sum is done here.
it('caps the header wide enough for every glyph the capsule actually renders', async () => {
  stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
  const t = await render(<DivesScreen />);

  const glyphs = findCapsule(t).queryAll((n) => n.props?.accessibilityRole === 'button').length;
  // A capsule that rendered nothing would make every inequality below vacuously true.
  expect(glyphs).toBeGreaterThan(0);

  const styles = makeStyles('light') as unknown as Record<string, Record<string, unknown>>;
  // Yoga's own sum for a row of `glyphs` boxes with a hairline between each pair, inside the
  // capsule's padding — the same relation styles.test.ts asserts against two, computed here
  // against however many the screen hands the capsule.
  const capsuleWidth =
    (styles.actionCapsulePlain?.paddingHorizontal as number) * 2 +
    glyphs * (styles.capsuleGlyph?.width as number) +
    (glyphs - 1) * (styles.capsuleDivider?.width as number);
  const leadingEdge = (styles.capsuleColumn?.paddingHorizontal as number) + capsuleWidth;

  expect(styles.divesTitle?.paddingRight).toBeGreaterThanOrEqual(leadingEdge);
  expect(styles.divesSummary?.paddingRight).toBeGreaterThanOrEqual(leadingEdge);
});

// **This replaces the two recede tests, and it asserts the opposite of what they did.** The
// capsule used to fade out on a sustained downward scroll and come back on the way up, because
// it was sitting on the sticky headers. It floats again (M1k) and still does not recede: what
// changed is underneath it — nothing sticks — so the `+` stays reachable exactly when a diver
// deep in a long logbook wants it, which is what killed the recede in the first place.
// The scroll is what makes this able to fail rather than pass by construction: under the
// receding version the capsule is hidden, unhittable and hidden from screen readers by this
// point, and every assertion below goes red.
it('keeps the capsule reachable however far the list is scrolled', async () => {
  stubDives({
    dives: Array.from({ length: 12 }, (_, i) => dive({ id: `d${i}`, date: `2026-08-${10 + i}`, siteName: `Site ${i}` })),
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);

  await fireEvent.scroll(findScrollable(t), { nativeEvent: { contentOffset: { y: 400 } } });

  const float = findCapsule(t);
  const style = [float.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(style.some((s) => s.opacity !== undefined)).toBe(false);
  // The capsule takes presses, and the layer it stands in takes none: it is as wide as the list
  // (#143), so anything but `box-none` would swallow a press on the rows scrolled under it.
  expect([float.parent?.props.pointerEvents, float.props.pointerEvents]).toEqual(['box-none', 'box-none']);
  expect(float.props.accessibilityElementsHidden ?? false).toBe(false);
  expect(findSearchToggle(t)).toBeTruthy();
  expect(findLogDive(t)).toBeTruthy();
});

// The empty logbook keeps the title — a screen that names itself only once it has content
// is the inconsistency an earlier task started from, arriving through a different door — and
// offers no capsule with it. Neither glyph has anything to do here: there is nothing to
// search, and §3 gives this branch the full-size "Log your first dive" in the thumb zone
// (§0.5) precisely so the `+` does not have to be the first-run affordance.
//
// **The title lands in the same place with no capsule as with one**, and M1k made that
// structural rather than reserved: the bar this replaces had a `minHeight` on its content row
// purely so the title would not jump 48 pt between the branches that draw a capsule and the
// two that do not. The capsule is out of flow now, so there is nothing to reserve — the title
// is the first child of the root here and the first content of the list there, and the root's
// own inset is the same on both. Asserted as the title's containment, since the position
// itself is a layout fact no Jest tree has.
it('names the screen on an empty logbook, with no capsule beside it', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);

  const text = textIn(t);
  expect(text).toContain('Dives');
  expect(text.join(' ')).toContain('Ponor keeps every dive on this phone and works with the boat out of signal.');
  expect(text.join(' ')).toContain('Log your first dive');
  expect(t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive') : []).toHaveLength(0);
  expect(t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Search') : []).toHaveLength(0);
  // Nothing floats here, so nothing may be laid out to make room for it either: the title is
  // the root's first child, exactly as it is the list's first content on the branch next door.
  expect(t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').capsuleColumn)) : []).toHaveLength(0);
  const root = findRoot(t);
  const [firstText] = root.queryAll((n) => n.type === 'Text');
  expect(firstText?.children).toContain('Dives');
});

// **§0.4/§0.1's guard, on the screen rather than on the components it is made of** (M1h).
// `EmptyState.test.tsx` and `DepthLegend.test.tsx` both call `unexpectedGraphics`, and that is
// not the same thing: those render the pieces in isolation with props a test supplies, while
// this is the tree a diver actually meets — the bar, the title, the count and the whole
// first-run block composed together. Review found the gap by mutation, and the mutation that
// found it is the one this screen exists to prevent: **adding the gradient `icon.png` as a
// second `Image` under "0 dives" left 52 tests green here.** A red literal on the branch's own
// root survived too. Ten files call this guard and three of them are screens; this was the
// screen with an `Image` on it and no call.
//
// `'light'` because that is what `useColorScheme()` reports under Jest and this screen resolves
// its own scheme from it — the same constraint `DiveDetailScreen.test.tsx` records. Compared
// against the other sheet, every real style in the tree would misreport as ad hoc.
it('draws no graphic and no paint of its own on the empty logbook, which is where §0.1 is taught', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// The populated list too, for the reason the empty branch needed it: this is the tree with dive
// rows, trip headers and a day strip in it, and none of those has ever been swept as a whole.
// The depth values are `Text`, which the guard does not inspect, so a colour reaching a `View`
// here would be new — which is exactly when a sweep is worth having.
it('draws none on a populated logbook either', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', maxDepthM: 31.4 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 0), error: undefined });
  const t = await render(<DivesScreen />);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// **...and none on a list whose rows actually draw something** (M3p). The two sweeps above both
// render dives with no series, so the sparkline Task 6 put in every row had never met this guard
// on any of the five screens that render `DiveRow` — an exposure that was latent purely because
// the fixtures happened not to trigger it. It is the sparkline's real stroke that is being swept
// here (`RNSVGPath`, one per drawing row), against the rule `unexpectedGraphics` gained for the
// profile: paint from the depth scale or from a theme token, nothing else.
it('draws none on a list whose rows have a shape to draw', async () => {
  const a = dive({ id: 'has-series', date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 12.2 });
  const b = dive({ id: 'no-series', date: '2026-08-17', siteName: 'Shark Bay', maxDepthM: 31.4 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 0), error: undefined });
  mockUseDiveSampleShapes.mockReturnValue({
    shapes: new Map([['has-series', SERIES]]),
    resolved: true,
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  // The sweep is worthless if nothing drew: an empty shapes map would make this pass for the
  // reason the two above did.
  expect(t.root ? t.root.queryAll((n) => n.type === 'RNSVGPath') : []).toHaveLength(1);
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// **The first-run screen is where a diver is taught the depth scale, so it has to be taught in
// the diver's own units** (§0.6, M1h). This screen reads `useUnitSystem()` for its dive rows
// and now has a second reader beneath it, and the failure is silent in exactly the way §4.1
// warns about: a hard-wired `system="metric"` renders a perfectly convincing legend, labelled
// `0–6 · 6–12 · …`, to a diver whose every dive is shown in feet. Nothing looks broken.
//
// Found by mutation — `system={units}` swapped for `system="metric"` left all 51 tests in this
// file green — which is why it is asserted here, at the screen, and not only in
// `EmptyState.test.tsx` where the prop is supplied by the test itself.
it('teaches the depth scale in the diver own units, not in the units it is stored in', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  stubDives({ dives: [], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  const text = textIn(t).join(' ');
  // §10 gives imperial depth whole feet, so the boundaries land ragged — and ragged is what
  // proves the legend followed the diver rather than the database.
  expect(text).toContain('131+ ft');
  expect(text).toContain('98–131');
  expect(text).not.toContain('40+ m');
});

// **"0 dives" under the title, and the reason it is worth a line at all is the branch it must
// NOT appear on** (M1h, owner's design). §10's "a screen with no answer must not state one"
// gave this screen a waiting state that draws the title and nothing else — which is right,
// and which makes the two branches look identical for as long as a read is slow.
// The count is the difference, said where a diver is already looking: this logbook HAS been
// read, and it holds nothing.
//
// The pair below is one guard. Present on the answered branch, absent on the waiting one; a
// count that rendered while the read was outstanding would be the false sentence `resolved`
// was introduced to delete, restated as a numeral.
it('says the logbook holds nothing once it has been read, and says nothing while it has not', async () => {
  stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: true });
  const answered = await render(<DivesScreen />);
  // `formatDiveCount(0)`, not the string it currently returns — the words belong to
  // format/display.ts (§4.1) and this asserts the screen asks it rather than agreeing with a
  // copy of its output.
  expect(textIn(answered)).toContain(formatDiveCount(0));

  stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
  const waiting = await render(<DivesScreen />);
  expect(textIn(waiting)).not.toContain(formatDiveCount(0));
  expect(textIn(waiting)).toContain('Dives');
});

// ------------------------------------------------------------------------------------------
// **The summary line under the title** (§0.6, M1l — the owner's sheet): `128 dives ·
// 96 h 12 min · deepest 41.2 m`. The empty branch's "0 dives" above is the same line with two
// of its three figures having nothing behind them, which is why it comes through the same
// formatter rather than through a count of its own.
// ------------------------------------------------------------------------------------------

/** The one Text node carrying the summary treatment, found by the style only it wears — the
 * same identity lookup `findCapsule` and `findEmptyStateWrap` use, and for the same reason. */
function findSummary(t: RenderResult) {
  return t.root
    ? t.root.queryAll((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(makeStyles('light').divesSummary))
    : [];
}

/** Everything one Text node says, joined — so a line split across nested Texts reads
 * differently from one line, which is exactly what the band-colour test below turns on. */
function textOf(node: { children: unknown[] }): string {
  return node.children.filter((c): c is string => typeof c === 'string').join('');
}

// The line belongs to the list's own scroll content, beneath the title and above the first
// trip header: it is part of the heading the SectionList carries as content, so it scrolls
// away with it rather than staying behind as a strip of chrome the owner's M1k call removed.
it('puts the logbook figures under the title, inside the scroll the title lives in', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', durationMin: 41, maxDepthM: 31.4 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 0), error: undefined });
  const t = await render(<DivesScreen />);

  // Written out rather than computed from `logbookStats`, which is the module this is meant to
  // be checking: a test that asked the app what the answer was would agree with whatever it
  // said, including "0 dives" and no figures at all.
  expect(textIn(t)).toContain('2 dives · 1 h 25 min · deepest 31.4 m');

  const [summary] = findSummary(t);
  // Thrown rather than asserted, so the two reads below cannot pass over an absent subject —
  // this file's own `findScrollable`/`findCapsule` take the same shape for the same reason.
  if (!summary) throw new Error('DivesScreen drew no summary line');
  const scroll = findScrollable(t);
  expect(scroll.queryAll((n) => n === summary)).toHaveLength(1);
  // ...and under the title, not above it: the heading names the screen first and describes it
  // second.
  const texts = t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
  expect(texts.indexOf(summary)).toBeGreaterThan(texts.findIndex((n) => n.children.includes('Dives')));
});

// **#40: every dive counts.** A dive written before diving is an ordinary dive, so the line
// above the list counts it — its duration and depth are in the figures too, and the dive sits
// in its trip like any other.
it('counts a dive dated ahead in the figures as well as drawing it in the list', async () => {
  const plan = dive({ date: '2026-09-20', siteName: 'Silfra', durationMin: 90, maxDepthM: 45 });
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', durationMin: 41, maxDepthM: 31.4 });
  stubDives({ dives: [plan, a, b], numbers: assignDiveNumbers([plan, a, b], 0), error: undefined });
  const t = await render(<DivesScreen />);

  expect(textIn(t).join(' ')).not.toContain('Up next');
  expect(textIn(t).join(' ')).toContain('Silfra');
  expect(textIn(t)).toContain('3 dives · 2 h 55 min · deepest 45.0 m');
});

// ...and a logbook of one dive written before diving is a logbook of one dive (#40).
it('says a logbook holding only a dive dated ahead holds that one dive', async () => {
  const plan = dive({ date: '2026-09-20', siteName: 'Silfra', durationMin: 90, maxDepthM: 45 });
  stubDives({ dives: [plan], numbers: assignDiveNumbers([plan], 0), error: undefined });
  const t = await render(<DivesScreen />);

  expect(textIn(t).join(' ')).toContain('Silfra');
  const [summary] = findSummary(t);
  expect(summary && words(textOf(summary))).toBe('1 dive · 1 h 30 min · deepest 45.0 m');
});

// **The count is this logbook's, never the diver's dive number** (§2.5). A diver with 100
// pre-Ponor dives sees `#102` on the top row and two rows beneath it; a header reading
// `102 dives` would be describing one population in the numbers and another in the list
// directly under it. `dives_before` is an offset on the NUMBERING and reaches this screen only
// through `numbers` — the figures never see it, and this is what would fail if somebody
// "made the big number match the big number".
it('counts the dives in the list, not the diver own dive number', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', durationMin: 41, maxDepthM: 31.4 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 100), error: undefined });
  const t = await render(<DivesScreen />);

  // The numbering really did take the offset — otherwise this test would prove nothing.
  expect(textIn(t)).toContain('#102');
  expect(textIn(t)).toContain('2 dives · 1 h 25 min · deepest 31.4 m');
  expect(textIn(t).join(' ')).not.toContain('102 dives');
});

// The depth follows the diver like every other depth in the app (§4.1, `format/units.ts`). The
// failure is silent in the way §4.1 warns about: a hard-wired metric figure renders a perfectly
// convincing line to a diver whose every other depth on the same screen is in feet.
it('reads the deepest dive in the diver own units', async () => {
  mockUseUnitSystem.mockReturnValue('imperial');
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', durationMin: 41, maxDepthM: 31.4 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 0), error: undefined });
  const t = await render(<DivesScreen />);

  // §10 gives imperial depth whole feet, so the figure lands ragged — which is what proves it
  // went through the pair rather than round it.
  expect(textIn(t)).toContain('2 dives · 1 h 25 min · deepest 103 ft');
  expect(textIn(t).join(' ')).not.toContain('31.4 m');
});

// **The depth in this line takes no band colour, and the line is one object** (§0.6, M1l).
// §0.1 has colour encode depth and §0.6 makes a dive's depth the anchor of its row, drawn in
// its band — so the obvious "improvement" here is to paint `41.2 m` like the rows below. It is
// wrong for a stateable reason: this figure is an aggregate over a whole logbook, and one band
// colour is a claim about a set no single band is true of.
//
// Asserted as ONE Text node carrying the whole line in the muted treatment, which is what a
// band-coloured depth cannot be: colouring part of it needs a nested Text or a separate node,
// and either splits this.
it('draws the summary as one muted line, giving the deepest depth no band colour', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-17', siteName: 'Shark Bay', durationMin: 41, maxDepthM: 41.2 });
  stubDives({ dives: [a, b], numbers: assignDiveNumbers([a, b], 0), error: undefined });
  const t = await render(<DivesScreen />);

  const summaries = findSummary(t);
  expect(summaries).toHaveLength(1);
  const [summary] = summaries;
  // The whole line, in this one node — nothing broken out to be styled on its own.
  expect(summary && words(textOf(summary))).toBe('2 dives · 1 h 25 min · deepest 41.2 m');
  expect(summary?.children.every((c) => typeof c === 'string')).toBe(true);
  // ...and the ink is the sheet's muted, which is what every band colour is not. `themeFor`
  // rather than a literal, so this cannot drift from the tokens.
  const style = [summary?.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  const color = style.reduce<unknown>((acc, s) => (s.color !== undefined ? s.color : acc), undefined);
  expect(color).toBe(themeFor('light').fgMuted);
  for (const band of [1, 2, 3, 4, 5, 6] as const) {
    expect(color).not.toBe(depthBandColor(band, 'light'));
  }
});

// **A screen that could not read the logbook must not describe it.** The empty branch's line is
// only meaningful because the two branches that have no answer draw none — §10's "a screen with
// no answer must not state one" — and the waiting branch is pinned above. A failed read is the
// other one, and it is the one that would state `0 dives` about a logbook that may hold two
// hundred.
it('describes no logbook it failed to read', async () => {
  stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
  const t = await render(<DivesScreen />);

  expect(findSummary(t)).toHaveLength(0);
  expect(textIn(t)).not.toContain(formatDiveCount(0));
  expect(textIn(t)).toContain('Dives');
});

// The failed read keeps it too, and for a sharper reason than symmetry: this branch is the
// one place a diver sees no dives and no way to add any, so the screen saying which screen
// it is doing the failing is the whole of the context they get. Still no capsule — a `+`
// here would write into a database that has just refused to be read.
it('names the screen on a failed read, with no capsule beside it', async () => {
  stubDives({ dives: [], numbers: new Map(), error: new Error('nope') });
  const t = await render(<DivesScreen />);

  expect(textIn(t)).toContain('Dives');
  expect(textIn(t).join(' ')).toContain(logbookUnreadable());
  expect(t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive') : []).toHaveLength(0);
  expect(t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').capsuleColumn)) : []).toHaveLength(0);
  expect(findRoot(t)).toBeTruthy();
});

// DESIGN.md §0.6 gave the "+" and the search capsule the same shadow so the two floating
// pieces could not drift apart; §3's note makes them one capsule and a field beside it, and
// the requirement survives the move — checked against the ACTUAL shared value styles.ts
// gives the search capsule (via makeStyles, not a number retyped into this test), so a
// capsule carrying some other, merely-similar-looking shadow would fail this even though
// "> 0" alone would have missed it.
it('gives the action capsule the exact same shadow treatment as the search capsule beside it', async () => {
  const styles = makeStyles('dark');
  const searchShadow = (styles.searchCapsulePlain as Record<string, unknown>).shadowOpacity;
  const actionShadow = (styles.actionCapsulePlain as Record<string, unknown>).shadowOpacity;
  expect(typeof searchShadow).toBe('number');
  expect(searchShadow).toBeGreaterThan(0);
  expect(actionShadow).toBe(searchShadow);
});

// §0.5's 48 dp tap-target floor. It mattered more, not less, once the "+" gave up its 60 dp
// circle for a glyph in a shared capsule — the whole cost §3 accepts is that the "+" "stops
// being big", and getting smaller than a thumb is not part of that bargain. Both glyphs are
// checked, since they are the same object and a regression would hit either.
it('keeps both capsule glyphs at a 48 dp touch target', async () => {
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  for (const node of [findLogDive(t), findSearchToggle(t)]) {
    const style = [node.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
    const widthOf = style.reduce((acc: number, s) => (typeof s.width === 'number' ? s.width : acc), 0);
    const heightOf = style.reduce((acc: number, s) => (typeof s.height === 'number' ? s.height : acc), 0);
    expect(widthOf).toBeGreaterThanOrEqual(48);
    expect(heightOf).toBeGreaterThanOrEqual(48);
  }
});

// M1c task 2, DESIGN.md §0.6's "Trip header" row: Archivo SemiBold 11.5, uppercase,
// +0.13 em tracked, muted — set apart from diveSite (16px sans-medium, full ink)
// beneath it by every one of size/case/tracking/colour at once, where before both
// were roughly body-sized and bolded and read as the same visual class. Matched
// against BOTH 'BLUE HOLE' and 'Blue Hole' on purpose: RN's `textTransform:
// 'uppercase'` is a paint-time transform of a Text node, not a rewrite of its actual
// string content, so which one this renderer reports for `n.children[0]` is an
// implementation detail this test has no business pinning down.
it('sets trip headers apart from row text rather than merely bolding them', async () => {
  stubDives({
    dives: [dive({ date: '2026-08-16', siteName: 'Blue Hole', maxDepthM: 32.4 })],
    numbers: new Map(),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  const header = textNodesOf(t).find(
    (n) => String(n.children[0] ?? '') === 'BLUE HOLE' || String(n.children[0] ?? '') === 'Blue Hole',
  );
  const style = [header?.props.style].flat(3).filter(Boolean);
  expect(style.some((s) => s?.textTransform === 'uppercase')).toBe(true);
  expect(style.some((s) => (s?.letterSpacing ?? 0) >= 1)).toBe(true);
});

// DESIGN.md §2.5's UI-facing half: hand-ordering is offered only where it can
// actually change something, and a reorder that cannot take effect must say
// so rather than silently spring back. domain/trips.test.ts and
// ReorderControls.test.tsx already cover canReorder/moveDown/applyReorder in
// isolation; these exercise the real wiring end to end.
//
// M1c task 6, DESIGN.md §0.6: hand-ordering now sits behind a DayStrip toggle rather
// than showing arrows unconditionally — every test below that needs arrows presses
// "Reorder" first, the same way a diver would.

// The task brief's own required test: in the resting state (before the strip is
// switched on) the day shows its "Reorder" strip, but the depth value still occupies
// its normal slot in each row — no arrows yet. This is the one assertion that actually
// proves the fix: an implementation that never removed the old, always-on arrows would
// fail the "no arrows" half, and one that hid the depth value for every reorderable day
// (active or not) would fail the "12.2 still visible" half.
it('shows no arrows until the day strip is switched on', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 9.2 });
  stubDives({ dives: [a, b], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  const text = textIn(t).join(' ');
  expect(text).toContain('Reorder');
  expect(text).toContain('12.2'); // depth still visible in the resting state
  expect(findAllMoveButtons(t, 'up')).toHaveLength(0);
  expect(findAllMoveButtons(t, 'down')).toHaveLength(0);
});

// §0.6's hairline rule (theme/styles.ts) puts every row's separator on its TOP edge, so it
// reads as the line under whatever precedes that row — normally a TripHeader, but
// `toListEntries` (this file's own top docblock) puts a DayStrip in between for a
// qualifying day, so the seam that actually matters here is "TripHeader -> DayStrip ->
// first row", not the plainer "TripHeader -> first row" every other trip gets. Three things
// could go wrong at that seam and none would be caught by DayStrip.test.tsx or
// DiveRow.test.tsx alone, since each renders its component in isolation with nothing above
// it. This composed screen is where they meet.
//
// M1d correction: the strip used to be asserted to carry NO border at all, which is what
// left a trip whose first entry is a strip with its header sitting flush against it and a
// rule only below the strip (reported on the running app). A TOP border is not the doubled
// line that assertion was guarding against — the strip's top edge is the header/strip seam,
// while the first row's own top edge is the strip/row seam, two different places. A BOTTOM
// border on the strip is what would double, landing immediately beside the row's own top
// hairline, so that half of the assertion stays exactly as it was.
it('rules the day strip on its top edge only, so its boundary with the first row it governs is a single line', async () => {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 12.2 });
  const b = dive({ date: '2026-08-18', siteName: 'Blue Hole', maxDepthM: 9.2 });
  stubDives({ dives: [a, b], numbers: new Map(), error: undefined });
  const t = await render(<DivesScreen />);
  if (!t.root) throw new Error('DivesScreen did not render a root element');
  // DivesScreen resolves its own scheme via useColorScheme(), which is 'light' under Jest.
  const styles = makeStyles('light');

  const strips = t.root.queryAll((n) => [n.props?.style].flat(3).filter(Boolean).includes(styles.dayStrip));
  expect(strips).toHaveLength(1);
  const [strip] = strips;
  if (!strip) throw new Error('expected a DayStrip node');
  const stripStyle = [strip.props.style].flat(3).filter(Boolean);
  expect(
    stripStyle.some(
      (s: any) => s?.borderTopWidth > 0 && s?.borderTopColor === themeFor('light').border,
    ),
  ).toBe(true);
  expect(stripStyle.some((s: any) => typeof s?.borderBottomWidth === 'number' && s.borderBottomWidth > 0)).toBe(false);
  // M1c closing fixes, Important #6: the bottom-edge check above would stay false for a
  // border applied via the `borderWidth` SHORTHAND instead — RN honours it exactly like
  // `borderTopWidth`/`borderBottomWidth` set individually, so a strip styled with
  // `borderWidth: 1` would slip through having grown the exact doubled line this half of
  // the test exists to catch.
  expect(stripStyle.some((s: any) => typeof s?.borderWidth === 'number' && s.borderWidth > 0)).toBe(false);

  // The row wears `diveRow` beside its held fill's slot since #5 (`pressedStyle`).
  const rows = t.root.queryAll((n) => [n.props?.style].flat(3).includes(styles.diveRow));
  expect(rows).toHaveLength(2); // both of the strip's own dives, no reorder mode engaged
  for (const row of rows) {
    expect(StyleSheet.flatten(row.props.style).borderTopWidth).toBeGreaterThan(0);
    expect(StyleSheet.flatten(row.props.style).borderTopColor).toBe(themeFor('light').border);
  }
});

// The distinguishing pair the task brief specifically calls for: a qualifying day and a
// non-qualifying day in the SAME trip, so a strip that rendered for every day
// (including timed ones) — not just the one canReorder actually allows — would be
// caught rather than coincidentally passing. Mirrors DESIGN.md §0.6's own example
// ("Blue Hole, 16–18 Aug is three days and only the 18th qualifies") one day short.
it('gates the day strip itself on canReorder — a day with entry times gets none, a day without one does', async () => {
  const timedA = dive({ id: 't1', date: '2026-08-16', siteName: 'Reef', timeIn: '09:00' });
  const timedB = dive({ id: 't2', date: '2026-08-16', siteName: 'Reef', timeIn: '14:00' });
  const untimedA = dive({ id: 'u1', date: '2026-08-17', siteName: 'Reef', maxDepthM: 12.2 });
  const untimedB = dive({ id: 'u2', date: '2026-08-17', siteName: 'Reef', maxDepthM: 9.2 });
  // Newest-first, matching useDives()'s own order (this file's top docblock note) — the
  // 17th (untimed) is more recent than the 16th (timed).
  stubDives({ dives: [untimedB, untimedA, timedB, timedA], numbers: new Map(), error: undefined });

  const t = await render(<DivesScreen />);
  expect(findDayStripAction(t, 'Reorder')).toHaveLength(1); // only the 17th qualifies
  const text = textIn(t).join(' ');
  expect(text).toContain('17 Aug 2026');
  expect(text).toContain('no times');
});

it('offers move controls for an untimed same-day pair, once its strip is switched on, and asks reorderDivesForDate for the chronological order', async () => {
  // Same siteName on both — groupIntoTrips groups by place first, so two
  // dives with DIFFERENT names would land in two separate one-dive trips and
  // never even reach sameDateGroups/canReorder, passing this test (or the
  // "does not offer" one below) for the wrong reason.
  const x = dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' });
  const y = dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' });
  stubDives({
    dives: [x, y],
    numbers: new Map([
      ['x', 2],
      ['y', 1],
    ]),
    error: undefined,
  });
  mockReorderDivesForDate.mockResolvedValue({ applied: true, effectiveOrder: ['y', 'x'], overriddenIds: [] });

  const t = await render(<DivesScreen />);
  const [toggle] = findDayStripAction(t, 'Reorder');
  if (!toggle) throw new Error('expected a Reorder strip for the untimed pair');
  await fireEvent.press(toggle);

  const [firstDown] = findAllMoveButtons(t, 'down');
  if (!firstDown) throw new Error('expected a move-down control once the strip is active');
  await fireEvent.press(firstDown);

  // display order [x,y] -> swap(0,1) -> [y,x] -> chronological (reversed) -> [x,y]
  await waitFor(() => {
    expect(mockReorderDivesForDate).toHaveBeenCalledWith(expect.anything(), '2026-08-16', ['x', 'y']);
  });
});

// #40: a dive written ahead is a dive on its day, in its trip and in the day's group, so a day
// of two untimed dives plus one such plan is reordered with all three named (the repository
// refuses anything less than the whole day, db/dives.ts).
it('hand-orders a day that also holds a dive dated ahead, naming all three', async () => {
  stubDives({
    dives: [
      dive({ id: 'p', date: '2026-08-16', siteName: 'Blue Hole' }),
      dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' }),
      dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' }),
    ],
    numbers: new Map([
      ['y', 1],
      ['x', 2],
      ['p', 3],
    ]),
    error: undefined,
  });
  mockReorderDivesForDate.mockResolvedValue({ applied: true, effectiveOrder: ['y', 'x', 'p'], overriddenIds: [] });

  const t = await render(<DivesScreen />);
  const [toggle] = findDayStripAction(t, 'Reorder');
  if (!toggle) throw new Error('expected a Reorder strip for the untimed trio');
  expect(textIn(t).join(' ')).toContain('3 dives');
  await fireEvent.press(toggle);

  const [firstDown] = findAllMoveButtons(t, 'down');
  if (!firstDown) throw new Error('expected a move-down control once the strip is active');
  await fireEvent.press(firstDown);

  await waitFor(() => {
    expect(mockReorderDivesForDate).toHaveBeenCalledTimes(1);
  });
  const [, date, ids] = mockReorderDivesForDate.mock.calls[0] as [unknown, string, string[]];
  expect(date).toBe('2026-08-16');
  expect([...ids].sort()).toEqual(['p', 'x', 'y']);
  expect(textIn(t).join(' ').toLowerCase()).not.toContain("couldn't reorder");
});

it('does not offer move controls — or a day strip at all — for a same-day pair that already has entry times', async () => {
  // Same siteName on both, for the same reason noted in the test above —
  // otherwise this would pass because groupIntoTrips split them apart, not
  // because canReorder's timeIn check actually fired.
  stubDives({
    dives: [
      dive({ id: 'x', date: '2026-08-16', timeIn: '09:00', siteName: 'Blue Hole' }),
      dive({ id: 'y', date: '2026-08-16', timeIn: '14:00', siteName: 'Blue Hole' }),
    ],
    numbers: new Map([
      ['x', 1],
      ['y', 2],
    ]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  expect(findAllMoveButtons(t, 'down')).toHaveLength(0);
  expect(findAllMoveButtons(t, 'up')).toHaveLength(0);
  // canReorder gates the STRIP itself, not just the arrows (toListEntries.tsx's own
  // docblock) — a control that could never actually reorder this day would be a control
  // that lies.
  expect(findDayStripAction(t, 'Reorder')).toHaveLength(0);
  expect(textIn(t).join(' ')).not.toContain('Reorder');
});

// The exact failure this task's brief names: canReorder is meant to make
// applied:false unreachable from here, but a diver must never see a reorder
// silently spring back with no explanation if that gate is ever wrong.
it('shows a message rather than silently springing back when a reorder does not take effect', async () => {
  const x = dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' });
  const y = dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' });
  stubDives({
    dives: [x, y],
    numbers: new Map([
      ['x', 2],
      ['y', 1],
    ]),
    error: undefined,
  });
  mockReorderDivesForDate.mockResolvedValue({ applied: false, effectiveOrder: ['y', 'x'], overriddenIds: ['x'] });

  const t = await render(<DivesScreen />);
  const [toggle] = findDayStripAction(t, 'Reorder');
  if (!toggle) throw new Error('expected a Reorder strip for the untimed pair');
  await fireEvent.press(toggle);

  const [firstDown] = findAllMoveButtons(t, 'down');
  if (!firstDown) throw new Error('expected a move-down control');
  await fireEvent.press(firstDown);

  await waitFor(() => {
    expect(textIn(t).join(' ').toLowerCase()).toContain("couldn't reorder");
  });
});

// This task's review, Important finding: firing two overlapping
// reorderDivesForDate calls for the SAME day lets an earlier tap's promise
// resolve `applied: true` (so no error shows) after a later overlapping
// write has already landed and silently overridden it — a control reporting
// success for an effect that was actually discarded.
//
// The actual guarantee — that two calls issued back to back, before either
// settles, collapse to one write — is proven precisely and deterministically
// against `createReorderGate` itself, with full control over timing via a
// manually-resolvable promise: see ReorderControls.test.tsx's
// `describe('createReorderGate', ...)`. Reproducing that same "fired
// without awaiting either" shape (db/dives.test.ts's own pattern) through
// two genuinely overlapping `fireEvent.press` calls at this level was tried
// first and abandoned: React logs "overlapping act() calls, this is not
// supported" for that and can leave its internal act-tracking in a state
// that bleeds into whichever test runs next in the file. What this level
// still has to prove instead is the WIRING: a diver who presses a control,
// sees it go disabled, and (whether by intent or by a press landing just
// before the disabled state renders) presses it again gets exactly one
// write — and that a DIFFERENT day's gate is untouched throughout.
//
// M1c task 6 changed how that second half has to be shown: only one day can be
// "active" (showing arrows) at a time now (DivesScreen.tsx's single
// `activeReorderDate`), so this switches to Shark Reef's OWN strip midway through,
// while Blue Hole's write is still in flight, rather than expecting both days' arrows
// on screen at once the way the pre-task version of this test did.
it('does not fire a second reorder write for a day whose controls are already disabled by an in-flight one, lets a different day start its own write in the meantime, and recovers once the first settles', async () => {
  const x = dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' });
  const y = dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' });
  const p = dive({ id: 'p', date: '2026-08-10', siteName: 'Shark Reef' });
  const q = dive({ id: 'q', date: '2026-08-10', siteName: 'Shark Reef' });
  stubDives({
    dives: [x, y, p, q],
    numbers: new Map([
      ['x', 4],
      ['y', 3],
      ['p', 2],
      ['q', 1],
    ]),
    error: undefined,
  });
  let resolveBlueHole: ((outcome: ReorderOutcome) => void) | undefined;
  mockReorderDivesForDate
    .mockReturnValueOnce(
      new Promise<ReorderOutcome>((resolve) => {
        resolveBlueHole = resolve;
      }),
    )
    .mockResolvedValueOnce({ applied: true, effectiveOrder: ['p', 'q'], overriddenIds: [] });

  const t = await render(<DivesScreen />);
  // Blue Hole's strip renders first, then Shark Reef's (groupIntoTrips preserves the
  // input's own order).
  const [blueHoleReorder] = findDayStripAction(t, 'Reorder');
  if (!blueHoleReorder) throw new Error('expected a Reorder strip for Blue Hole');
  await pressToggleAndSettle(blueHoleReorder);

  const [xDown] = findAllMoveButtons(t, 'down');
  if (!xDown) throw new Error('expected a move-down control for Blue Hole');
  fireEvent.press(xDown); // deliberately not awaited: the write is left in flight until resolved below
  await waitFor(() => {
    expect(findAllMoveButtons(t, 'down')[0]?.props.accessibilityState?.disabled).toBe(true);
  });

  // A repeat press on the now-disabled control must not reach
  // reorderDivesForDate a second time.
  await fireEvent.press(findAllMoveButtons(t, 'down')[0]!);
  expect(mockReorderDivesForDate).toHaveBeenCalledTimes(1);

  // Switch to Shark Reef WHILE Blue Hole's write is still in flight — createReorderGate
  // is scoped per date, so a different day's controls must still be fully live, not
  // blocked by Blue Hole's own in-flight write.
  const [sharkReefReorder] = findDayStripAction(t, 'Reorder'); // Blue Hole's own now reads "Done"
  if (!sharkReefReorder) throw new Error('expected a Reorder strip for Shark Reef');
  await pressToggleAndSettle(sharkReefReorder);
  const [pDown] = findAllMoveButtons(t, 'down');
  if (!pDown) throw new Error('expected a move-down control for Shark Reef');
  expect(pDown.props.accessibilityState?.disabled).toBe(false);
  await fireEvent.press(pDown);
  await waitFor(() => {
    expect(mockReorderDivesForDate).toHaveBeenCalledTimes(2);
    expect(mockReorderDivesForDate).toHaveBeenNthCalledWith(2, expect.anything(), '2026-08-10', expect.anything());
  });

  // Resolve Blue Hole's original write and switch back to see it recover.
  resolveBlueHole?.({ applied: true, effectiveOrder: ['y', 'x'], overriddenIds: [] });
  const [blueHoleReorderAgain] = findDayStripAction(t, 'Reorder'); // Shark Reef now reads "Done"
  if (!blueHoleReorderAgain) throw new Error('expected Blue Hole to offer Reorder again');
  await pressToggleAndSettle(blueHoleReorderAgain);
  await waitFor(() => {
    expect(findAllMoveButtons(t, 'down')[0]?.props.accessibilityState?.disabled).toBe(false);
  });
});

// "Make sure the guard releases on failure as well as success" — a rejected
// write must not leave that day stuck disabled forever.
it('releases the in-flight guard after a failed write, so a later reorder for the same day still runs', async () => {
  const x = dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' });
  const y = dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' });
  stubDives({
    dives: [x, y],
    numbers: new Map([
      ['x', 2],
      ['y', 1],
    ]),
    error: undefined,
  });
  mockReorderDivesForDate.mockRejectedValueOnce(new Error('db unavailable'));
  mockReorderDivesForDate.mockResolvedValueOnce({ applied: true, effectiveOrder: ['x', 'y'], overriddenIds: [] });

  const t = await render(<DivesScreen />);
  const [toggle] = findDayStripAction(t, 'Reorder');
  if (!toggle) throw new Error('expected a Reorder strip for the untimed pair');
  await fireEvent.press(toggle);

  const [firstDown] = findAllMoveButtons(t, 'down');
  if (!firstDown) throw new Error('expected a move-down control');

  await fireEvent.press(firstDown); // the first attempt rejects
  await waitFor(() => {
    expect(mockReorderDivesForDate).toHaveBeenCalledTimes(1);
  });
  // Not stuck disabled behind the failed attempt.
  await waitFor(() => {
    expect(findAllMoveButtons(t, 'down')[0]?.props.accessibilityState?.disabled).toBe(false);
  });

  await fireEvent.press(firstDown); // a later press for the same day must not be stuck behind it
  await waitFor(() => {
    expect(mockReorderDivesForDate).toHaveBeenCalledTimes(2);
  });
});

// §0.6: "Entering the mode dims the rest ... so row heights do not change." Opacity,
// not a layout change — proven directly below via ReorderControls.test.tsx/DiveRow's
// own container-style tests; this is the DivesScreen-level wiring: dimming turns on
// with the strip and off again once the diver is done.
it('dims every other row to 32% opacity once a day is active, and restores full opacity once it is done', async () => {
  const x = dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' });
  const y = dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' });
  const other = dive({ id: 'o', date: '2026-08-10', siteName: 'Shark Reef' });
  stubDives({
    dives: [x, y, other],
    numbers: new Map([
      ['x', 3],
      ['y', 2],
      ['o', 1],
    ]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  expect(dimmedNodes(t)).toHaveLength(0); // nothing dimmed before any day is active

  const [blueHoleReorder] = findDayStripAction(t, 'Reorder');
  if (!blueHoleReorder) throw new Error('expected a Reorder strip for Blue Hole');
  await fireEvent.press(blueHoleReorder);
  // Exactly the one row outside the active day — Shark Reef's single, unrelated dive —
  // dims; Blue Hole's own two rows (now showing arrows) do not.
  expect(dimmedNodes(t)).toHaveLength(1);

  const [blueHoleDone] = findDayStripAction(t, 'Done');
  if (!blueHoleDone) throw new Error('expected Blue Hole to read Done once active');
  await fireEvent.press(blueHoleDone);
  expect(dimmedNodes(t)).toHaveLength(0); // restored once the mode is off
});

// M1b Task 9: the tablet layout (DESIGN.md §3, useWideLayout.ts's own boundary tests cover
// the threshold itself — these four are about the WIRING: what a tap on a row does, and
// what the detail pane shows, on each side of `wide`). All four stub useWideLayout()
// directly rather than a real window width, the same way every other external read in this
// file is stubbed at its own hook.

// I4: the `+` pushes an ABSOLUTE, typed-route-checked href. Pinned here as well as by the
// type checker, because the two catch different regressions: `tsc` catches the route file
// being renamed, this catches the `+` being wired to some other destination entirely.
it('opens the new-dive route from the "+"', async () => {
  stubDives({ dives: [dive({ id: 'a', siteName: 'Blue Hole' })], numbers: new Map([['a', 1]]), error: undefined });
  const t = await render(<DivesScreen />);
  await fireEvent.press(findLogDive(t));
  expect(mockRouterPush).toHaveBeenCalledWith('/dive/new');
});

it('navigates to the dive detail route on a narrow layout, without embedding it inline', async () => {
  mockUseWideLayout.mockReturnValue(false);
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  await fireEvent.press(findRow(t, 1));
  expect(mockRouterPush).toHaveBeenCalledWith('/dive/a');
  // DiveDetailScreen is never embedded on a narrow layout — "Date & time" is one of its own
  // cluster titles (DiveDetailScreen.tsx), never something DivesScreen renders itself.
  expect(textIn(t).join(' ')).not.toContain('Date & time');
});

it('shows the selected dive beside the list instead of navigating, on a wide layout', async () => {
  mockUseWideLayout.mockReturnValue(true);
  mockUseLocalSearchParams.mockReturnValue({}); // DiveDetailScreen calls this unconditionally; the id prop overrides it either way
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  await fireEvent.press(findRow(t, 1));
  expect(mockRouterPush).not.toHaveBeenCalled();
  expect(textIn(t).join(' ')).toContain('Date & time'); // DiveDetailScreen's own cluster title
});

describe('the dive beside the list (#143)', () => {
  const THREE = ['c', 'b', 'a'].map((id, i) => dive({ id, date: `2026-08-${20 - i}`, siteName: `Site ${id.toUpperCase()}` }));
  const numbers = new Map([['a', 1], ['b', 2], ['c', 3]]);
  const stub = (dives = THREE) => stubDives({ dives, numbers, error: undefined });
  const wide = (answer: boolean) => mockUseWideLayout.mockReturnValue(answer);
  /** The number of the dive whose page is open, read off its hero; null when no page is. */
  const openNumber = (t: RenderResult) => {
    const [pane] = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').detailHeroMain)) : [];
    return pane === undefined ? null : pane.queryAll((n) => n.type === 'Text')[0]?.children.join('');
  };
  /** The pressable row holding that number, which is what is marked. */
  const rowOf = (t: RenderResult, number: number) => {
    let node = findRow(t, number);
    while (node.props.accessibilityRole !== 'button') node = node.parent!;
    return node;
  };
  const rowState = (t: RenderResult, number: number) => rowOf(t, number).props.accessibilityState;
  const list = (t: RenderResult) => findScrollable(t);

  const asTheAppDoes = (useWindowLayout as jest.Mock).getMockImplementation()!;

  beforeEach(() => {
    mockUseLocalSearchParams.mockReturnValue({});
    (useWindowLayout as jest.Mock).mockImplementation(asTheAppDoes);
    wide(true);
    stub();
  });

  it('opens the newest dive by itself, and marks its row', async () => {
    const t = await render(<DivesScreen />);
    expect(openNumber(t)).toBe('#3');
    expect(rowState(t, 3)).toEqual({ selected: true });
    expect(rowState(t, 2)).toEqual({ selected: false });
    const row = StyleSheet.flatten(rowOf(t, 3).props.style);
    expect(row.backgroundColor).toBe(tokens.light.surface);
  });

  it('opens the one that is pressed, and leaves no row marked on a phone', async () => {
    const t = await render(<DivesScreen />);
    await fireEvent.press(findRow(t, 1));
    expect(openNumber(t)).toBe('#1');
    expect(rowState(t, 1)).toEqual({ selected: true });
    wide(false);
    const phone = await render(<DivesScreen />);
    expect(rowState(phone, 3)?.selected).toBeUndefined();
  });

  it('opens the next dive when the open one goes', async () => {
    const t = await render(<DivesScreen />);
    await fireEvent.press(findRow(t, 2));
    stub(THREE.filter(({ id }) => id !== 'b'));
    await t.rerender(<DivesScreen />);
    expect(openNumber(t)).toBe('#1');
  });

  // §0.6's one left edge, in a wide window too: the title over an empty logbook starts where its two
  // halves do, and over a logbook where the list does.
  it('starts the title where the content under it starts', async () => {
    stub([]);
    const empty = await render(<DivesScreen />);
    const widthOf = (t: RenderResult, text: string) =>
      StyleSheet.flatten(t.root!.queryAll((n) => n.type === 'Text' && n.children.join('').replaceAll(NON_BREAKING_SPACE, ' ') === text)[0]!.props.style);
    expect(widthOf(empty, 'Dives').maxWidth).toBe(892);
    expect(widthOf(empty, formatDiveCount(0)).maxWidth).toBe(892);
    stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
    const unread = await render(<DivesScreen />);
    expect(widthOf(unread, 'Dives')).toMatchObject({ maxWidth: 372, alignSelf: 'flex-start' });
  });

  // Found in review: the ⋯ sheet was the pane's and not the dive's, so a newer dive landing from a sync
  // slid under an open sheet, and *Delete dive* took the wrong one.
  it('closes the ⋯ sheet with the dive it was about', async () => {
    const t = await render(<DivesScreen />);
    await fireEvent.press(findControl(t, 'More actions')!);
    expect(findControl(t, 'Delete dive')).toBeDefined();
    stub([dive({ id: 'n', date: '2026-09-01', siteName: 'Newest' }), ...THREE]);
    await t.rerender(<DivesScreen />);
    expect(openNumber(t)).not.toBe('#3');
    expect(findControl(t, 'Delete dive')).toBeUndefined();
  });

  // Read to its foot, one dive must not open the next one halfway down.
  it('opens each dive at its top', async () => {
    const t = await render(<DivesScreen />);
    const page = () => t.root!.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').detailScroll))[0];
    const first = page();
    await fireEvent.press(findRow(t, 1));
    expect(page()).toBeDefined();
    expect(page()).not.toBe(first);
    // ...and the same dive keeps its place when the window turns.
    const second = page();
    wide(false);
    await t.rerender(<DivesScreen />);
    expect(page()).toBe(second);
  });

  // The rail holds *New dive* (`AppRail`), so the list offers it only where there is no rail, which is
  // a phone. An iPad held upright has the rail and one column.
  it('leaves New dive to the rail', async () => {
    const railed = await render(<DivesScreen />);
    expect(railed.root?.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive')).toHaveLength(0);
    expect(findSearchToggle(railed)).toBeTruthy();
    (useWindowLayout as jest.Mock).mockReturnValue({ wide: false, rail: 'narrow', pane: 762 });
    const upright = await render(<DivesScreen />);
    expect(upright.root?.queryAll((n) => n.props?.accessibilityLabel === 'Log a dive')).toHaveLength(0);
    expect(openNumber(upright)).toBeNull();
    (useWindowLayout as jest.Mock).mockReturnValue({ wide: false, rail: 'none', pane: 393 });
    expect(findLogDive(await render(<DivesScreen />))).toBeTruthy();
  });

  // A day being put in order is the list's own rows with arrows in them, and a press on one still opens
  // its dive beside the list (review of PR #172).
  it('keeps the open dive’s mark while its day is being put in order', async () => {
    const day = [dive({ id: 'x', date: '2026-08-16', siteName: 'Blue Hole' }), dive({ id: 'y', date: '2026-08-16', siteName: 'Blue Hole' })];
    stub(day);
    const t = await render(<DivesScreen />);
    const marks = () =>
      t
        .root!.queryAll((n) => n.props?.testID === 'dives-list')[0]!
        .queryAll((n) => n.props?.accessibilityRole === 'button' && n.props.accessibilityState?.selected !== undefined)
        .map((n) => n.props.accessibilityState.selected);
    expect(marks()).toEqual([true, false]);
    await fireEvent.press(findDayStripAction(t, 'Reorder')[0]!);
    expect(marks()).toEqual([true, false]);
  });

  describe('when the window changes', () => {
    it('keeps a pressed dive on screen, with the way back to the list', async () => {
      const t = await render(<DivesScreen />);
      await fireEvent.press(findRow(t, 2));
      expect(t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Go back')).toHaveLength(0);
      const list = () => t.root!.queryAll((n) => n.props?.testID === 'dives-list')[0]!;
      expect(list().props.inert).toBeUndefined();
      wide(false);
      await t.rerender(<DivesScreen />);
      expect(openNumber(t)).toBe('#2');
      // The rows are still laid out under it, and the Tab key must not walk them.
      expect(list().props.inert).toBe(true);
      const [back] = t.root!.queryAll((n) => n.props?.accessibilityLabel === 'Go back' && n.props?.accessibilityRole === 'button');
      await fireEvent.press(back!);
      expect(openNumber(t)).toBeNull();
      // Back to the list that was there all along, not to another screen.
      expect(mockRouterBack).not.toHaveBeenCalled();
      expect(mockRouterReplace).not.toHaveBeenCalled();
    });

    it('gives way to the list when nobody had pressed the dive', async () => {
      const t = await render(<DivesScreen />);
      expect(openNumber(t)).toBe('#3');
      wide(false);
      await t.rerender(<DivesScreen />);
      expect(openNumber(t)).toBeNull();
    });

    // It lies over the list as the screen's own state and not as a page, so the system's Back knows
    // nothing of it: on an Android tablet it left for the tab before, or left Ponor (review of PR #172).
    it('goes back to the list on Android’s Back, while Dives is the page on screen', async () => {
      const held: (() => boolean)[] = [];
      const listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
        held.push(handler as () => boolean);
        return { remove: () => held.splice(held.indexOf(handler as () => boolean), 1) } as never;
      });
      try {
        const t = await render(<DivesScreen />);
        await fireEvent.press(findRow(t, 2));
        // Beside the list there is nothing to go back from.
        expect(held).toHaveLength(0);
        wide(false);
        await t.rerender(<DivesScreen />);
        expect(openNumber(t)).toBe('#2');
        // The tab stays mounted under the others and under every page: from there Back is not its own.
        (useIsFocused as jest.Mock).mockReturnValue(false);
        await t.rerender(<DivesScreen />);
        expect(held).toHaveLength(0);
        (useIsFocused as jest.Mock).mockReturnValue(true);
        await t.rerender(<DivesScreen />);
        let handled = false;
        await act(async () => {
          handled = held.at(-1)!();
        });
        expect(handled).toBe(true);
        expect(openNumber(t)).toBeNull();
        expect(held).toHaveLength(0);
      } finally {
        listen.mockRestore();
        (useIsFocused as jest.Mock).mockReturnValue(true);
      }
    });

    // *A press on the tab that is open goes back to its first page* (#143), and the list is that page.
    it('goes back to the list on a press on the Dives tab', async () => {
      const t = await render(<DivesScreen />);
      await fireEvent.press(findRow(t, 2));
      // Beside the list the dive is on the first page already.
      await act(async () => pressedAgain('index'));
      expect(openNumber(t)).toBe('#2');
      wide(false);
      await t.rerender(<DivesScreen />);
      await act(async () => pressedAgain('map'));
      expect(openNumber(t)).toBe('#2');
      await act(async () => pressedAgain('index'));
      expect(openNumber(t)).toBeNull();
    });

    // A window dragged down to a phone's width has the navigator's own bar again, which the rail knows
    // nothing of (review of PR #172).
    it('and on a press on it in the bar, where that is what there is', async () => {
      const t = await render(<DivesScreen />);
      await fireEvent.press(findRow(t, 2));
      wide(false);
      await t.rerender(<DivesScreen />);
      const press = () => act(async () => mockTabPress.forEach((heard) => heard()));
      // From another tab it only brings this one, as it was left.
      mockNavigation.isFocused.mockReturnValueOnce(false);
      await press();
      expect(openNumber(t)).toBe('#2');
      await press();
      expect(openNumber(t)).toBeNull();
      expect(mockTabPress.size).toBe(0);
    });

    it('has the same dive open when it turns back', async () => {
      const t = await render(<DivesScreen />);
      await fireEvent.press(findRow(t, 1));
      wide(false);
      await t.rerender(<DivesScreen />);
      wide(true);
      await t.rerender(<DivesScreen />);
      expect(openNumber(t)).toBe('#1');
    });

    // The same host node, so the same scroll view with the same offset: a second tree for the wide
    // window would have mounted another list at its top.
    it('keeps the very list it had', async () => {
      const t = await render(<DivesScreen />);
      const before = list(t);
      await fireEvent.press(findRow(t, 2));
      wide(false);
      await t.rerender(<DivesScreen />);
      expect(list(t)).toBe(before);
      wide(true);
      await t.rerender(<DivesScreen />);
      expect(list(t)).toBe(before);
    });

    // It lies under the dive there, so it must not be read out or pressed through it.
    it('silences the list while a dive covers it', async () => {
      const t = await render(<DivesScreen />);
      await fireEvent.press(findRow(t, 2));
      const cover = () => {
        const [column] = t.root!.queryAll((n) => n.props?.testID === 'dives-list');
        return [column!.props.pointerEvents ?? 'auto', column!.props.accessibilityElementsHidden ?? false, column!.props['aria-hidden'] ?? false];
      };
      expect(cover()).toEqual(['auto', false, false]);
      wide(false);
      await t.rerender(<DivesScreen />);
      expect(cover()).toEqual(['none', true, true]);
    });
  });
});

// The title belongs to the LIST, not to the window: at 900 px and up the detail pane is a
// second screen sitting beside this one, and a "Dives" heading spanning both would be
// titling the dive on the right as well. It comes out of `listPane`, the fragment
// `wideListColumn` renders, so this is the proof that the column is where it stayed —
// asserted as containment rather than by counting, since a title drawn across the top of
// `wideScreen` would still render exactly one heading row.
it('keeps the title inside the list column on a wide layout, not across the window', async () => {
  mockUseWideLayout.mockReturnValue(true);
  mockUseLocalSearchParams.mockReturnValue({});
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  const styles = makeStyles('light');

  const [column] = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(styles.wideListColumn)) : [];
  if (!column) throw new Error('the wide layout rendered no list column');
  expect(column.queryAll((n) => [n.props?.style].flat(5).includes(styles.capsuleColumn))).toHaveLength(1);
  // The title itself, in the column's own list — so it is the list it names on a wide layout,
  // not the dive beside it.
  expect(column.queryAll((n) => n.type === 'Text' && n.children.includes('Dives'))).toHaveLength(1);
  // ...and each is the only one on screen, so the detail pane did not grow a second capsule or
  // a second title of its own out of the shared fragment.
  expect(t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(styles.capsuleColumn)) : []).toHaveLength(1);
  expect(findTitles(t)).toHaveLength(1);
  // **The column composes the top inset itself** (M1k). The pinned bar it used to begin with
  // spent that clearance; without it the column would start its title at the very top of the
  // display while the detail pane beside it — which composes `screenTopInset` through
  // `DiveDetailScreen`'s own root — started 62 pt down, and the two columns would disagree
  // about where the top of the screen is.
  const columnStyle = [column.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(columnStyle.map((s) => s.paddingTop).find((value) => value !== undefined)).toBe(screenTopInset(0));
});

// DiveDetailScreen.test.tsx already pins showBackButton's own effect in isolation; this is
// the wiring proof that DivesScreen actually passes false for its embedded instance, not
// just that the prop works when someone remembers to pass it.
it("does not render the detail screen's own back control when embedded beside the list", async () => {
  mockUseWideLayout.mockReturnValue(true);
  mockUseLocalSearchParams.mockReturnValue({});
  stubDives({
    dives: [dive({ id: 'a', siteName: 'Blue Hole' })],
    numbers: new Map([['a', 1]]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  await fireEvent.press(findRow(t, 1));
  const backButtons = t.root ? t.root.queryAll((n) => n.props.accessibilityLabel === 'Go back') : [];
  expect(backButtons).toHaveLength(0);
  // ...and the dive's own action is still there. `EditButton` sits OUTSIDE the
  // `showBackButton` guard in DiveDetailScreen.tsx, which nothing checked: pulled inside it,
  // a tablet would have no way to edit a dive at all, and the assertion above would still
  // pass. Editing the dive on screen is exactly as valid beside the list as on top of it.
  expect(findControl(t, 'Edit')).toBeDefined();
});

// §2.4's other wide-layout wiring, and the one this screen owns rather than DiveDetailScreen:
// `onDeleted`, which opens the next dive (#143). Deleting from the pane must not navigate — the
// list is already on screen, and `router.back()` would leave the Dives screen entirely — and
// it must not do nothing either, or the pane sits on "Dive not found." for a dive that was
// just correctly removed. DiveDetailScreen.test.tsx pins that the prop works when passed;
// this is the proof that this screen actually passes it.
it('opens the next dive in the tablet detail pane when the one in it is deleted, rather than stranding it', async () => {
  mockUseWideLayout.mockReturnValue(true);
  mockUseLocalSearchParams.mockReturnValue({});
  mockSoftDelete.mockResolvedValue(undefined);
  const doomed = dive({ id: 'a', siteName: 'Blue Hole', date: '2026-08-16' });
  const survivor = dive({ id: 'b', siteName: 'Shark Reef', date: '2026-08-15' });
  stubDives({ dives: [doomed, survivor], numbers: new Map([['a', 2], ['b', 1]]), error: undefined });
  const t = await render(<DivesScreen />);
  await fireEvent.press(findRow(t, 2));
  expect(textIn(t).join(' ')).toContain('Date & time'); // the pane really is showing the dive

  // Delete lives behind the pane's own ⋯ (issue #3), exactly as it does on the routed screen.
  const more = findControl(t, 'More actions');
  if (!more) throw new Error('the embedded detail pane offered no ⋯ control');
  await fireEvent.press(more);
  const del = findControl(t, 'Delete dive');
  if (!del) throw new Error('the embedded detail pane offered no Delete dive control');
  await fireEvent.press(del);
  const destructive = (alertSpy.mock.calls[0]?.[2] as { style?: string; onPress?: () => void }[] | undefined)?.find(
    (b) => b.style === 'destructive',
  );
  if (!destructive) throw new Error('the confirmation offered no destructive button');
  await act(async () => {
    destructive.onPress?.();
  });

  // At once, with the list not read again yet: the deleted dive's page would say it was not found.
  expect(textIn(t).filter((text) => text === 'Shark Reef').length).toBeGreaterThan(2);
  expect(textIn(t).join(' ')).not.toContain('Dive not found');

  // The live query catches up, which is the half a stubbed hook will not do by itself: the
  // tombstoned dive is gone from `useDives()`'s own list. Without this the pane would still
  // find the dive and the defect would be invisible — it is the dive DISAPPEARING under a
  // stale selection that puts "Dive not found." on a tablet.
  stubDives({ dives: [survivor], numbers: new Map([['b', 1]]), error: undefined });
  await t.rerender(<DivesScreen />);

  expect(textIn(t).filter((text) => text === 'Shark Reef').length).toBeGreaterThan(2);
  expect(textIn(t).join(' ')).not.toContain('Blue Hole');
  expect(textIn(t).join(' ')).not.toContain('Dive not found');
  // Nothing navigated: the default `onDeleted` is `backToDives`, which would pop the stack
  // (or replace to '/') and take the diver off the list they are looking at.
  expect(mockRouterBack).not.toHaveBeenCalled();
  expect(mockRouterReplace).not.toHaveBeenCalled();
});

/** One control by its exact accessibilityLabel — `undefined` when the screen renders none. */
function findControl(t: RenderResult, label: string) {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === label) : [])[0];
}

// ------------------------------------------------------------------------------------------
// **DESIGN.md §7.5 on this screen** (M2h): the quiet indicator, and pull-to-refresh.
//
// Both are gated on a session, and that gate is the load-bearing part of each. Every local
// write sets the dirty flag whether or not anybody is signed in (`db/dirty.ts` — the flag is
// about the row, not the diver), so a guest with 128 dives has 128 pending rows for ever; and
// a refresh control on a device with nowhere to sync to is a gesture whose only possible
// outcome is the engine refusing it.
// ------------------------------------------------------------------------------------------

/** The one Text node carrying the pending treatment, found by the style only it wears — the
 * same identity lookup `findSummary` above uses. */
function findPendingLine(t: RenderResult) {
  return t.root
    ? t.root.queryAll((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(makeStyles('light').divesPending))
    : [];
}

/** The platform's own pull-to-refresh, present only when the list was given an `onRefresh`.
 * `RCTRefreshControl` is what `VirtualizedList` renders for one and nothing at all otherwise,
 * so its presence is the observable — the prop itself never reaches a host node. */
function findRefreshControls(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => String(n.type) === 'RCTRefreshControl') : [];
}

/** A logbook with something in it, so the branch under test is the list rather than the empty
 * state — which draws no SectionList and therefore no refresh control. */
function aLogbook() {
  const a = dive({ date: '2026-08-18', siteName: 'Blue Hole', durationMin: 44, maxDepthM: 12.2 });
  stubDives({ dives: [a], numbers: assignDiveNumbers([a], 0), error: undefined });
}

it('says how much is waiting to sync, under the summary line, when a diver is signed in', async () => {
  aLogbook();
  mockSignedIn();
  mockPendingChanges.mockReturnValue(3);

  const t = await render(<DivesScreen />);

  // `formatPendingChanges(3)`, not the string it currently returns: the words belong to
  // format/display.ts (§4.1) and this asserts the screen asks it rather than keeping a copy.
  expect(textIn(t)).toContain(formatPendingChanges(3));
  expect(findPendingLine(t)).toHaveLength(1);
});

// **Quiet means absent, not "0 changes".** §7 asks for an indicator that shows pending
// changes; a device that is up to date has none, and the line is simply not there — which is
// this module's standing rule about a figure with nothing behind it, and is also what keeps
// the title block its §0.6 self on every ordinary screen.
it('says nothing at all when the account has everything', async () => {
  aLogbook();
  mockSignedIn();
  mockPendingChanges.mockReturnValue(0);

  const t = await render(<DivesScreen />);

  expect(findPendingLine(t)).toHaveLength(0);
  expect(textIn(t).join(' ')).not.toContain('waiting to sync');
});

/**
 * **The guard that matters on the commonest device there is.** A guest's whole logbook is
 * flagged — that is what the flag means, and it is set by every write whether or not there is
 * an account — so without this a diver who has never signed in reads "128 changes waiting to
 * sync" under a title, on a phone with nothing to sync *to*.
 */
it('tells a diver with no account nothing about syncing, however many rows are flagged', async () => {
  aLogbook();
  mockSignedOut();
  mockPendingChanges.mockReturnValue(128);

  const t = await render(<DivesScreen />);

  expect(findPendingLine(t)).toHaveLength(0);
  expect(textIn(t).join(' ')).not.toContain('waiting to sync');
});

// It belongs to the list's own scroll content, beneath the summary — so the title and the
// summary above it keep the position §0.6 measures them at when it appears and disappears, and
// what moves is the rows below. The opposite arrangement is M1l's own recorded mistake:
// clearance bought out of vertical space above the title makes the title look wrong.
it('puts the pending line inside the scroll, under the summary and above the first trip', async () => {
  aLogbook();
  mockSignedIn();
  mockPendingChanges.mockReturnValue(2);

  const t = await render(<DivesScreen />);
  const lines = textIn(t);

  expect(lines.indexOf('Dives')).toBeLessThan(lines.indexOf(formatPendingChanges(2) ?? ''));
  expect(lines.indexOf(formatDiveCount(1))).toBeLessThan(lines.indexOf(formatPendingChanges(2) ?? ''));
  // Inside the scrolling content, like the title and the summary — not pinned above the list
  // the way the two failure notices are.
  const scrollable = findScrollable(t);
  const inScroll = scrollable.queryAll((n) => n.type === 'Text' && [n.props?.style].flat(5).includes(makeStyles('light').divesPending));
  expect(inScroll).toHaveLength(1);
});

// **Quiet, in §0.6's own vocabulary and not a new one**: the summary's treatment — muted mono,
// the header column's own inset, no colour of any kind. §0.1 reserves colour for depth, and a
// pending count is not a depth; a hue here would be the one thing on the screen competing with
// the palette the whole app is built on.
it('draws the pending line in the same muted mono as the summary, with no colour of its own', () => {
  const styles = makeStyles('light');
  const theme = themeFor('light');

  expect(styles.divesPending?.color).toBe(theme.fgMuted);
  expect(styles.divesPending?.color).toBe(styles.divesSummary?.color);
  expect(styles.divesPending?.fontFamily).toBe(styles.divesSummary?.fontFamily);
  expect(styles.divesPending?.fontSize).toBe(styles.divesSummary?.fontSize);
  // The same trailing cap as the title and the summary (M1m): the cap is on the header's
  // COLUMN, and a pending count running under the floating capsule is the defect it exists for.
  expect(styles.divesPending?.paddingRight).toBe(styles.divesSummary?.paddingRight);
  expect(styles.divesPending?.paddingHorizontal).toBe(styles.divesSummary?.paddingHorizontal);
});

// The two branches with no answer say nothing about sync either, for the same reason they say
// nothing about the logbook: a screen with no answer must not state one (§10). Neither draws
// `heading` at all, which is what makes this true by construction rather than by a third check.
it('says nothing about syncing on a failed read or one that has not answered', async () => {
  mockSignedIn();
  mockPendingChanges.mockReturnValue(5);

  stubDives({ dives: [], numbers: new Map(), error: new Error('disk') });
  expect(findPendingLine(await render(<DivesScreen />))).toHaveLength(0);

  stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
  expect(findPendingLine(await render(<DivesScreen />))).toHaveLength(0);
});

it('offers pull-to-refresh on the list when a diver is signed in', async () => {
  aLogbook();
  mockSignedIn();

  expect(findRefreshControls(await render(<DivesScreen />))).toHaveLength(1);
});

// **Removed, not disabled.** A guest has nowhere to sync to, so a spinner that appears and
// then reports nothing is a worse answer than a list that simply does not pull.
it('offers none to a diver with no account', async () => {
  aLogbook();
  mockSignedOut();

  expect(findRefreshControls(await render(<DivesScreen />))).toHaveLength(0);
});

it('runs one sync cycle when the list is pulled down, through the app’s one engine', async () => {
  aLogbook();
  mockSignedIn();
  mockSyncRequest.mockResolvedValue({ kind: 'synced', report: { pushed: 0, pulled: 0 } });

  const t = await render(<DivesScreen />);
  const [control] = findRefreshControls(t);
  await fireEvent(control!, 'refresh');

  expect(mockSyncRequest).toHaveBeenCalledTimes(1);
});

/**
 * **A gesture is answered in words; an automatic cycle never is.** §1 makes a sync failure
 * something the logbook survives rather than something the app reports, and the pending line
 * is already the honest account of one — but a diver who pulled the list down and got nothing
 * back cannot tell a sync that found nothing from one that never happened.
 */
it('says so when a sync the diver asked for could not run, and lets them dismiss it', async () => {
  aLogbook();
  mockSignedIn();
  mockSyncRequest.mockResolvedValue({ kind: 'failed' });

  const t = await render(<DivesScreen />);
  const [control] = findRefreshControls(t);
  await fireEvent(control!, 'refresh');

  expect(textIn(t)).toContain(syncFailedMessage());

  const [dismiss] = t.root
    ? t.root.queryAll((n) => n.props?.accessibilityHint === 'Dismiss message')
    : [];
  // A screen reader hears the sentence, and putting it away after it (review of PR #195).
  expect(dismiss?.props.accessibilityLabel).toBe(syncFailedMessage());
  await fireEvent.press(dismiss!);
  expect(textIn(t)).not.toContain(syncFailedMessage());
});

// #8, in the owner's approved words: a sync fails the same way when the phone is offline and
// when the server is down, and this screen is told neither, so the sentence blames no
// connection and says only what is safe.
it('says a failed sync is safe to retry later, without blaming the connection', () => {
  expect(syncFailedMessage()).toBe('Couldn’t sync just now. Your dives are safe on this phone — try again later.');
});

it('says nothing when the sync worked', async () => {
  aLogbook();
  mockSignedIn();
  mockSyncRequest.mockResolvedValue({ kind: 'synced', report: { pushed: 1, pulled: 2 } });

  const t = await render(<DivesScreen />);
  const [control] = findRefreshControls(t);
  await fireEvent(control!, 'refresh');

  expect(textIn(t)).not.toContain(syncFailedMessage());
});

// #115: a pull that ended the session — another account's, while this phone keeps a logbook with
// changes the first one has not sent — says why, in the account screen's own sentence.
it('says why a pull signed the diver out, when the cycle refused the session (#115)', async () => {
  aLogbook();
  mockSignedIn();
  mockSyncRequest.mockResolvedValue({ kind: 'refused', previous: { id: 'u0', email: 'jana@example.com' }, pending: 2 });

  const t = await render(<DivesScreen />);
  const [control] = findRefreshControls(t);
  await fireEvent(control!, 'refresh');

  expect(textIn(t)).toContain(
    'Not signed in: 2 changes in the logbook of jana@example.com haven’t been sent. Sign in as jana@example.com first to send them.',
  );
  expect(textIn(t)).not.toContain(syncFailedMessage());
});

// A skipped cycle is not a failure — it is the engine correctly declining, and there is no
// sentence for it because there is nothing wrong. Unreachable from this control today, since
// it does not exist unless a session does; asserted because "anything that is not `synced`"
// is the obvious wrong reading of the outcome, and it would put a failure notice on screen
// every time the keychain was slow. (Not #115's `refused`, which is the test above.)
it('says nothing when the engine skipped the cycle', async () => {
  aLogbook();
  mockSignedIn();
  mockSyncRequest.mockResolvedValue({ kind: 'skipped' });

  const t = await render(<DivesScreen />);
  const [control] = findRefreshControls(t);
  await fireEvent(control!, 'refresh');

  expect(textIn(t)).not.toContain(syncFailedMessage());
});

/**
 * **What a sign-in did, said here** (#152, the owner's pick A on the board b152): the account page closes
 * once a sign-in works, so the sentences it owed are pinned above the list, as a pull's notice is, and
 * pressed away the same way.
 */
describe('what a sign-in did (#152)', () => {
  const JANA = { id: 'u0', email: 'jana@example.com' };
  const REMOVED = 'The logbook of jana@example.com was removed from this phone. It stays in that account.';
  const ADDED = '3 dives from this phone were added to your logbook.';

  // Unmounted first: putting it away is an update to a screen still on show.
  afterEach(async () => {
    await cleanup();
    dismissSignInNotice();
  });

  it('pins it above the list, and puts it away when pressed', async () => {
    aLogbook();
    mockSignedIn();
    leaveSignInNotice({ adopted: 3, replaced: JANA });

    const t = await render(<DivesScreen />);
    const said = textIn(t);
    expect(said).toEqual(expect.arrayContaining([REMOVED, ADDED]));
    // Above the list: before the first dive's row says anything.
    expect(said.indexOf(ADDED)).toBeLessThan(said.indexOf('Blue Hole'));

    const [dismiss] = t.root ? t.root.queryAll((n) => n.props?.accessibilityHint === 'Dismiss message') : [];
    // Since #152 the only place these are said, so a screen reader hears them, not only *Dismiss message*
    // (review of PR #195).
    expect(dismiss?.props.accessibilityLabel).toBe(`${REMOVED} ${ADDED}`);
    await fireEvent.press(dismiss!);
    expect(textIn(t)).not.toContain(ADDED);
    expect(signInNotice()).toBeNull();
  });

  // Signed in from Dives, the page closes onto this list, which is already mounted under it.
  it('says it at once on a list that was already open', async () => {
    aLogbook();
    mockSignedIn();
    const t = await render(<DivesScreen />);
    expect(textIn(t)).not.toContain(ADDED);

    await act(async () => leaveSignInNotice({ adopted: 3, replaced: null }));

    expect(textIn(t)).toContain(ADDED);
  });

  // A sign-in that removed another account's empty logbook can land on an empty one.
  it('says it over an empty logbook too', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    leaveSignInNotice({ adopted: 0, replaced: JANA });

    const t = await render(<DivesScreen />);

    expect(textIn(t)).toContain(REMOVED);
    expect(textIn(t)).toContain('Log your first dive');
  });

  it('says nothing when the sign-in left nothing', async () => {
    aLogbook();
    mockSignedIn();
    const t = await render(<DivesScreen />);
    expect(t.root?.queryAll((n) => n.props?.accessibilityHint === 'Dismiss message') ?? []).toHaveLength(0);
  });
});

/**
 * **What an import said, when *Account & data* had been left before it answered** (#163, the owner's
 * call of 15 Dec): pinned above the list as the sign-in's is, in the page's own sentences, and pressed
 * away the same way.
 */
describe('what an import said after its page had gone (#163)', () => {
  const IMPORTED: ImportReport = {
    kind: 'done',
    outcome: { imported: 3, alreadyThere: 1, failed: [{ name: 'junk.json', reason: 'unreadable' }] },
  };
  const SAID = "3 imported, 1 already in your logbook. Couldn't read: junk.json.";

  // Unmounted first: putting it away is an update to a screen still on show.
  afterEach(async () => {
    await cleanup();
    dismissImportNotice();
    dismissSignInNotice();
  });

  const notices = (t: RenderResult) =>
    t.root ? t.root.queryAll((n) => n.props?.accessibilityHint === 'Dismiss message') : [];

  it('pins it above the list, and puts it away when pressed', async () => {
    aLogbook();
    leaveImportNotice(IMPORTED);

    const t = await render(<DivesScreen />);
    const said = textIn(t);
    expect(said).toContain(SAID);
    expect(said.indexOf(SAID)).toBeLessThan(said.indexOf('Blue Hole'));

    const [dismiss] = notices(t);
    expect(dismiss?.props.accessibilityLabel).toBe(SAID);
    await fireEvent.press(dismiss!);
    expect(textIn(t)).not.toContain(SAID);
    expect(importNotice()).toBeNull();
  });

  // The page is left for the list, which is mounted under it, before the import answers.
  it('says it at once on a list that was already open', async () => {
    aLogbook();
    const t = await render(<DivesScreen />);
    expect(textIn(t)).not.toContain(SAID);

    await act(async () => leaveImportNotice(IMPORTED));

    expect(textIn(t)).toContain(SAID);
  });

  // An import of files that held nothing it could read leaves the logbook as empty as it was.
  it('says it over an empty logbook too', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    leaveImportNotice({ kind: 'unexpected' });

    const t = await render(<DivesScreen />);

    expect(textIn(t)).toContain('Couldn’t complete the import, so nothing was written. Try again.');
    expect(textIn(t)).toContain('Log your first dive');
  });

  // Both can stand at once: the sign-in's first, since it says whose logbook this is now.
  it('stands under what a sign-in did, each put away on its own', async () => {
    aLogbook();
    mockSignedIn();
    leaveSignInNotice({ adopted: 3, replaced: null });
    leaveImportNotice(IMPORTED);

    const t = await render(<DivesScreen />);
    const said = textIn(t);
    expect(said.indexOf('3 dives from this phone were added to your logbook.')).toBeLessThan(said.indexOf(SAID));

    await fireEvent.press(notices(t)[1]!);
    expect(importNotice()).toBeNull();
    expect(signInNotice()).not.toBeNull();
    expect(textIn(t)).toContain('3 dives from this phone were added to your logbook.');
  });
});

/**
 * **What an export said once *Account & data* was no longer in front** (#216, the owner's picks on the
 * board b216). Pinned as an import's is; a file that is ready has a button of its own.
 */
describe('what an export said after its page was left (#216)', () => {
  const READY: ExportReport = { kind: 'ready', file: 'csv', part: false };
  const SAID = 'Your CSV export is ready.';

  afterEach(async () => {
    await cleanup();
    dismissExportNotice();
    dismissImportNotice();
    dismissSignInNotice();
    forgetLogbookAct();
    mockRunExport.mockClear();
  });

  const notice = (t: RenderResult) => {
    const found = t.root?.queryAll((n) => n.props?.accessibilityHint === 'Dismiss message') ?? [];
    return found[0]!;
  };
  const share = (t: RenderResult) => t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Share the file')[0];

  it('says the file is ready above the list, and a press on the words puts it away', async () => {
    aLogbook();
    const t = await render(<DivesScreen />);
    await act(async () => sayExport(READY));
    const said = textIn(t);
    expect(said.indexOf(SAID)).toBeGreaterThanOrEqual(0);
    expect(said.indexOf(SAID)).toBeLessThan(said.indexOf('Blue Hole'));
    expect(notice(t).props.accessibilityLabel).toBe(SAID);

    await fireEvent.press(notice(t));
    expect(exportReport()).toBeNull();
    expect(mockRunExport).not.toHaveBeenCalled();
    expect(textIn(t)).not.toContain(SAID);
  });

  // Review of PR #217: with no answer of its own to it, a VoiceOver double tap lands on the middle of the
  // card, where large text can put the button.
  it('is put away by a screen reader’s own press on it, wherever its button stands', async () => {
    aLogbook();
    sayExport(READY);
    const t = await render(<DivesScreen />);
    await act(async () => notice(t).props.onAccessibilityTap());
    expect(exportReport()).toBeNull();
    expect(mockRunExport).not.toHaveBeenCalled();
  });

  // A control inside a control is one element to a screen reader, and the button would be lost to it.
  it('has its button beside the words, not inside them', async () => {
    aLogbook();
    sayExport(READY);
    const t = await render(<DivesScreen />);
    expect(notice(t).queryAll((n) => n.props?.accessibilityLabel === 'Share the file')).toHaveLength(0);
    expect(share(t)).toBeDefined();
  });

  it.each([
    [false, 'csv'],
    [true, 'json'],
  ] as const)('makes the file it named when its button is pressed (part: %s)', async (part, file) => {
    aLogbook();
    mockSignedIn();
    sayExport({ kind: 'ready', file, part });
    const t = await render(<DivesScreen />);
    await fireEvent.press(share(t)!);
    expect(mockRunExport).toHaveBeenCalledWith({ file, part, from: 'list', signedIn: true, units: 'metric' });
  });

  it.each([
    ['its own act', 'exportCsv', true],
    ['another act', 'import', false],
  ] as const)('takes no press while %s runs, and turns the ring only for its own', async (_which, running, turns) => {
    aLogbook();
    sayExport(READY);
    const t = await render(<DivesScreen />);
    await act(async () => void beginLogbookAct(running));
    expect(share(t)!.props.accessibilityState).toEqual({ disabled: true, busy: turns });
  });

  // *Export just this part* is on the page alone: here it is only said.
  it.each<[ExportReport, string]>([
    [{ kind: 'failed' }, 'Couldn’t prepare that export, so nothing was written. Try again.'],
    [{ kind: 'part', file: 'csv', dives: 128 }, 'Only part of your logbook is on this phone: 128 dives.'],
  ])('says what went wrong with nothing but itself to press: %j', async (report, words) => {
    aLogbook();
    sayExport(report);
    const t = await render(<DivesScreen />);
    expect(textIn(t).join(' ')).toContain(words);
    expect(share(t)).toBeUndefined();
  });

  it('says it over an empty logbook too', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    sayExport(READY);
    const t = await render(<DivesScreen />);
    expect(textIn(t)).toContain(SAID);
    expect(textIn(t)).toContain('Log your first dive');
  });

  it('stands last, under what a sign-in did and what an import said', async () => {
    aLogbook();
    mockSignedIn();
    leaveSignInNotice({ adopted: 3, replaced: null });
    leaveImportNotice({ kind: 'unexpected' });
    sayExport(READY);
    const t = await render(<DivesScreen />);
    const said = textIn(t);
    const at = (words: string) => said.findIndex((line) => line.startsWith(words));
    expect([at('3 dives from this phone'), at('Couldn’t complete the import'), at(SAID)]).toEqual(
      [at('3 dives from this phone'), at('Couldn’t complete the import'), at(SAID)].sort((a, b) => a - b),
    );
    expect(at('3 dives from this phone')).toBeGreaterThanOrEqual(0);
  });

  // What the page says while it is open is the page's.
  it('says nothing of what the page is saying itself', async () => {
    aLogbook();
    const close = exportPageOpened();
    const leave = exportPageInFront();
    sayExport({ kind: 'failed' });
    const t = await render(<DivesScreen />);
    expect(textIn(t).join(' ')).not.toContain('Couldn’t prepare that export');
    await act(async () => {
      leave();
      close();
    });
  });
});

// ---------------------------------------------------------------------------------------
// Czech (M3g) — §0.5's 20–30 %, and the plural rule the header depends on
// ---------------------------------------------------------------------------------------

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    // Unmounted before the language goes back: `useT` subscribes every mounted component to
    // i18next's `languageChanged` (src/i18n), so switching while one is on screen is a state
    // update outside `act`.
    await cleanup();
    setActiveLanguage('en');
  });

  // #8, the owner's approved Czech: no connection blamed, only what is safe.
  it('says a failed sync is safe to retry later, without blaming the connection', () => {
    expect(syncFailedMessage()).toBe(
      'Synchronizace se teď nezdařila. Vaše ponory jsou v bezpečí v telefonu — zkuste to znovu později.',
    );
  });

  /**
   * **The header's own three figures, in Czech, at a count that needs the `other` form.** A
   * test that rendered one Czech logbook would prove the key resolved; the second render is
   * what proves the rule, because English's two forms would put *ponory* on both.
   */
  it('says what the logbook adds up to, declined for the count it is', async () => {
    stubDives({ dives: [dive({ id: 'a', maxDepthM: 41.2, durationMin: 47 })] });
    const one = await render(<DivesScreen />);
    expect(textIn(one)).toContain('Ponory');
    expect(textIn(one)).toContain('1 ponor · 47 min · nejhlubší 41,2 m');

    await cleanup();
    stubDives({
      dives: [1, 2, 3, 4, 5].map((n) => dive({ id: `d${String(n)}`, maxDepthM: 10, durationMin: 10 })),
    });
    const five = await render(<DivesScreen />);
    expect(textIn(five)).toContain('5 ponorů · 50 min · nejhlubší 10,0 m');
  });

  /**
   * **The screen's own subscription** (`useT`, src/i18n), and the only thing that proves it is
   * there: no `rerender` is called, so the repaint can only come from this screen hearing
   * i18next's `languageChanged`. `LanguageSync` is a sibling in the root layout and its state
   * change reaches nobody here; without the hook a diver would change the setting in Settings,
   * come back, and read the old words until something else happened to redraw the list.
   */
  it('repaints itself when the language changes under it, with nothing else re-rendering', async () => {
    await cleanup();
    setActiveLanguage('en');
    stubDives({ dives: [dive({ id: 'a', maxDepthM: 41.2, durationMin: 47 })] });
    const t = await render(<DivesScreen />);
    expect(textIn(t)).toContain('Dives');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Ponory');
    expect(textIn(t)).toContain('1 ponor · 47 min · nejhlubší 41,2 m');
    expect(textIn(t)).not.toContain('Dives');
  });

  /** #40's tag, in the words §2.4 pins for Czech. The clock is pinned so the dive is inside the
   * rule's 30 days whenever this runs. */
  it('says what a dive is missing in Czech', async () => {
    jest.useFakeTimers({
      now: new Date(2026, 11, 1, 12, 0),
      doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'hrtime'],
    });
    try {
      stubDives({ dives: [dive({ id: 'a', date: '2026-12-01', maxDepthM: 18, durationMin: 40 })] });
      expect(textIn(await render(<DivesScreen />))).toContain('Chybí: lokalita, tlaky');
    } finally {
      jest.useRealTimers();
    }
  });

  /** §7.5's quiet indicator, whose Czech declines the verb as well as the noun. */
  it('says how many changes are waiting, with the verb the count asks for', async () => {
    mockSignedIn();
    mockPendingChanges.mockImplementation(() => 1);
    stubDives({ dives: [dive({ id: 'a' })] });
    const one = await render(<DivesScreen />);
    expect(textIn(one)).toContain('1 změna čeká na synchronizaci');

    await cleanup();
    mockPendingChanges.mockImplementation(() => 3);
    const three = await render(<DivesScreen />);
    expect(textIn(three)).toContain('3 změny čekají na synchronizaci');
  });

  /** The empty logbook keeps its `0 dives` job — §10 makes that line a state signal rather
   * than a statistic, and it is the whole of what tells this branch from the unread one. */
  it('keeps the first-run screen’s count as a signal, in Czech', async () => {
    stubDives({ dives: [] });
    const t = await render(<DivesScreen />);
    expect(textIn(t)).toContain('0 ponorů');
    expect(textIn(t)).toContain('ZATÍM NIC ZAZNAMENÁNO');
  });

  /** A failed read is one sentence with one owner (`logbookUnreadable`, domain/logbook.ts), and
   * it moves with the language like everything else this screen says. */
  it('reports an unreadable logbook in Czech', async () => {
    stubDives({ dives: [], error: new Error('disk') });
    const t = await render(<DivesScreen />);
    expect(textIn(t).join(' ')).toContain('Deník se nepodařilo otevřít.');
    expect(textIn(t).join(' ')).not.toContain('Couldn');
  });
});

/**
 * **M3n's other half, and the one this screen owns.** `DiveRow` now states a dive's date by
 * default, because four of its five callers have no header above the row and were showing
 * dives with no date at all. This screen is the fifth: a `TripHeader` states the day for every
 * row beneath it ("DIVING CENTER KRK · 20–21 Aug 2026"), so a date on each row would be the
 * same fact twice, two lines apart.
 *
 * Pinned here because nothing else can catch it. The rule lives in a prop this screen passes,
 * so forgetting to pass it is invisible to `DiveRow`'s own suite — which would go on proving
 * the default it was given.
 */
it('does not repeat the trip header’s day on the rows beneath it', async () => {
  stubDives({
    dives: [
      dive({ id: 'a', date: '2026-08-20', siteName: 'Plavnik', centerName: 'Krk', timeIn: '10:30' }),
      dive({ id: 'b', date: '2026-08-20', siteName: 'Tunolovac', centerName: 'Krk', timeIn: '13:30' }),
    ],
    numbers: new Map([
      ['a', 1],
      ['b', 2],
    ]),
    error: undefined,
  });
  const t = await render(<DivesScreen />);
  const text = textIn(t).join(' ');

  // Once, in the header — not three times.
  expect(text.match(/20 Aug 2026/g) ?? []).toHaveLength(1);
});

// --- #40: unfinished dives carry a tag in the list; there is no Up next ---
//
// A dive missing its basics is told apart by a tag on its own row, in its own trip, with its
// own number (DESIGN.md §2.4 as rewritten for #40) — never lifted into a section of its own.
// The clock is pinned (Date only, so React's scheduling keeps running) because the rule is
// about the 30 days before TODAY, and a fixed date in the fixtures would age out of it.
describe('the missing tag (issue #40)', () => {
  const CLOCK_ONLY = [
    'hrtime', 'nextTick', 'performance', 'queueMicrotask',
    'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback',
    'setImmediate', 'clearImmediate',
    'setInterval', 'clearInterval',
    'setTimeout', 'clearTimeout',
  ] as const;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 11, 1, 12, 0), doNotFake: [...CLOCK_ONLY] });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** A finished dive: where, how deep, how long. */
  const finished = (id: string, date: string) =>
    dive({ id, date, siteName: 'Blue Hole', maxDepthM: 18, durationMin: 40 });

  it('has no Up next section, whatever a dive’s status says', async () => {
    stubDives({
      dives: [dive({ id: 'p', date: '2026-12-10', siteName: 'Silfra' }), finished('l', '2026-11-28')],
      numbers: new Map([['l', 1]]),
    });
    const text = textIn(await render(<DivesScreen />)).join(' ');
    expect(text).not.toContain('Up next');
    expect(text).toContain('Silfra');
  });

  it('tags a dive with no site, inside its trip and with its number', async () => {
    stubDives({
      dives: [
        dive({ id: 'new', date: '2026-12-01', maxDepthM: 18, durationMin: 40 }),
        finished('b', '2026-11-30'),
        finished('a', '2026-11-29'),
      ],
      numbers: new Map([['a', 1], ['b', 2], ['new', 3]]),
    });
    const text = textIn(await render(<DivesScreen />));
    expect(text).toContain('Missing: site');
    expect(text).toContain('#3');
    expect(text.filter((line) => line.startsWith('Missing:'))).toHaveLength(1);
    expect(text.indexOf('Missing: site')).toBeGreaterThan(text.indexOf('#3'));
  });

  it('asks the rule once while the logbook stays the same, so a row keeps its missing list', async () => {
    // The same array on every render, as `useDives` hands it back while its rows have not changed
    // (`composeDives` is memoised on them, db/useDives.ts). A fresh map per render would sort the
    // logbook again and hand every tagged row a new `missing` array, defeating `DiveRow`'s memo.
    const mockMissing = missingBasicsById as jest.Mock;
    const logbook = [dive({ id: 'new', date: '2026-12-01', maxDepthM: 18, durationMin: 40 }), finished('a', '2026-11-29')];
    mockUseDives.mockImplementation(() => ({ resolved: true, dives: logbook, numbers: new Map([['a', 1], ['new', 2]]) }));
    const t = await render(<DivesScreen />);
    const asked = mockMissing.mock.calls.length;
    expect(asked).toBeGreaterThan(0);

    mockPendingChanges.mockReturnValue(2);
    await t.rerender(<DivesScreen />);
    expect(mockMissing.mock.calls.length).toBe(asked);
    expect(textIn(t)).toContain('Missing: site');

    // A logbook that changed is asked again.
    mockUseDives.mockImplementation(() => ({ resolved: true, dives: [...logbook], numbers: new Map([['a', 1], ['new', 2]]) }));
    await t.rerender(<DivesScreen />);
    expect(mockMissing.mock.calls.length).toBeGreaterThan(asked);
  });

  it('opens the dive when the tag is pressed: the whole row is the button', async () => {
    stubDives({
      dives: [dive({ id: 'new', date: '2026-12-01', maxDepthM: 18, durationMin: 40 }), finished('a', '2026-11-29')],
      numbers: new Map([['a', 1], ['new', 2]]),
    });
    const t = await render(<DivesScreen />);
    const [tag] = t.root!.queryAll((n) => n.type === 'Text' && n.children.includes('Missing: site'));
    await fireEvent.press(tag!);
    expect(JSON.stringify(mockRouterPush.mock.calls)).toContain('new');
  });

  it('tags nothing on a finished dive, an old dive or a pressure the diver never records', async () => {
    stubDives({
      dives: [
        finished('c', '2026-11-30'),
        dive({ id: 'old', date: '2026-10-01' }),
        finished('b', '2026-11-29'),
        finished('a', '2026-11-28'),
      ],
      numbers: new Map([['a', 1], ['b', 2], ['old', 0], ['c', 3]]),
    });
    expect(textIn(await render(<DivesScreen />)).filter((line) => line.startsWith('Missing'))).toEqual([]);
  });

  // The PR review: a day open for hand-ordering draws its rows through `ReorderControls`, and the
  // tag went missing there while the arrows were showing — the same dive, still unfinished.
  it('keeps a dive’s tag while its day is open for reordering', async () => {
    stubDives({
      dives: [
        dive({ id: 'y', date: '2026-11-29', siteName: 'Blue Hole', durationMin: 38 }),
        finished('x', '2026-11-29'),
      ],
      numbers: new Map([['x', 1], ['y', 2]]),
    });
    const t = await render(<DivesScreen />);
    expect(textIn(t).filter((line) => line.startsWith('Missing'))).toEqual(['Missing: depth']);

    const [toggle] = findDayStripAction(t, 'Reorder');
    if (!toggle) throw new Error('expected a Reorder strip for the untimed pair');
    await fireEvent.press(toggle);

    expect(findAllMoveButtons(t, 'down').length).toBeGreaterThan(0);
    expect(textIn(t).filter((line) => line.startsWith('Missing'))).toEqual(['Missing: depth']);
  });
});

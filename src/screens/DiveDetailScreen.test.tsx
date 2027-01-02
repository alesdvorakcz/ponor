// The package's own official Jest mock — this screen now calls useSafeAreaInsets() for its
// root's top clearance (`screenTopInset`, theme/styles.ts), gets a real SafeAreaProvider for
// free from expo-router's root layout in the app, and has none when rendered bare here.
// Imported first, and named `mock...`, for the babel-plugin-jest-hoist reason
// DiveFormScreen.test.tsx records: a jest.mock() factory may only close over out-of-scope
// identifiers starting with `mock`/`require`, and every jest.mock() call is hoisted above
// every import regardless. Left on the mock's own zero insets by every test in this file:
// where the clearance actually LANDS is `styles.test.ts`'s rule to pin, not a number to
// restate here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, waitFor, within, type RenderResult } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, StyleSheet, type ViewStyle } from 'react-native';

import { todayCalendarDate } from '../domain/datetime';
import { dive } from '../domain/diveFixture';
import {
  formatCurrent,
  formatDepthParts,
  formatSurge,
  formatWaves,
  N2_LABEL,
} from '../format/display';
import { useLogbookDownload } from '../cloud/catalogueDownload';
import { checkIdentity } from '../db/attachProfile';
import { db } from '../db/client';
import { softDeleteDive } from '../db/dives';
import { type DiveSample } from '../db/schema';
import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSamples } from '../db/useDiveSamples';
import { useDiveSite, useDiveSiteRead } from '../db/useDiveSite';
import { useGearItems } from '../db/useGearItems';
import { useMissing } from '../db/useMissing';
import { useUnitSystem } from '../db/useUnitSystem';
import { readImportFile } from '../domain/import/registry';
import { suuntoJsonImporter } from '../domain/import/suunto';
import { type ImportedDive } from '../domain/import/types';
import { useWindowLayout } from '../hooks/useWideLayout';
import { openAddProfile } from '../navigation/profilePick';
import { notify } from '../platform/notify';
import { pickImportFile } from '../platform/pickImportFiles';
import { renderInGestureRoot as render } from '../testing/gestureRoot';
import { fixtureSeries } from '../testing/suuntoFixture';
// Namespace import, not the usual named one: the completeness test below (`marks every
// value this screen reads from derived.ts as computed`) needs the module's own export list
// at runtime, via `Object.keys`, rather than a set of names typed into this file — see that
// test's own comment for why.
import * as derived from '../domain/derived';
import { type Dive, type DiveSite, type GearItem, type Tank } from '../domain/types';
import { editDiveHref, fillDiveHref } from '../navigation/editDiveLink';
import { setActiveLanguage, t } from '../i18n';
import { depthColor } from '../theme/depth';
import { fonts } from '../theme/fonts';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import { heldStyleOf } from '../testing/pressableStyleOf';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import DiveDetailScreen, { conditionTiles } from './DiveDetailScreen';

jest.mock('../platform/pictures', () => ({ keptPicture: jest.fn(() => 'file:///cache/photos/blue.webp'), fetchPicture: jest.fn(), dropPicture: jest.fn() }));

// Same two mocks every test in this file needs: the one read (useDives, per db/useDives.ts's
// own docblock: "the one read every screen uses") and the route param expo-router hands the
// screen. Neither is exercised by DivesScreen.test.tsx, so this is the first test file in the
// app that needs to fake expo-router's half at all. Jest hoists both jest.mock() calls above
// the imports above at transform time regardless of where they sit textually (see
// DivesScreen.test.tsx's own note on this), so plain ES imports of the mocked names work.
//
// `router` is faked alongside `useLocalSearchParams` (review task 7, Important #1): the
// screen's own back control calls `router.back`/`canGoBack`/`replace` directly (the same
// imperative singleton DivesScreen.tsx already uses for `openDive`/`logDive`), not through a
// hook, so it needs the same module mock rather than a render prop.
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
// The window (#143). A phone unless a test says otherwise; the arithmetic stays real.
jest.mock('../hooks/useWideLayout', () => ({
  ...jest.requireActual('../hooks/useWideLayout'),
  useWindowLayout: jest.fn(() => ({ wide: false, rail: 'none', pane: 393 })),
}));
// The unit preference (§3), mocked per module exactly as `useDives` is above and for the
// same reason: it is a live database read, and this screen must be renderable in either
// system without one. Left on its own default, `metric`, by every test that does not care
// — which is what keeps the existing assertions below reading in metres, unchanged.
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
// This dive's recorded profile (§0.4's card), the third live read this screen makes, mocked
// per module for the reason the two above are: it opens a real SQLite subscription, and the
// screen must be renderable without one. Its default is `samples: null` — the state EVERY
// dive in the app was in before the import landed and the state most dives stay in — so
// every assertion written before this hook existed goes on rendering a screen with no card
// on it, unchanged.
//
// The factory returns a fresh object per call rather than one shared literal, which is the
// hoisting-safe half of the same lesson `stubDives` below records at length: the real hook
// builds its wrapper in its own return statement, so a screen written against a stub that
// hands back one forever-stable object can loop in the running app with every test here
// green. It closes over nothing, so babel-plugin-jest-hoist's `mock`-prefix rule (see this
// file's header) does not come into it.
jest.mock('../db/useDiveSamples', () => ({
  useDiveSamples: jest.fn(() => ({ samples: null, resolved: true, error: undefined })),
}));

// M1d task 7: this screen now writes, too — the one write it has, `softDeleteDive`. Mocked
// per module exactly as DiveFormScreen.test.tsx mocks `createDive`/`updateDive`, so a delete
// test controls what the write resolves or rejects with and no real database is involved.
// `router.push` joins the fake for the Edit control, which opens `/dive/[id]/edit`.
jest.mock('../db/dives', () => ({ softDeleteDive: jest.fn() }));
// *Show on map* reads the dive's one site live (#27's two reviews; every dive's since #39, when a
// dive's place became its site); no site unless a test hands one over.
jest.mock('../db/useDiveSite', () => {
  const useDiveSite = jest.fn((_id: string | null): unknown => null);
  return { useDiveSite, useDiveSiteRead: jest.fn((id: string | null) => ({ site: useDiveSite(id), resolved: true })) };
});
// The diver's own gear (#58), which the dive's gear ids resolve against: a live read, mocked per
// module for the reason `useDives` is. Its default is a diver who owns nothing, read and answered
// (the factory returns a fresh object per call, as `useDiveSamples`' does); `stubGear` says more.
// #181: how far an account's first download is, and whether the dive was looked for by itself and not found.
jest.mock('../cloud/catalogueDownload', () => ({ useLogbookDownload: jest.fn(() => 'done') }));
jest.mock('../db/useMissing', () => ({ useMissing: jest.fn((_kind: string, _id: string, asks: boolean) => asks) }));
jest.mock('../db/useGearItems', () => ({
  useGearItems: jest.fn(() => ({ items: [], resolved: true, error: undefined })),
}));
jest.mock('expo-router', () => ({
  useIsFocused: jest.fn(() => true),
  useLocalSearchParams: jest.fn(),
  router: { back: jest.fn(), canGoBack: jest.fn(), replace: jest.fn(), push: jest.fn() },
}));
// *Add profile from a file* (#25): the picker, the read, the identity check, the hand-over to the
// *Add profile* page and the notice are each their own module with their own tests, so here each is
// a fake a test sets the answer of. The registry stays real but for `readImportFile`: the sheet's
// meta line and the *Imported from* row read its labels.
jest.mock('../platform/pickImportFiles', () => ({ pickImportFile: jest.fn() }));
jest.mock('../domain/import/registry', () => ({
  ...jest.requireActual('../domain/import/registry'),
  readImportFile: jest.fn(),
}));
jest.mock('../db/attachProfile', () => ({ checkIdentity: jest.fn() }));
jest.mock('../navigation/profilePick', () => ({ openAddProfile: jest.fn() }));
jest.mock('../platform/notify', () => ({ notify: jest.fn() }));
/**
 * **The record sheet's `Modal`, as iOS runs it** (#25). The preset's mock drops a modal the moment
 * `visible` turns false; on a device iOS fades it out first and only then calls `onDismiss`, and
 * the file picker must not be presented before that (a view controller still leaving cannot
 * present one). So this mock keeps the same render — nothing while hidden, a host `Modal` while
 * shown — and holds each `onDismiss` back until a test says the fade is over
 * (`finishSheetDismissal` below), which is what lets a test see that the picker waits for it.
 */
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { createElement, useEffect, useRef } = jest.requireActual('react');
  const pending: (() => void)[] = [];
  function Modal(props: { visible?: boolean; onDismiss?: () => void; children?: unknown }) {
    const shown = useRef(props.visible !== false);
    useEffect(() => {
      if (shown.current && props.visible === false && props.onDismiss) pending.push(props.onDismiss);
      shown.current = props.visible !== false;
    });
    return props.visible === false ? null : createElement('Modal', props, props.children);
  }
  return {
    __esModule: true,
    default: Modal,
    finishDismissals: () => pending.splice(0).forEach((onDismiss) => onDismiss()),
    forgetDismissals: () => pending.splice(0),
  };
});

// Adapted from the brief's react-test-renderer-shaped example to the API the installed
// @testing-library/react-native@14 actually exposes — the same adaptation DivesScreen.test.tsx,
// DiveRow.test.tsx and DepthValue.test.tsx already use: `render` wraps its own `act()` and is
// async, and its `root` is a test-renderer `TestInstance` exposing `queryAll(predicate)` rather
// than `findAllByType`. The brief's own assertions are otherwise unchanged; only the two render
// helpers below are made async so they can `await render(...)` before reading the tree.
function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function textIn(t: RenderResult): string[] {
  return textNodesOf(t)
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

// M1c closing fixes, Important #1 — see DiveRow.test.tsx's own copy of this helper for the
// full account (this screen's "draws no profile chart" test below shared the exact same
// defect: `n.type === 'Svg'` can never match, since react-native-svg is not a dependency
// and 'Svg' appears nowhere else under src/). §0.4 also covers this screen explicitly — "no
// profile chart, sparkline, or other graphic is drawn... this screen does not import
// anything that could draw one" — so the guard here checks the same two realistic shapes:
// a suspiciously-named element type, or a `View` styled with anything this screen's own
// `makeStyles(scheme)` didn't hand out. `known` is every value `makeStyles` returns, not a
// hand-picked list of this screen's dozen-plus View styles, so it can't go stale as the
// screen's own clusters change.
//
// Shared now (`src/testing/unexpectedGraphics.ts`), and fixed there: all five copies read
// `!style.some(known.includes)`, so one known style excused every literal beside it and
// `[styles.detailRow, { backgroundColor: '#f00' }]` passed.

/**
 * M1c task 5 helpers, updated for task 7's `=` mark (DESIGN.md §0.6, revised): a computed
 * row used to be a pure style difference — a `paddingLeft` the label picked up, with no new
 * text — so telling a marked row from an unmarked one needed a style-probing helper. It is
 * now a real, visible sibling instead: `Row` (DiveDetailScreen.tsx) renders a `Text` reading
 * exactly `=` immediately before a computed value's own `Text`, both inside one wrapping
 * `detailValueWrap` View, so `isMarked` below finds it directly rather than through a proxy.
 * `styleArrayOf`/`colorOf`/`fontSizeOf` still pull one concrete style property off a Text
 * node's (possibly array) `style` prop, the same `[style].flat(3).filter(Boolean).
 * reduce(...)` shape the brief's own sample and DepthValue.test.tsx's `sizeOf` already use —
 * still needed below to prove the value itself is muted and shrunk, independently of
 * whether the mark is present. `textNode` finds a Text node by its own exact (non-nested)
 * child string — never a substring match, so 'Time' can't accidentally match 'Time out', and
 * so a value ever concatenated into one `"= 09:59"` string (rather than kept as its own
 * untouched `"09:59"`) would make `textNode(t, '09:59')` return undefined and every test
 * built on it fail loudly, not silently pass for the wrong reason.
 */
function textNode(t: RenderResult, s: string) {
  return textNodesOf(t).find((n) => String(n.children[0] ?? '') === s);
}

function styleArrayOf(node: ReturnType<typeof textNode>): any[] {
  return [node?.props.style].flat(3).filter(Boolean);
}

function colorOf(node: ReturnType<typeof textNode>): unknown {
  return styleArrayOf(node).reduce((a: unknown, s: any) => s?.color ?? a, undefined);
}

function fontSizeOf(node: ReturnType<typeof textNode>): number {
  return styleArrayOf(node).reduce((a: number, s: any) => s?.fontSize ?? a, 0);
}

/**
 * Whether the value node `textNode(t, value)` finds is marked as computed — true only when
 * a `Text` reading exactly `=` sits among ITS OWN siblings (`node.parent.children`), i.e.
 * inside the same `detailValueWrap` `Row` renders around one field's mark-and-value pair,
 * never merely "a `=` exists somewhere on this screen." `.parent`/`.children` are real
 * `test-renderer` `TestInstance` properties (see node_modules/test-renderer's own
 * `TestInstance` class), so this needs no positional guessing about `textNodesOf`'s flat,
 * whole-screen traversal order. Returns `false` outright when `value` itself was not found —
 * the same "missing reading, not a crash" shape the old `paddingLeftOf` gave a node-less
 * call.
 */
function isMarked(t: RenderResult, value: string): boolean {
  const parent = textNode(t, value)?.parent;
  if (!parent) return false;
  return parent.children.some((c) => typeof c !== 'string' && c.type === 'Text' && c.children[0] === '=');
}

/**
 * Which mark sits beside the value `textNode(t, value)` finds: `'='` (computed), `'≈'` (computed
 * from a size the app assumed, #44) or null (none) — read from the same sibling `Text` `isMarked`
 * looks for, never from the value's own string.
 */
function markOf(t: RenderResult, value: string): '=' | '≈' | null {
  const parent = textNode(t, value)?.parent;
  if (!parent) return null;
  for (const c of parent.children) {
    if (typeof c === 'string' || c.type !== 'Text') continue;
    if (c.children[0] === '=' || c.children[0] === '≈') return c.children[0];
  }
  return null;
}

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
    // `resolved` defaults to TRUE, and every test in this file that omits it means exactly
    // that: it is about what this screen shows once the read has produced an answer. The
    // renders BEFORE that answer are their own describe block ("before the dives read has
    // answered"), which sets it explicitly — so this default cannot quietly re-hide the
    // defect that block exists for. Written before the spread so an explicit value wins.
    resolved: true,
    ...state,
    dives: [...(state.dives ?? [])],
    numbers: new Map(state.numbers ?? []),
  }));
}

const mockUseLocalSearchParams = useLocalSearchParams as jest.Mock;
const mockCanGoBack = router.canGoBack as jest.Mock;
const mockBack = router.back as jest.Mock;
const mockReplace = router.replace as jest.Mock;
const mockPush = router.push as jest.Mock;
const mockSoftDelete = softDeleteDive as jest.Mock;
const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockUseDiveSamples = useDiveSamples as jest.Mock;
const mockUseGearItems = useGearItems as jest.Mock;
const mockPickImportFile = pickImportFile as jest.Mock;
const mockReadImportFile = readImportFile as jest.Mock;
const mockCheckIdentity = checkIdentity as jest.Mock;
const mockOpenAddProfile = openAddProfile as jest.Mock;
const mockNotify = notify as jest.Mock;

/** What the diver's own gear holds (#58); a fresh array per call, as the real hook's memo may rebuild it. */
function stubGear(items: GearItem[] = [], resolved = true, error?: Error) {
  mockUseGearItems.mockImplementation(() => ({ items: [...items], resolved, error }));
}

/** One of the diver's own items, with only what a case cares about. */
function gearItem(id: string, over: Partial<GearItem> = {}): GearItem {
  return {
    id,
    name: null,
    type: 'torch',
    retiredAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    deletedAt: null,
    dirty: false,
    ...over,
  };
}

/** The accessibility labels of every condition tile a rendered detail draws, in order (a tile is labelled by its word). */
function tileLabels(tree: RenderResult): string[] {
  const styles = makeStyles('light');
  return (tree.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.conditionTile)) ?? []).map(
    (n) => String(n.props.accessibilityLabel),
  );
}

/**
 * The dive's recorded profile, for the handful of tests that are about the card §0.4 puts on
 * this screen. Everything else leaves the hook on its `null` default and renders a screen with
 * no card, which is what most dives in a real logbook look like.
 *
 * `mockImplementation`, like `stubDives` above and for the same recorded reason: the real hook
 * returns a new wrapper object on every render (`useDiveSamples`, db/useDiveSamples.ts — the
 * `samples` array inside it is what is memoised, not the object around it), and a stub that
 * models the opposite contract lets a component that depends on the fiction stay green here
 * while looping on a device.
 */
function stubSamples(samples: DiveSample[] | null) {
  mockUseDiveSamples.mockImplementation(() => ({ samples, resolved: true, error: undefined }));
}

afterEach(() => {
  // Put back rather than reset: every test below that says nothing about units expects the
  // metric default, and `mockReset` would leave the hook returning `undefined`.
  mockUseUnitSystem.mockReturnValue('metric');
  // Same reasoning for the profile read, and the same shape: `mockReset` would leave the hook
  // returning `undefined`, and this screen would crash destructuring it rather than draw the
  // no-series screen every other test in this file expects.
  stubSamples(null);
  mockUseDiveSamples.mockClear();
  stubGear();
  mockUseDives.mockReset();
  mockUseLocalSearchParams.mockReset();
  mockCanGoBack.mockReset();
  mockBack.mockReset();
  mockReplace.mockReset();
  mockPush.mockReset();
  mockSoftDelete.mockReset();
  mockPickImportFile.mockReset();
  mockReadImportFile.mockReset();
  mockCheckIdentity.mockReset();
  mockOpenAddProfile.mockReset();
  mockNotify.mockReset();
  // A sheet closed by a test that never finished its fade must not finish in the next test.
  jest.requireMock('react-native/Libraries/Modal/Modal').forgetDismissals();
});

/** The screen's one back control, wherever it sits in the tree (both the found and the
 * not-found branch render it). Throws rather than returning undefined for the same reason
 * DivesScreen.test.tsx's findSearchInput does: a test that finds none should fail at the
 * query, not at a confusing downstream fireEvent error. */
function findBackButton(t: RenderResult) {
  const [button] = t.root
    ? t.root.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === 'Go back')
    : [];
  if (!button) throw new Error('DiveDetailScreen did not render a back control');
  return button;
}

/** Renders the screen for `target` with `dives` as the full list `useDives()` returns —
 * the shape the screen must search itself, per db/useDives.ts's "the one read" contract. */
async function renderDetailIn(dives: Dive[], target: Dive): Promise<string[]> {
  stubDives({ dives, numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: target.id });
  return textIn(await render(<DiveDetailScreen />));
}

/** The common case: `target` is the only dive in the logbook. */
async function renderDetail(target: Dive): Promise<string[]> {
  return renderDetailIn([target], target);
}

async function renderDetailTree(target: Dive): Promise<RenderResult> {
  stubDives({ dives: [target], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: target.id });
  return render(<DiveDetailScreen />);
}

async function renderDetailFor(id: string): Promise<string[]> {
  // A non-empty list that does NOT contain `id`, so this actually proves the screen matches
  // on the id rather than merely reacting to an empty logbook.
  stubDives({ dives: [dive({ id: 'some-other-id' })], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id });
  return textIn(await render(<DiveDetailScreen />));
}

/** Same not-found setup as renderDetailFor, but keeps the tree instead of flattening it to
 * text — for assertions that need to find and press a control, not just read strings. */
async function renderDetailTreeFor(id: string): Promise<RenderResult> {
  stubDives({ dives: [dive({ id: 'some-other-id' })], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id });
  return render(<DiveDetailScreen />);
}

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: null, sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232,
  o2Pct: 32, hePct: null, startBar: 200, endBar: 50, ...over,
});

const diveWithGas = dive({
  avgDepthM: 20,
  maxDepthM: 25,
  durationMin: 45,
  tanks: [tank()],
});

it('shows the computed values a diver cannot see in the raw fields', async () => {
  const text = (await renderDetail(diveWithGas)).join(' ');
  expect(text).toContain('RMV');
  expect(text).toContain('MOD');
});

it('names a twinset as the rig, under Cylinders rather than Cylinder', async () => {
  // The compact cluster (#44) folds rig, size and material into one row: a twinset reads
  // `2 × 12 l steel`. Asserted label-and-value together, so the row vanishing and the row
  // wearing the wrong label both fail.
  const text = (
    await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ role: 'back', configuration: 'twinset' })] }))
  ).join(' ');
  expect(text).toContain('Cylinders 2 × 12 l steel · 232 bar');
  expect(text).not.toContain('Configuration');
});

it('shows nitrogen for nitrox and trimix, and leaves it off air, where 79 % says nothing', async () => {
  // The owner's call on #44's PR (2026-11-30): N₂ is shown where the mix makes it worth reading.
  // Air — O₂ 21 with helium blank or 0 — reads *Gas Air* and no N₂ row.
  const air = (await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ o2Pct: 21, hePct: null })] }))).join(' ');
  expect(air).toContain('Gas Air');
  expect(air).not.toContain(N2_LABEL);
  const airWithHe0 = (await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ o2Pct: 21, hePct: 0 })] }))).join(' ');
  expect(airWithHe0).not.toContain(N2_LABEL);

  const nitrox = (await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ o2Pct: 32, hePct: null })] }))).join(' ');
  expect(nitrox).toContain(`${N2_LABEL} = 68 %`);

  // ...and a mix that states both is untouched by that reading: 18/45 is 37, not 82.
  const trimix = (await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ o2Pct: 18, hePct: 45 })] }))).join(' ');
  expect(trimix).toContain(`${N2_LABEL} = 37 %`);
});

it('shows one cylinder as Cylinder, Gas, MOD and Pressure start → end', async () => {
  const text = (
    await renderDetail(dive({ date: '2026-08-16', tanks: [tank({ workingBar: null, o2Pct: 32, startBar: 200, endBar: 50 })] }))
  ).join(' | ');
  expect(text).toContain('Cylinder | 12 l steel');
  expect(text).toContain('Gas | EAN32');
  expect(text).toContain('MOD | = | 33.8 m');
  expect(text).toContain('Pressure | 200 → 50 bar');
  // The per-field rows this compact cluster replaced.
  for (const gone of ['Material', 'Size', 'Used', 'Configuration', 'Working pressure', 'Start pressure']) {
    expect(text).not.toContain(gone);
  }
});

it('marks gas used and RMV with ≈ when the size was assumed, and the cylinder too, captioned assumed', async () => {
  const d = dive({
    date: '2026-08-16',
    avgDepthM: 20,
    durationMin: 45,
    tanks: [tank({ role: 'back', sizeBasis: 'assumed', workingBar: null })],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  expect(markOf(t, '1800 l')).toBe('≈');
  expect(markOf(t, '13.3 l/min')).toBe('≈');
  expect(markOf(t, '12 l steel')).toBe('≈');
  expect(textIn(t)).toContain('assumed');
  // MOD does not depend on the size, so it keeps its `=`.
  expect(markOf(t, '33.8 m')).toBe('=');
  // Typed values carry no mark.
  expect(markOf(t, '200 → 50 bar')).toBeNull();
});

it('keeps = on gas used and RMV when the size was stated', async () => {
  const d = dive({ date: '2026-08-16', avgDepthM: 20, durationMin: 45, tanks: [tank({ sizeBasis: null })] });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  expect(markOf(t, '1800 l')).toBe('=');
  expect(markOf(t, '13.3 l/min')).toBe('=');
  expect(textIn(t)).not.toContain('assumed');
});

it('shows Not specified in muted ink and no gas used or RMV', async () => {
  const d = dive({
    date: '2026-08-16',
    avgDepthM: 20,
    durationMin: 45,
    tanks: [
      tank({ role: 'back', sizeBasis: 'not_specified', sizeL: null, material: null, workingBar: null }),
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const said = textIn(t).join(' ');
  expect(said).toContain('Not specified');
  expect(said).not.toContain('Gas used');
  expect(said).not.toContain('RMV');
  expect(markOf(t, 'Not specified')).toBeNull();
  expect(colorOf(textNode(t, 'Not specified'))).not.toBe(colorOf(textNode(t, '200 → 50 bar')));
});

it('reads a sidemount pair as one Cylinders row and Left and Right pressures', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [
      tank({ role: 'left', sizeL: 11.1, material: 'alu', workingBar: null, startBar: 200, endBar: 60 }),
      tank({ role: 'right', sizeL: 11.1, material: 'alu', workingBar: null, startBar: 190, endBar: 50 }),
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const texts = textIn(await render(<DiveDetailScreen id={d.id} />));
  expect(texts.filter((s) => s === 'Cylinders')).toHaveLength(1);
  expect(texts).toContain('2 × AL80 · Sidemount');
  const said = texts.join(' | ');
  expect(said).toContain('Left | 200 → 60 bar');
  expect(said).toContain('Right | 190 → 50 bar');
  // One pair is one cluster, so no per-cylinder heading and one MOD.
  expect(texts).not.toContain('Back gas');
  expect(texts.filter((s) => s === 'MOD')).toHaveLength(1);
});

it('marks the Cylinders row ≈ when only one side of a sidemount pair was assumed', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [
      tank({ role: 'left', sizeL: 11.1, material: 'alu', workingBar: null }),
      tank({ role: 'right', sizeL: 11.1, material: 'alu', workingBar: null, sizeBasis: 'assumed' }),
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  expect(markOf(t, '2 × AL80 · Sidemount')).toBe('≈');
  expect(textIn(t)).toContain('assumed');
});

it('lists a mixed-size sidemount pair, and gives a pair with different mixes a Gas and MOD per side', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [
      tank({ role: 'left', sizeL: 11.1, material: 'alu', workingBar: null, o2Pct: 21 }),
      tank({ role: 'right', sizeL: 7, material: 'alu', workingBar: null, o2Pct: 32 }),
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const texts = textIn(await render(<DiveDetailScreen id={d.id} />));
  expect(texts).toContain('AL80 + 7 l alu · Sidemount');
  expect(texts).toContain('Gas · Left');
  expect(texts).toContain('Gas · Right');
  expect(texts).toContain('MOD · Left');
  expect(texts).toContain('MOD · Right');
  expect(texts).toContain('Air');
  expect(texts).toContain('EAN32');
});

it('gives each of several cylinders its own cluster, headed by its role', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [
      tank({ role: 'back', configuration: 'twinset', o2Pct: 21 }),
      tank({ role: 'deco', sizeL: 7, o2Pct: 50, startBar: 200, endBar: 150 }),
      tank({ role: 'deco', sizeL: 7, o2Pct: 80, startBar: 200, endBar: 160 }),
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const texts = textIn(await render(<DiveDetailScreen id={d.id} />));
  const headings = texts.filter((s) => s === 'Back gas' || s === 'Deco');
  expect(headings).toEqual(['Back gas', 'Deco', 'Deco']);
  expect(texts.filter((s) => s === 'MOD')).toHaveLength(3);
  const said = texts.join(' | ');
  // mod(21) = 56.7 m, mod(50) = 18.0 m, mod(80) = 7.5 m
  expect(said).toContain('56.7 m');
  expect(said).toContain('18.0 m');
  expect(said).toContain('7.5 m');
});

it('shows a role this build does not know by its own word', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [tank({ role: 'back' }), tank({ role: 'sling' as Tank['role'], sizeL: 7 })],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const texts = textIn(await render(<DiveDetailScreen id={d.id} />));
  expect(texts).toContain('Sling');
});

// R13: a dive stored with a deco and no back gas (an older build, another device) must not read
// as a dive breathed on that deco alone, so its one cluster keeps its role heading.
it('heads a lone cylinder that is not the back gas with its role', async () => {
  const d = dive({
    date: '2026-08-16',
    tanks: [tank({ role: 'deco', sizeL: 7, o2Pct: 50, startBar: 200, endBar: 150 })],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const texts = textIn(await render(<DiveDetailScreen id={d.id} />));
  expect(texts.filter((s) => s === 'Deco')).toHaveLength(1);
  expect(texts).not.toContain('Back gas');
});

it('shows every cylinder its own MOD, because there is no single dive MOD', async () => {
  const d = dive({
    date: '2026-06-04',
    tanks: [
      { role: null, sizeBasis: null, material: 'steel', configuration: 'twinset', sizeL: 12, workingBar: 232, o2Pct: 18, hePct: 45, startBar: 230, endBar: 90 },
      { role: null, sizeBasis: null, material: 'alu',   configuration: 'single', sizeL: 7,  workingBar: 200, o2Pct: 50, hePct: 0,  startBar: 200, endBar: 120 },
    ],
  });
  stubDives({ dives: [d], numbers: new Map([[d.id, 212]]), error: undefined });
  // Every render unconditionally calls useLocalSearchParams (it's a hook, not
  // conditionally invoked), so this needs a return value even though the `id`
  // prop below is what the screen actually uses — same pattern as "uses the id
  // prop instead of the route param" further down this file.
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const text = textIn(await render(<DiveDetailScreen id={d.id} />)).join(' | ');
  // 18 % at 1.4 ppO2 -> 67.8 m; 50 % -> 18.0 m
  expect(text).toContain('67.8');
  expect(text).toContain('18.0');
});

it('does not present one cylinder’s MOD as though it were the dive’s', async () => {
  const d = dive({
    date: '2026-06-04',
    tanks: [
      { role: null, sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232, o2Pct: 18, hePct: 45, startBar: 230, endBar: 90 },
      { role: null, sizeBasis: null, material: 'alu',   configuration: 'single', sizeL: 7,  workingBar: 200, o2Pct: 50, hePct: 0,  startBar: 200, endBar: 120 },
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const mods = textIn(t).filter((s) => s.includes('67.8') || s.includes('18.0'));
  expect(mods.length).toBeGreaterThanOrEqual(2);
});

// The two tests above check that both cylinders' MOD VALUES appear somewhere in the tree,
// but neither counts MOD ROWS — so both would still pass if a leftover dive-level MOD sat
// above the two per-cylinder ones (three "MOD" rows instead of two, the exact regression
// the brief calls out: "Remove the dive-level MOD entirely... do not leave it alongside").
// Verified live: reintroducing `modValue = formatDepth(mod(dive.tanks[0]?.o2Pct))` as a
// third row above the tank list, alongside the two per-cylinder ones, left every other test
// in this file green. This test counts "MOD" LABEL occurrences instead of value strings —
// one per cylinder, never a dive-level extra — which is exactly what that mutation breaks.
it('renders exactly one MOD row per cylinder, and no extra dive-level one', async () => {
  const d = dive({
    date: '2026-06-04',
    tanks: [
      { role: null, sizeBasis: null, material: 'steel', configuration: 'twinset', sizeL: 12, workingBar: 232, o2Pct: 18, hePct: 45, startBar: 230, endBar: 90 },
      { role: null, sizeBasis: null, material: 'alu',   configuration: 'single', sizeL: 7,  workingBar: 200, o2Pct: 50, hePct: 0,  startBar: 200, endBar: 120 },
    ],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const modLabels = textIn(t).filter((s) => s === 'MOD');
  expect(modLabels).toHaveLength(2);
});

// M1c closing fixes, carried from task 4's review as a Minor: every MOD test above pairs
// MOD's presence/absence with a tank that is either fully usable or (the "never renders the
// literal string NaN" fixture, further down this file) has every field non-finite at once —
// neither isolates the guard `tankFields` puts on MOD alone (`if (tankMod !== null)`,
// DiveDetailScreen.tsx) from the guards on every other field. `o2Pct: 0` is the case that
// does: a real, finite, diver-recorded percentage — `formatPercent` has no bounds check, so
// the O₂ row itself still renders "0 %" — but `mod()`'s own domain guard (`o2Pct <= 0`,
// derived.ts) refuses it as a MOD input, same as it refuses `mod(-5)` or `mod(101)`
// (derived.test.ts). Pressures and sizes are the fixture's untouched, fully usable defaults,
// and `hePct` is given a real reading too, so this proves the OMISSION IS SCOPED to MOD
// alone, not a symptom of the tank being sparse.
it('omits MOD alone on an otherwise fully-populated cylinder, when only its O₂ % is unusable', async () => {
  const d = dive({
    date: '2026-06-04',
    tanks: [tank({ o2Pct: 0, hePct: 21 })],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const text = textIn(t).join(' ');
  // Every other tank field the fixture recorded is still on screen, in the compact rows:
  // the cylinder (the stored working pressure rides on it), the mix, N₂ and the pressures.
  expect(text).toContain('12 l steel · 232 bar'); // Cylinder
  expect(text).toContain('Trimix 0/21'); // Gas — recorded, not absent, even though unusable for MOD
  expect(text).toContain('79 %'); // N₂
  expect(text).toContain('200 → 50 bar'); // Pressure
  // ...only MOD is gone.
  expect(textIn(t).filter((s) => s === 'MOD')).toHaveLength(0);
});

// The other half of the same Minor: a multi-tank dive where only SOME cylinders have a
// usable O₂ % — one shows its own MOD, the other omits it, in the same render. The task 4
// tests above ("shows every cylinder its own MOD") always give every tank a valid mix, so a
// version of tankFields that dropped the per-tank guard entirely (always show, or never show)
// would still pass them. Cylinder 2's `o2Pct: null` (never recorded, the ordinary case for a
// stage bottle nobody analysed) still leaves its OTHER fields — proven via `Size` below —
// fully populated, isolating this from the "whole tank is sparse" shape too.
it('shows MOD on the cylinder with a usable O₂ %, and omits it on the other, in the same dive', async () => {
  const d = dive({
    date: '2026-06-04',
    tanks: [tank({ role: 'back', o2Pct: 32 }), tank({ role: 'deco', material: 'alu', o2Pct: null })],
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const texts = textIn(t);
  expect(texts.filter((s) => s === 'MOD')).toHaveLength(1);

  // Split the flat, tree-ordered text by each cylinder's own heading (`Back gas`/`Deco`, its
  // role — shown once the dive has more than one cluster) rather than matching styles by
  // reference, so this needs no assumption about which colour scheme the screen resolved under
  // Jest.
  const backGas = texts.indexOf('Back gas');
  const deco = texts.indexOf('Deco');
  expect(backGas).toBeGreaterThanOrEqual(0);
  expect(deco).toBeGreaterThan(backGas);
  const firstTank = texts.slice(backGas, deco);
  const secondTank = texts.slice(deco);
  // mod(32) = (1.4 / 0.32 - 1) * 10 = 33.75 -> "33.8 m".
  expect(firstTank).toContain('MOD');
  expect(firstTank.join(' ')).toContain('33.8 m');
  expect(secondTank).not.toContain('MOD');
  // The second cylinder's own other fields still render — this is a selective MOD
  // omission, not the whole tank silently dropping out.
  expect(secondTank).toContain('Cylinder');
  expect(secondTank.join(' ')).toContain('12 l alu');
});

// M1c task 5 (DESIGN.md §0.6): every value this screen reads from `src/domain/derived.ts`
// is marked as computed — no exceptions, not even for arithmetic simple enough to do in
// your head — with a muted `=` immediately before the value (task 7 replaced the original
// 6 px outlined label marker with this: the owner read the square as a broken glyph in the
// running app, and "a symbol that needs a legend has already failed" — DESIGN.md §10) and
// muted, shrunk ink on the value itself. Task 4's own report (MOD-per-cylinder) named the
// exact failure mode to avoid: a test that only checks a value is present "somewhere" would
// pass a broken implementation that marks every row, or none of the right ones. Every test
// below instead compares a marked row against an unmarked one IN THE SAME ASSERTION, so a
// mutation that removes the marker from the real row, or adds it to a row that shouldn't
// have one, changes which side of the comparison wins rather than just removing a value
// both sides could live without.
//
// This first one is the brief's own Step 1 example, adapted the same way every other
// `id`-prop test in this file already is (see task 4's report): its own render otherwise
// crashes on `reading 'id'` with no `mockUseLocalSearchParams` return value wired up.
it('marks a computed value so it reads differently from one the diver entered', async () => {
  const d = dive({ date: '2026-08-16', timeIn: '09:15', durationMin: 44, maxDepthM: 32.4 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  // timeOut('09:15', 44) = '09:59'; formatDuration(44) = '44 min'.
  expect(isMarked(t, '09:59')).toBe(true);
  expect(isMarked(t, '44 min')).toBe(false);
});

// Time in/out are the closest possible neighbours — same cluster, same clock-reading shape,
// one typed by the diver and one worked out from it — so this is the pairing most likely to
// leak the marker onto the wrong side, or leave both bare.
it('marks time out as computed but leaves the entered time in beside it alone', async () => {
  const d = dive({ date: '2026-08-16', timeIn: '09:15', durationMin: 44 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  expect(isMarked(t, '09:59')).toBe(true);
  expect(isMarked(t, '09:15')).toBe(false);
});

it('marks the surface interval as computed, distinctly from the entered date above it', async () => {
  const earlier = dive({ id: 'earlier', date: '2026-08-16', timeIn: '08:12', durationMin: 44 });
  const target = dive({ id: 'target', date: '2026-08-16', timeIn: '10:38' });
  stubDives({ dives: [target, earlier], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: target.id });
  const t = await render(<DiveDetailScreen id={target.id} />);
  // 08:12 + 44 min surfaces at 08:56; the gap to 10:38 is 102 min -> "1 h 42 min".
  expect(isMarked(t, '1 h 42 min')).toBe(true);
  expect(isMarked(t, '16 Aug 2026')).toBe(false);
});

it('marks Gas used and RMV as computed, distinctly from an entered field like O₂', async () => {
  const d = dive({ date: '2026-06-04', avgDepthM: 20, durationMin: 45, tanks: [tank()] });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  // gasUsedLitres: (200 - 50) bar * 12 l * 1 = 1800 l; rmv: 1800 / (20/10 + 1) / 45 = 13.3 l/min.
  expect(isMarked(t, '1800 l')).toBe(true);
  expect(isMarked(t, '13.3 l/min')).toBe(true);
  expect(isMarked(t, '32 %')).toBe(false);
});

// #44 retired the *Used* row: the Pressure row's start → end pair says it, and the figure was
// arithmetic a diver could read off it. What this keeps from the old Used test is the contrast
// that matters — MOD (read from derived.ts) is marked, the diver's own pressures are not.
it('marks MOD as computed and leaves the diver-entered Pressure row alone', async () => {
  const d = dive({ date: '2026-06-04', tanks: [tank()] });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  // mod(32) = (1.4 / 0.32 - 1) * 10 = 33.75 -> "33.8 m".
  expect(isMarked(t, '33.8 m')).toBe(true);
  expect(isMarked(t, '200 → 50 bar')).toBe(false);
  expect(textIn(t)).not.toContain('Used');
});

// Structural counterpart to every test above: rather than naming which values are
// computed, this counts them. A `Text` node reading exactly `=` (task 7's mark — see
// `isMarked`'s own docblock above for why it replaced the old `paddingLeft`-on-the-label
// proxy) is the only place this screen's component tree ever renders that one-character
// string — confirmed by grep — so counting Text nodes whose own child is exactly `'='`
// counts marked rows with no list of field names to fall out of date. `Object.keys(derived)`
// is the other half: `derived.ts`'s own export list, read at runtime rather than retyped
// here, so a value added to that module is counted automatically too — narrowed to the
// exports that are actually functions (a shared-arithmetic manifest like the one below is
// data, not something a screen could ever render) and then to the ones that module itself
// does not name as shared arithmetic (see `SHARED_ARITHMETIC_EXPORTS`, derived.ts).
//
// The fixture below is built so every screen-facing export return non-null and each
// renders as exactly one row — the default cylinder's blank helium is read as none
// (`nitrogenPct`), so N2 is present without the fixture having to state a fraction no diver
// writes for air: one tank (not two) keeps MOD, N2 and Used from doubling up the way task
// 4's "shows every cylinder its own MOD" test deliberately exercises elsewhere, and the
// earlier/target pair is the same shape "marks the surface interval..." above already
// proves resolves to a non-null interval. Marked-count and export-count coincide at 7 only
// because every screen-facing export is both non-null for this fixture AND wired into this
// screen; a derived value added for some other consumer entirely (not rendered here at all)
// would desync the two sides without this screen having done anything wrong — a limit worth
// naming rather than a defect this test can see around, since nothing short of re-deriving
// each value from its own inputs (i.e. hardcoding the six again, just as function calls
// instead of as strings) could rule it out.
//
// `rmvFrom` (profile work, M3p) was exactly the *other* kind of new export arriving: not
// screen-facing at all, but the shared litres/ata/minutes arithmetic `rmv` below and
// `domain/consumption.ts`'s windowed figure both call — nothing here renders a bare
// "litres ÷ ata ÷ minutes" row, so it can never be the value behind a mark on this screen.
// The fix is not naming `rmvFrom` in this file: that would be this test accommodating a fact
// about the implementation it does not own. Instead `derived.ts` names it —
// `SHARED_ARITHMETIC_EXPORTS`, right beside `rmvFrom` itself — and `screenFacing` below reads
// that list the same way it already reads `Object.keys(derived)`: as the module's own account
// of its exports, not this test's guess at one. A future shared core is excluded from this
// count by someone growing that array in derived.ts, in the same commit that adds it; this
// test file does not change either way.
it('marks every value this screen reads from derived.ts as computed', async () => {
  const earlier = dive({ id: 'earlier', date: '2026-08-16', timeIn: '08:12', durationMin: 44 });
  const target = dive({
    id: 'target',
    date: '2026-08-16',
    timeIn: '10:38',
    durationMin: 45,
    avgDepthM: 20,
    maxDepthM: 25,
    tanks: [tank()],
  });
  stubDives({ dives: [target, earlier], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: target.id });
  const t = await render(<DiveDetailScreen id={target.id} />);
  const markCount = textNodesOf(t).filter((n) => n.children[0] === '=').length;
  const screenFacing = Object.keys(derived).filter(
    (name) =>
      typeof (derived as Record<string, unknown>)[name] === 'function' &&
      !derived.SHARED_ARITHMETIC_EXPORTS.includes(name) &&
      // #44 retired the Used row (the Pressure row's start → end says it), so `usedBar` is
      // no longer shown on this screen and has no mark to count.
      name !== 'usedBar',
  );
  expect(markCount).toBe(screenFacing.length);
});

// The `=` mark proves a row is computed; this proves the OTHER half of §0.6's rule ("...and
// sit in muted ink") independently — a fix that renders the mark but forgets
// detailValueComputed would pass every test above and still leave the value looking exactly
// like an entered one. DESIGN.md §0.6's table also sizes a computed value at 13.5, down from
// the entered 15 — checked here too, since nothing above touches font size either.
it("mutes a computed value's own ink and shrinks it, not just its label", async () => {
  const d = dive({ date: '2026-08-16', timeIn: '09:15', durationMin: 44 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  // timeOut('09:15', 44) = '09:59'; formatDuration(44) = '44 min'.
  const computedValue = textNode(t, '09:59');
  const enteredValue = textNode(t, '44 min');
  // Without this, a computed value that never renders as its own node at all (e.g. still
  // buried inside a combined "09:15 – 09:59" string) would make colorOf(computedValue)
  // read `undefined` — which trivially differs from any real colour and would pass this
  // assertion for the wrong reason.
  expect(computedValue).toBeDefined();
  expect(colorOf(computedValue)).not.toBe(colorOf(enteredValue));
  expect(fontSizeOf(computedValue)).toBe(13.5);
  expect(fontSizeOf(enteredValue)).toBe(15);
});

// M1c task 7 (DESIGN.md §0.6): "give the mark a fixed-width slot rather than letting it
// push digits around" — the `=` must carry its own explicit `width` rather than being sized
// to its glyph. A fixed slot is what keeps a computed row's value flush with an entered
// row's own (`detailValue`'s `textAlign: 'right'`, untouched by this task) regardless of
// whether a `=` precedes it, instead of the value's position depending on however wide "= "
// happens to render in a given font.
it('gives the mark a fixed width, rather than sizing it to the glyph', async () => {
  const d = dive({ date: '2026-08-16', timeIn: '09:15', durationMin: 44 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const marks = textNodesOf(t).filter((n) => n.children[0] === '=');
  expect(marks.length).toBeGreaterThan(0);
  for (const mark of marks) {
    const width = styleArrayOf(mark).reduce((a: unknown, s: any) => (typeof s?.width === 'number' ? s.width : a), undefined);
    expect(typeof width).toBe('number');
  }
});

// M1c task 5's other half: the detail hero (DESIGN.md §0.6) — site name heading, a
// `#number · date · centre` mono sub-line, and the 34 px depth anchor (DepthValue's
// `variant="hero"`, from task 1). `renderDetail`'s helper `numbers: new Map()` never
// carries a number for its target, so a dedicated `mockUseDives` call is needed here to
// give this dive one, the same way the "shows every cylinder its own MOD" test above does.
it('opens with a hero — number, site name heading, then date · centre in mono', async () => {
  const d = dive({ date: '2026-08-22', siteName: 'Blue Hole', centerName: 'Ponorka', maxDepthM: 18 });
  stubDives({ dives: [d], numbers: new Map([[d.id, 6]]), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const lines = textIn(await render(<DiveDetailScreen id={d.id} />));
  expect(lines).toContain('#6');
  expect(lines).toContain('Blue Hole');
  expect(lines).toContain('22 Aug 2026 · Ponorka');
});

// The hero's depth is specifically the 54 px hero variant (34 until #267), not a second 20 px row-scale
// depth — DepthValue.test.tsx already pins that 'hero' renders at 54 and 'row' at 20 in
// isolation; this is the proof DiveDetailScreen actually passes `variant="hero"` at its one
// call site, rather than defaulting to 'row' like every other DepthValue on this screen
// (the "Depth & duration" cluster's own Max depth row uses the plain 20 px variant, so the
// same '18.0' numeral legitimately renders twice at two different sizes — this checks that
// 54 is one of them, not that 20 is absent).
it('renders the hero depth at the 54 px detail-scale variant', async () => {
  const d = dive({ date: '2026-08-16', maxDepthM: 18 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const sizesOf18 = textNodesOf(t)
    .filter((n) => String(n.children[0] ?? '').includes('18.0'))
    .map((n) => fontSizeOf(n));
  expect(sizesOf18).toContain(54);
});

// M1c closing fixes, Important #3: this cluster used to gate its "Max depth"/"Avg depth"
// rows on `formatDepth(...) !== null`, while the value beside the label — `DepthValue`,
// which renders from `depthColorOrNull` — refused to draw anything for a negative depth.
// The two disagreed on exactly this input: the row (and its "Max depth" label) rendered,
// DepthValue drew nothing beside it, and a diver saw a dangling label with no value ever
// answering it. `formatDepth` and `depthColorOrNull` now share one owner (format/display.ts's
// formatDepthParts), so a negative reading is refused at the gate too, and the label never
// appears in the first place — the same "omit the element entirely" rule §1 already applies
// to every other unrecorded/unreadable field, extended to cover an unreadable one too. Duration
// stays real and positive here so the cluster itself still renders (showDepthDuration), which
// is what makes "no Max depth label" a meaningful assertion rather than "nothing rendered at
// all".
it('omits the Max depth row entirely for a negative reading, rather than a dangling label', async () => {
  const d = dive({ date: '2026-08-16', maxDepthM: -5, durationMin: 40 });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const text = textIn(await render(<DiveDetailScreen id={d.id} />)).join(' ');
  expect(text).toContain('Depth & duration');
  expect(text).not.toContain('Max depth');
  expect(text).not.toContain('-5');
});

// A dive with only a date (§6's frozen minimum) must still render a clean hero: no number
// (planned/never-numbered), no centre, and critically no stray "· ·" from joining absent
// parts, which a naive template string (rather than filter-then-join) would leave behind.
//
// M1d correction: this used to assert the hero had NO heading at all for such a dive — the
// bug half of item 5. The list row already called it "Unnamed site" while its own detail
// page opened on a sub-line with nothing above it. `diveSiteLabel` is now the one rule for
// both, and it always produces text.
it('renders a clean hero for a dive with only a date, with no stray separators', async () => {
  const d = dive({ date: '2026-08-16' });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const text = textIn(t).join(' ');
  expect(text).toContain('16 Aug 2026');
  expect(text).not.toContain('null');
  expect(text).not.toContain('undefined');
  expect(text).not.toContain('·  ·');
  // The 20 px hero heading (the canvas's compact title, issue #3) names the dive rather than
  // being absent — the same words DiveRow.test.tsx pins for the same dive in the list.
  const headings = textNodesOf(t).filter((n) => fontSizeOf(n) === 28);
  expect(headings.map((n) => String(n.children[0] ?? ''))).toEqual(['Unnamed site']);
});

// The other half of item 5, and the reason `diveSiteLabel` is site-first: when the label
// falls back to the CENTRE, the hero sub-line must not also print it. The sub-line renders
// `#number · date · centre`, so an unsited dive would otherwise show "Aqua" twice, one line
// apart. The screen reads that off the label itself rather than re-deriving "siteName is
// null", so the two can't drift.
it('does not repeat the centre in the sub-line when the heading has already fallen back to it', async () => {
  const d = dive({ date: '2026-08-22', siteName: null, centerName: 'Aqua' });
  stubDives({ dives: [d], numbers: new Map([[d.id, 6]]), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);

  const heading = textNodesOf(t).find((n) => fontSizeOf(n) === 28);
  expect(String(heading?.children[0] ?? '')).toBe('Aqua');
  // The sub-line still carries everything else it had, and nothing after the date.
  const sub = textNodesOf(t).find((n) => String(n.children[0] ?? '').startsWith('22 Aug 2026'));
  expect(String(sub?.children[0] ?? '')).toBe('22 Aug 2026');
});

// The control for the test above: with a real site name, the centre is NOT the label, so
// the sub-line keeps it. Without this, "drop the centre from the sub-line entirely" would
// pass — and that is the more likely wrong fix, since it needs less code.
it('keeps the centre in the sub-line whenever the heading is not already showing it', async () => {
  const d = dive({ date: '2026-08-22', siteName: 'Blue Hole', centerName: 'Aqua' });
  stubDives({ dives: [d], numbers: new Map([[d.id, 6]]), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const sub = textNodesOf(t).find((n) => String(n.children[0] ?? '').startsWith('22 Aug 2026'));
  expect(String(sub?.children[0] ?? '')).toBe('22 Aug 2026 · Aqua');
  // The hero's own heading, which the assertion above never reads: `diveSiteLabel` is
  // site-FIRST, and its precedence was pinned only in display.test.ts. Nothing here set both
  // fields on the heading's own dive, so this call site accepted a centre-first inline copy
  // — a dive titled after the shop rather than the place, on every trip booked through one.
  const heading = textNodesOf(t).find((n) => fontSizeOf(n) === 28);
  expect(String(heading?.children[0] ?? '')).toBe('Blue Hole');
});

it('omits a computed value entirely when its inputs are missing', async () => {
  const text = (await renderDetail(dive({ date: '2026-08-16' }))).join(' ');
  expect(text).not.toContain('RMV');
  expect(text).not.toContain('NaN');
});

// The test above proves RMV is absent when the WHOLE Gas & cylinders cluster is (no
// tanks at all) — it can't tell a per-value guard from a cluster-level one apart, since
// with no tanks the cluster never renders regardless of what guards the RMV row itself.
// This dive has tanks (so the cluster does render, and "Gas used" is computable from
// them alone) but no avgDepthM/durationMin, so rmv() specifically returns null while
// gasUsedLitres() does not — isolating the row-level "never render what the domain
// refused to produce" guard on RMV from the cluster-level one.
it('omits RMV specifically when depth or duration is missing, even though its cluster renders', async () => {
  const text = (await renderDetail(dive({ date: '2026-08-16', tanks: [tank()] }))).join(' ');
  expect(text).toContain('Gas used');
  expect(text).not.toContain('RMV');
});

// Review task 7, Important #1: seven fields (GPS, waves/current/surge, tank size/count/O2/He,
// weight, rating) used to build their own `${x} unit` strings inline, bypassing
// format/display.ts, and rendered the literal string "NaN" for exactly the input DESIGN.md
// §10's COERCION CONTRACT requires M1d's form to produce — an empty numeric field reaching
// the domain as NaN, never 0. The review verified 8 literal "NaN" strings reaching this
// screen from a dive shaped like this one.
it('never renders the literal string "NaN", for any of the fields that used to leak it', async () => {
  const text = (
    await renderDetail(
      dive({
        date: '2026-08-16',
        waves: Number.NaN,
        current: Number.NaN,
        surge: Number.NaN,
        weightsKg: Number.NaN,
        rating: Number.NaN,
        tanks: [
          tank({
            material: null,
            configuration: null,
            sizeL: Number.NaN,
            workingBar: null,
            o2Pct: Number.NaN,
            hePct: Number.NaN,
            startBar: null,
            endBar: null,
          }),
        ],
      }),
    )
  ).join(' ');
  expect(text).not.toContain('NaN');
});

// The mirror of the test above: the same fields with real readings still reach the screen,
// so the fix routing them through format/display.ts didn't just make them disappear.
it('shows condition scale, weight and rating fields when they are real readings', async () => {
  const text = (await renderDetail(dive({ date: '2026-08-16', waves: 2, weightsKg: 6.5, rating: 4 }))).join(' ');
  expect(text).toContain('6.5 kg');
  // The rating is the drawn dots since issue #6, so its figure is no longer printed — the row
  // announces it instead (the dots test below reads the dots themselves).
  expect(text).not.toContain('4 / 5');
});

it('announces the rating as its figure, since the dots say nothing to a screen reader', async () => {
  const t = await renderDetailTree(dive({ rating: 4 }));
  const announced = (t.root?.queryAll((n) => n.props?.accessible === true) ?? []).map((n) => String(n.props.accessibilityLabel ?? ''));
  expect(announced).toContain('Rating: 4 / 5');
});

// Important #1 fallout: "Gas & cylinders" used to gate on raw `dive.tanks.length > 0`, the
// one cluster on this screen not gated on computed presence. That was safe only while every
// tank field rendered unconditionally (including as "NaN") — now that non-finite fields
// correctly disappear, a tank whose only recorded fields were non-finite would otherwise
// leave this heading standing over zero rows, same shape the Important #2 test below pins
// for this screen's other clusters.
it('omits the Gas & cylinders heading when every tank field is non-finite, not just when tanks is empty', async () => {
  const text = (
    await renderDetail(
      dive({
        date: '2026-08-16',
        tanks: [
          tank({
            material: null,
            configuration: null,
            sizeL: Number.NaN,
            workingBar: null,
            o2Pct: Number.NaN,
            hePct: Number.NaN,
            startBar: null,
            endBar: null,
          }),
        ],
      }),
    )
  ).join(' ');
  expect(text).not.toContain('Gas & cylinders');
});

// Review task 7, Important #2: surfaceIntervalMin now refuses an interval of a day or more
// (derived.test.ts pins the bound itself); this is the screen-level proof that a refused
// interval renders as an absent row, not as the "525555 min" the review found on screen.
it('omits the surface interval row for two logged dives a year apart, rather than showing an unbounded number', async () => {
  const earlier = dive({ id: 'earlier', date: '2025-08-16', timeIn: '09:00', durationMin: 44 });
  const target = dive({ id: 'target', date: '2026-08-16', timeIn: '09:00' });
  const text = (await renderDetailIn([target, earlier], target)).join(' ');
  expect(text).not.toContain('Surface interval');
  expect(text).not.toContain('525555');
});

// Review task 7, Important #2: every cluster is gated the same way (`{X.length > 0 && ...}`,
// `{showDepthDuration && ...}`, `{dive.tanks.length > 0 && ...}`, `{hasNotes && ...}`), and
// nothing previously checked that a cluster's HEADING disappears along with its rows — only
// that specific bad values (RMV, NaN, null) were absent. Confirmed live: mutating
// `{where.length > 0 && (` to `{true && (` makes "Site & centre" render as a bare heading
// over zero rows, and every other test in this file stayed green.
//
// A fixture with EVERYTHING null (like the one above) can't tell that mutation apart from
// "nothing on the screen renders at all" — with every cluster absent, "Site & centre" isn't
// there either way, mutated or not. This fixture instead populates exactly one cluster
// (Depth & duration) and leaves the other five untouched, so the assertion is load-bearing
// two ways: the populated cluster proves rendering does reach past Date & time, and each
// omitted cluster's absence is then attributable to its OWN guard, not to a broken render.
it('omits a cluster heading entirely when every field in it is absent, not just its rows', async () => {
  // `.join('')`, not `.join(' ')`: DepthValue (M1c task 1) now splits "25.0 m" across two
  // sibling Text nodes (value, then a quieter nested unit carrying its own leading space),
  // so a join(' ') would insert a second space nothing on screen shows ("25.0  m") and
  // break the 'toContain' below. join('') reconstructs exactly what's rendered, since
  // sibling Text nodes never gain a space RN didn't put there itself.
  const text = (
    await renderDetail(dive({ date: '2026-08-16', maxDepthM: 25, avgDepthM: 20, durationMin: 40 }))
  ).join('');
  expect(text).toContain('Depth & duration');
  expect(text).toContain('25.0 m');
  expect(text).not.toContain('Site & centre');
  expect(text).not.toContain('Conditions');
  expect(text).not.toContain('Gas & cylinders');
  expect(text).not.toContain('Equipment & people');
  expect(text).not.toContain('Notes');
});

// A dive with only a date recorded shows the date and nothing else, since `date` is never null.
it('shows nothing but the date for a dive with only a date', async () => {
  const text = (await renderDetail(dive({ date: '2026-08-16' }))).join(' ');
  expect(text).toContain('16 Aug 2026');
  expect(text).not.toContain('Logged');
  expect(text).not.toContain('null');
});

// §0.6's hairline rule, as the canvas draws it (issue #3): every ROW carries the line on its top
// edge, so a cluster's first row draws the rule under its label and its last row has none
// beneath it — the next cluster's 22 of air does the separating. No cluster draws a rule of its
// own any more; the old shape ruled clusters and left the rows between them bare.
it('rules every row on its top edge, and no cluster, so a group ends on its last row', async () => {
  const d = dive({
    date: '2026-08-16',
    siteName: 'Blue Hole',
    maxDepthM: 18,
    durationMin: 45,
    waterTempC: 21,
  });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  if (!t.root) throw new Error('DiveDetailScreen did not render a root element');
  // 'light' for the same reason "draws no profile chart" below gives: that is the scheme
  // useColorScheme() reports under Jest, and the sheet has to match the one that rendered.
  const styles = makeStyles('light');
  const ruled = t.root.queryAll(
    (n) => typeof n.type === 'string' && [n.props?.style].flat(3).filter(Boolean).some((st: any) => (st?.borderTopWidth ?? 0) > 0),
  );
  // Date, Site, Max depth, Duration, Water temp — five rows, five rules, and nothing else
  // on the screen draws one.
  expect(ruled).toHaveLength(5);
  for (const node of ruled) expect([node.props.style].flat(3)).toContain(styles.detailRow);
});

// Whole-branch review, Minor #7: this used to be named "because no dive carries a sample
// series" — a global truth this branch removed, since plenty of dives carry one now. What it
// actually pins is narrower and still true: THIS dive's `useDiveSamples()` answers `null`, so
// the screen draws no graphic of its own. `DiveRow.test.tsx`'s identical defect was caught and
// renamed earlier on this same branch, and the comment below claimed this one kept its name
// deliberately — which was the wrong call twice over, since the two are the same test.
it('draws no profile chart for a dive whose hook answers with no series', async () => {
  const t = await renderDetailTree(diveWithGas);
  // DivesScreen.tsx's own constraint applies here too: this screen resolves its scheme via
  // useColorScheme(), which is 'light' under Jest — the whitelist has to be built from the
  // same scheme the screen actually rendered with, or every real style would misreport as
  // "ad hoc" against the wrong scheme's cached objects.
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
});

// ------------------------------------------------------------------------------------------
// §0.4's depth profile, and §7's `Imported from` row beneath it.
//
// The test above is the other half of this block, renamed for what it pins rather than for what
// was true when it was written: it renders a dive whose `useDiveSamples()` answers `null` —
// which is what most dives in a real logbook answer, and what every assertion in this file
// written before the hook existed answers — and pins that nothing is drawn for one. What
// follows is the case that did not exist when it was written.
// ------------------------------------------------------------------------------------------

/** The committed reference dive's own series (`src/testing/suuntoFixture.ts`), not a hand-rolled
 * one: DESIGN.md's testing facts forbid asserting a number from memory of a fuller dive, and this
 * screen is where the card meets a real `Dive` row. */
const FIXTURE = fixtureSeries();

/** The dive that carries it — the fixture's own header maximum (24.33 m), so the hero above the
 * card and the card's own axis are scaled from the same figure a diver would actually see. */
const diveWithProfile = dive({ id: 'profiled', maxDepthM: 24.33 });

it('asks for THIS dive’s own series, not for whatever the last one held', async () => {
  // `useDiveSamples`' own docblock names the failure this forbids: the hook subscribes inside a
  // `useEffect` keyed on the id, and expo-router keeps a route's component mounted, so a screen
  // that asked for the wrong id would draw a real curve under the wrong dive's name — §0.4 broken
  // in the one way that cannot be seen.
  stubSamples(FIXTURE);
  await renderDetailTree(diveWithProfile);
  expect(mockUseDiveSamples).toHaveBeenCalledWith(diveWithProfile.id);
});

it('puts the profile between the hero and the first cluster, where §0.4 reserved the space', async () => {
  stubSamples(FIXTURE);
  const lines = textIn(await renderDetailTree(diveWithProfile));
  // Review, Finding 4: pinned directly rather than left to the two comparisons below to imply.
  // If the card vanished, `lines.indexOf(t('group.profile'))` is -1, and `-1 < indexOf(dateTime)`
  // alone would still pass — only the first comparison actually caught that, and only because
  // `heroDepth`'s own index happens to be a real, non-negative number. This says "the card is
  // present" once, in a form nothing about the ordering math can make degrade quietly.
  expect(lines).toContain(t('group.profile'));
  // Every string here is read from the thing that owns it — the formatter for the figure, the
  // i18n key for each label. A typed `'24,3'` would assert a decimal comma from a locale this
  // test never sets, and a typed `'Depth profile'` would pin one of the app's two languages.
  const heroDepth = formatDepthParts(diveWithProfile.maxDepthM, 'metric')?.value;
  if (heroDepth === undefined) throw new Error('the fixture dive has no displayable depth');
  // The hero is the FIRST place the depth is said (the Depth & duration cluster says it again,
  // below the card), so `indexOf` is the hero's own line by construction.
  expect(lines.indexOf(t('group.profile'))).toBeGreaterThan(lines.indexOf(heroDepth));
  expect(lines.indexOf(t('group.profile'))).toBeLessThan(lines.indexOf(t('group.dateTime')));
});

it('names the computer a dive was imported from', async () => {
  const device = 'Suunto D5';
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: suuntoJsonImporter.source, importDevice: device }),
  );
  expect(textIn(tree)).toContain(device);
});

it('falls back to the importer’s own label when the device was never recorded', async () => {
  // The permanent state of every dive imported before the column existed: dedupe means
  // re-running the same files writes nothing, so those rows keep `importDevice = null` for
  // good (spec §7). The label is read off the importer rather than typed, so a rename there
  // cannot leave this test agreeing with a string the app no longer shows.
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: suuntoJsonImporter.source, importDevice: null }),
  );
  expect(textIn(tree)).toContain(suuntoJsonImporter.label());
});

// Review, Finding 2: today's only importer normalises a blank device name to `null` before it
// ever reaches the database, so `dive.importDevice` cannot actually hold `''` from that writer —
// but the column also arrives by sync, from a future client or a second importer that forgot to
// normalise. A blank must read exactly like the null case above, not like a name, or this would
// render "Imported from" with nothing after it.
it('treats a blank device name as no device, falling back to the importer’s own label', async () => {
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: suuntoJsonImporter.source, importDevice: '' }),
  );
  // Under the old `??` alone, `''` is not nullish, so this would read the blank string
  // itself rather than ever calling `importerLabelFor` — the label below would not appear.
  expect(textIn(tree)).toContain(suuntoJsonImporter.label());
});

// A name of nothing but spaces is as blank as an empty one, and a comparison against `''`
// alone would let it through to render the label over an invisible value — the same defect
// the case above closes, spelled differently by whichever writer eventually sends it.
it('treats a whitespace-only device name as no device either', async () => {
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: suuntoJsonImporter.source, importDevice: '   ' }),
  );
  expect(textIn(tree)).toContain(suuntoJsonImporter.label());
});

// The trim is applied to the name itself, not only to the test for one — a padded name is
// shown as the name, never with the export's own whitespace carried into the row.
it('shows a padded device name without the padding', async () => {
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: suuntoJsonImporter.source, importDevice: '  Suunto D5  ' }),
  );
  expect(textIn(tree)).toContain('Suunto D5');
});

it('says nothing about importing for a dive the diver logged by hand', async () => {
  const tree = await renderDetailTree(dive({ id: 'd', importSource: null }));
  expect(textIn(tree)).not.toContain(t('field.importedFrom'));
});

it('says nothing about importing for a source no importer in the registry claims', async () => {
  // A row read back from a database another version of the app wrote, or a format since
  // removed. `importerLabelFor` answers null, and a row reading "Imported from ·" with nothing
  // after it would be worse than the absence.
  const tree = await renderDetailTree(
    dive({ id: 'd', importSource: 'no-such-importer', importDevice: null }),
  );
  expect(textIn(tree)).not.toContain(t('field.importedFrom'));
});

// **The guard, on the screen that draws the app's first real SVG** (§0.1/§0.4). The sweep above
// runs on a dive with no series, so until this one existed every node the card draws was
// unexamined here — and `unexpectedGraphics`' SVG arm reported any of them on sight, by its own
// deliberate default, until this task taught it what a legitimate one looks like.
//
// 'light' for the reason its neighbour above gives: that is the scheme `useColorScheme()` reports
// under Jest, and the sheet compared against has to be the one that rendered.
it('draws the card without a single colour that is not a depth or a token', async () => {
  stubSamples(FIXTURE);
  const tree = await renderDetailTree(diveWithProfile);
  // Review, Finding 3: the sweep below is worthless if nothing drew — if `DepthProfile` stopped
  // rendering, an empty tree reports nothing wrong for the wrong reason. `DivesScreen`'s own
  // equivalent sweep (`draws none on a list whose rows have a shape to draw`) guards itself the
  // same way. Not a fixed count, unlike that one's single sparkline stroke: how many `Path`s the
  // fixture's series draws depends on how many depth bands it crosses, which is not this test's
  // concern — only that it is more than none.
  expect((tree.root ? tree.root.queryAll((n) => n.type === 'RNSVGPath') : []).length).toBeGreaterThan(0);
  expect(unexpectedGraphics(tree, 'light')).toEqual([]);
});

it('says the dive is gone rather than crashing when the id is unknown', async () => {
  const text = (await renderDetailFor('no-such-id')).join(' ');
  expect(text.toLowerCase()).toContain('not found');
});

// Not in the brief's sample, but surfaceIntervalMin is one of the six computed values the
// brief names, and none of the tests above actually exercise it. useDives() hands back every
// live dive newest-date-first, so the dive that happened BEFORE `target` sits at the NEXT
// array index, not the previous one — this pins that direction with a real, checkable number
// (the same 08:12 + 44 min -> 102 min -> "1 h 42 min" example derived.test.ts's own
// surfaceIntervalMin suite and display.test.ts's formatSurfaceInterval suite use), not just
// presence-of-a-label. Getting the index direction backwards would either omit this row
// entirely or pair `target` with the wrong dive.
//
// Every dive counts since issue #40: `between` is a dive sitting between target and earlier in
// list order (09:30, between target's 10:38 and earlier's 08:12), written ahead or not, so it is
// target's neighbour and the interval reads from it (09:30 + 44 min -> 10:14 -> "24 min"), not
// from `earlier` ("1 h 42 min").
it('computes surface interval from the previous dive, in list order newest-first', async () => {
  const earlier = dive({ id: 'earlier', date: '2026-08-16', timeIn: '08:12', durationMin: 44 });
  const between = dive({ id: 'between', date: '2026-08-16', timeIn: '09:30', durationMin: 44 });
  const target = dive({ id: 'target', date: '2026-08-16', timeIn: '10:38' });
  // newest-first: target (10:38), then the planned dive (09:30), then earlier (08:12).
  const text = (await renderDetailIn([target, between, earlier], target)).join(' ');
  expect(text).toContain('24 min');
  expect(text).not.toContain('1 h 42 min');
});

// Not in the brief's sample, but the same class of bug this milestone has hit repeatedly
// (see diveNumber.ts's history: "a logbook rendering dives numbered #2, #1, #3"): useDives()
// hands back every live dive newest-date-first, so the screen must find ITS dive inside that
// list by id, not assume it is dives[0] or the only entry. Two dives, and the target is
// deliberately NOT first, so a screen that read the wrong index would fail this loudly.
it('finds its own dive inside a multi-dive list, not just the first entry', async () => {
  const target = dive({ id: 'target', siteName: 'Shark Reef', date: '2026-08-10' });
  const other = dive({ id: 'other', siteName: 'Blue Hole', date: '2026-08-20' });
  // useDives() order is newest-date-first: `other` (20th) before `target` (10th).
  const text = (await renderDetailIn([other, target], target)).join(' ');
  expect(text).toContain('Shark Reef');
});

// #58, and #65's rule: a dive's gear is a list of item ids that no reader trusts, and one written
// by another client may hold a number, a null, a blank, an id this device has never seen or the
// id of an item since deleted. The dive still opens, the rest of it is drawn (an absence alone
// would also pass on a blank screen), the resolvable members are drawn, and no other member is
// read out as though it were a word or given a tile.
it('opens a dive whose gear list holds members nothing resolves, reading none of them out', async () => {
  stubGear([
    gearItem('gear-torch', { name: 'Big torch' }),
    gearItem('gear-gone', { name: 'Old fins', deletedAt: '2026-09-01T00:00:00.000Z' }),
  ]);
  const members = [3, null, '', '<unknown id>', 'gear-gone', 'gear-torch'] as never;
  const tree = await renderDetailTree(dive({ date: '2026-08-16', siteName: 'Shark Reef', gear: members }));
  const said = textIn(tree).join(' ');
  expect(said).toContain('Shark Reef');
  expect(said).not.toContain('<unknown id>');
  expect(said).not.toContain('Old fins');
  expect(tileLabels(tree)).toEqual(['Big torch']);
});

describe('Gear on the detail (#58)', () => {
  it('opens Equipment & people with the gear as tiles in type order, before Weights', async () => {
    stubGear([
      gearItem('t', { type: 'torch', name: 'Big torch' }),
      gearItem('r', { type: 'regulator', name: 'Apeks' }),
      gearItem('x', { type: 'mask', name: 'Not taken' }),
    ]);
    const tree = await renderDetailTree(dive({ weightsKg: 6, gear: ['t', 'r'] }));
    const said = textIn(tree);
    expect(tileLabels(tree)).toEqual(['Apeks', 'Big torch']);
    expect(said.indexOf('Equipment & people')).toBeGreaterThan(-1);
    expect(said.indexOf('Equipment & people')).toBeLessThan(said.indexOf('Weights'));
    expect(said).not.toContain('Not taken');
  });

  it('draws a retired item like any other', async () => {
    stubGear([gearItem('old', { type: 'fins', name: 'Retired fins', retiredAt: '2026-09-01T00:00:00.000Z' })]);
    expect(tileLabels(await renderDetailTree(dive({ gear: ['old'] })))).toEqual(['Retired fins']);
  });

  it('shows the cluster for a dive with only gear', async () => {
    stubGear([gearItem('t', { name: 'Big torch' })]);
    expect(await renderDetail(dive({ gear: ['t'] }))).toContain('Equipment & people');
  });

  it('draws no gear, and does not throw, while the gear read has not answered or has failed', async () => {
    stubGear([], false);
    expect(await renderDetail(dive({ weightsKg: 6, gear: ['t'] }))).toContain('Weights');
    stubGear([], true, new Error('no'));
    expect(await renderDetail(dive({ gear: ['t'] }))).not.toContain('Equipment & people');
  });
});

// M1h's other new fields, on the screen the form writes into. Each is a §10 pairing where a
// judgement sits beside a number, so both halves are asserted: a screen that dropped either
// would still look complete.
it('shows the M1h conditions and equipment fields it now records', async () => {
  const text = (
    await renderDetail(
      dive({
        date: '2026-08-16',
        visibility: 'high',
        visibilityM: 25,
        weather: 'cloudy',
        suitThicknessMm: 5,
        weightsKg: 6,
        weightsFeel: 'over',
      }),
    )
  ).join(' ');
  expect(text).toContain('High');
  expect(text).toContain('25.0 m');
  expect(text).toContain('Cloudy');
  expect(text).toContain('5 mm');
  expect(text).toContain('6 kg');
  expect(text).toContain('Over');
  // Two rows about visibility, and they must not both be called the same thing — see
  // `conditionsFields`. Identical labels would be unreadable in a column and identical to a
  // screen reader.
  expect(text).toContain('Visibility distance');
});

/**
 * **Which formatter each 0–3 scale is read back through**, on the screen the form writes
 * into — and the reason this screen was in M1h's scope at all: picking *Small* under Waves
 * on the form and reading *Light* back here is §4.1's opening `Steel`/`steel` drift, one
 * screen apart instead of one word apart.
 *
 * Measured before this test existed, all of it at 1553 green: this screen's `formatWaves`
 * repointed at `formatCurrent`, its `formatSurge` likewise, and — the failure with no
 * visible trace at all — the Waves row deleted outright, which nothing could catch, because
 * a dive that recorded no waves legitimately shows no row.
 *
 * **Level 1 on all three, deliberately.** It is the one level where the three vocabularies
 * disagree word for word (*Small* · *Light* · *Some*); at level 2 they all say *Medium*, so
 * a test written there would pass with the three rows wired to any of the three formatters.
 * Asserted THROUGH the formatters rather than against words typed here: §4.1 gives the words
 * to `format/display.ts` and `display.test.ts` pins what each one says, so a rewording stays
 * one edit while a rewiring stays red.
 */
it('reads each 0–3 scale back through the formatter that scale owns', async () => {
  const rows = [
    ['Waves', formatWaves],
    ['Current', formatCurrent],
    ['Surge', formatSurge],
  ] as [string, (level: number) => string | null][];
  // The level being asked about has to be one the three formatters answer differently, or
  // every assertion below is satisfied by any wiring at all.
  expect(new Set(rows.map(([, format]) => format(1))).size).toBe(rows.length);

  const texts = await renderDetail(dive({ date: '2026-08-16', waves: 1, current: 1, surge: 1 }));
  for (const [label, format] of rows) {
    const row = texts.indexOf(label);
    // The row exists at all — deleting it is otherwise indistinguishable from a dive that
    // simply recorded nothing for it.
    expect(row).toBeGreaterThanOrEqual(0);
    // ...and the value beside that label is its own scale's word. Since issue #6 these are
    // tiles, which put the value ABOVE the field's name as adjacent `Text`s, so the word just
    // before the label is the value rather than a coincidence.
    expect(texts[row - 1]).toBe(format(1));
  }
});

// Review task 7, Minor #4: entry/salinity/waterBody/suit used to render as the raw stored
// value ("boat", "quarry") rather than through format/display.ts's formatters — the
// database's vocabulary, not the diver's. Checks the screen actually wires those formatters
// in (already unit-tested in isolation in display.test.ts), not just that they exist.
it('formats enum fields for the diver instead of showing the raw stored value', async () => {
  const text = (
    await renderDetail(
      dive({ date: '2026-08-16', entry: 'boat', salinity: 'salt', waterBody: 'quarry', suit: 'semidry' }),
    )
  ).join(' ');
  expect(text).toContain('Boat');
  expect(text).toContain('Salt');
  expect(text).toContain('Quarry');
  expect(text).toContain('Semidry');
  expect(text).not.toContain('boat');
  expect(text).not.toContain('salt');
  expect(text).not.toContain('quarry');
  expect(text).not.toContain('semidry');
});

// Review task 7, Important #1: _layout.tsx sets headerShown: false app-wide and this screen
// used to render no back control of its own, leaving the invisible iOS edge-swipe as the
// only exit — undiscoverable, and below the §0.5 48 dp tap-target floor by construction. The
// three tests below pin the two branches of the guard the fix relies on (router.canGoBack()),
// plus that the not-found branch — reachable directly by a deep link, where there is no
// history to pop — gets the same control rather than being a dead end.
it('pops the navigation stack when there is history to go back to', async () => {
  mockCanGoBack.mockReturnValue(true);
  const t = await renderDetailTree(diveWithGas);
  await fireEvent.press(findBackButton(t));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
});

it('replaces to the dives list instead, for a cold deep link with no history to pop', async () => {
  mockCanGoBack.mockReturnValue(false);
  const t = await renderDetailTree(diveWithGas);
  await fireEvent.press(findBackButton(t));
  expect(mockReplace).toHaveBeenCalledWith('/');
  expect(mockBack).not.toHaveBeenCalled();
});

it('still offers a way back when the dive id is unknown, not just a dead end', async () => {
  const t = await renderDetailTreeFor('no-such-id');
  // Only presence is asserted here — the two tests above already pin which of
  // back()/replace() the press dispatches to, for either branch.
  expect(() => findBackButton(t)).not.toThrow();
});

// DESIGN.md §0.6 ("Chrome the type scale does not cover"): the back control used to render
// in sans-medium 16 and read as a heading rather than a way out — "mono, muted and small"
// is the fix. Proven the same RELATIVE way "mutes a computed value's own ink..." above
// proves muting (rather than against a hardcoded theme token): this screen resolves its own
// scheme via useColorScheme(), and this file's own conventions elsewhere already warn
// against assuming which scheme that resolves to under Jest. Comparing the back label
// against the hero site heading's own full-ink, sans, 22 px style sidesteps that entirely.
it('renders the back control mono and muted, distinctly from the hero heading', async () => {
  const d = dive({ date: '2026-08-16', siteName: 'Blue Hole' });
  stubDives({ dives: [d], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: d.id });
  const t = await render(<DiveDetailScreen id={d.id} />);
  const back = textNode(t, '‹ Back');
  const heading = textNode(t, 'Blue Hole');
  expect(back).toBeDefined();
  expect(heading).toBeDefined();
  const backStyle = styleArrayOf(back);
  expect(backStyle.some((s) => s.fontFamily === fonts.mono)).toBe(true);
  expect(backStyle.some((s) => s.fontFamily === fonts['sans-medium'])).toBe(false);
  expect(fontSizeOf(back)).toBeLessThan(fontSizeOf(heading));
  expect(colorOf(back)).not.toBe(colorOf(heading));
});

// M1b's wide (tablet) layout (DESIGN.md §3): DivesScreen.tsx embeds this exact component
// beside the list, for whichever dive is selected, rather than duplicating its markup. It
// never navigates to /dive/[id] to do that, so there is no route param to read an id from —
// an `id` prop overrides it instead. useLocalSearchParams is stubbed to a DIFFERENT id here
// on purpose, so this proves the prop actually wins rather than merely working when the two
// happen to agree.
it('uses the id prop instead of the route param, for embedded (wide-layout) use', async () => {
  const target = dive({ id: 'target', siteName: 'Shark Reef' });
  const other = dive({ id: 'other', siteName: 'Blue Hole' });
  stubDives({ dives: [other, target], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: 'other' });
  const text = textIn(await render(<DiveDetailScreen id="target" />)).join(' ');
  expect(text).toContain('Shark Reef');
  expect(text).not.toContain('Blue Hole');
});

// DivesScreen.tsx passes showBackButton={false} for that same embedded instance: side by
// side, the list stays on screen the whole time, so there is nothing for BackButton to go
// back TO, and its router.back()/canGoBack() describe the app's real navigation stack,
// which embedding never touched.
it('renders no back control when showBackButton is false', async () => {
  stubDives({ dives: [diveWithGas], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({});
  const t = await render(<DiveDetailScreen id={diveWithGas.id} showBackButton={false} />);
  expect(() => findBackButton(t)).toThrow();
});

// The not-found branch renders BackButton too (the three tests above pin it as a real
// exit, not a dead end) — showBackButton={false} has to suppress it there as well, not
// only in the common, dive-found branch.
it('renders no back control in the not-found branch either, when showBackButton is false', async () => {
  stubDives({ dives: [dive({ id: 'some-other-id' })], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({});
  const t = await render(<DiveDetailScreen id="no-such-id" showBackButton={false} />);
  expect(() => findBackButton(t)).toThrow();
});

// --- M1d task 7: the dive's own two actions — edit (or complete), and delete ---
//
// `softDeleteDive` existed, was tested at the repository level, and wrote the `deleted_at`
// tombstone M2's sync needs — and nothing called it. There was no way to delete a dive in
// the app at all. Deleting belongs here rather than on a list row: it is a deliberate act
// performed on one dive you are looking at.

/** One control by its exact accessibilityLabel — `undefined` when the screen renders none,
 * which several tests below assert directly. */
function findControl(t: RenderResult, label: string) {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === label) : [])[0];
}

/** Presses one control, failing at the query rather than at a confusing downstream
 * `fireEvent` error when the screen rendered none — the same contract `findBackButton`
 * above and DivesScreen.test.tsx's own `findSearchInput` already follow. */
async function pressControl(t: RenderResult, label: string) {
  const node = findControl(t, label);
  if (!node) throw new Error(`DiveDetailScreen rendered no control labelled ${label}`);
  await fireEvent.press(node);
}

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
afterEach(() => alertSpy.mockClear());

/** The buttons the platform Alert was actually asked to show — the third argument of the
 * one `Alert.alert` call, exactly as `DiveDetailScreen` passed it. */
function alertButtons(): { text?: string; style?: string; onPress?: () => void }[] {
  return (alertSpy.mock.calls[0]?.[2] ?? []) as { text?: string; style?: string; onPress?: () => void }[];
}

/** Opens the record's actions (⋯, issue #3) and presses Delete in the sheet — the only way to
 * reach it since the canvas moved it off the page. */
async function pressDelete(t: RenderResult) {
  await pressControl(t, 'More actions');
  await pressControl(t, 'Delete dive');
}

/** Presses Delete and then the Alert's own destructive button, which is the only path that
 * actually deletes anything. */
async function confirmDelete(t: RenderResult) {
  await pressDelete(t);
  const destructive = alertButtons().find((b) => b.style === 'destructive');
  if (!destructive) throw new Error('the confirmation offered no destructive button');
  await act(async () => {
    destructive.onPress?.();
  });
}

it('opens the edit form for the dive on screen', async () => {
  const t = await renderDetailTree(dive({ id: 'target', siteName: 'Blue Hole' }));
  const edit = findControl(t, 'Edit');
  expect(edit).toBeDefined();

  await pressControl(t, 'Edit');
  // The dive's OWN id — a control that always opened the first dive in the list, or the
  // route's own param, would be indistinguishable from this one on a one-dive logbook.
  expect(mockPush).toHaveBeenCalledWith(editDiveHref('target'));
});

// --- #40: the dive's page offers *Fill in what's missing*, not *Complete dive* ---
//
// *Edit* is the top bar's one action for every dive. What an unfinished dive is still missing is
// a card at the head of the content (`FillInCard`), above *Show on map*, which leads to the Fill
// in page; *Complete dive* and the *Status* row went with the planned/logged split.
//
// The fixtures are dated today, because the rule only asks about the last 30 days
// (`domain/unfinished.ts`) and a fixed date would age out of it.
describe('Fill in what’s missing', () => {
  const today = todayCalendarDate();
  const CARD = 'Fill in what’s missing';

  it('shows the card with the long words for a dive with no site', async () => {
    const t = await renderDetailTree(dive({ id: 'a', date: today, maxDepthM: 20, durationMin: 40 }));
    expect(textIn(t)).toContain(CARD);
    expect(textIn(t)).toContain('site · pressures');
    expect(textIn(t)).not.toContain('Show on map');
  });

  it('puts the card above Show on map, and reads both lines in its label', async () => {
    (useDiveSite as jest.Mock).mockReturnValue({ id: 'blue', name: 'Blue Hole', latitude: 43.0378, longitude: 16.1489 } as DiveSite);
    const t = await renderDetailTree(dive({ id: 'a', date: today, siteId: 'blue', siteName: 'Blue Hole' }));
    (useDiveSite as jest.Mock).mockReturnValue(null);
    const texts = textIn(t);
    expect(texts.indexOf(CARD)).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(CARD)).toBeLessThan(texts.indexOf('Show on map'));
    // No other dives, so the habit rule counts every basic as usual.
    expect(findControl(t, `${CARD}, max depth · duration · pressures`)).toBeDefined();
  });

  it('pushes the Fill in page for the dive on screen', async () => {
    const t = await renderDetailTree(dive({ id: 'target', date: today, siteName: 'Blue Hole', maxDepthM: 20 }));
    await pressControl(t, `${CARD}, duration · pressures`);
    expect(mockPush).toHaveBeenCalledWith(fillDiveHref('target'));
  });

  it('draws no card for a dive with nothing missing', async () => {
    const t = await renderDetailTree(
      dive({ id: 'a', date: today, siteName: 'Blue Hole', maxDepthM: 20, durationMin: 40, tanks: [tank({ startBar: 200, endBar: 60 })] }),
    );
    expect(textIn(t)).not.toContain(CARD);
  });

  it('draws no card for a dive older than the window', async () => {
    const t = await renderDetailTree(dive({ id: 'a', date: '2020-01-01' }));
    expect(textIn(t)).not.toContain(CARD);
  });

  it('has no Complete dive and no Status row', async () => {
    const t = await renderDetailTree(dive({ id: 'a', date: today }));
    expect(textIn(t)).not.toContain('Complete dive');
    expect(textIn(t)).not.toContain('Status');
    expect(textIn(t)).not.toContain('Logged');
  });

  it('names the ⋯ sheet Dive #N for every dive', async () => {
    const d = dive({ id: 'a', date: today });
    stubDives({ dives: [d], numbers: new Map([['a', 3]]), error: undefined });
    mockUseLocalSearchParams.mockReturnValue({ id: 'a' });
    const t = await render(<DiveDetailScreen />);
    await pressControl(t, 'More actions');
    expect(textIn(t)).toContain('Dive #3');
  });
});

it('asks before deleting, and deletes nothing until the diver confirms', async () => {
  const t = await renderDetailTree(dive({ id: 'target', siteName: 'Blue Hole' }));
  await pressDelete(t);

  expect(alertSpy).toHaveBeenCalled();
  // Pressing the control is a request to be asked, not a deletion. Without this, a
  // mis-wired confirmation that deleted first and asked afterwards would pass every other
  // test in this section.
  expect(mockSoftDelete).not.toHaveBeenCalled();
  const buttons = alertButtons();
  // The red lives in OS chrome (amendment C, §0.1): `style: 'destructive'` is the platform's
  // own, the same way the keyboard's colours are.
  expect(buttons.find((b) => b.style === 'destructive')?.text).toBe('Delete');
  expect(buttons.find((b) => b.style === 'cancel')).toBeDefined();
});

// The sheet closes on a yes and only then (issue #3): a no leaves the diver where they were,
// one Cancel from the dive, rather than dropping them back onto the page as though nothing had
// been asked.
it('closes the sheet once the diver says yes, and leaves it open on a no', async () => {
  mockSoftDelete.mockResolvedValue(undefined);
  const t = await renderDetailTree(dive({ id: 'target' }));
  await pressDelete(t);
  await act(async () => {
    alertButtons().find((b) => b.style === 'cancel')?.onPress?.();
  });
  expect(textIn(t)).toContain('Delete dive');

  await act(async () => {
    alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
  });
  expect(textIn(t)).not.toContain('Delete dive');
});

it('deletes the dive and leaves the detail screen once the diver confirms', async () => {
  mockCanGoBack.mockReturnValue(true);
  mockSoftDelete.mockResolvedValue(undefined);
  const t = await renderDetailTree(dive({ id: 'target' }));

  await confirmDelete(t);

  // `softDeleteDive`, never a hard delete: it writes the `deleted_at` tombstone (§6) that
  // M2's sync needs to propagate the deletion, and `db/dives.test.ts` pins that the row
  // survives with the tombstone and that the numbering above it closes up.
  await waitFor(() => expect(mockSoftDelete).toHaveBeenCalled());
  expect(mockSoftDelete.mock.calls[0]?.[1]).toBe('target');
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
});

// --- DESIGN.md §10's in-flight guard, on the delete side ---
//
// `runDelete` carries both halves the save control carries — a `deletingRef` latch and a
// `disabled` prop — under a docblock claiming the same reasoning, and had none of the three
// tests the save guard has. Deleting is the one action in the app that removes something, so
// a second write landing on an already-tombstoned row is the failure worth pinning: it
// resolves, it advances `updated_at` a second time, and under §7's whole-row last-write-wins
// that second stamp is what another device compares against.
//
// The two halves are pinned separately, because a test exercising only one goes green with
// the other deleted — and here they guard genuinely different doors. The Alert's own button
// is a plain callback, so a double-tap on it never consults `disabled` at all; only the ref
// turns the second one away. `disabled` is what stops the CONTROL reopening the alert while
// a write is still running.

/** A `softDeleteDive` that hangs until the test lets it finish. `release` is assigned
 * synchronously by the Promise constructor, so it is callable before the write has been
 * started even once. */
function hangingDelete(): () => void {
  let release!: () => void;
  const inFlight = new Promise<void>((resolve) => {
    release = resolve;
  });
  mockSoftDelete.mockImplementation(async () => {
    await inFlight;
  });
  return release;
}

it('tombstones the dive once when the confirmation is double-tapped', async () => {
  mockCanGoBack.mockReturnValue(true);
  const release = hangingDelete();
  const t = await renderDetailTree(dive({ id: 'target' }));
  await pressDelete(t);
  const destructive = alertButtons().find((b) => b.style === 'destructive');
  if (!destructive) throw new Error('the confirmation offered no destructive button');

  // Both taps in the SAME frame, which is what a double-tap is: React has not re-rendered
  // anything between them, so a state flag read at render time is still `false` for the
  // second one and the ref is the only thing fast enough to turn it away. Dispatched
  // straight at the Alert's own callback rather than through `fireEvent.press` — that opens
  // an `act` scope of its own, and the first press's is still open here because the write is
  // deliberately held, which React rejects outright and which corrupts the next test's tree.
  await act(async () => {
    destructive.onPress?.();
    destructive.onPress?.();
  });

  // Recorded before the write is released, so this is genuinely "while in flight" rather
  // than "after the latch had already let go".
  const writesInFlight = mockSoftDelete.mock.calls.length;
  release();
  await waitFor(() => expect(mockBack).toHaveBeenCalled());

  expect(writesInFlight).toBe(1);
  expect(mockSoftDelete).toHaveBeenCalledTimes(1);
  // One deletion, one exit — not two of either.
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it('lets the diver try again after a failed delete, rather than latching the control shut', async () => {
  mockCanGoBack.mockReturnValue(true);
  mockSoftDelete.mockRejectedValue(new Error('disk full'));
  const t = await renderDetailTree(dive({ id: 'target' }));

  await confirmDelete(t);
  await waitFor(() => expect(mockSoftDelete).toHaveBeenCalledTimes(1));

  // A guard that never released would leave the diver looking at a dive they cannot delete
  // and a control that silently stopped working — the same dead end §1 exists to prevent,
  // reached from the opposite direction.
  await confirmDelete(t);
  await waitFor(() => expect(mockSoftDelete).toHaveBeenCalledTimes(2));
});

// Since issue #3 the sheet that asked has closed by the time the write is in flight, so what
// is disabled is the way back into it: ⋯ is the one control that could start a second delete.
it('marks ⋯ disabled while the write is in flight, and only then', async () => {
  mockCanGoBack.mockReturnValue(true);
  const release = hangingDelete();
  const t = await renderDetailTree(dive({ id: 'target' }));
  expect(findControl(t, 'More actions')?.props?.accessibilityState?.disabled).not.toBe(true);

  await pressDelete(t);
  const destructive = alertButtons().find((b) => b.style === 'destructive');
  if (!destructive) throw new Error('the confirmation offered no destructive button');
  await act(async () => {
    destructive.onPress?.();
  });

  // `accessibilityState.disabled` is the half a screen reader announces, and the only half
  // observable from here: `Pressable` consumes the `disabled` prop itself rather than
  // forwarding it to the host `View` these queries reach. A control that ignores a tap it
  // still announces as available is its own kind of dead button.
  await waitFor(() => expect(findControl(t, 'More actions')?.props?.accessibilityState?.disabled).toBe(true));

  release();
  await waitFor(() => expect(mockBack).toHaveBeenCalled());
});

it('says so when a delete fails, and leaves the dive where it is', async () => {
  mockCanGoBack.mockReturnValue(true);
  mockSoftDelete.mockRejectedValue(new Error('disk full'));
  const t = await renderDetailTree(dive({ id: 'target', siteName: 'Blue Hole' }));

  await confirmDelete(t);

  // §10: a local write failure is shown to the diver. Silently leaving the dive on screen
  // would be indistinguishable from a control that does nothing at all.
  await waitFor(() => expect(textIn(t).join(' ').toLowerCase()).toContain("couldn't delete"));
  expect(mockBack).not.toHaveBeenCalled();
  expect(textIn(t).join(' ')).toContain('Blue Hole');
});

it('clears the pane instead of navigating, when the wide layout supplies onDeleted', async () => {
  mockCanGoBack.mockReturnValue(true);
  mockSoftDelete.mockResolvedValue(undefined);
  const onDeleted = jest.fn();
  stubDives({ dives: [dive({ id: 'target' })], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({});
  const t = await render(<DiveDetailScreen id="target" showBackButton={false} onDeleted={onDeleted} />);

  await confirmDelete(t);

  // Side by side with the list there is nothing to navigate away from — `router.back()`
  // would leave the Dives screen entirely, and doing nothing would leave this pane showing
  // "Dive not found." for a dive that was just correctly deleted.
  await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('offers neither action for a dive it could not find', async () => {
  stubDives({ dives: [dive({ id: 'some-other-id' })], numbers: new Map(), error: undefined });
  mockUseLocalSearchParams.mockReturnValue({ id: 'no-such-id' });
  const t = await render(<DiveDetailScreen />);

  // The not-found branch has no dive to edit, complete or delete, and a control there would
  // either do nothing or act on the wrong id.
  expect(findControl(t, 'Edit')).toBeUndefined();
  expect(findControl(t, 'Complete dive')).toBeUndefined();
  expect(findControl(t, 'More actions')).toBeUndefined();
  expect(textIn(t).join(' ')).toContain('Dive not found');
});

/**
 * M1f. `useDives()` answers asynchronously, and on the renders before it does this screen is
 * handed an empty list — which, until `resolved` existed, was indistinguishable from a
 * logbook that genuinely does not hold this dive. So the screen said "Dive not found." about
 * a dive that was there, every time, and then corrected itself a render later.
 *
 * The three cases below are one guard, and it needs all three: the sentence must be absent
 * while there is no answer, PRESENT once there is one (or a gate with the polarity reversed
 * passes the first test alone), and the way out must survive both — §0.6's "a form with no
 * visible way out was shipped once and only found by using the app", which applies with more
 * force to a screen showing nothing else at all.
 */
describe('before the dives read has answered', () => {
  it('does not claim the dive is missing', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    const t = await render(<DiveDetailScreen />);
    expect(textIn(t).join(' ')).not.toContain('Dive not found');
  });

  it('still offers the way out while it waits', async () => {
    stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: false });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    const t = await render(<DiveDetailScreen />);
    // Throws if there is none, so this asserts on the query rather than on `undefined`.
    expect(findBackButton(t)).toBeDefined();
  });

  /** #181: a row of the website's leads to a browser whose logbook is only coming. */
  it.each([
    ['running', 'Downloading your logbook…'],
    ['failed', 'This dive isn’t here, and your account couldn’t be reached just now. Ponor will try again on its own.'],
    ['signedOut', 'This dive isn’t here. Sign in to look for it in your account.'],
  ] as const)('says that the logbook is on its way, or why it is not: %s', async (download, sentence) => {
    jest.mocked(useLogbookDownload).mockReturnValue(download);
    stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: true });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    const t = await render(<DiveDetailScreen />);
    expect(textIn(t)).toContain(sentence);
    expect(textIn(t).join(' ')).not.toContain('Dive not found');
    expect(findBackButton(t)).toBeDefined();
    jest.mocked(useLogbookDownload).mockReturnValue('done');
  });

  it('says nothing between the last of the download and the dive', async () => {
    jest.mocked(useMissing).mockReturnValueOnce(false);
    stubDives({ dives: [], numbers: new Map(), error: undefined, resolved: true });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    const t = await render(<DiveDetailScreen />);
    expect(useMissing).toHaveBeenLastCalledWith('dive', 'target', true);
    expect(textIn(t).join(' ')).not.toMatch(/Dive not found|Downloading/);
  });

  it('says it the moment the read answers and the dive really is not there', async () => {
    stubDives({ dives: [dive({ id: 'some-other-id' })], numbers: new Map(), error: undefined, resolved: true });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    const t = await render(<DiveDetailScreen />);
    expect(textIn(t).join(' ')).toContain('Dive not found');
  });
});

// DESIGN.md §3's unit setting, on the screen that shows the most figures at once. The
// property that matters here is not "feet appear" but that **no figure is left behind**:
// a diver reading depths in feet beside a pressure in bar has no way to know which of the
// two the app forgot.
describe('the unit setting', () => {
  const fullDive = dive({
    maxDepthM: 24.6,
    avgDepthM: 18,
    visibilityM: 20,
    waterTempC: 25,
    airTempC: 30,
    weightsKg: 6.5,
    durationMin: 47,
    tanks: [tank({ workingBar: 232, startBar: 200, endBar: 50 })],
  });

  // `DepthValue` renders its numeral and its unit as two sibling Text nodes (§0.6 sets the
  // unit quieter), so `textIn`'s flat list yields "81" and " ft" separately and joining on
  // a space gives "81  ft". Collapsed here so an assertion can name the string the diver
  // actually sees, in one form for both the split and the joined renderings.
  const readAs = (parts: string[]) => parts.join(' ').replace(/\s+/g, ' ');

  it('reads every figure on the screen in the chosen system, leaving none in the other', async () => {
    mockUseUnitSystem.mockReturnValue('imperial');
    const text = readAs(await renderDetail(fullDive));

    // Depth (hero, max, avg), visibility, both temperatures, weights, the three pressures
    // (the cylinder's working pressure and the start → end pair), and the derived MOD.
    expect(text).toContain('81 ft'); // max depth, 24.6 m
    expect(text).toContain('59 ft'); // avg depth, 18 m
    expect(text).toContain('66 ft'); // visibility, 20 m
    expect(text).toContain('77 °F'); // water temp, 25 °C
    expect(text).toContain('86 °F'); // air temp, 30 °C
    expect(text).toContain('14 lb'); // weights, 6.5 kg
    expect(text).toContain('12 l steel · 3365 psi'); // the cylinder, with its working pressure, 232 bar
    expect(text).toContain('2901 → 725 psi'); // start 200 bar → end 50 bar
    expect(text).toContain('111 ft'); // MOD for 32 % at 1.4 ata, 33.75 m

    // The two gas figures (M3). 150 bar x 12 l = 1800 l of free gas = 63.6 cu ft; over
    // 18 m avg (2.8 ata) and 47 min that is 13.68 l/min = 0.48 cu ft/min. These are the two
    // this sweep used to miss — it banned `m`, `bar` and `kg` and never named litres, so an
    // imperial diver read `1800 l` and `13.7 l/min` under a screen of feet and psi.
    expect(text).toContain('64 cu ft');
    expect(text).toContain('0.48 cu ft/min');

    // And nothing at all left in the other system. The metric unit words must not appear
    // anywhere on the screen — this is what a half-converted screen fails on.
    expect(text).not.toMatch(/\d\s(m|bar|kg)\b/);
    expect(text).not.toContain('°C');
    // `l/min` is unambiguous — nothing else on this screen is a rate — so it can be swept for
    // directly. A bare `\d l` cannot be: a cylinder's SIZE is litres in both systems on
    // purpose (its imperial counterpart is free gas at working pressure, a different
    // quantity), so `12 l` below is correct here and the metric gas total is named instead.
    expect(text).not.toMatch(/l\/min/);
    expect(text).not.toContain('1800 l');
    expect(text).toContain('12 l steel'); // the cylinder itself, deliberately unconverted

    // Duration stays minutes in both systems, so it must still be here.
    expect(text).toContain('47 min');
  });

  it('reads the same dive in metres and bar when the diver is metric', async () => {
    const text = readAs(await renderDetail(fullDive));
    expect(text).toContain('24.6 m');
    expect(text).toContain('25 °C');
    expect(text).toContain('12 l steel · 232 bar');
    expect(text).toContain('200 → 50 bar');
    expect(text).toContain('6.5 kg');
    // The same two gas figures, in the units they are stored in — the metric half of the pair
    // is the identity, so a metric diver reads exactly what `derived.ts` returned.
    expect(text).toContain('1800 l');
    expect(text).toContain('13.7 l/min');
    expect(text).not.toContain('ft');
    expect(text).not.toContain('psi');
  });

  // §0.1 on the screen that draws depth largest. The hero's colour is the dive's band, and
  // a band is a fact about metres — switching systems changes the numeral and nothing else.
  it('keeps a depth in its own band colour when the system changes', async () => {
    const metric = await renderDetailTree(fullDive);
    mockUseUnitSystem.mockReturnValue('imperial');
    const imperial = await renderDetailTree(fullDive);
    // 'light' is the scheme useColorScheme() reports under Jest — the same note every other
    // style assertion in this file carries.
    const band = depthColor(24.6, 'light');
    const heroColour = (t: RenderResult) =>
      textNodesOf(t)
        .flatMap((n) => [n.props.style].flat(3))
        .map((st) => (st as { color?: string } | undefined)?.color)
        .find((c) => c === band);
    expect(heroColour(metric)).toBe(band);
    expect(heroColour(imperial)).toBe(band);
  });
});

// --- The centre row goes somewhere, when there is somewhere to go (M3c) ---------------------

/**
 * `dive_centers` had no reader on any screen until M3c: a diver could add a centre, watch it
 * sync, and never see it again. §6 pairs a dive to `center_id` and snapshots `center_name`, so
 * the id is what decides whether this row has a page behind it.
 */
it('opens the centre’s page from the Centre row when the dive is paired to one', async () => {
  const d = dive({ centerId: 'c-p', centerName: 'Ponorka' });
  const t = await renderDetailTree(d);
  const row = t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Open Ponorka') ?? [];
  expect(row).toHaveLength(1);
  await fireEvent.press(row[0]!);
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/center/c-p');
});

/**
 * **A dive with a snapshot and no id has nowhere to go, and the row is text.** That is the
 * ordinary case rather than a fault: §2.3 only started publishing centres in M2o, so a centre
 * typed by hand has never named a catalogue row — and a row that looked pressable and did nothing
 * is the dead control §0.6 objects to four separate times.
 */
it('leaves the Centre row as plain text when the dive names a centre it never published', async () => {
  const d = dive({ centerId: null, centerName: 'Ponorka' });
  const t = await renderDetailTree(d);
  expect(textIn(t)).toContain('Ponorka');
  expect(t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Open Ponorka')).toHaveLength(0);
});

// --- ...and so does the site row, on the same rule (M3f) -------------------------------------

/**
 * `/site/[id]` exists as of M3f, so the *Site* row is a destination on exactly the terms the
 * *Centre* row already was: §6 pairs a dive to `site_id` and snapshots `site_name`, and the id is
 * what decides whether there is a page behind the row.
 */
it('opens the site’s page from the Site row when the dive is paired to one', async () => {
  const d = dive({ siteId: 's-kot', siteName: 'Kotelna' });
  const t = await renderDetailTree(d);
  const row = t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Open Kotelna') ?? [];
  expect(row).toHaveLength(1);
  await fireEvent.press(row[0]!);
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/site/s-kot');
});

/** The same ordinary case one column over: §2.3 only started publishing sites in M2o, so a site
 * typed by hand has never named a catalogue row and the row stays text. */
it('leaves the Site row as plain text when the dive names a site it never published', async () => {
  const d = dive({ siteId: null, siteName: 'Kotelna' });
  const t = await renderDetailTree(d);
  expect(textIn(t)).toContain('Kotelna');
  expect(t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Open Kotelna')).toHaveLength(0);
});

/**
 * **The two rows go to two different pages, and nothing else on the screen goes anywhere.**
 *
 * Both halves matter and they fail differently. A dive paired to both must not send the *Site*
 * row to `/center/…` — the two ids sit one line apart in `whereFields` and the columns are one
 * word different — so the destinations are asserted per row rather than counted. And every other
 * row here is a value: a buddy, a depth, a suit.
 */
it('makes the two paired rows destinations and no others', async () => {
  const d = dive({ siteId: 's1', siteName: 'Blue Hole', centerId: 'c-p', centerName: 'Ponorka', buddy: 'Jana' });
  const t = await renderDetailTree(d);
  const opens = (t.root?.queryAll((n) => typeof n.props?.accessibilityLabel === 'string' && String(n.props.accessibilityLabel).startsWith('Open ')) ?? []);
  expect(opens.map((n) => String(n.props.accessibilityLabel))).toEqual(['Open Blue Hole', 'Open Ponorka']);

  await fireEvent.press(opens[0]!);
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/site/s1');
  await fireEvent.press(opens[1]!);
  expect(String((router.push as jest.Mock).mock.calls.at(-1)?.[0])).toBe('/center/c-p');
});

// --- What a press does, said before it (#5) -------------------------------------------------

describe('the marks on the dive detail (#5)', () => {
  const marks = (node: Parameters<typeof within>[0], id: string) =>
    within(node).queryAllByTestId(id, { includeHiddenElements: true });
  /** A control's style as held down: the `Pressable` element itself carries the callback. */
  const held = async (t: RenderResult, label: string) => {
    // Hold it the way a thumb does, then read the style React Native resolved for the held state.
    await fireEvent(findControl(t, label)!, 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    return StyleSheet.flatten(findControl(t, label)!.props.style as never) as Record<string, unknown>;
  };
  const withSite = <T,>(run: () => Promise<T>) => async () => {
    (useDiveSite as jest.Mock).mockReturnValue({ id: 's1', name: 'Blue Hole', latitude: 43.0378, longitude: 16.1489 } as DiveSite);
    try {
      return await run();
    } finally {
      (useDiveSite as jest.Mock).mockReturnValue(null);
    }
  };
  const paired = dive({ id: 'd1', siteId: 's1', siteName: 'Blue Hole', centerId: 'c-p', centerName: 'Ponorka', maxDepthM: 20 });

  it('ends a paired Site row and Centre row in ›', async () => {
    const t = await renderDetailTree(paired);
    for (const name of ['Blue Hole', 'Ponorka']) {
      expect(marks(findControl(t, `Open ${name}`)!, 'row-mark-page')).toHaveLength(1);
    }
  });

  // `detailRow` spreads its children apart (space-between): with the label, the value and the › as
  // three children the value landed mid-row (seen on the simulator). The value and its › travel
  // together in one trailing group, the › last, so the value stays at the trailing edge.
  it('keeps a paired row’s value trailing, the › after it in one group', async () => {
    const styles = makeStyles('light');
    const t = await renderDetailTree(paired);
    for (const name of ['Blue Hole', 'Ponorka']) {
      const row = findControl(t, `Open ${name}`)!;
      expect(`${name}: ${String(row.children.length)}`).toBe(`${name}: 2`);
      const end = row.children[1] as typeof row;
      expect(`${name}: ${String(StyleSheet.flatten(end.props.style as never)?.flexDirection)}`).toBe(`${name}: row`);
      const box = end.children[end.children.length - 1] as typeof row;
      expect([box.props.style].flat(5)).toContain(styles.detailRowMark);
      expect(marks(box, 'row-mark-page')).toHaveLength(1);
      expect(within(end).queryByText(name)).not.toBeNull();
    }
  });

  it('gives a hand-typed site no ›', async () => {
    const t = await renderDetailTree(dive({ id: 'd2', siteId: null, siteName: 'Kotelna' }));
    expect(textIn(t)).toContain('Kotelna');
    expect(findControl(t, 'Open Kotelna')).toBeUndefined();
    expect(marks(t.root!, 'row-mark-page')).toHaveLength(0);
  });

  it('ends Show on map and Fill in what’s missing in ›', withSite(async () => {
    const t = await renderDetailTree(dive({ id: 'd3', date: todayCalendarDate(), siteId: 's1', siteName: 'Blue Hole' }));
    expect(marks(findControl(t, 'Show on map')!, 'row-mark-page')).toHaveLength(1);
    const fill = t.root!.queryAll(
      (n) => n.props?.accessibilityRole === 'button' && String(n.props?.accessibilityLabel).startsWith('Fill in what’s missing'),
    )[0]!;
    expect(marks(fill, 'row-mark-page')).toHaveLength(1);
  }));

  it('leaves facts and computed rows unmarked', async () => {
    const t = await renderDetailTree({ ...diveWithGas, salinity: 'salt' });
    const lines = textIn(t);
    for (const label of ['Salinity', 'Max depth', 'Gas used']) expect(lines).toContain(label);
    expect(marks(t.root!, 'row-mark-page')).toHaveLength(0);
    expect(marks(t.root!, 'row-mark-out')).toHaveLength(0);
    expect(marks(t.root!, 'row-mark-fold')).toHaveLength(0);
  });

  it('fills a held row with surface, a held card with border, and dims a held glyph', withSite(async () => {
    const t = await renderDetailTree(paired);
    expect((await held(t, 'Open Blue Hole')).backgroundColor).toBe(themeFor('light').surface);
    expect((await held(t, 'Show on map')).backgroundColor).toBe(themeFor('light').border);
    expect((await held(t, 'Edit')).opacity).toBe(0.7);
    expect((await held(t, 'More actions')).opacity).toBe(0.7);
  }));

  // A sheet's actions are cards on `sheetItem`, which is `surface` in dark: a row's `surface` fill
  // would not show there, so every sheet action fills `border` — the ⋯ sheet's, and its Cancel.
  it('fills a held sheet action with border', async () => {
    const t = await renderDetailTree(paired);
    await pressControl(t, 'More actions');
    for (const label of ['Add profile from a file', 'Delete dive', 'Cancel']) {
      expect([label, heldStyleOf(findControl(t, label)!).backgroundColor]).toEqual([label, themeFor('light').border]);
    }
  });
});

/**
 * **Every row on the dive detail is one height, the ones you can press and the ones you read**
 * (issue #3, the owner's call on PR #20: the canvas's uniform 48).
 *
 * M3k gave the *Site* and *Centre* rows §0.5's floor and left the facts dense, and #3 first kept
 * a difference at 64 against 48. On the simulator the taller rows read as uneven spacing rather
 * than as a cue, so the owner took the canvas's one height; what says a row opens a page is,
 * since #5, the › after its value, not a height. The rows that navigate still clear the floor — at 48 the
 * floor IS the row — and `styles.test.ts`'s sweep over every `Pressable` is what keeps them there.
 *
 * Asked of what each row RESOLVES to (`StyleSheet.flatten`, the merge React Native itself makes
 * on the way to the view) over one render holding both populations, so a style composed onto the
 * pressable row alone — a height, a different alignment — is red here however it is spelled.
 */
it('gives a row that navigates the same 48, centred, as a row a diver only reads', async () => {
  const styles = makeStyles('light');
  const d = dive({ siteId: 's1', siteName: 'Blue Hole', centerId: 'c-p', centerName: 'Ponorka', buddy: 'Jana' });
  const t = await renderDetailTree(d);
  const entries = (n: { props?: { style?: unknown } }) => [n.props?.style].flat(3).filter(Boolean);
  const rows = t.root?.queryAll((n) => entries(n).includes(styles.detailRow)) ?? [];
  const opens = (n: { props?: { accessibilityLabel?: unknown } }) =>
    typeof n.props?.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Open ');
  const resolved = (n: { props: { style?: unknown } }) => {
    const { minHeight, alignItems } = StyleSheet.flatten(n.props.style as never) as Record<string, unknown>;
    return { minHeight, alignItems };
  };

  const navigating = rows.filter(opens);
  const reading = rows.filter((n) => !opens(n));
  // Both populations are on this tree, or the comparison below is about an empty set.
  expect(navigating).toHaveLength(2);
  expect(reading.length).toBeGreaterThan(0);

  for (const row of [...navigating, ...reading]) {
    expect(resolved(row)).toEqual({ minHeight: 48, alignItems: 'center' });
  }
});


// ---------------------------------------------------------------------------------------
// Czech (M3h) — §4.1's "one deliberate exception, until i18next", discharged
// ---------------------------------------------------------------------------------------
//
// Until this milestone `format/display.ts` spoke Czech and this screen did not, so a Czech
// diver read *Vstup: Břeh* — a Czech value under an English label. What closes it is that the
// labels are keys (`field.*`, src/i18n) shared with the dive form, so the word a diver types
// into and the word they read back cannot be two words.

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
   * **Every cluster heading and every row label a full dive draws**, asserted as words rather
   * than as "the key resolved": a label left as a literal on this screen would still render,
   * would still be a perfectly good English word, and would fail nothing at all in English.
   */
  it('labels its rows and clusters in Czech, values and all', async () => {
    const said = await renderDetail(
      dive({
        date: '2026-08-16',
        timeIn: '09:30',
        durationMin: 47,
        maxDepthM: 41.2,
        avgDepthM: 18,
        siteName: 'Vis',
        centerName: 'Ponorka',
        entry: 'shore',
        salinity: 'salt',
        waterBody: 'ocean',
        waterTempC: 21,
        visibility: 'high',
        waves: 1,
        current: 2,
        surge: 0,
        weather: 'sunny',
        suit: 'wet',
        suitThicknessMm: 5,
        weightsKg: 6,
        weightsFeel: 'good',
        buddy: 'Jana',
        rating: 4,
        tanks: [tank()],
      }),
    );

    // The clusters (§0.6), in the order the screen draws them.
    expect(said).toContain('Datum a čas');
    expect(said).toContain('Lokalita a centrum');
    expect(said).toContain('Hloubka a doba');
    expect(said).toContain('Podmínky');
    expect(said).toContain('Plyn a láhve');
    expect(said).toContain('Vybavení a lidé');
    expect(said).toContain('Poznámky');

    // The rows — the set §4.1 named as duplicated across this screen and the form.
    expect(said).toContain('Datum');
    expect(said).toContain('Čas vstupu');
    expect(said).toContain('Čas výstupu');
    expect(said).toContain('Lokalita');
    expect(said).toContain('Centrum');
    expect(said).toContain('Vstup');
    expect(said).toContain('Slanost');
    expect(said).toContain('Vodní plocha');
    expect(said).toContain('Max. hloubka');
    expect(said).toContain('Prům. hloubka');
    expect(said).toContain('Doba ponoru');
    expect(said).toContain('Teplota vody');
    expect(said).toContain('Viditelnost');
    expect(said).toContain('Vlny');
    expect(said).toContain('Proud');
    expect(said).toContain('Vlnobití');
    expect(said).toContain('Počasí');
    expect(said).toContain('Oblek');
    // The thickness rides on the suit's tile since issue #6 (*Mokrý · 5 mm*), not on a row of its own.
    expect(said).toContain(' · 5 mm');
    expect(said).toContain('Zátěž');
    expect(said).toContain('Vyvážení');
    expect(said).toContain('Buddy');
    expect(said).toContain('Hodnocení');
    expect(said).toContain('Láhev');
    expect(said).toContain('Plyn');
    expect(said).toContain('Tlak');
    expect(said).toContain('12 l ocel · 232 bar');
    expect(said).toContain('EAN32');

    // And no English label survived beside them. Named individually rather than swept, because
    // a sweep for "any ASCII word" would trip over MOD, RMV, O₂ and a buddy called Jana.
    expect(said).not.toContain('Max depth');
    expect(said).not.toContain('Water temp');
    expect(said).not.toContain('Conditions');
    expect(said).not.toContain('Gas & cylinders');
    expect(said).not.toContain('Cylinder');
  });

  /** The values were already Czech before this milestone (M3g moved `format/display.ts`); what
   * this pins is that the labels caught up, so no row reads a Czech word under an English one. */
  it('reads a value and its label in one language', async () => {
    const said = await renderDetail(dive({ entry: 'shore', salinity: 'fresh', suit: 'semidry' }));
    expect(said).toContain('Vstup');
    expect(said).toContain('Břeh');
    expect(said).toContain('Slanost');
    expect(said).toContain('Sladká');
    expect(said).toContain('Oblek');
    expect(said).toContain('Polosuchý');
  });

  /** The screen's own chrome: the way out, the actions, and the record's sheet behind ⋯. */
  it('names its way out and its actions in Czech, the sheet behind ⋯ included', async () => {
    (useDiveSite as jest.Mock).mockReturnValue({ id: 'blue', name: 'Blue Hole', latitude: 43.0378, longitude: 16.1489 } as DiveSite);
    const t = await renderDetailTree(dive({ date: todayCalendarDate(), siteId: 'blue' }));
    (useDiveSite as jest.Mock).mockReturnValue(null);
    expect(textIn(t)).toContain('‹ Zpět');
    expect(textIn(t)).toContain('Upravit');
    expect(textIn(t)).toContain('Doplnit, co chybí');
    expect(textIn(t)).toContain('Zobrazit na mapě');
    await pressControl(t, 'Další akce');
    expect(textIn(t)).toContain('Smazat ponor');
    expect(textIn(t)).toContain('zeptá se · nejde vzít zpět');
    expect(textIn(t)).toContain('Zrušit');
  });

  /** Each cylinder's cluster is headed by its role, and a cylinder with none by its number. */
  it('heads each cylinder by its role in Czech, and numbers one with no role', async () => {
    const said = await renderDetail(
      dive({ tanks: [tank({ role: 'back' }), tank({ role: 'deco', sizeL: 7 }), tank({ role: null, sizeL: 10 })] }),
    );
    expect(said).toContain('Hlavní');
    expect(said).toContain('Deko');
    expect(said).toContain('Láhev 3');
  });

  it('says a dive it cannot find is not there, in Czech', async () => {
    expect(await renderDetailFor('nope')).toContain('Ponor nenalezen.');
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
    const t = await renderDetailTree(dive({ maxDepthM: 41.2 }));
    expect(textIn(t)).toContain('Max depth');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Max. hloubka');
    expect(textIn(t)).not.toContain('Max depth');
  });
});

// ------------------------------------------------------------------------------------------
// Issue #3: the screen brought to the owner's design canvas (screens 03 and 14).
//
// What the canvas draws, and what each test below holds the screen to: a compact hero with the dive
// number on its own line, a "Show on map" card carrying the site's position, rows of one height
// with a hairline on each, a muted `=` in a fixed slot, and the record's own actions behind ⋯
// rather than at the end of the content. DESIGN.md §0.6 and §10 record what changed and where the
// screen deliberately does not follow the drawing.
// ------------------------------------------------------------------------------------------

describe('brought to the design canvas', () => {
  /** Every style a node wears, merged the way React Native merges an array. */
  const worn = (node: { props: { style?: unknown } } | null | undefined): Record<string, unknown> =>
    Object.assign({}, ...[node?.props.style].flat(5).filter(Boolean));

  /** The row a label sits in: the label's own parent, which is the row's View or Pressable. */
  const rowOf = (screen: RenderResult, label: string) => {
    // The label's own row: its parent, or — for a depth row, whose label leads with a figure glyph
    // since issue #6, or a computed row, whose label is followed by #46's ⓘ — the parent of that
    // label unit.
    const sheet = makeStyles('light');
    let row = textNode(screen, label)?.parent;
    const units = [sheet.detailLabelLed, sheet.detailLabelInfo];
    if (row && [row.props.style].flat(3).some((style) => units.includes(style))) row = row.parent;
    if (!row) throw new Error(`no row labelled ${label}`);
    return row;
  };

  const placed = dive({
    id: 'placed',
    date: '2026-08-22',
    timeIn: '09:15',
    siteId: 'blue',
    siteName: 'Blue Hole',
    centerName: 'Ponorka',
    maxDepthM: 18,
    durationMin: 45,
  });

  async function renderNumbered(d: Dive, number?: number): Promise<RenderResult> {
    stubDives({ dives: [d], numbers: new Map(number === undefined ? [] : [[d.id, number]]), error: undefined });
    mockUseLocalSearchParams.mockReturnValue({ id: d.id });
    return render(<DiveDetailScreen id={d.id} />);
  }

  /** #267, board b267. What the picture itself draws is `PicturePage.test.tsx`'s. */
  describe('the site’s own picture', () => {
    const PICTURE = { file: 'blue.webp', width: 1320, height: 1152, top: 370, preview: null, kind: 'photo', year: 1930, author: 'A. Photographer', licence: 'CC BY 4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://commons.wikimedia.org/wiki/File:Blue.jpg' };
    afterEach(() => (useDiveSite as jest.Mock).mockReturnValue(null));
    const back = (tree: RenderResult) => worn(textNodesOf(tree).find((n) => n.children[0] === t('back.any')));

    it('opens the page with it and its credit, the bar’s words light on it in the light theme too', async () => {
      (useDiveSite as jest.Mock).mockReturnValue({ id: 'blue', name: 'Blue Hole', pictures: [PICTURE] });
      const tree = await renderNumbered(placed, 6);
      const lines = textIn(tree);
      expect(lines).toContain('1930 · A. Photographer · CC BY 4.0');
      expect(lines.indexOf('1930 · A. Photographer · CC BY 4.0')).toBeLessThan(lines.indexOf('Blue Hole'));
      expect(back(tree).color).toBe(themeFor('dark').fg);
    });

    it('has neither at a site without one, and the bar its own ink', async () => {
      (useDiveSite as jest.Mock).mockReturnValue({ id: 'blue', name: 'Blue Hole', pictures: [] });
      const tree = await renderNumbered(placed, 6);
      expect(textIn(tree).join(' ')).not.toContain('CC BY');
      expect(back(tree).color).toBe(themeFor('light').fgMuted);
    });

    // Drawn without the picture first, the whole page would drop by its height a moment later.
    it('draws nothing of the dive before its site has been read, and does not call it missing', async () => {
      (useDiveSiteRead as jest.Mock).mockReturnValueOnce({ site: null, resolved: false });
      const lines = textIn(await renderNumbered(placed, 6));
      expect(lines).toEqual([t('back.any')]);
      (useDiveSiteRead as jest.Mock).mockReturnValueOnce({ site: null, resolved: false });
      expect(textIn(await renderNumbered({ ...placed, siteId: null }, 6))).toContain('Blue Hole');
    });
  });

  describe('the hero', () => {
    // At 54 points the depth leaves a name less than half the line (#267).
    it.each([
      ['beside a name whose words fit there', 'Ambassador', false],
      ['under one with a word that would break', 'Hohenwarte Eichenwäldchen', true],
    ] as const)('stands the depth %s', async (_case, siteName, under) => {
      const tree = await renderNumbered(dive({ id: 'h', siteName, maxDepthM: 32.4 }), 6);
      const stacked = tree.root!.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').detailHeroStacked));
      expect(stacked).toHaveLength(under ? 1 : 0);
      // As tall as its lines: with `flex: 0` a browser gives it no height, and the depth was drawn over the name (#267).
      const words = tree.root!.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').detailHeroMain)).at(0);
      const { flexGrow, flexBasis } = StyleSheet.flatten(words!.props.style) as ViewStyle;
      expect({ flexGrow, flexBasis }).toEqual(under ? { flexGrow: 0, flexBasis: 'auto' } : {});
    });

    it('gives the dive number a line of its own above the site, as a dive row does', async () => {
      const screen = await renderNumbered(placed, 6);
      const lines = textIn(screen);
      expect(lines).toContain('#6');
      expect(lines.indexOf('#6')).toBeLessThan(lines.indexOf('Blue Hole'));
    });

    it('says when and with whom under the site: date · time in · centre', async () => {
      const lines = textIn(await renderNumbered(placed, 6));
      expect(lines).toContain('22 Aug 2026 · 09:15 · Ponorka');
      expect(lines.indexOf('Blue Hole')).toBeLessThan(lines.indexOf('22 Aug 2026 · 09:15 · Ponorka'));
    });

    it('leaves out a time that was never recorded, with no stray separator', async () => {
      const lines = textIn(await renderNumbered(dive({ ...placed, timeIn: null }), 6));
      expect(lines).toContain('22 Aug 2026 · Ponorka');
    });

    it('draws no number line for a dive that has no number', async () => {
      const lines = textIn(await renderNumbered(placed));
      expect(lines.filter((line) => line.startsWith('#'))).toEqual([]);
    });

    it('sets the site at 28 on a 30 line (#267)', async () => {
      const screen = await renderNumbered(placed, 6);
      const site = worn(textNode(screen, 'Blue Hole'));
      expect(site.fontSize).toBe(28);
      expect(site.lineHeight).toBe(30);
    });

    it('closes on whitespace rather than a rule', async () => {
      const screen = await renderNumbered(placed, 6);
      const hero = textNode(screen, 'Blue Hole')?.parent?.parent;
      expect(worn(hero).borderBottomWidth ?? 0).toBe(0);
      expect(worn(hero).paddingBottom).toBe(18);
    });
  });

  describe('the rows', () => {
    const full = dive({
      date: '2026-08-16',
      timeIn: '09:15',
      siteName: 'Blue Hole',
      maxDepthM: 25,
      avgDepthM: 20,
      durationMin: 45,
      waterTempC: 21,
      buddy: 'Eva',
      tanks: [tank()],
    });

    it('gives every row one 48 pt line, a hairline on its top edge, and the app’s column', async () => {
      const screen = await renderNumbered(full);
      const styles = makeStyles('light');
      const column = styles.diveRow.paddingHorizontal;
      for (const label of ['Date', 'Time out', 'Max depth', 'Duration', 'Water temp', 'Gas used', 'Buddy']) {
        const row = worn(rowOf(screen, label));
        expect([label, row.minHeight]).toEqual([label, 48]);
        expect([label, row.borderTopWidth]).toEqual([label, 1]);
        expect([label, row.borderTopColor]).toEqual([label, themeFor('light').border]);
        expect([label, row.paddingHorizontal]).toEqual([label, column]);
        expect([label, row.paddingVertical]).toEqual([label, 12]);
      }
    });

    it('starts the first cluster flush under what is above it, and every later one 22 below its rows', async () => {
      const screen = await renderNumbered(full);
      // Conditions first since issue #6 (the canvas's whole *Dive detail*): it is the cluster flush
      // under the hero, and Date & time takes the ordinary 22 below it.
      const headers = [t('group.conditions'), t('group.dateTime'), t('group.depthDuration'), t('group.gas')].map(
        (title) => worn(textNode(screen, title)?.parent),
      );
      expect(headers.map((header) => header.paddingTop)).toEqual([0, 22, 22, 22]);
      expect(new Set(headers.map((header) => header.paddingBottom))).toEqual(new Set([6]));
    });

    // The first cluster sits flush only under something that closes on its own air — the hero
    // or a card. Under the `Imported from` row it takes the ordinary 22, or its label would read
    // as that row's caption.
    it('gives the first cluster its 22 back when the Imported from row is above it', async () => {
      const screen = await renderNumbered(dive({ ...full, importSource: suuntoJsonImporter.source, importDevice: 'Suunto D5' }));
      expect(worn(textNode(screen, t('group.dateTime'))?.parent).paddingTop).toBe(22);
    });

    it('gives the computed mark a 14 pt slot of its own', async () => {
      const screen = await renderNumbered(full);
      const marks = textNodesOf(screen).filter((n) => n.children[0] === '=');
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) expect(worn(mark).width).toBe(14);
    });
  });

  describe('the map card', () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    afterEach(() => openURL.mockClear());

    // The dive's site row, as `useDiveSite` would hand it over — only the fields the map reads. A
    // dive's place is its site since #39, so the card shows the site's position and opens the map
    // on the site's mark.
    const blueRow = (over: Partial<DiveSite> = {}) =>
      ({ id: 'blue', name: 'Blue Hole', latitude: 43.0378, longitude: 16.1489, ...over }) as DiveSite;
    beforeEach(() => (useDiveSite as jest.Mock).mockReturnValue(blueRow()));
    afterEach(() => (useDiveSite as jest.Mock).mockReturnValue(null));

    it('carries the site’s position under "Show on map", with no GPS row', async () => {
      const lines = textIn(await renderNumbered(placed, 6));
      expect(useDiveSite).toHaveBeenLastCalledWith('blue');
      expect(lines).toContain(t('detail.showOnMap'));
      expect(lines).toContain('43.03780, 16.14890');
      expect(lines).not.toContain('GPS');
    });

    // #39: "A dive whose site cannot be drawn gets no card" — and nothing in its place, since a
    // dive has no position of its own to fall back on.
    it.each([
      ['has no site', { ...placed, siteId: null }, blueRow()],
      ['is at a site this device does not hold', placed, null],
      ['is at a site with no position', placed, blueRow({ latitude: null, longitude: null })],
      ['is at a site no map can draw', placed, blueRow({ latitude: 91 })],
    ] as const)('is not drawn for a dive that %s', async (_case, d, row) => {
      (useDiveSite as jest.Mock).mockReturnValue(row);
      const lines = textIn(await renderNumbered(d, 6));
      expect(lines).not.toContain(t('detail.showOnMap'));
      expect(lines.some((line) => line.includes('16.14890'))).toBe(false);
    });

    it('sits between the hero and the first cluster', async () => {
      const lines = textIn(await renderNumbered(placed, 6));
      expect(lines.indexOf(t('detail.showOnMap'))).toBeGreaterThan(lines.indexOf('Blue Hole'));
      expect(lines.indexOf(t('detail.showOnMap'))).toBeLessThan(lines.indexOf(t('group.dateTime')));
    });

    // Issue #21: Ponor's own map, pointed at the dive — its site's mark with the sheet up — pushed
    // over this screen so Back returns here. Where the map opens and what it selects is
    // `MapScreen.test.tsx`'s.
    it('opens Ponor’s map pointed at the dive, and not the device’s maps', async () => {
      (router.push as jest.Mock).mockClear();
      const screen = await renderNumbered(placed, 6);
      await pressControl(screen, t('detail.showOnMap'));
      // `over: 'page'`: pushed over this dive's own page, so the map's link back to it goes back.
      expect(router.push).toHaveBeenCalledWith({ pathname: '/dive/[id]/map', params: { id: 'placed', over: 'page' } });
      expect(openURL).not.toHaveBeenCalled();
    });

    const plan = dive({ ...placed });

    async function renderPlan(site: DiveSite | null, logbook: Dive[] = [plan]): Promise<RenderResult> {
      (useDiveSite as jest.Mock).mockReturnValue(site);
      stubDives({ dives: logbook, numbers: new Map(), error: undefined });
      mockUseLocalSearchParams.mockReturnValue({ id: plan.id });
      const screen = await render(<DiveDetailScreen id={plan.id} />);
      (router.push as jest.Mock).mockClear();
      return screen;
    }

    // #40: a dive written before diving is an ordinary dive, so the map is focused on the dive
    // itself, pushed over its own page — there is no separate "plan → its site" case left.
    it('opens Ponor’s map pointed at a dive dated ahead, like any other dive', async () => {
      const screen = await renderPlan(blueRow());
      expect(useDiveSite).toHaveBeenLastCalledWith('blue');
      await pressControl(screen, t('detail.showOnMap'));
      expect(router.push).toHaveBeenCalledWith({ pathname: '/dive/[id]/map', params: { id: 'placed', over: 'page' } });
      expect(openURL).not.toHaveBeenCalled();
    });

    // Until #39 a plan the map could not point at opened the device's maps at the plan's own pin. A
    // plan has no pin now, so one whose site the map cannot draw has no card at all — even where
    // the diver has dived that site, since a dived site with no position is on no map either.
    it.each([
      ['is not on this device', null, [plan]],
      ['has no position', blueRow({ latitude: null, longitude: null }), [plan]],
      [
        'has no position, though the diver has dived it',
        blueRow({ latitude: null, longitude: null }),
        [plan, dive({ id: 'been', siteId: 'blue', siteName: 'Blue Hole' })],
      ],
    ] as const)('draws no card for a plan whose site %s', async (_, row, logbook) => {
      const screen = await renderPlan(row, [...logbook]);
      expect(textIn(screen)).not.toContain(t('detail.showOnMap'));
    });

    // The decision is made from what the screen already holds, so a press does nothing it would
    // have to wait for: a double tap cannot open two maps on a slow read, and nothing opens over a
    // page the diver has since gone back to (#27's second review).
    it('decides at the press, without waiting on a read', async () => {
      const screen = await renderPlan(blueRow());
      await pressControl(screen, t('detail.showOnMap'));
      // No `act` flush between the press and the assertion: the push has already happened.
      expect(router.push).toHaveBeenCalledTimes(1);
    });

    // A plan at a place typed by hand has no mark anywhere, and no position of its own since #39.
    it('draws no card for a dive dated ahead with no site', async () => {
      const screen = await renderPlan(null, [{ ...plan, siteId: null }]);
      expect(useDiveSite).toHaveBeenLastCalledWith(null);
      expect(textIn(screen)).not.toContain(t('detail.showOnMap'));
    });

    it('is a surface card, radius 12, at least 56 tall, on the app’s column', async () => {
      const screen = await renderNumbered(placed, 6);
      const card = worn(findControl(screen, t('detail.showOnMap')));
      expect(card.backgroundColor).toBe(themeFor('light').surface);
      expect(card.borderRadius).toBe(12);
      expect(card.minHeight).toBe(56);
      expect(card.marginHorizontal).toBe(makeStyles('light').diveRow.paddingHorizontal);
    });
  });

  describe('the record’s actions, behind ⋯', () => {
    it('keeps Delete off the page and puts ⋯ in the top bar', async () => {
      const screen = await renderNumbered(placed, 6);
      expect(findControl(screen, t('detail.moreActions'))).toBeDefined();
      expect(textIn(screen)).not.toContain(t('detail.deleteLabel'));
    });

    it('opens a sheet naming the dive, with Delete, what it costs, and a way out', async () => {
      const screen = await renderNumbered(placed, 6);
      await pressControl(screen, t('detail.moreActions'));
      const lines = textIn(screen);
      expect(lines).toContain('Dive #6');
      expect(lines).toContain('Blue Hole · 22 Aug 2026');
      expect(lines).toContain(t('detail.deleteLabel'));
      expect(lines).toContain(t('detail.deleteCost'));
      expect(findControl(screen, t('common.cancel'))).toBeDefined();
    });

    it('closes on Cancel without asking anything', async () => {
      const screen = await renderNumbered(placed, 6);
      await pressControl(screen, t('detail.moreActions'));
      await pressControl(screen, t('common.cancel'));
      expect(textIn(screen)).not.toContain(t('detail.deleteLabel'));
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('draws the destructive action in ink, never a hue', async () => {
      const screen = await renderNumbered(placed, 6);
      await pressControl(screen, t('detail.moreActions'));
      expect(colorOf(textNode(screen, t('detail.deleteLabel')))).toBe(themeFor('light').fg);
      expect(colorOf(textNode(screen, t('detail.deleteCost')))).toBe(themeFor('light').fgMuted);
    });

    it('stands the sheet 8 in from three edges, radius 22, over a scrim', async () => {
      const screen = await renderNumbered(placed, 6);
      await pressControl(screen, t('detail.moreActions'));
      const sheet = worn(textNode(screen, 'Dive #6')?.parent?.parent);
      expect([sheet.left, sheet.right, sheet.borderRadius]).toEqual([8, 8, 22]);
      expect(sheet.backgroundColor).toBe(themeFor('light').sheet);
    });
  });
});

// --- Issue #6: the conditions as tiles, the depth glyphs, the rating as dots ---

describe('the conditions as tiles', () => {
  const FULL = dive({
    entry: 'boat',
    waterBody: 'ocean',
    weather: 'sunny',
    waves: 1,
    visibility: 'high',
    current: 2,
    surge: 0,
    suit: 'wet',
    suitThicknessMm: 5,
    waterTempC: 19,
  });

  it('builds the tiles in the canvas’s order, each with its drawing, value and field', () => {
    const tiles = conditionTiles(FULL);
    expect(tiles.map((tile) => tile.key)).toEqual(['entry', 'waterBody', 'weather', 'waves', 'visibility', 'current', 'surge', 'suit']);
    expect(tiles.map((tile) => tile.icon)).toEqual([
      'entry.boat',
      'waterBody.ocean',
      'weather.sunny',
      'waves.1',
      'visibility',
      'current',
      'surge.none',
      'suit.wet',
    ]);
    const surge = tiles.find((tile) => tile.key === 'surge')!;
    expect(surge.value).toBe('None');
    expect(surge.label).toBe('Surge');
    // The suit carries its thickness on its own tile (the owner, 2026-11-17).
    expect(tiles.find((tile) => tile.key === 'suit')!.extra).toBe('5 mm');
  });

  it('leaves out a condition the dive does not record', () => {
    expect(conditionTiles(dive({ weather: 'rainy' })).map((tile) => tile.key)).toEqual(['weather']);
    expect(conditionTiles(dive({}))).toEqual([]);
  });

  it('shows a scale it cannot draw as its word, with no icon', () => {
    const [waves] = conditionTiles(dive({ waves: 7 }));
    expect(waves!.icon).toBeNull();
    expect(waves!.value.length).toBeGreaterThan(0);
  });

  it('keeps a thickness without a suit as a row', async () => {
    const said = await renderDetail(dive({ suitThicknessMm: 7 }));
    expect(said).toContain('Suit thickness');
    expect(conditionTiles(dive({ suitThicknessMm: 7 }))).toEqual([]);
  });

  it('draws the tiles on the screen and no longer repeats them as rows', async () => {
    const t = await renderDetailTree(FULL);
    const styles = makeStyles('light');
    const rowLabels = (t.root?.queryAll((n) => n.type === 'Text' && [n.props.style].flat(3).includes(styles.detailLabel)) ?? []).map(
      (n) => n.children.join(''),
    );
    for (const label of ['Entry', 'Water body', 'Weather', 'Waves', 'Visibility', 'Current', 'Surge', 'Suit', 'Suit thickness']) {
      expect(rowLabels).not.toContain(label);
    }
    // Eight drawings: one per tile.
    const tiles = t.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.conditionTile)) ?? [];
    expect(tiles).toHaveLength(8);
    // The water temperature, which has no drawing, is still a row of the same cluster.
    expect(rowLabels).toContain('Water temp');
  });

  it('draws no tiles and no Conditions heading for a dive without conditions', async () => {
    const said = await renderDetail(dive({}));
    expect(said).not.toContain('Conditions');
  });

  describe('On this dive (#63)', () => {
    const onThisDive = dive({
      features: ['night', 'wreck', 'training', 'cavern'] as Dive['features'],
      course: 'AOW · Deep',
      guide: 'Jana K.',
      buddy: 'Petr',
    });

    it('shows the cluster before Conditions: tiles without captions, then Course and Instructor', async () => {
      const tree = await renderDetailTree({ ...onThisDive, entry: 'boat' });
      const said = textIn(tree);
      expect(said.indexOf('On this dive')).toBeGreaterThan(-1);
      expect(said.indexOf('On this dive')).toBeLessThan(said.indexOf('Conditions'));
      const styles = makeStyles('light');
      const featureTiles = (tree.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.conditionTile)) ?? []).filter(
        (n) => ['Wreck', 'Night', 'Training'].includes(String(n.props.accessibilityLabel)),
      );
      expect(featureTiles.map((n) => n.props.accessibilityLabel)).toEqual(['Wreck', 'Night', 'Training']);
      expect(said).not.toContain('cavern');
      expect(said).not.toContain('Cavern');
      expect(said.indexOf('Training')).toBeLessThan(said.indexOf('Course'));
      expect(said.indexOf('Course')).toBeLessThan(said.indexOf('Instructor'));
      expect(said).toContain('AOW · Deep');
      // The guide moved to the cluster: Equipment & people keeps the buddy only.
      expect(said.filter((s) => s === 'Instructor')).toHaveLength(1);
      expect(said).not.toContain('Guide');
      expect(said).toContain('Buddy');
    });

    it('leaves the guide in Equipment & people, and draws no Course row, without training', async () => {
      const said = textIn(await renderDetailTree(dive({ features: ['wreck'], course: 'AOW', guide: 'Jana K.' })));
      expect(said).toContain('On this dive');
      expect(said).toContain('Guide');
      expect(said).not.toContain('Instructor');
      expect(said).not.toContain('Course');
    });

    it('shows no heading for a bare dive', async () => {
      expect(await renderDetail(dive({}))).not.toContain('On this dive');
    });

    // A member is the word it holds (#69's rule, as for a place's sets): a synced ` training` is Training.
    it('reads a stored member with spaces around it as its word', async () => {
      const said = textIn(
        await renderDetailTree(
          dive({ features: [' training', 'wreck '] as unknown as Dive['features'], course: 'AOW · Deep', guide: 'Jana K.' }),
        ),
      );
      expect(said).toContain('Wreck');
      expect(said).toContain('Training');
      expect(said).toContain('Course');
      expect(said).toContain('Instructor');
      expect(said).not.toContain('Guide');
    });

    it('puts the flush on On this dive when it is the first cluster, and not under Imported from', async () => {
      const top = (tree: RenderResult, title: string) =>
        StyleSheet.flatten(textNode(tree, title)?.parent?.props.style).paddingTop;
      const first = await renderDetailTree(dive({ features: ['wreck'] }));
      expect([top(first, 'On this dive'), top(first, 'Date & time')]).toEqual([0, 22]);
      const imported = await renderDetailTree(
        dive({ features: ['wreck'], importSource: suuntoJsonImporter.source, importDevice: 'Suunto D5' }),
      );
      expect(top(imported, 'On this dive')).toBe(22);
    });

    it('says it in Czech', async () => {
      setActiveLanguage('cs');
      const said = await renderDetail(dive({ features: ['training'], course: 'AOW', guide: 'Jana K.' }));
      await cleanup();
      setActiveLanguage('en');
      expect(said).toContain('Na tomto ponoru');
      expect(said).toContain('Kurz');
      expect(said).toContain('Instruktor');
    });
  });

  describe('the site’s altitude (#63)', () => {
    const siteAt = (altitudeM?: number | null) =>
      ({ id: 'lake', name: 'Lake Bled', altitudeM }) as unknown as DiveSite;
    afterEach(() => (useDiveSite as jest.Mock).mockReturnValue(null));

    it('puts Altitude after Site, led by one glyph, in plain value ink', async () => {
      (useDiveSite as jest.Mock).mockReturnValue(siteAt(525));
      const tree = await renderDetailTree(dive({ siteId: 'lake', siteName: 'Lake Bled' }));
      const said = textIn(tree);
      expect(said).toContain('525 m');
      expect(said.indexOf('Altitude')).toBeGreaterThan(said.indexOf('Site'));
      const styles = makeStyles('light');
      const row = tree.root
        ?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.detailRow))
        .find((r) => r.queryAll((n) => n.type === 'Text').some((n) => n.children.join('') === 'Altitude'));
      expect(row?.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
      expect([textNode(tree, '525 m')?.props.style].flat(3)).toContain(styles.detailValue);
      expect(markOf(tree, '525 m')).toBeNull();
    });

    it.each([299, undefined, null])('shows no row for %s', async (altitude) => {
      (useDiveSite as jest.Mock).mockReturnValue(siteAt(altitude as number | undefined));
      expect(await renderDetail(dive({ siteId: 'lake', siteName: 'Lake Bled' }))).not.toContain('Altitude');
    });

    it('reads in feet when imperial', async () => {
      (useDiveSite as jest.Mock).mockReturnValue(siteAt(525));
      mockUseUnitSystem.mockReturnValue('imperial');
      const said = await renderDetail(dive({ siteId: 'lake', siteName: 'Lake Bled' }));
      mockUseUnitSystem.mockReturnValue('metric');
      expect(said).toContain('1722 ft');
    });

    it('says it in Czech', async () => {
      (useDiveSite as jest.Mock).mockReturnValue(siteAt(525));
      setActiveLanguage('cs');
      const said = await renderDetail(dive({ siteId: 'lake', siteName: 'Lake Bled' }));
      await cleanup();
      setActiveLanguage('en');
      expect(said).toContain('Nadmořská výška');
    });
  });

  it('leads the max and average depth rows with their glyphs', async () => {
    const t = await renderDetailTree(dive({ maxDepthM: 28.4, avgDepthM: 17.6, durationMin: 47 }));
    const styles = makeStyles('light');
    const rowOf = (label: string) =>
      t.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.detailRow)).find((row) =>
        row.queryAll((n) => n.type === 'Text').some((n) => n.children.join('') === label),
      );
    expect(rowOf('Max depth')?.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
    expect(rowOf('Avg depth')?.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
    expect(rowOf('Duration')?.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(0);
  });

  // Final review, Important #4: a rating outside the scale (§10 keeps the column unclamped) must not
  // be dressed as five filled dots — `RatingDots` refuses to let dots stand in for a number that is
  // not on the scale — so it keeps the figure, as a scale level out of range keeps its word.
  it('prints a rating outside the scale as its figure, not as five dots', async () => {
    const t = await renderDetailTree(dive({ rating: 9 }));
    const styles = makeStyles('light');
    expect(t.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.ratingDot)) ?? []).toHaveLength(0);
    expect(textIn(t)).toContain('9 / 5');
  });

  it('draws the rating as the five dots the list and the form use, four filled for a 4', async () => {
    const t = await renderDetailTree(dive({ rating: 4 }));
    const styles = makeStyles('light');
    const dots = t.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.ratingDot)) ?? [];
    expect(dots).toHaveLength(5);
    expect(dots.filter((n) => [n.props.style].flat(3).includes(styles.ratingDotFilled))).toHaveLength(4);
    expect(textIn(t)).not.toContain('4 / 5');
  });
});

// --- Issue #25: a computer's profile for a dive logged by hand, the way in ---
//
// ⋯ offers *Add profile from a file* above *Delete dive* while the dive has no profile. It picks one
// file, reads it, checks the file's identity, and only then opens the *Add profile* page — every
// refusal is an alert that writes nothing (spec §1, §5).
describe('Add profile from a file', () => {
  const HAND = dive({ id: 'target', date: '2026-11-29', timeIn: '10:30', siteName: 'Blue Hole' });
  const HELD = dive({ id: 'd47', date: '2026-11-28', siteName: 'Vrak Teti — jižní ostroh' });
  const IMPORTED = { importId: 'EA1234:2026-11-29T10:30:00', dive: { date: '2026-11-29' } } as unknown as ImportedDive;
  const FILE = { name: 'Suunto-2026-11-29.json', bytes: new Uint8Array([123, 125]) };
  const ADD = 'Add profile from a file';

  beforeEach(() => {
    mockPickImportFile.mockResolvedValue(FILE);
    mockReadImportFile.mockReturnValue({ kind: 'read', source: 'suunto-app-json', label: 'Suunto', imported: IMPORTED });
    mockCheckIdentity.mockResolvedValue({ ok: true, same: false });
  });

  async function renderHand(): Promise<RenderResult> {
    stubDives({ dives: [HELD, HAND], numbers: new Map([['d47', 47], ['target', 131]]), error: undefined });
    mockUseLocalSearchParams.mockReturnValue({ id: 'target' });
    return render(<DiveDetailScreen />);
  }

  /** iOS has finished fading the sheet out (see the `Modal` mock at the top of this file). */
  async function finishSheetDismissal() {
    await act(async () => {
      jest.requireMock('react-native/Libraries/Modal/Modal').finishDismissals();
    });
  }

  /** ⋯, then the action, then the sheet's fade ends — the whole way to the picker and past it. */
  async function addProfileFrom(screen: RenderResult) {
    await pressControl(screen, 'More actions');
    await pressControl(screen, ADD);
    await finishSheetDismissal();
  }

  /** The one notice raised, as `notify` was handed it. */
  function notice(): { title: string; body: string; okLabel: string; action?: { label: string; onPress: () => void } } {
    expect(mockNotify).toHaveBeenCalledTimes(1);
    return mockNotify.mock.calls[0][0];
  }

  it('offers it above Delete dive on a dive with no profile, naming the formats it reads', async () => {
    const screen = await renderHand();
    expect(textIn(screen)).not.toContain(ADD);
    await pressControl(screen, 'More actions');
    const lines = textIn(screen);
    expect(lines).toContain(ADD);
    expect(lines).toContain('a dive computer’s export · Suunto JSON');
    expect(lines.indexOf(ADD)).toBeLessThan(lines.indexOf('Delete dive'));
    expect(colorOf(textNode(screen, ADD))).toBe(themeFor('light').fg);
    // A screen reader hears what it reads, as it hears what Delete costs.
    expect(findControl(screen, ADD)?.props.accessibilityHint).toBe('a dive computer’s export · Suunto JSON');
  });

  it('does not offer it on a dive that already has a profile', async () => {
    stubSamples(FIXTURE);
    const screen = await renderHand();
    await pressControl(screen, 'More actions');
    expect(textIn(screen)).not.toContain(ADD);
    expect(textIn(screen)).toContain('Delete dive');
  });

  // `samples: null` also means "not read yet" and "the read failed": neither is "no profile".
  it.each([
    ['before the profile read has answered', { samples: null, resolved: false, error: undefined }],
    ['when the profile read failed', { samples: null, resolved: true, error: new Error('read failed') }],
  ])('does not offer it %s', async (_case, state) => {
    mockUseDiveSamples.mockImplementation(() => ({ ...state }));
    const screen = await renderHand();
    await pressControl(screen, 'More actions');
    expect(textIn(screen)).not.toContain(ADD);
    expect(textIn(screen)).toContain('Delete dive');
  });

  // The canvas: "destructive last, hairline above" — drawn once something stands above Delete.
  it('puts a hairline between it and Delete, and none when Delete stands alone', async () => {
    const styles = makeStyles('light');
    const hairlines = (screen: RenderResult) =>
      screen.root?.queryAll((n) => n.type === 'View' && [n.props.style].flat(3).includes(styles.recordSheetDivider)) ?? [];
    const screen = await renderHand();
    await pressControl(screen, 'More actions');
    expect(hairlines(screen)).toHaveLength(1);
    expect(styles.recordSheetDivider.backgroundColor).toBe(themeFor('light').border);

    await cleanup();
    stubSamples(FIXTURE);
    const withProfile = await renderHand();
    await pressControl(withProfile, 'More actions');
    expect(hairlines(withProfile)).toHaveLength(0);
  });

  it('closes the sheet and waits for it to leave before opening the picker', async () => {
    const screen = await renderHand();
    await pressControl(screen, 'More actions');
    await pressControl(screen, ADD);
    expect(textIn(screen)).not.toContain(ADD);
    expect(mockPickImportFile).not.toHaveBeenCalled();
    await finishSheetDismissal();
    expect(mockPickImportFile).toHaveBeenCalledTimes(1);
  });

  // A press of Add leaves the picker waiting for the sheet's fade. Reopened before the fade ends
  // and then closed some other way, the sheet must not open the picker when that close ends.
  it('opens no picker when the sheet is reopened during its fade and then cancelled', async () => {
    const screen = await renderHand();
    await pressControl(screen, 'More actions');
    await pressControl(screen, ADD);
    await pressControl(screen, 'More actions');
    await pressControl(screen, 'Cancel');
    await finishSheetDismissal();
    expect(mockPickImportFile).not.toHaveBeenCalled();

    // And the action itself still works afterwards.
    await addProfileFrom(screen);
    expect(mockPickImportFile).toHaveBeenCalledTimes(1);
  });

  it('reads the picked file, checks its identity on this dive, and opens the Add profile page', async () => {
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(mockReadImportFile).toHaveBeenCalledWith(FILE.bytes);
    expect(mockCheckIdentity).toHaveBeenCalledWith(db, 'target', 'suunto-app-json', IMPORTED.importId);
    expect(mockOpenAddProfile).toHaveBeenCalledWith({
      diveId: 'target',
      source: 'suunto-app-json',
      label: 'Suunto',
      fileName: FILE.name,
      imported: IMPORTED,
      same: false,
    });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  // §5: a file whose identity is this dive's own only completes its profile; the page needs to know.
  it('tells the page when the file is the one this dive already came from', async () => {
    mockCheckIdentity.mockResolvedValue({ ok: true, same: true });
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(mockOpenAddProfile).toHaveBeenCalledWith(expect.objectContaining({ same: true }));
  });

  it('does nothing when the picker is backed out of', async () => {
    mockPickImportFile.mockResolvedValue('cancelled');
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(mockReadImportFile).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('says so when the device has no file picker', async () => {
    mockPickImportFile.mockResolvedValue('unavailable');
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body, okLabel, action } = notice();
    expect([title, body, okLabel]).toEqual([ADD, 'No file picker is available on this device.', 'OK']);
    expect(action).toBeUndefined();
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('refuses a file that is not a dive computer export', async () => {
    mockReadImportFile.mockReturnValue({ kind: 'unrecognised' });
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body } = notice();
    expect(title).toBe('Not a dive computer export');
    expect(body).toBe('Ponor reads the JSON a Suunto app exports. Check you picked the right file.');
    expect(mockCheckIdentity).not.toHaveBeenCalled();
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('refuses an export it cannot read', async () => {
    mockReadImportFile.mockReturnValue({ kind: 'unreadable' });
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body } = notice();
    expect(title).toBe("Couldn't read this file");
    expect(body).toBe('The file may be damaged. Nothing was saved.');
    expect(mockCheckIdentity).not.toHaveBeenCalled();
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  // A well-formed file that holds several dives is not damaged; it belongs to the import on
  // Settings' *Account & data* page (#163), where the sentence sends the diver.
  it('says a file holding several dives goes in through Settings, not that it is damaged', async () => {
    mockReadImportFile.mockReturnValue({ kind: 'notOne', count: 3 });
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body } = notice();
    expect(title).toBe('This file holds 3 dives');
    expect(body).toBe(
      'A file with several dives goes in through Settings › Account & data, where each becomes a dive of its own. Nothing was saved.',
    );
    expect(mockCheckIdentity).not.toHaveBeenCalled();
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('says a file holding no dive holds none', async () => {
    mockReadImportFile.mockReturnValue({ kind: 'notOne', count: 0 });
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body } = notice();
    expect([title, body]).toEqual(['This file holds no dive', 'Nothing was saved.']);
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  // `pickImportFile` rejects when the chosen file's bytes fail to read (platform/pickImportFiles.ts).
  it('says it could not read the file when its bytes do not arrive, and stays usable', async () => {
    mockPickImportFile.mockRejectedValueOnce(new Error('read failed'));
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(notice().title).toBe("Couldn't read this file");
    await addProfileFrom(screen);
    expect(mockPickImportFile).toHaveBeenCalledTimes(2);
    expect(mockOpenAddProfile).toHaveBeenCalledTimes(1);
  });

  it('refuses a file already on dive #47, naming its date and site, with a way to open it', async () => {
    mockCheckIdentity.mockResolvedValue({ ok: false, refusal: { kind: 'heldBy', diveId: 'd47' } });
    const screen = await renderHand();
    await addProfileFrom(screen);
    const { title, body, action } = notice();
    expect(title).toBe('This profile is already on dive #47');
    expect(body).toBe('28 Nov 2026 · Vrak Teti — jižní ostroh. If that dive is a duplicate, delete it and try again.');
    expect(action?.label).toBe('Show dive #47');
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
    action?.onPress();
    expect(mockPush).toHaveBeenCalledWith('/dive/d47');
  });

  it('refuses a file other than the one this dive was imported from', async () => {
    mockCheckIdentity.mockResolvedValue({ ok: false, refusal: { kind: 'otherFile' } });
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(notice().title).toBe('This dive came from another file');
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('opens nothing for a dive deleted meanwhile', async () => {
    mockCheckIdentity.mockResolvedValue({ ok: false, refusal: { kind: 'gone' } });
    const screen = await renderHand();
    await addProfileFrom(screen);
    expect(notice().title).toBe('This dive was deleted');
    expect(mockOpenAddProfile).not.toHaveBeenCalled();
  });

  it('refuses a second press while a file is being picked', async () => {
    let answer: (picked: typeof FILE) => void = () => {};
    mockPickImportFile.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const screen = await renderHand();
    await addProfileFrom(screen);
    await addProfileFrom(screen);
    expect(mockPickImportFile).toHaveBeenCalledTimes(1);
    await act(async () => answer(FILE));
    expect(mockOpenAddProfile).toHaveBeenCalledTimes(1);
  });
});

// Issue #46: every computed row opens a sheet that works its figure out with this dive's own
// numbers; the whole row is the target, and the ⓘ after its label is the only cue.
describe('a computed figure, explained', () => {
  const earlier = () => dive({ id: 'earlier', date: '2026-11-30', timeIn: '07:50', durationMin: 44 });
  const target = (over: Partial<Dive> = {}) =>
    dive({
      id: 'target', date: '2026-11-30', timeIn: '10:05', durationMin: 47, maxDepthM: 24.6, avgDepthM: 14.2,
      tanks: [tank({ role: 'back', startBar: 200, endBar: 60 })], ...over,
    });

  async function show(main: Dive) {
    stubDives({ dives: [main, earlier()], numbers: new Map([['target', 129], ['earlier', 128]]), error: undefined });
    mockUseLocalSearchParams.mockReturnValue({ id: main.id });
    return render(<DiveDetailScreen id={main.id} />);
  }

  const press = async (t: RenderResult, name: string) => {
    await act(async () => {
      fireEvent.press(t.getByRole('button', { name }));
    });
  };

  it('makes each computed row a button that opens its working', async () => {
    const t = await show(target());
    const rows: [string, string][] = [
      ['Time out: 10:52', '10:05 + 47 min = 10:52'],
      ['Surface interval: 1 h 31 min', '10:05 − 08:34 = 1 h 31 min'],
      ['Gas used: 1680 l', '140 bar × 12 l = 1680 l'],
      ['RMV: 14.8 l/min', '1680 ÷ 2.42 ÷ 47 = 14.8 l/min'],
      ['N₂: 68 %', '100 − 32 − 0 = 68 %'],
      ['MOD: 33.8 m', '(4.38 − 1) × 10 = 33.8 m'],
    ];
    for (const [row, result] of rows) {
      await press(t, row);
      expect(t.getByText(result)).toBeTruthy();
      await press(t, 'Close');
    }
  });

  it('names the previous dive by its number', async () => {
    const t = await show(target());
    await press(t, 'Surface interval: 1 h 31 min');
    expect(t.getByText('dive #128 surfaced · 07:50 + 44 min')).toBeTruthy();
  });

  it('carries ≈ through an assumed size and says where it came from', async () => {
    (useDiveSite as jest.Mock).mockReturnValue({ id: 'vis', name: 'Vrak Teti', country: 'HR' } as DiveSite);
    const assumed = tank({ role: 'back', startBar: 200, endBar: 60, sizeBasis: 'assumed' });
    const t = await show(target({ siteId: 'vis', tanks: [assumed] }));
    await press(t, 'RMV: about 14.8 l/min');
    expect(t.getByText('1680 ÷ 2.42 ÷ 47 ≈ 14.8 l/min')).toBeTruthy();
    expect(t.getByText(/usual in Croatia/)).toBeTruthy();
    (useDiveSite as jest.Mock).mockReturnValue(null);
  });

  // Review of #108: before #46 VoiceOver read a plain row's `≈` Text; a pressable row announces
  // its own label, so the label has to say it, or an assumed figure is heard as an exact one.
  it('tells a screen reader that a figure on an assumed size is approximate', async () => {
    const assumed = tank({ role: 'back', startBar: 200, endBar: 60, sizeBasis: 'assumed' });
    const t = await show(target({ tanks: [assumed] }));
    expect(t.getByRole('button', { name: 'Gas used: about 1680 l' })).toBeTruthy();
    expect(t.getByRole('button', { name: 'RMV: about 14.8 l/min' })).toBeTruthy();
    expect(t.getByRole('button', { name: 'Time out: 10:52' })).toBeTruthy();
  });

  it('gives each cylinder’s MOD its own working', async () => {
    const t = await show(
      target({ tanks: [tank({ role: 'back', o2Pct: 21 }), tank({ role: 'deco', sizeL: 7, o2Pct: 50, startBar: 200, endBar: 150 })] }),
    );
    await press(t, 'MOD: 56.7 m');
    expect(t.getByText('(6.67 − 1) × 10 = 56.7 m')).toBeTruthy();
    await press(t, 'Close');
    await press(t, 'MOD: 18.0 m');
    expect(t.getByText('(2.80 − 1) × 10 = 18.0 m')).toBeTruthy();
  });

  it('leaves a row that is not computed alone', async () => {
    const t = await show(target({ waterTempC: 19 }));
    expect(t.queryByRole('button', { name: /^Water temp/ })).toBeNull();
    expect(t.queryByRole('button', { name: /^Duration/ })).toBeNull();
  });
});

describe('two columns (#143)', () => {
  const windowed = useWindowLayout as jest.Mock;
  const pane = (width: number) => windowed.mockReturnValue({ wide: true, rail: 'full', pane: width });
  const styles = makeStyles('light');
  const wearing = (t: RenderResult, style: unknown) =>
    t.root?.queryAll((n) => [n.props?.style].flat(5).includes(style as never)) ?? [];
  /** The cluster labels a column holds, top to bottom. */
  const labels = (column: { queryAll: (by: (n: never) => boolean) => { children: unknown[] }[] }) =>
    column
      .queryAll(((n: { type: string; props: Record<string, unknown> }) => n.type === 'Text' && [n.props.style].flat(5).includes(styles.detailClusterTitle as never)) as never)
      .map((n) => n.children.join(''));

  /** A dive with something in every group the page can draw. */
  const FULL = dive({
    id: 'full',
    timeIn: '09:42',
    durationMin: 47,
    siteName: 'Kotelna',
    centerName: 'Nautica',
    maxDepthM: 28.4,
    avgDepthM: 16.7,
    features: ['wreck'],
    entry: 'boat',
    waterTempC: 19,
    tanks: [tank()],
    suit: 'wet',
    weightsKg: 6,
    buddy: 'Jana',
    rating: 4,
    notes: 'A quiet morning.',
    importDevice: 'Suunto D5',
  });

  afterEach(() => {
    windowed.mockReturnValue({ wide: false, rail: 'none', pane: 393 });
  });

  it('splits the same groups, and nothing is added or left out', async () => {
    const one = textIn(await renderDetailTree(FULL));
    pane(880);
    const t = await renderDetailTree(FULL);
    const columns = wearing(t, styles.detailColumn);
    expect(columns.map((column) => labels(column as never))).toEqual([
      ['On this dive', 'Conditions', 'Site & centre', 'Notes'],
      ['Date & time', 'Depth & duration', 'Gas & cylinders', 'Equipment & people'],
    ]);
    expect([...textIn(t)].sort()).toEqual([...one].sort());
  });

  it('keeps one column in a pane of 879, and beside the list until the list’s width is there too', async () => {
    pane(879);
    expect(wearing(await renderDetailTree(FULL), styles.detailColumn)).toHaveLength(0);
    pane(880 + 371);
    stubDives({ dives: [FULL], numbers: new Map(), error: undefined });
    expect(wearing(await render(<DiveDetailScreen id="full" besideList />), styles.detailColumn)).toHaveLength(0);
    pane(880 + 372);
    expect(wearing(await render(<DiveDetailScreen id="full" besideList />), styles.detailColumn)).toHaveLength(2);
  });

  // The left one would be empty: a bare dive reads better as the one column it is.
  it('keeps one column for a dive with nothing for the left one', async () => {
    pane(1060);
    const bare = dive({ id: 'bare', siteName: null, centerName: null, maxDepthM: 12 });
    expect(wearing(await renderDetailTree(bare), styles.detailColumn)).toHaveLength(0);
  });

  it('is 912 wide in two columns and the page’s 640 in one, its top row with it', async () => {
    const widths = async () => {
      const t = await renderDetailTree(FULL);
      const [bar] = wearing(t, styles.detailTopBar);
      const scroll = t.root!.queryAll((n) => n.props?.contentContainerStyle !== undefined)[0];
      return [bar!.props.style, scroll!.props.contentContainerStyle].map((style) => StyleSheet.flatten(style as never)['maxWidth' as never]);
    };
    pane(1060);
    expect(await widths()).toEqual([912, 912]);
    pane(700);
    expect(await widths()).toEqual([640, 640]);
  });
});

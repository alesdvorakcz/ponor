// The package's own official Jest mock, imported first and named `mock…` for the
// babel-plugin-jest-hoist reason `DivesScreen.test.tsx` records: a `jest.mock()` factory may
// only close over out-of-scope identifiers starting with `mock`/`require`, and every
// `jest.mock()` call is hoisted above every import regardless. This screen's root composes
// `screenTopInset(insets.top)` like every other, and the real hook throws without a Provider.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { useDives, type DiveListState } from '../db/useDives';
import { useDiveSites, type DiveSiteListState } from '../db/useDiveSites';
import { useUnitSystem } from '../db/useUnitSystem';
import { localDateToCalendarDate } from '../domain/datetime';
import { dive } from '../domain/diveFixture';
import { assignDiveNumbers } from '../domain/diveNumber';
import { logbookStats } from '../domain/logbookStats';
import { type Dive, type DiveSite, type Tank } from '../domain/types';
import {
  formatDepthBandRange,
  formatDiveDate,
  formatLogbookSummary,
  formatNoCountry,
  formatNoMaxDepth,
  NO_FIGURE,
} from '../format/display';
import { useWindowLayout } from '../hooks/useWideLayout';
import { setActiveLanguage } from '../i18n';
import { setTextSize } from '../testing/textSize';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { depthBandColor, depthBandRanges } from '../theme/depth';
import { themeFor } from '../theme/resolve';
import { depthScale } from '../theme/tokens';
import { BAND_BAR_STEPS, makeStyles, RMV_SPARK_STEPS, screenBottomInset } from '../theme/styles';
import { logbookUnreadable } from '../domain/logbook';
import StatsScreen, {
  countriesUnknownNote,
  nothingLoggedMessage,
  refresherMessage,
} from './StatsScreen';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
// The window (#143). A phone unless a test says otherwise; the arithmetic stays real.
jest.mock('../hooks/useWideLayout', () => ({
  ...jest.requireActual('../hooks/useWideLayout'),
  useWindowLayout: jest.fn(() => ({ wide: false, rail: 'none', pane: 393 })),
}));
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));

const mockUseDives = useDives as jest.MockedFunction<typeof useDives>;
const mockUseDiveSites = useDiveSites as jest.MockedFunction<typeof useDiveSites>;
const mockUseUnitSystem = useUnitSystem as jest.MockedFunction<typeof useUnitSystem>;

/** The dive read, in the state a screen normally meets it: resolved, no failure, real numbers
 * from the real numbering rule rather than hand-written ones (§2.5 computes them). */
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
 * A calendar date `n` days before today, read through the same conversion `todayCalendarDate`
 * uses — never a fixed string, because this screen asks the real clock what day it is and a
 * literal here would rot the moment the calendar moved past it.
 */
function daysAgo(n: number): string {
  const when = new Date();
  when.setDate(when.getDate() - n);
  return localDateToCalendarDate(when) ?? '';
}

/** A dive breathing exactly `litresPerMin`: a 10 l single, 10 m average (2 ata), 50 minutes, so
 * a used pressure of `10 × R` bar gives `R` l/min (`rmv`, domain/derived.ts). */
const gasDive = (litresPerMin: number, over: Partial<Dive> = {}): Dive => {
  const tank: Tank = {
    role: null, sizeBasis: null, material: null,
    configuration: 'single',
    sizeL: 10,
    workingBar: null,
    o2Pct: null,
    hePct: null,
    startBar: 200,
    endBar: 200 - litresPerMin * 10,
  };
  return dive({ avgDepthM: 10, durationMin: 50, tanks: [tank], ...over });
};

beforeEach(() => {
  mockUseDives.mockReturnValue(divesState([]));
  mockUseDiveSites.mockReturnValue(catalogueState([]));
  mockUseUnitSystem.mockReturnValue('metric');
});

/**
 * Renders and lets the frame settle before anything is asserted — the same `show()`
 * `MapScreen.test.tsx` uses, and for the reason its own note gives: no assertion should run
 * against a frame the screen has already moved past, and no `act()` warning should be printed
 * after a test has passed.
 *
 * **Called exactly once per test, and that is a rule rather than a habit.** An earlier draft
 * rendered several states in one `it` with an `unmount()` between them; React's act scopes
 * overlapped, the third render came back with an **empty tree**, and every assertion against it
 * passed or failed for reasons that had nothing to do with the screen — three of them were
 * vacuously green. Every test below therefore renders once, and the cases that want two
 * logbooks compared are written as two tests or as one expected object. Pressing a chip, or
 * handing the SAME tree a new logbook with `rerender`, is not a second render and is what the
 * period tests do.
 */
async function show(): Promise<RenderResult> {
  const t = await render(<StatsScreen />);
  await act(async () => {});
  return t;
}

type Node = NonNullable<RenderResult['root']>;

function allNodes(t: RenderResult): Node[] {
  return t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
}

function hasStyle(node: Node, style: unknown): boolean {
  return [node.props?.style].flat(5).includes(style);
}

function textIn(t: RenderResult): string[] {
  return allNodes(t)
    .filter((n) => n.type === 'Text')
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** A node's whole text, nested `Text` included, in reading order — a tile's figure sets its units
 * in a nested `Text`, so `96`, ` h`, ` `, `12`, ` min` read back as the one figure they are. */
function deepText(node: Node): string {
  return node.children.map((c) => (typeof c === 'string' ? c : deepText(c))).join('');
}

/**
 * Every tile on the screen, as `label -> figure` — `undefined` for a tile that states no figure
 * at all (the Countries tile while the catalogue has not answered).
 *
 * Read off the sheet's `statsTile` / `statsTileLabel` / `statsTileFigure`, so a tile drawn from
 * anything else — a counter row, a card of its own — is found by no test here.
 */
function tiles(t: RenderResult): Record<string, string | undefined> {
  const styles = makeStyles('light');
  const found: Record<string, string | undefined> = {};
  for (const tile of allNodes(t).filter((n) => n.type === 'View' && hasStyle(n, styles.statsTile))) {
    const inside = tile.queryAll(() => true);
    const label = inside.find((n) => n.type === 'Text' && hasStyle(n, styles.statsTileLabel));
    const figure = inside.find((n) => n.type === 'Text' && hasStyle(n, styles.statsTileFigure));
    // The figure's value and unit are joined by a non-breaking space (so it never breaks inside
    // itself); the expectations below read it as the plain space a diver sees.
    if (label) found[deepText(label)] = figure ? deepText(figure).replace(/\u00A0/gu, ' ') : undefined;
  }
  return found;
}

/**
 * The Gas group's rows, as `label -> figure`.
 *
 * Read off `formFieldRow` — the row style this group shares with the form and Settings (§0.6:
 * "a field is a row, not a box") — rather than off a test id, so a group that stopped using
 * the shared row and drew a card of its own would find no counters here at all, which is the
 * §0.6 rule this test can actually see.
 */
function counters(t: RenderResult): Record<string, string> {
  const styles = makeStyles('light');
  const rows = allNodes(t).filter((n) => hasStyle(n, styles.formFieldRow));
  const found: Record<string, string> = {};
  for (const row of rows) {
    const texts = [row, ...row.queryAll(() => true)]
      .filter((n) => n.type === 'Text')
      .flatMap((n) => n.children)
      .filter((c): c is string => typeof c === 'string');
    const [label, value] = texts;
    if (label !== undefined) found[label] = value ?? '';
  }
  return found;
}

/** The period chips, left to right: what each says and whether it is the chosen one. */
function chips(t: RenderResult): { label: string; selected: boolean; role: unknown }[] {
  const styles = makeStyles('light');
  return allNodes(t)
    .filter((n) => hasStyle(n, styles.statsChip))
    .map((n) => ({
      label: deepText(n),
      selected: Boolean((n.props?.accessibilityState as { selected?: boolean } | undefined)?.selected),
      role: n.props?.accessibilityRole,
    }));
}

async function pressChip(t: RenderResult, label: string): Promise<void> {
  const styles = makeStyles('light');
  const chip = allNodes(t).find((n) => hasStyle(n, styles.statsChip) && deepText(n) === label);
  if (!chip) throw new Error(`no chip ${label}`);
  await fireEvent.press(chip);
}

/** The line under the title, or `undefined` when none is drawn. */
function lineIn(t: RenderResult): string | undefined {
  const styles = makeStyles('light');
  const line = allNodes(t).find((n) => n.type === 'Text' && hasStyle(n, styles.statsLine));
  return line ? deepText(line) : undefined;
}

/** Each depth band's row, shallow to deep: its range label, its count, and how many of its
 * track's cells are painted. */
function bandsIn(t: RenderResult): { label: string; count: string; painted: number }[] {
  const styles = makeStyles('light');
  return allNodes(t)
    .filter((n) => n.type === 'View' && hasStyle(n, styles.statsBandRow))
    .map((row) => {
      const inside = row.queryAll(() => true);
      const text = (style: unknown) => {
        const node = inside.find((n) => n.type === 'Text' && hasStyle(n, style));
        return node ? deepText(node) : '';
      };
      return {
        label: text(styles.statsBandLabel),
        count: text(styles.statsBandCount),
        painted: inside.filter((n) => n.type === 'View' && depthPaintOf(n) !== undefined).length,
      };
    });
}

/** The countries list's rows: the name, and the figure beside it (count and muted rest). */
function countryRowsIn(t: RenderResult): [string, string][] {
  const styles = makeStyles('light');
  return allNodes(t)
    .filter((n) => n.type === 'View' && hasStyle(n, styles.statsCountryRow))
    .map((row) => {
      const inside = row.queryAll(() => true);
      const name = inside.find((n) => n.type === 'Text' && hasStyle(n, styles.statsCountryName));
      const count = inside.find((n) => n.type === 'Text' && hasStyle(n, styles.statsCountryCount));
      return [name ? deepText(name) : '', count ? deepText(count) : ''];
    });
}

/**
 * **The RMV sparkline, read as numbers — and read from inside the RMV row itself.**
 *
 * Every bar's height in cells, in the order drawn, found by walking down from the row whose
 * label is `RMV` rather than by sweeping the screen for cells. That is the M3d assertion this
 * helper can actually make: the bars are *a shape beside a number*, so a sparkline that left the
 * RMV row for a block of its own — a card, or a tile among the period's (#4) — would be found
 * by no test below rather than passing them all in a new place.
 */
function rmvBars(t: RenderResult): number[] {
  const styles = makeStyles('light');
  const row = allNodes(t)
    .filter((n) => hasStyle(n, styles.formFieldRow))
    .find(
      (candidate) =>
        [candidate, ...candidate.queryAll(() => true)]
          .filter((n) => n.type === 'Text')
          .flatMap((n) => n.children)
          .filter((c): c is string => typeof c === 'string')[0] === 'RMV',
    );
  if (!row) return [];
  return row
    .queryAll((n) => n.type === 'View' && hasStyle(n, styles.rmvSparkBar))
    .map((bar) => bar.queryAll((n) => n.type === 'View' && hasStyle(n, styles.rmvSparkCell)).length);
}

/**
 * **What a screen reader hears where the bars are** — the sparkline's own label, read off the
 * sheet's `rmvSparkline` style for the same reason `rmvBars` above walks the row rather than the
 * screen: it is the shape's voice, not the row's, and it is the only place the per-dive figures
 * appear at all.
 */
function rmvSeriesLabel(t: RenderResult): string | undefined {
  const styles = makeStyles('light');
  const row = allNodes(t).find((n) => hasStyle(n, styles.rmvSparkline));
  return row?.props?.accessibilityLabel as string | undefined;
}

/** Every `color` any style on the screen sets — the sweep §0.1 needs on `Text`, which
 * `unexpectedGraphics` deliberately never inspects (it guards painted `View`s). */
function inkColours(t: RenderResult): string[] {
  return allNodes(t)
    .flatMap((n) => [n.props?.style].flat(5))
    .filter((entry): entry is { color?: unknown } => typeof entry === 'object' && entry !== null)
    .map((entry) => entry.color)
    .filter((value): value is string => typeof value === 'string');
}

/** The depth-scale colour a node's style paints as its background, either palette, or
 * `undefined`. */
function depthPaintOf(node: Node): string | undefined {
  const palette: readonly string[] = [...depthScale.light, ...depthScale.dark];
  return [node.props?.style]
    .flat(5)
    .filter((entry): entry is { backgroundColor?: unknown } => typeof entry === 'object' && entry !== null)
    .map((entry) => entry.backgroundColor)
    .find((value): value is string => typeof value === 'string' && palette.includes(value));
}

/** Eight dives at five places, one of them spelled two ways, in two countries — the shape the
 * simulator's own logbook has, so what these tests assert is what the owner sees. */
function logbook(): Dive[] {
  return [
    dive({ date: daysAgo(9), siteName: 'Kotelna', durationMin: 44, maxDepthM: 12.2 }),
    dive({ date: daysAgo(8), siteName: 'kotelna', durationMin: 51, maxDepthM: 18.4 }),
    dive({ date: daysAgo(7), siteId: 'site-hr', siteName: 'Vis', durationMin: 37, maxDepthM: 31.4 }),
    dive({ date: daysAgo(6), siteId: 'site-hr', siteName: 'Vis wall', durationMin: 40, maxDepthM: 41.2 }),
    dive({ date: daysAgo(5), siteName: 'Blue Hole', durationMin: 48, maxDepthM: 24.0 }),
    dive({ date: daysAgo(4), siteId: 'site-eg', siteName: 'Bells', durationMin: 39, maxDepthM: 28.5 }),
    dive({ date: daysAgo(3), siteName: 'Šárka', durationMin: 33, maxDepthM: 9.4 }),
    dive({ date: daysAgo(2), siteName: 'Sarka', durationMin: 45, maxDepthM: 15.0 }),
  ];
}

/**
 * **Two years of invented diving, dated in years that have passed for good**, so the chips read
 * the same whenever the suite runs: a Croatian trip in 2024 that breathed the logbook's one RMV,
 * and 2025's Egypt and two places the catalogue cannot place, one with no depth at all.
 *
 * All time: 5 dives, 3 h 37 min, deepest 41.2 m, average 13.5 m, 4 sites, 2 countries (2 dives
 * with none), one dive per band 3 to 6 (1 with no max depth). 2024: 2 dives, 1 h 34 min, 41.2 m,
 * 15.0 m, 1 site, Croatia, nothing left out. 2025: 3 dives, 2 h 3 min, 28.5 m, 12.0 m, 3 sites,
 * Egypt, 2 dives with no country and 1 with no max depth.
 */
function twoYears(): Dive[] {
  return [
    gasDive(14, { date: '2024-05-04', siteId: 'site-hr', siteName: 'Vis', maxDepthM: 41.2 }),
    dive({ date: '2024-05-05', siteId: 'site-hr', siteName: 'Vis wall', durationMin: 44, maxDepthM: 31.4, avgDepthM: 20 }),
    dive({ date: '2025-07-12', siteId: 'site-eg', siteName: 'Bells', durationMin: 39, maxDepthM: 28.5, avgDepthM: 16 }),
    dive({ date: '2025-07-13', siteName: 'Kotelna', durationMin: 51, maxDepthM: 18.4, avgDepthM: 8 }),
    dive({ date: '2025-08-01', siteName: 'Šárka', durationMin: 33 }),
  ];
}

const twoCountries = () =>
  catalogueState([site({ id: 'site-hr', country: 'HR' }), site({ id: 'site-eg', country: 'EG' })]);

// --- The four states this screen can be in, and the two that must not state an answer ---

// The title is drawn on every branch, in the same words and the same place, so nothing moves
// when the figures — or the message, or nothing — land beneath it. One render per case rather
// than a loop inside one test: a second `render()` in one test leaves React's act scope
// overlapping under this setup, and the third came back with an empty tree (measured — it is
// what made every assertion in an earlier draft of this file vacuously green).
it.each([
  ['a failed read', () => divesState([], { error: new Error('disk') })],
  ['a read that has not answered', () => divesState([], { resolved: false })],
  ['an empty logbook', () => divesState([])],
  ['a logbook with dives in it', () => divesState(logbook())],
] as const)('names itself on %s', async (_label, state) => {
  mockUseDives.mockReturnValue(state());
  expect(textIn(await show())).toContain('Stats');
});

it('reports a failed logbook read rather than a screen of noughts', async () => {
  mockUseDives.mockReturnValue(divesState([], { error: new Error('disk') }));
  const t = await show();
  expect(textIn(t).join(' ')).toContain(logbookUnreadable());
  // Not the empty-logbook sentence, and no figures either: a read that failed knows nothing
  // about how many dives there are, and "0 dives" over a broken read is the plausible lie.
  expect(textIn(t)).not.toContain(nothingLoggedMessage());
  expect(tiles(t)).toEqual({});
  expect(chips(t)).toEqual([]);
  expect(counters(t)).toEqual({});
  expect(lineIn(t)).toBeUndefined();
});

// **A screen with no answer must not state one** (§10, M1f). `useDives()` hands back an empty
// list on the renders before its query returns, and every figure here would read `0` or a dash
// for those frames — a whole screen of confident falsehoods about a logbook nothing has looked
// at yet. This is the branch a diver with 128 dives sees for a frame on every launch.
it('states nothing at all until the read has answered', async () => {
  mockUseDives.mockReturnValue(divesState([], { resolved: false }));
  const t = await show();
  expect(tiles(t)).toEqual({});
  expect(chips(t)).toEqual([]);
  expect(counters(t)).toEqual({});
  expect(lineIn(t)).toBeUndefined();
  expect(textIn(t)).not.toContain(nothingLoggedMessage());
  expect(textIn(t).join(' ')).not.toContain('Couldn’t open');
});

// --- The empty and near-empty logbook, which is where a stats screen is most easily wrong ---

// No line, no chips, no tiles: a chip for a logbook with nothing in it would offer a choice
// between two empty views, and a line would date nothing.
it('tells a first-run diver what would fill this screen, and draws nothing else', async () => {
  mockUseDives.mockReturnValue(divesState([]));
  const t = await show();
  expect(textIn(t)).toContain(nothingLoggedMessage());
  expect(tiles(t)).toEqual({});
  expect(chips(t)).toEqual([]);
  expect(counters(t)).toEqual({});
  expect(lineIn(t)).toBeUndefined();
});

// **#40: a dive written before diving is a dive.** A logbook holding nothing but one dated ahead
// is not empty and says so — the tiles count it — while the figures that are about where the
// diver has been, and how recently, have nothing to report yet: Sites a nought, Countries a
// dash, no country section at all (no dive in it has happened, so there is nothing for the list
// or its sentence to be about), and a line that dates the logbook but names no last dive.
it('counts a lone dive dated ahead in the tiles and leaves the visit figures empty', async () => {
  const ahead = daysAgo(-2);
  mockUseDives.mockReturnValue(divesState([dive({ date: ahead, siteName: 'Vis', maxDepthM: 30 })]));
  const t = await show();
  expect(textIn(t)).not.toContain(nothingLoggedMessage());
  expect(tiles(t)).toEqual({
    Dives: '1',
    Underwater: NO_FIGURE,
    Deepest: '30.0 m',
    'Avg depth': NO_FIGURE,
    Sites: '0',
    Countries: NO_FIGURE,
  });
  expect(counters(t)).toEqual({ RMV: NO_FIGURE, Trend: NO_FIGURE });
  expect(lineIn(t)).toBe(`since ${formatDiveDate(ahead)}`);
  expect(textIn(t)).not.toContain('Dives by country');
  expect(textIn(t)).not.toContain(countriesUnknownNote());
});

/**
 * **The tile set does not shrink, and a figure with nothing behind it is an em dash.**
 *
 * One logged dive that recorded nothing but its date is an ordinary logbook — §1 asks a diver
 * for no field but that one — and it is the case a test seeding ten complete dives says nothing
 * about. Every tile is still drawn: this screen has one subject and a fixed inventory of figures
 * about it, so a tile that vanished would be indistinguishable from the app having dropped it.
 *
 * `Sites` is the deliberate exception and both halves are asserted together, because they look
 * like an inconsistency until the reason is stated: a count of `0` sites is a *fact* about the
 * diver's own data (no dive names a place), while `0` countries would be a *claim about the
 * world* that any diver could disprove — §2.3 gives a country one path onto a dive and sites
 * are new, so what the figure reports is what the app knows.
 */
it('keeps every tile and marks the empty figures, for a logbook that recorded almost nothing', async () => {
  mockUseDives.mockReturnValue(divesState([dive({ date: daysAgo(0) })]));
  const t = await show();
  expect(tiles(t)).toEqual({
    Dives: '1',
    Underwater: NO_FIGURE,
    Deepest: NO_FIGURE,
    'Avg depth': NO_FIGURE,
    Sites: '0',
    Countries: NO_FIGURE,
  });
  expect(counters(t)).toEqual({ RMV: NO_FIGURE, Trend: NO_FIGURE });
  expect(lineIn(t)).toBe(`since ${formatDiveDate(daysAgo(0))} · last dive today`);
  // The list has nothing to list, so the sentence saying where countries come from stands in
  // for it; and the bands say what they leave out.
  expect(textIn(t)).toContain('Dives by country');
  expect(textIn(t)).toContain(countriesUnknownNote());
  expect(textIn(t)).toContain(formatNoMaxDepth(1));
  expect(countryRowsIn(t)).toEqual([]);
});

// --- The figures themselves, for the whole logbook ---

it('opens on All time, and its first three tiles are the Dives header’s three figures', async () => {
  const dives = logbook();
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  const shown = tiles(t);

  // **Tied to the header line rather than to three literals**, which is the assertion §4.1
  // actually wants: `logbookStats` is one owner with two callers, and what must never happen is
  // the two screens saying different things about one logbook. The header sets its own spaces
  // non-breaking so the line folds on the middots (§0.6, M1m), so they come back out here.
  const header = formatLogbookSummary(logbookStats(dives), 'metric').replace(/\u00A0/gu, ' ');
  expect(header).toContain(`${shown.Dives} dives`);
  expect(header).toContain(shown.Underwater);
  expect(header).toContain(`deepest ${shown.Deepest}`);
  // ...and the values are the real ones rather than two identically-broken readings: eight
  // dives, 5 h 37 min of bottom time, deepest 41.2 m.
  expect(shown).toMatchObject({ Dives: '8', Underwater: '5 h 37 min', Deepest: '41.2 m' });
  expect(chips(t)[0]).toMatchObject({ label: 'All time', selected: true });
});

it('states the average depth, the places and the countries of the whole logbook', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(twoCountries());
  const t = await show();
  expect(tiles(t)).toEqual({
    Dives: '5',
    Underwater: '3 h 37 min',
    Deepest: '41.2 m',
    // The mean of the four average depths recorded — the dive with none is left out, not a 0.
    'Avg depth': '13.5 m',
    Sites: '4',
    Countries: '2',
  });
  // Most dives first, each named in the app's language, with its count and the deepest there.
  expect(countryRowsIn(t)).toEqual([
    ['Croatia', '2 dives · deepest 41.2 m'],
    ['Egypt', '1 dive · deepest 28.5 m'],
  ]);
});

// The rows open nothing (the owner's call, #4): no row in the list is a control.
it('draws the countries as rows that open nothing', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(twoCountries());
  const t = await show();
  const styles = makeStyles('light');
  const rows = allNodes(t).filter((n) => n.type === 'View' && hasStyle(n, styles.statsCountryRow));
  expect(rows).toHaveLength(2);
  for (const row of rows) {
    expect([row, ...row.queryAll(() => true)].some((n) => n.props?.accessibilityRole === 'button')).toBe(false);
    expect([row, ...row.queryAll(() => true)].some((n) => typeof n.props?.onPress === 'function')).toBe(false);
  }
});

// #40 on the screen rather than in the domain: a dive dated ahead is a dive — it is in the count,
// the time, the deepest and the average — but not yet a place visited, a country, a breath of gas
// or a day since. Seeded deeper, longer and somewhere new than anything done, so each figure that
// should ignore it would visibly move if it did not.
it('counts a dive dated ahead in the tiles that count dives and in none of the visit figures', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      ...logbook(),
      gasDive(20, {
        date: daysAgo(-3),
        siteId: 'site-mt',
        siteName: 'Blue Hole II',
        maxDepthM: 60,
        durationMin: 90,
      }),
    ]),
  );
  mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'site-mt', country: 'MT' })]));
  const t = await show();
  expect(tiles(t)).toEqual({
    Dives: '9',
    Underwater: '7 h 7 min',
    Deepest: '60.0 m',
    // The only dive with an average depth is the one ahead — every dive counts in this figure.
    'Avg depth': '10.0 m',
    Sites: '5',
    Countries: NO_FIGURE,
  });
  expect(counters(t)).toEqual({ RMV: NO_FIGURE, Trend: NO_FIGURE });
  expect(lineIn(t)).toBe(`since ${formatDiveDate(daysAgo(9))} · last dive 2 days ago`);
});

it('converts every depth to the diver’s own system and leaves the hours alone', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseUnitSystem.mockReturnValue('imperial');
  const t = await show();
  expect(tiles(t)).toMatchObject({ Deepest: '135 ft', 'Avg depth': '44 ft' });
  // §4.1: `format/units.ts` owns which quantities have a system at all, and time is not one of
  // them — a dive is 47 minutes long wherever it is dived.
  expect(tiles(t).Underwater).toBe('3 h 37 min');
  // The bands' ranges too, read through their one owner.
  expect(bandsIn(t).map((band) => band.label)).toEqual(
    depthBandRanges.map((range) => formatDepthBandRange(range.fromM, range.toM, 'imperial')),
  );
  expect(bandsIn(t).at(-1)?.label).toBe('131+ ft');
});

// The fold reaches this figure because `sitesVisited` reads `siteIdentityOf` (§2.3): `Kotelna`
// and `kotelna` are one place, `Šárka` and `Sarka` are one place, and the two dives sharing a
// catalogue id are one — five places from eight dives.
it('counts a place once however many dives and spellings are at it', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  expect(tiles(await show()).Sites).toBe('5');
});

it('counts countries once the catalogue knows them, and drops the sentence that explains their absence', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  mockUseDiveSites.mockReturnValue(twoCountries());
  const t = await show();
  expect(tiles(t).Countries).toBe('2');
  expect(textIn(t)).not.toContain(countriesUnknownNote());
  // Five of the eight dives name no catalogue site, and the list says so under its last row.
  expect(textIn(t)).toContain(formatNoCountry(5));
});

// §2.3: the country is derived from the site's own pin and from nothing else, so a site created
// out of signal has `null` by design. A site the diver has dived that knows no country is still
// no country — and the screen says where countries come from rather than printing a nought.
it('learns no country from a site that does not know its own', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'site-hr', country: null })]));
  const t = await show();
  expect(tiles(t).Countries).toBe(NO_FIGURE);
  expect(textIn(t)).toContain(countriesUnknownNote());
  expect(countryRowsIn(t)).toEqual([]);
  // The sentence stands in for the list; the caption that counts what the list leaves out has
  // no list to sit under.
  expect(textIn(t).join(' ')).not.toContain('no country yet');
});

// **A screen with no answer must not state one** (§10, M1f), for the catalogue as for the
// logbook: until it has answered, the Countries tile states its label and nothing else, and the
// country section is not drawn — a dash or "no countries" would be a claim about a table nobody
// has read yet.
it('states no country figure until the catalogue has answered', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(catalogueState([], { resolved: false }));
  const t = await show();
  const shown = tiles(t);
  expect(Object.keys(shown)).toContain('Countries');
  expect(shown.Countries).toBeUndefined();
  expect(textIn(t)).not.toContain('Dives by country');
  expect(textIn(t)).not.toContain(countriesUnknownNote());
  expect(textIn(t).join(' ')).not.toContain('no country yet');
  // Everything the catalogue does not feed is drawn as usual.
  expect(shown).toMatchObject({ Dives: '5', Sites: '4' });
});

// A catalogue that could not be read has answered: as before #4, it reads as no country known.
it('reads a failed catalogue as no country known', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(catalogueState([], { error: new Error('catalogue') }));
  const t = await show();
  expect(tiles(t).Countries).toBe(NO_FIGURE);
  expect(textIn(t)).toContain('Dives by country');
  expect(textIn(t)).toContain(countriesUnknownNote());
});

// --- The bands, and the one colour on the screen ---

it('counts the dives in each depth band and says how many have no max depth', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  expect(bandsIn(t).map((band) => band.count)).toEqual(['0', '0', '1', '1', '1', '1']);
  expect(bandsIn(t).map((band) => band.label)).toEqual(
    depthBandRanges.map((range) => formatDepthBandRange(range.fromM, range.toM, 'metric')),
  );
  expect(textIn(t)).toContain('Dives by depth band');
  expect(textIn(t)).toContain(formatNoMaxDepth(1));
});

/**
 * **The captions say what a figure leaves out, and only when it leaves something out.** All
 * time holds a dive with no max depth and two dives with no country; 2024 holds neither, so
 * pressing it takes both sentences away on the same render.
 */
it('draws each caption exactly when its figure leaves dives out', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(twoCountries());
  const t = await show();
  expect(textIn(t)).toContain(formatNoMaxDepth(1));
  expect(textIn(t)).toContain(formatNoCountry(2));

  await pressChip(t, '2024');
  expect(textIn(t).join(' ')).not.toContain('no max depth');
  expect(textIn(t).join(' ')).not.toContain('no country yet');
  expect(countryRowsIn(t)).toEqual([['Croatia', '2 dives · deepest 41.2 m']]);
});

/**
 * **The bars are the one coloured thing, and the tiles' depths stay ink.** §0.1 spends colour on
 * depth; every dive in a bar is in that bar's band, so the band's colour is true of all of it —
 * but the Deepest and Avg depth tiles are aggregates over a set, and §10 has ruled twice (M1l's
 * summary line, M2n's map pins) that no single band is true of a set.
 *
 * Three sweeps, because each sees a different half: `inkColours` reads every `color` (no text,
 * tiles included, wears a band); the `backgroundColor` sweep says WHERE depth paint may land
 * (only on the chart's cells, and the right number of them per band); and `unexpectedGraphics`
 * says nothing else on the screen was painted from outside the sheet.
 */
it('paints the depth scale on the band cells and nowhere else', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  const t = await show();
  // `useColorScheme()` reports light under Jest, so the sweep runs against the sheet that
  // actually rendered; both palettes are checked because a dark band colour on a light render
  // would be just as wrong and would slip past a one-palette check.
  for (const colour of [...depthScale.light, ...depthScale.dark]) {
    expect(inkColours(t)).not.toContain(colour);
  }

  const styles = makeStyles('light');
  const painted = allNodes(t).filter((n) => depthPaintOf(n) !== undefined);
  expect(painted.length).toBeGreaterThan(0);
  expect(painted.every((n) => n.type === 'View' && hasStyle(n, styles.statsBandCell))).toBe(true);

  // One band 2 dive, three in band 3, two in band 4, one each in 5 and 6: the busiest fills the
  // track and the rest are their share of it from zero; band 1, with none, paints nothing.
  expect(bandsIn(t).map((band) => band.painted)).toEqual([
    0,
    BAND_BAR_STEPS / 3,
    BAND_BAR_STEPS,
    (BAND_BAR_STEPS * 2) / 3,
    BAND_BAR_STEPS / 3,
    BAND_BAR_STEPS / 3,
  ]);
  const rows = allNodes(t).filter((n) => n.type === 'View' && hasStyle(n, styles.statsBandRow));
  depthBandRanges.forEach((range, index) => {
    const fills = (rows[index]?.queryAll(() => true) ?? []).map(depthPaintOf).filter(Boolean);
    expect(fills.every((fill) => fill === depthBandColor(range.band, 'light'))).toBe(true);
  });

  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

// --- The chips ---

it('offers All time and then every year with a dive, newest first', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  expect(chips(t)).toEqual([
    { label: 'All time', selected: true, role: 'button' },
    { label: '2025', selected: false, role: 'button' },
    { label: '2024', selected: false, role: 'button' },
  ]);
});

/** **A held chip answers the finger** (#5): its pill, not the 48 box around it, takes the held
 * state — the chosen one is the inverted thing and dims; an unchosen one is `surface` itself, so it
 * fills `border`, as a card does and as the form's chips do. */
it('dims the held chosen chip and fills a held unchosen one with border', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  const styles = makeStyles('light');
  const heldPill = async (label: string) => {
    const chip = allNodes(t).find((n) => n.type === 'View' && hasStyle(n, styles.statsChip) && deepText(n) === label);
    if (!chip) throw new Error(`no chip ${label}`);
    await fireEvent(chip, 'responderGrant', { persist: () => {}, nativeEvent: {}, touchHistory: { touchBank: [] } });
    const pill = chip.queryAll((n) => n.type === 'View' && hasStyle(n, styles.statsChipPill))[0];
    if (!pill) throw new Error(`no pill in ${label}`);
    return StyleSheet.flatten(pill.props.style as never) as Record<string, unknown>;
  };
  expect((await heldPill('All time')).opacity).toBe(0.7);
  const year = await heldPill('2025');
  expect(year.backgroundColor).toBe(themeFor('light').border);
  expect(year.opacity).toBeUndefined();
});

/** **All time never scrolls away** (board b4, strip 3): only the years sit in the sideways
 * scroll, so the way back to the whole logbook is always in view. */
it('keeps All time out of the scroll the years move in', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  const styles = makeStyles('light');
  const years = allNodes(t).find((n) => hasStyle(n, styles.statsChipYears));
  if (!years) throw new Error('no scroll of years');
  expect(years.props?.horizontal).toBe(true);
  const inside = years.queryAll((n) => hasStyle(n, styles.statsChip)).map(deepText);
  expect(inside).toEqual(['2025', '2024']);
  expect(chips(t)[0]?.label).toBe('All time');
});

/**
 * **A year is a filter over the dives, and everything but the line and Gas follows it.** The
 * tiles, the bands and the country rows become 2025's; the line under the title still dates the
 * whole logbook, and the Gas rows still read the last dives with gas — which are all in 2024, so
 * an RMV that followed the chip would have gone to a dash.
 */
it('shows a year’s figures when its chip is pressed, and leaves the line and Gas alone', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  mockUseDiveSites.mockReturnValue(twoCountries());
  const t = await show();
  const line = lineIn(t);
  const gas = counters(t);
  expect(line?.startsWith('since 4 May 2024 · last dive ')).toBe(true);
  expect(gas).toEqual({ RMV: '14.0 l/min', Trend: NO_FIGURE });

  await pressChip(t, '2025');

  expect(chips(t).map((chip) => [chip.label, chip.selected])).toEqual([
    ['All time', false],
    ['2025', true],
    ['2024', false],
  ]);
  expect(tiles(t)).toEqual({
    Dives: '3',
    Underwater: '2 h 3 min',
    Deepest: '28.5 m',
    'Avg depth': '12.0 m',
    Sites: '3',
    Countries: '1',
  });
  expect(bandsIn(t).map((band) => band.count)).toEqual(['0', '0', '1', '1', '0', '0']);
  expect(countryRowsIn(t)).toEqual([['Egypt', '1 dive · deepest 28.5 m']]);
  expect(textIn(t)).toContain(formatNoCountry(2));
  expect(lineIn(t)).toBe(line);
  expect(counters(t)).toEqual(gas);
});

// The choice is not stored and not synced by an effect: a year whose last dive goes (deleted
// while the screen is open) has no chip, so the screen reads All time on the very render that
// loses it — never a year with no dives, and never the tiles of a year that is gone.
it('goes back to All time when the chosen year loses its last dive', async () => {
  const dives = twoYears();
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  await pressChip(t, '2025');
  expect(tiles(t).Dives).toBe('3');

  mockUseDives.mockReturnValue(divesState(dives.filter((d) => !d.date.startsWith('2025'))));
  await t.rerender(<StatsScreen />);
  await act(async () => {});

  expect(chips(t).map((chip) => [chip.label, chip.selected])).toEqual([
    ['All time', true],
    ['2024', false],
  ]);
  expect(tiles(t)).toMatchObject({ Dives: '2', Underwater: '1 h 34 min', Deepest: '41.2 m' });
});

// A year that went away is not remembered: if a dive lands in it again, the screen stays on
// All time rather than silently switching back to the year the diver last pressed.
it('stays on All time when a dive lands again in a year that had lost its last one', async () => {
  const dives = twoYears();
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  await pressChip(t, '2025');

  mockUseDives.mockReturnValue(divesState(dives.filter((d) => !d.date.startsWith('2025'))));
  await t.rerender(<StatsScreen />);
  await act(async () => {});

  mockUseDives.mockReturnValue(divesState(dives));
  await t.rerender(<StatsScreen />);
  await act(async () => {});

  expect(chips(t).map((chip) => [chip.label, chip.selected])).toEqual([
    ['All time', true],
    ['2025', false],
    ['2024', false],
  ]);
  expect(tiles(t).Dives).toBe('5');
});

/** The same, when the year's last dive was the logbook's last: the empty branch must not keep
 * the year chosen for the next dive logged in it (PR #137's review). */
it('stays on All time when the whole logbook empties and a dive lands again in the chosen year', async () => {
  const dives = twoYears();
  const only2025 = dives.filter((d) => d.date.startsWith('2025'));
  mockUseDives.mockReturnValue(divesState(only2025));
  const t = await show();
  await pressChip(t, '2025');

  mockUseDives.mockReturnValue(divesState([]));
  await t.rerender(<StatsScreen />);
  await act(async () => {});

  mockUseDives.mockReturnValue(divesState(only2025));
  await t.rerender(<StatsScreen />);
  await act(async () => {});

  expect(chips(t).map((chip) => [chip.label, chip.selected])).toEqual([
    ['All time', true],
    ['2025', false],
  ]);
});

// A figure never breaks between its value and its unit, nor between the hours and the minutes.
it('joins a tile figure’s value and unit with non-breaking spaces', async () => {
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  const styles = makeStyles('light');
  const figure = allNodes(t).find((n) => n.type === 'Text' && hasStyle(n, styles.statsTileFigure) && /h/.test(deepText(n)));
  expect(figure).toBeDefined();
  const text = deepText(figure as Node);
  expect(text).toMatch(/\d\u00A0h\u00A0\d+\u00A0min/u);
  expect(text).not.toMatch(/ /u);
});

// #261: at a large text size a tile has the whole line, and the hours may still not leave room for the
// minutes. The two part there; a value and its unit never do.
it('lets the hours and the minutes part at a large text size', async () => {
  setTextSize(3.571);
  mockUseDives.mockReturnValue(divesState(twoYears()));
  const t = await show();
  const styles = makeStyles('light', 3.571);
  const figure = allNodes(t).find((n) => n.type === 'Text' && hasStyle(n, styles.statsTileFigure) && /h/.test(deepText(n)));
  expect(deepText(figure as Node)).toMatch(/^\d+\u00A0h \d+\u00A0min$/u);
});

// Jest cannot measure layout, so the guarantee that a country's name keeps room is asserted on
// the styles: the count block can shrink (and wraps right-aligned) beside the name.
it('lets a country’s count give way rather than take the row from the name', async () => {
  const styles = makeStyles('light');
  expect(styles.statsCountryName.flexShrink).toBe(1);
  expect(styles.statsCountryCount.flexShrink).toBe(1);
  expect(styles.statsCountryCount.textAlign).toBe('right');
});

/**
 * **A year holding only dives written ahead** (#40 — a chip, because a dive is a dive). Its
 * tiles count them, Sites is a nought and Countries a dash; the country section is not drawn at
 * all, because its sentence would tell a diver to add sites their planned dives may already
 * have, and a list of where they have been has nothing to say about a year they have not dived.
 */
it('draws no country section for a year in which no dive has happened yet', async () => {
  const nextYear = Number(daysAgo(0).slice(0, 4)) + 1;
  mockUseDives.mockReturnValue(
    divesState([
      dive({ date: daysAgo(3), siteId: 'site-hr', siteName: 'Vis', maxDepthM: 20 }),
      dive({ date: `${nextYear}-01-15`, siteId: 'site-hr', siteName: 'Vis', maxDepthM: 30 }),
    ]),
  );
  mockUseDiveSites.mockReturnValue(catalogueState([site({ id: 'site-hr', country: 'HR' })]));
  const t = await show();
  expect(chips(t)[1]?.label).toBe(String(nextYear));

  await pressChip(t, String(nextYear));

  expect(tiles(t)).toMatchObject({ Dives: '1', Deepest: '30.0 m', Sites: '0', Countries: NO_FIGURE });
  expect(textIn(t)).not.toContain('Dives by country');
  expect(textIn(t)).not.toContain(countriesUnknownNote());
  expect(countryRowsIn(t)).toEqual([]);
});

// --- The line under the title ---

it('dates the logbook and counts the days since the last dive that actually happened', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      dive({ date: daysAgo(400) }),
      dive({ date: daysAgo(12) }),
      // A dive written for next week must not answer "when did you last dive" — #40, and the
      // difference between "you dived yesterday" and "you have a dive booked".
      dive({ date: daysAgo(-7) }),
    ]),
  );
  expect(lineIn(await show())).toBe(`since ${formatDiveDate(daysAgo(400))} · last dive 12 days ago`);
});

it.each([
  [179, false],
  [200, true],
])('nudges a refresher at %i days: %s', async (days, nudged) => {
  mockUseDives.mockReturnValue(divesState([dive({ date: daysAgo(days) })]));
  const t = await show();
  expect(lineIn(t)).toBe(`since ${formatDiveDate(daysAgo(days))} · last dive ${days} days ago`);
  expect(textIn(t).includes(refresherMessage())).toBe(nudged);
});

// --- Gas, which does not follow the chips ---

// No `≈` on this screen (#44, the owner's call on its pull request): an RMV averaged over a dive
// whose cylinder size the app assumed is unmarked here — the estimate is said on that dive's detail.
it('leaves the RMV unmarked even when an assumed size is in its window', async () => {
  const base = gasDive(10, { date: daysAgo(1) });
  const assumed = { ...base, tanks: base.tanks.map((t) => ({ ...t, sizeBasis: 'assumed' as const })) };
  mockUseDives.mockReturnValue(divesState([assumed]));
  const t = await show();
  expect(counters(t).RMV).toBe('10.0 l/min');
  expect(textIn(t).join(' ')).not.toContain('≈');
});

// §3's "RMV trend", as §3's own "counters first": the recent mean, the direction it moved, and
// a caption saying what "recent" covers — because five dives and fifty answer different
// questions and an unstated window makes the figure unreadable.
it('states the RMV, which way it moved, and how many dives that is over', async () => {
  const dives = [20, 20, 20, 20, 20, 10, 10, 10, 10, 10].map((value, index) =>
    gasDive(value, { date: daysAgo(20 - index) }),
  );
  mockUseDives.mockReturnValue(divesState(dives));
  const t = await show();
  expect(counters(t)).toMatchObject({ RMV: '10.0 l/min', Trend: 'down from 20.0 l/min' });
  expect(textIn(t)).toContain('Averaged over the last 5 dives with gas recorded.');
});

// A logbook with no gas recorded is the ordinary one — RMV needs an average depth, a duration
// and a cylinder size together and §2.2 asks for none of them — so both rows dash and the
// caption that would explain a window is not drawn over nothing.
it('draws no window caption when there is no RMV to qualify', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  const t = await show();
  expect(counters(t)).toMatchObject({ RMV: NO_FIGURE, Trend: NO_FIGURE });
  expect(textIn(t).join(' ')).not.toContain('Averaged over the last');
});

/**
 * **And it draws no sparkline either — the case every fixture of complete dives walks straight
 * past** (M3d). This is not an edge: it is every logbook until somebody records a cylinder
 * size, the same eight real dives the tests above use, and the state the owner's own simulator
 * is in. A chart's usual failure here is to draw its furniture anyway — an empty track, a
 * baseline, a row of bars at the floor — and any of those would say "your consumption is flat"
 * beside a row that has just said it does not know it.
 */
it('draws no bars for a logbook where no dive has an RMV at all', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  const t = await show();
  expect(counters(t).RMV).toBe(NO_FIGURE);
  expect(rmvBars(t)).toEqual([]);
});

/**
 * **The bars are the dives the figure is averaged over, and the caption counts the same
 * array.** Three gas dives scattered through eight — the shape of a real logbook, where RMV
 * needs three fields §1 asks for none of — so the five without gas contribute no bar at all:
 * not a zero-height one, which would say the diver used no gas, and not a gap, which at this
 * size is the same mark as a short bar.
 */
it('draws one bar per dive with gas, and none for the dives without it', async () => {
  mockUseDives.mockReturnValue(
    divesState([
      ...logbook(),
      gasDive(12, { date: daysAgo(30) }),
      gasDive(6, { date: daysAgo(29) }),
      gasDive(12, { date: daysAgo(28) }),
    ]),
  );
  const t = await show();
  // The caption states the same count the row draws — one array, so the sentence and the shape
  // cannot disagree about how many dives this is.
  expect(textIn(t)).toContain('Averaged over the last 3 dives with gas recorded.');
  expect(rmvBars(t)).toHaveLength(3);
  // Eleven dives in the logbook and three bars: the eight without gas are not in the series.
  expect(tiles(t).Dives).toBe('11');
});

/**
 * **Only the window the figure covers**, oldest at the leading edge. Seven dives with gas, and
 * the two earliest are the two heaviest — so a row that drew the whole logbook would draw seven
 * bars, and one that drew the right five against the wrong maximum would draw them all shorter.
 * The expectation is written as proportions of the tallest bar in the window (`RMV_SPARK_STEPS`
 * cells), which is what a bar measured from zero means.
 */
it('draws the window the figure is averaged over, and not the whole logbook', async () => {
  const trip = [20, 20, 12, 6, 2, 12, 6].map((value, index) =>
    gasDive(value, { date: daysAgo(20 - index) }),
  );
  mockUseDives.mockReturnValue(divesState(trip));
  const t = await show();
  expect(rmvBars(t)).toEqual([
    RMV_SPARK_STEPS,
    RMV_SPARK_STEPS / 2,
    RMV_SPARK_STEPS / 6,
    RMV_SPARK_STEPS,
    RMV_SPARK_STEPS / 2,
  ]);
  // Drawn, and still nothing the sheet did not hand out: a bar whose height was composed inline
  // at render is the "dropped-in chart" `unexpectedGraphics` exists to report.
  expect(unexpectedGraphics(t, 'light')).toEqual([]);
});

/**
 * **A trip whose RMV is worth reading in either system**, and the fixture the two tests below
 * share. Six gas dives oldest-first, so `rmvTrend` has a window and a window before it: the
 * earliest dive alone is `previous` (20 l/min), and the five after it average to exactly 14.
 */
const gasTrip = () => [20, 12, 16, 14, 14, 14].map((value, index) => gasDive(value, { date: daysAgo(20 - index) }));

/**
 * **§3 promises units follow the diver, and until M3 this was the one figure that escaped it.**
 * RMV was rendered as `l/min` whatever Settings said — on a screen whose `Deepest` figure had
 * already converted to feet — because `format/units.ts` had grouped it with a cylinder's SIZE,
 * whose imperial counterpart genuinely is a different quantity. An RMV is not: it is free gas at
 * surface pressure per minute, which is exactly what a cubic foot measures.
 *
 * All three places the figure reaches a diver are asserted together, because they are three
 * renderings of one number and the failure worth catching is two of them agreeing: the row, the
 * trend caption that names where it moved from, and the sparkline's spoken series — the only
 * place the per-dive values appear at all, so a screen reader left in litres would be the one
 * reader here given a different number from everyone else.
 *
 * 14 l/min is 0.49 cu ft/min and 20 is 0.71, so no expectation below can be satisfied by the
 * metric figure wearing an imperial word.
 */
it('reads the whole RMV group in the diver’s own units, caption and spoken series included', async () => {
  mockUseDives.mockReturnValue(divesState(gasTrip()));
  mockUseUnitSystem.mockReturnValue('imperial');
  const t = await show();

  expect(counters(t)).toMatchObject({
    RMV: '0.49 cu ft/min',
    Trend: 'down from 0.71 cu ft/min',
  });
  expect(rmvSeriesLabel(t)).toBe(
    'Each dive, oldest to newest: 0.42 cu ft/min, 0.57 cu ft/min, 0.49 cu ft/min, 0.49 cu ft/min, 0.49 cu ft/min',
  );
  // Nothing left in the other system anywhere on the screen — the half-converted state this
  // screen actually shipped in.
  expect(textIn(t).join(' ')).not.toContain('l/min');
  expect(rmvSeriesLabel(t)).not.toContain('l/min');

  // The bars are unitless and must not move: each is its share of the tallest in the window,
  // and a ratio of two rates is the same ratio in either unit.
  expect(rmvBars(t)).toHaveLength(5);
});

/** The metric half of the pair above, on the same six dives — the identity, so a metric diver
 * reads exactly the number `rmv` returned and this cannot pass by converting both ways. */
it('reads the same trip in litres per minute for a metric diver', async () => {
  mockUseDives.mockReturnValue(divesState(gasTrip()));
  const t = await show();
  expect(counters(t)).toMatchObject({ RMV: '14.0 l/min', Trend: 'down from 20.0 l/min' });
  expect(rmvSeriesLabel(t)).toBe(
    'Each dive, oldest to newest: 12.0 l/min, 16.0 l/min, 14.0 l/min, 14.0 l/min, 14.0 l/min',
  );
});

// --- The frame ---

// §0.6 gives the capsule to screens with something to do to their data — search it, add to it,
// switch its layer. This one is a read of a logbook written elsewhere, so it floats none, and
// its title takes the full content column with no trailing cap reserved for glass that is not
// there.
it('floats no action capsule, so its title needs no cap', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  const t = await show();
  const styles = makeStyles('light');
  expect(allNodes(t).some((n) => hasStyle(n, styles.capsuleFloat))).toBe(false);
  expect(allNodes(t).some((n) => hasStyle(n, styles.statsHeading))).toBe(true);
});

// The last row's clearance is the device's, not a constant (`screenBottomInset`,
// theme/styles.ts): this ScrollView is its root's only child, so it runs to the bottom of the
// display and what the inset reports on a screen inside `(tabs)` already contains the Liquid
// Glass bar. Without it the last counter scrolls under the glass — the defect that owner was
// written for, arriving on a third screen.
it('keeps its last counter clear of the tab bar', async () => {
  mockUseDives.mockReturnValue(divesState(logbook()));
  const t = await show();
  const styles = makeStyles('light');
  const content = allNodes(t)
    .flatMap((n) => [n.props?.contentContainerStyle].flat(5))
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null);
  expect(content).toContainEqual(styles.statsContent);
  // The mock safe-area provider reports 0 at the bottom, so what is asserted is that the OWNER
  // was asked rather than a number typed — `screenBottomInset` floors it at the app's own
  // minimum, which is what makes this comparison worth anything.
  expect(content).toContainEqual({ paddingBottom: screenBottomInset(0) });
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

  /** The screen's fixed inventory — the chip, six tile labels, two section labels and the Gas
   * group's two rows — beside the figures, which have spoken Czech since M3g. */
  it('names every chip, tile, section and row in Czech', async () => {
    mockUseDives.mockReturnValue(divesState([gasDive(18.4)]));
    const t = await show();
    const said = textIn(t);
    expect(said).toContain('Statistiky');
    expect(said).toContain('Celkově');
    expect(said).toContain('Ponory');
    expect(said).toContain('Pod vodou');
    expect(said).toContain('Nejhlubší');
    expect(said).toContain('Prům. hloubka');
    expect(said).toContain('Lokality');
    expect(said).toContain('Země');
    expect(said).toContain('Ponory podle hloubky');
    expect(said).toContain('Ponory podle zemí');
    expect(said).toContain('Plyn');
    expect(said).toContain('RMV');
    expect(said).toContain('Trend');
    expect(said).not.toContain('All time');
    expect(said).not.toContain('Deepest');
    expect(lineIn(t)).toMatch(/^od .* · poslední ponor /u);
  });

  /** The sentence this screen says when it has nothing to count. */
  it('says what it cannot count, in Czech', async () => {
    mockUseDives.mockReturnValue(divesState([]));
    const empty = await show();
    expect(textIn(empty).join(' ')).toContain('Zatím není co počítat.');
  });

  /** The countries sentence, which is the one sentence on this screen explaining a structural dash. */
  it('explains the missing countries in Czech', async () => {
    mockUseDives.mockReturnValue(divesState([gasDive(18.4)]));
    const t = await show();
    expect(textIn(t).join(' ')).toContain('Země pocházejí z lokalit ve sdíleném katalogu.');
  });

  /** A country row's name and its declined noun, both in the app's language. */
  it('names a country and declines its dives in Czech', async () => {
    mockUseDives.mockReturnValue(divesState(twoYears()));
    mockUseDiveSites.mockReturnValue(twoCountries());
    const t = await show();
    expect(countryRowsIn(t)).toEqual([
      ['Chorvatsko', '2 ponory · nejhlubší 41,2 m'],
      ['Egypt', '1 ponor · nejhlubší 28,5 m'],
    ]);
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
    mockUseDives.mockReturnValue(divesState([gasDive(18.4)]));
    const t = await show();
    expect(textIn(t)).toContain('Stats');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Statistiky');
    expect(textIn(t)).not.toContain('Stats');
  });
});

describe('two columns (#143)', () => {
  const windowed = useWindowLayout as jest.Mock;
  const styles = makeStyles('light');
  const columns = (t: RenderResult) => [styles.statsLeft, styles.statsRight].map((style) => allNodes(t).find((n) => hasStyle(n, style)));
  const says = (node: Node | undefined) => (node === undefined ? '' : deepText(node));

  beforeEach(() => {
    windowed.mockReturnValue({ wide: true, rail: 'full', pane: 880 });
    mockUseDiveSites.mockReturnValue(twoCountries());
  });
  afterEach(() => {
    windowed.mockReturnValue({ wide: false, rail: 'none', pane: 393 });
  });

  it('puts the tiles and the bands on the left, the countries and the gas on the right', async () => {
    mockUseDives.mockReturnValue(divesState(twoYears()));
    const [left, right] = columns(await show());
    expect(says(left)).toContain('Deepest');
    expect(says(left)).toContain('Dives by depth band');
    expect(says(left)).not.toContain('Croatia');
    expect(says(right)).toContain('Croatia');
    expect(says(right)).toContain('RMV');
    expect(says(right)).not.toContain('Deepest');
  });

  it('says what one column says, no more and no less', async () => {
    mockUseDives.mockReturnValue(divesState(twoYears()));
    const two = textIn(await show());
    windowed.mockReturnValue({ wide: true, rail: 'full', pane: 879 });
    const t = await show();
    expect(columns(t)).toEqual([undefined, undefined]);
    expect([...two].sort()).toEqual([...textIn(t)].sort());
  });

  // Seen in a browser: the title kept the page's 640 in the middle of 924, and began 142 px inside the
  // tiles under it. On every branch, or it would move when the figures land.
  it.each([
    ['figures', () => divesState(twoYears())],
    ['nothing yet', () => divesState([], { resolved: false })],
    ['an empty logbook', () => divesState([])],
  ] as const)('starts the title where the columns start, over %s', async (_name, state) => {
    mockUseDives.mockReturnValue(state());
    const heading = allNodes(await show()).find((n) => hasStyle(n, styles.statsHeading));
    expect(StyleSheet.flatten(heading!.props.style)).toMatchObject({ maxWidth: 924 });
  });

  // A year holding only dives still ahead draws no country section (#40).
  it('gives the right column to the gas alone when there are no countries to name', async () => {
    mockUseDives.mockReturnValue(divesState([dive({ date: '2999-01-02', siteName: 'Vis' })]));
    const [left, right] = columns(await show());
    expect(says(right)).toContain('RMV');
    expect(says(right)).not.toContain('country');
    expect(says(left)).toContain('Dives by depth band');
  });
});

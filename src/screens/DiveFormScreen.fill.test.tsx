// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason DiveFormScreen.test.tsx's own preamble documents at length:
// every `jest.mock()` call is hoisted above every import, and its factory may only close over
// out-of-scope identifiers whose names start with `mock`/`require`.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { Alert, StyleSheet } from 'react-native';
import { useFocusEffect, usePreventRemove } from 'expo-router';

import { getDiveSite } from '../db/catalogue';
import { updateDive } from '../db/dives';
import { useDives } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { useOpenFormGroups } from '../db/useOpenFormGroups';
import { useUnitSystem } from '../db/useUnitSystem';
import { dive } from '../domain/diveFixture';
import { missingBasics } from '../domain/unfinished';
import { formatDepth, formatDiveDate } from '../format/display';
import { type Dive, type DiveSite, type Tank } from '../domain/types';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { openPlacePicker, type PlacePick, type PlacePickRequest } from '../navigation/placePick';
import { makeStyles } from '../theme/styles';
import { setTextSize } from '../testing/textSize';
import { drawnFields, walkedFields } from '../testing/walkFields';
import DiveFormScreen from './DiveFormScreen';

/*
 * **The *Fill in* page** (#40, the spec's "Fill in (strip 3)"): `DiveFormScreen` with
 * `mode="fill"`, which asks an unfinished dive only for what it is missing and what the diver
 * usually adds, and otherwise behaves as the edit form it is — the same seed, the same save, the
 * same not-found state. What the full form does with each row is `DiveFormScreen.test.tsx`'s;
 * this file is about which rows the page shows, in what order, and that they stay.
 */

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
jest.mock('../db/useOpenFormGroups', () => ({ useOpenFormGroups: jest.fn() }));
jest.mock('../db/settings', () => ({ ...jest.requireActual('../db/settings'), setOpenFormGroups: jest.fn(() => Promise.resolve()) }));
jest.mock('../db/dives', () => ({ createDive: jest.fn(), updateDive: jest.fn() }));
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
// §2.1's site defaults ask the catalogue what a picked site says about its water (#53).
jest.mock('../db/catalogue', () => ({ getDiveSite: jest.fn() }));
// The Site row opens the picker page; a test answers it the way the picker does, through `onPick`.
jest.mock('../navigation/placePick', () => ({ openPlacePicker: jest.fn() }));
// The one catalogue row the Site row (and #44's country) reads, by id.
jest.mock('../db/useDiveSite', () => ({ useDiveSite: jest.fn() }));
jest.mock('../db/useDiveCenter', () => ({ useDiveCenter: jest.fn(() => null) }));
jest.mock('../db/useGearItems', () => ({
  useGearItems: jest.fn(() => ({ items: [], resolved: true, error: undefined })),
}));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  // The discard guard is `DiveFormScreen.test.tsx`'s subject; here it is accepted and dropped,
  // and the `disablePrevention` it returns is real enough for a save to call.
  useNavigation: jest.fn(() => ({ dispatch: jest.fn(), setOptions: jest.fn() })),
  usePreventRemove: jest.fn(() => () => {}),
  // Recorded, so a pick can hand focus back to the form (`regainFocus`).
  useFocusEffect: jest.fn(),
}));

const mockUseDives = useDives as jest.Mock;
const mockUpdate = updateDive as jest.Mock;
const mockGetSite = getDiveSite as jest.Mock;
const mockOpenPicker = openPlacePicker as jest.Mock;
const mockUseDiveSite = useDiveSite as jest.Mock;
const mockUseOpenGroups = useOpenFormGroups as jest.Mock;
const mockUseFocusEffect = useFocusEffect as jest.Mock;

/**
 * Everything Jest's modern fake timers can take over EXCEPT the clock — `DiveFormScreen.test.tsx`'s
 * list, for its reason: the rule counts its 30 days and its reference set from today, so `Date`
 * is pinned and nothing the React tree schedules is.
 */
const CLOCK_ONLY = [
  'hrtime', 'nextTick', 'performance', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame',
  'requestIdleCallback', 'cancelIdleCallback',
  'setImmediate', 'clearImmediate',
  'setInterval', 'clearInterval',
  'setTimeout', 'clearTimeout',
] as const;

/** Today, for every test here: 1 December 2026. */
const TODAY = '2026-12-01';

/** What `useDives()` holds — a fresh array and map per call, as the real hook hands back
 * (`DiveFormScreen.test.tsx`'s `stubDives` records what the stable-object fiction once hid). */
function stubDives(dives: Dive[], numbers: [string, number][] = []) {
  mockUseDives.mockImplementation(() => ({
    dives: [...dives],
    numbers: new Map(numbers),
    error: undefined,
    resolved: true,
  }));
}

/** What the diver last decided about each group (§2.2); `{}` is a diver who decided nothing. */
function stubOpenGroups(remembered: Record<string, boolean> = {}) {
  mockUseOpenGroups.mockImplementation(() => ({ remembered: { ...remembered }, resolved: true }));
}

/** A cylinder as stored, with only what a case cares about. */
const tank = (over: Partial<Tank> = {}): Tank => ({
  role: null, sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232,
  o2Pct: 21, hePct: null, startBar: 200, endBar: 50, ...over,
});

/** A catalogue row as the device holds it, saying only what a case names. */
const catalogued = (name: string, id: string, says: Partial<DiveSite> = {}): DiveSite => ({
  id,
  name,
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
  ...says,
});

/**
 * Three earlier dives that teach the rule a habit (`usualExtras`, `missingBasics`): each has a
 * site and a max depth, plus whatever `over` says they all hold. Dated before the dive under
 * test and inside the 30 days, so they are its reference set.
 */
function habitOf(over: Partial<Dive>): Dive[] {
  return ['2026-11-20', '2026-11-22', '2026-11-24'].map((date) =>
    dive({ date, siteName: 'House Reef', maxDepthM: 20, ...over }),
  );
}

/** Renders the page for `target`, numbered #12, beside `others`. */
async function renderFill(target: Dive, others: Dive[]): Promise<RenderResult> {
  stubDives([target, ...others], [[target.id, 12]]);
  return render(<DiveFormScreen mode="fill" diveId={target.id} />);
}

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function buttonsOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : [];
}

function findButton(t: RenderResult, labelIncludes: string) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').includes(labelIncludes));
}

function findTextInput(t: RenderResult, label: string) {
  return (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []).find(
    (n) => String(n.props?.accessibilityLabel ?? '') === label,
  );
}

/** A row's own control, by the `label: value` it announces (a picker row, a chip, a rating dot). */
function findLabelled(t: RenderResult, label: string) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').startsWith(`${label}: `));
}

/** What a picker row shows, from the `label: value` it announces. */
function shownIn(t: RenderResult, label: string): string {
  return String(findLabelled(t, label)?.props?.accessibilityLabel ?? '').slice(`${label}: `.length);
}

/**
 * **Where things sit, top to bottom**: each needle's position in the page's text and the
 * accessibility labels of its controls, read in tree order. A row is found by its label's text;
 * an input or a chip by what it announces.
 */
function positionsOf(t: RenderResult, needles: readonly string[]): number[] {
  const marks = (t.root ? t.root.queryAll(() => true) : []).map((n) => {
    if (n.type === 'Text') return n.children.filter((c): c is string => typeof c === 'string').join('');
    return String(n.props?.accessibilityLabel ?? '');
  });
  return needles.map((needle) => marks.findIndex((mark) => mark === needle || mark.startsWith(`${needle}: `)));
}

async function typeInto(t: RenderResult, label: string, value: string) {
  const input = findTextInput(t, label);
  if (!input) throw new Error(`no field labelled ${label}`);
  await fireEvent.changeText(input, value);
}

async function pressSave(t: RenderResult) {
  const save = buttonsOf(t).find((n) => n.props?.accessibilityLabel === 'Save dive');
  if (!save) throw new Error('no Save control found');
  await fireEvent.press(save);
}

/** The form becoming the focused screen again — the picker closing. */
async function regainFocus() {
  const effects = new Set(mockUseFocusEffect.mock.calls.map(([effect]) => effect as () => void));
  await act(async () => {
    for (const effect of effects) effect();
  });
}

/** Picks a site on the Site row the way the picker hands one back, and lets the catalogue read
 * that follows answer. */
async function pickSite(t: RenderResult, pick: PlacePick) {
  const row = findLabelled(t, 'Site');
  if (!row) throw new Error('no Site row found');
  const before = mockOpenPicker.mock.calls.length;
  await fireEvent.press(row);
  const request = mockOpenPicker.mock.calls[before]?.[0] as PlacePickRequest | undefined;
  if (request === undefined) throw new Error('the Site row opened no picker');
  await act(async () => {
    request.onPick(pick);
  });
  await regainFocus();
  await act(async () => {});
}

/** The seven groups of the full form, written out by hand rather than read off the layout. */
const GROUP_TITLES = [
  'Times & depth',
  'Gas & cylinders',
  'Conditions',
  'Water & entry',
  'Equipment',
  'People',
  'Notes & rating',
] as const;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 10, 0), doNotFake: [...CLOCK_ONLY] });
  stubOpenGroups();
  mockGetSite.mockResolvedValue(null);
  mockUseDiveSite.mockReturnValue(null);
});

afterEach(() => {
  jest.useRealTimers();
});

// (a) — what the page asks of a dive with no site, whose diver usually adds avg depth and rating.
describe('a dive with no site, from a diver who usually adds avg depth and a rating', () => {
  const target = () =>
    dive({ id: 'target', date: '2026-11-28', centerName: 'Aqua', maxDepthM: 18 });
  const habit = () => habitOf({ avgDepthM: 12, rating: 4 });

  it('asks for the site under Missing and for avg depth then rating under You usually add', async () => {
    const t = await renderFill(target(), habit());
    const text = textIn(t);

    expect(text).toContain('Fill in dive #12');
    expect(text).toContain('Missing');
    expect(text).toContain('You usually add');
    expect(shownIn(t, 'Site')).toBe('Not set');
    expect(findTextInput(t, 'Avg depth')).toBeDefined();
    expect(findLabelled(t, 'Rating')).toBeDefined();
    const found = positionsOf(t, ['Missing', 'Site', 'You usually add', 'Avg depth', 'Rating']);
    expect(found.every((at) => at >= 0)).toBe(true);
    const [missing, site, usual, avg, rating] = found;
    expect(missing).toBeLessThan(site!);
    expect(site).toBeLessThan(usual!);
    expect(usual).toBeLessThan(avg!);
    expect(avg).toBeLessThan(rating!);
  });

  it('asks for nothing the dive already holds or the diver does not usually fill', async () => {
    const t = await renderFill(target(), habit());
    // Max depth is recorded; duration and the pressures are not a habit of this diver's.
    expect(findTextInput(t, 'Max depth')).toBeUndefined();
    expect(findTextInput(t, 'Duration')).toBeUndefined();
    expect(findTextInput(t, 'Start pressure')).toBeUndefined();
    // None of the full form's groups, nor its other rows.
    for (const title of GROUP_TITLES) expect(findButton(t, title)).toBeUndefined();
    expect(findLabelled(t, 'Centre')).toBeUndefined();
    expect(findLabelled(t, 'Date')).toBeUndefined();
  });

  it('names the dive under its heading: date, centre, and the depth where there is no site', async () => {
    const t = await renderFill(target(), habit());
    expect(textIn(t)).toContain([formatDiveDate('2026-11-28'), 'Aqua', formatDepth(18, 'metric')].join(' · '));
  });
});

/** A diver who records duration and both pressures on every dive (a site and depth too). */
const recordsEverything = () =>
  habitOf({ durationMin: 45, tanks: [tank({ startBar: 210, endBar: 60 })] });

/** (b)–(d)'s dive: at a site, a start pressure of 200, and nothing else measured. */
const startedOnly = () =>
  dive({
    id: 'target',
    date: '2026-11-28',
    timeIn: '09:40',
    siteName: 'Blue Hole',
    tanks: [tank({ startBar: 200, endBar: null })],
  });

// (b) — the measurements a dive at a site is missing, and a row that stays while it is filled.
describe('a dive at a site with a start pressure and nothing else', () => {
  // #200: the boxes were 62 by 36 at every text size, and at the largest `200` was read as 2.
  it('grows the pressure boxes with a large text, and leaves them at an ordinary one', async () => {
    const boxOf = (t: RenderResult) => StyleSheet.flatten(findTextInput(t, 'Start pressure')?.props?.style as never) as { width: number; height: number };
    const plain = await renderFill(startedOnly(), recordsEverything());
    expect(boxOf(plain)).toMatchObject({ width: 62, height: 36 });
    await plain.unmount();
    setTextSize(3.571);
    const large = boxOf(await renderFill(startedOnly(), recordsEverything()));
    expect(large.width).toBeGreaterThan(3 * 0.6 * 15 * 3.571);
    expect(large.height).toBeGreaterThan(15 * 1.3 * 3.571);
  });

  it('asks for max depth, duration and the pressure row, keeping the 200 already there', async () => {
    const t = await renderFill(startedOnly(), recordsEverything());

    expect(findLabelled(t, 'Site')).toBeUndefined();
    expect(findTextInput(t, 'Max depth')).toBeDefined();
    expect(findTextInput(t, 'Duration')).toBeDefined();
    expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('200');
    expect(findTextInput(t, 'End pressure')?.props?.value).toBe('');
    const [depth, duration, start] = positionsOf(t, ['Max depth', 'Duration', 'Start pressure']);
    expect(depth).toBeLessThan(duration!);
    expect(duration).toBeLessThan(start!);
    // Nothing usual is empty, so there is no second cluster at all.
    expect(textIn(t)).not.toContain('You usually add');
  });

  it('keeps a row while it is being filled', async () => {
    const t = await renderFill(startedOnly(), recordsEverything());
    await typeInto(t, 'Max depth', '24');
    await typeInto(t, 'End pressure', '70');

    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('24');
    expect(findTextInput(t, 'End pressure')?.props?.value).toBe('70');
    expect(findTextInput(t, 'Duration')).toBeDefined();
  });

  // The dive exists and stays as it was, so it is the changes that would go (#143; until then this
  // page asked *Discard this dive?* about a dive in the logbook).
  it('asks about the changes on the way out, and not about the dive', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let held: ((event: { repeat: () => void }) => void) | undefined;
    (usePreventRemove as jest.Mock).mockImplementation((prevent: boolean, callback: typeof held) => {
      if (prevent) held = callback;
      return () => {};
    });
    try {
      const t = await renderFill(startedOnly(), recordsEverything());
      await typeInto(t, 'Max depth', '24');
      await act(async () => held!({ repeat: jest.fn() }));
      expect(alert.mock.calls[0]!.slice(0, 2)).toEqual(['Discard your changes?', 'This dive will stay as it was.']);
    } finally {
      alert.mockRestore();
      (usePreventRemove as jest.Mock).mockImplementation(() => () => {});
    }
  });

  it('asks a sidemount pair only for the side missing its reading', async () => {
    const pair = dive({
      id: 'target',
      date: '2026-11-28',
      siteName: 'Blue Hole',
      maxDepthM: 21,
      durationMin: 50,
      tanks: [
        tank({ role: 'left', startBar: 200, endBar: 70 }),
        tank({ role: 'right', startBar: 210, endBar: null }),
      ],
    });
    const t = await renderFill(pair, recordsEverything());

    expect(findTextInput(t, 'Right start pressure')?.props?.value).toBe('210');
    expect(findTextInput(t, 'Right end pressure')?.props?.value).toBe('');
    expect(findTextInput(t, 'Left end pressure')).toBeUndefined();
  });

  it('keeps its rows when the stored dive fills in underneath the open page', async () => {
    // A sync landing while the page is open — the max depth written on another phone. The page
    // asked once, as it opened, and a row does not vanish from under the diver for it.
    const t = await renderFill(startedOnly(), recordsEverything());
    stubDives([{ ...startedOnly(), maxDepthM: 26, durationMin: 41 }, ...recordsEverything()], [['target', 12]]);
    await t.rerender(<DiveFormScreen mode="fill" diveId="target" />);

    expect(findTextInput(t, 'Max depth')).toBeDefined();
    expect(findTextInput(t, 'Duration')).toBeDefined();
    expect(textIn(t)).toContain('Fill in dive #12');
  });

  it('names the dive by its site rather than a depth', async () => {
    const t = await renderFill(startedOnly(), recordsEverything());
    expect(textIn(t)).toContain([formatDiveDate('2026-11-28'), '09:40', 'Blue Hole'].join(' · '));
  });

  it('walks the arrows over the keys down the rows the page shows', async () => {
    (useKeyboardShown as jest.Mock).mockReturnValue(true);
    const t = await renderFill(startedOnly(), habitOf({ durationMin: 45, avgDepthM: 12, tanks: [tank()] }));
    const rows = ['Max depth', 'Duration', 'Start pressure', 'End pressure', 'Avg depth'];
    expect(drawnFields(t)).toEqual(rows);
    expect(await walkedFields(t, 'Next field', 0)).toEqual(rows);
    expect(await walkedFields(t, 'Previous field', rows.length - 1)).toEqual([...rows].reverse());
    (useKeyboardShown as jest.Mock).mockReturnValue(false);
  });
});

// (c) — the form's own save, and an unfinished dive that stays unfinished.
it('saves what was filled through the edit path and leaves a dive still missing something tagged', async () => {
  const target = startedOnly();
  const others = recordsEverything();
  mockUpdate.mockResolvedValue(target);
  const t = await renderFill(target, others);
  await typeInto(t, 'Max depth', '24');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  expect(mockUpdate.mock.calls[0]?.[1]).toBe('target');
  const patch = mockUpdate.mock.calls[0]?.[2] as Partial<Dive>;
  expect(patch).toEqual({ maxDepthM: 24 });
  // Duration and the end pressure are still empty, so the dive keeps its mark.
  expect(missingBasics({ ...target, ...patch }, [{ ...target, ...patch }, ...others], TODAY)).toEqual([
    'duration',
    'endPressure',
  ]);
});

// (d) — the switch to the full form, in place, over the same values.
describe('Open the full form', () => {
  it('shows every group under Edit dive and keeps what was typed', async () => {
    // *Times & depth* collapsed on the diver's last dive, and this dive holds nothing in it — not
    // even a time in, which would open the group by itself: the depth typed here must not land in
    // a closed group on the way over.
    stubOpenGroups({ times: false });
    const t = await renderFill({ ...startedOnly(), timeIn: null }, recordsEverything());
    await typeInto(t, 'Max depth', '24');

    const open = findButton(t, 'Open the full form');
    expect(textIn(t)).toContain('every field of this dive');
    if (!open) throw new Error('no Open the full form row');
    await fireEvent.press(open);

    const text = textIn(t);
    expect(text).toContain('Edit dive');
    expect(text).not.toContain('Fill in dive #12');
    for (const title of GROUP_TITLES) expect(findButton(t, title)).toBeDefined();
    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('24');
    expect(findLabelled(t, 'Site')).toBeDefined();
    expect(findLabelled(t, 'Date')).toBeDefined();
  });
});

// (e) — a site pick applies the form's own site rules, and every row it changed joins the page.
describe('picking a site', () => {
  const noSite = () => dive({ id: 'target', date: '2026-11-28', maxDepthM: 18 });

  it('adds the water body it set under the Site row', async () => {
    mockGetSite.mockImplementation((_db: unknown, id: string) =>
      Promise.resolve(id === 'site-lake' ? catalogued('Lake Reef', 'site-lake', { waterBody: 'lake' }) : null),
    );
    const t = await renderFill(noSite(), habitOf({ rating: 4 }));
    expect(findLabelled(t, 'Water body')).toBeUndefined();

    await pickSite(t, { id: 'site-lake', name: 'Lake Reef' });

    const chip = buttonsOf(t).find(
      (n) => n.props?.accessibilityLabel === `Water body: Lake` && n.props?.accessibilityState?.selected === true,
    );
    expect(chip).toBeDefined();
    expect(textIn(t)).toContain('from the site');
    const [site, water, usual] = positionsOf(t, ['Site', 'Water body', 'You usually add']);
    expect(site).toBeLessThan(water!);
    expect(water).toBeLessThan(usual!);
  });

  it('stops saying the site set a row once the stored dive says the same', async () => {
    mockGetSite.mockImplementation((_db: unknown, id: string) =>
      Promise.resolve(id === 'site-lake' ? catalogued('Lake Reef', 'site-lake', { waterBody: 'lake' }) : null),
    );
    const others = habitOf({ rating: 4 });
    const t = await renderFill(noSite(), others);
    await pickSite(t, { id: 'site-lake', name: 'Lake Reef' });
    expect(textIn(t)).toContain('from the site');

    // A sync brings the dive with its water, and the unit preference seeds the form again.
    stubDives([{ ...noSite(), waterBody: 'lake' }, ...others], [['target', 12]]);
    (useUnitSystem as jest.Mock).mockReturnValue('imperial');
    await t.rerender(<DiveFormScreen mode="fill" diveId="target" />);
    (useUnitSystem as jest.Mock).mockReturnValue('metric');

    expect(findLabelled(t, 'Water body')).toBeDefined();
    expect(textIn(t)).not.toContain('from the site');
  });

  it('keeps an added row when a later pick takes its value away again', async () => {
    mockGetSite.mockImplementation((_db: unknown, id: string) =>
      Promise.resolve(id === 'site-lake' ? catalogued('Lake Reef', 'site-lake', { waterBody: 'lake' }) : null),
    );
    const t = await renderFill(noSite(), habitOf({ rating: 4 }));
    await pickSite(t, { id: 'site-lake', name: 'Lake Reef' });
    // A site the catalogue knows nothing about hands the water body back to the stored dive's,
    // which is none — and the row stays where it was, empty, rather than vanishing under the diver.
    await pickSite(t, { id: 'site-quiet', name: 'Quiet Reef' });
    expect(findLabelled(t, 'Water body')).toBeDefined();
    expect(
      buttonsOf(t).some(
        (n) =>
          String(n.props?.accessibilityLabel ?? '').startsWith('Water body: ') &&
          n.props?.accessibilityState?.selected === true,
      ),
    ).toBe(false);
  });

  it('adds the back-gas cylinder when the site changes the size the app assumed', async () => {
    // A dive logged with no site was given the usual rental cylinder of nowhere in particular;
    // a site in Egypt assumes the aluminium 80 instead (#44).
    const target = dive({
      id: 'target',
      date: '2026-11-28',
      maxDepthM: 18,
      tanks: [tank({ role: 'back', sizeBasis: 'assumed', sizeL: 12, material: 'steel', workingBar: 232 })],
    });
    mockUseDiveSite.mockImplementation((id: string | null) =>
      id === 'site-eg' ? catalogued('Ras Mohammed', 'site-eg', { country: 'EG' }) : null,
    );
    const t = await renderFill(target, habitOf({ rating: 4 }));
    expect(findLabelled(t, 'Cylinder')).toBeUndefined();

    await pickSite(t, { id: 'site-eg', name: 'Ras Mohammed' });

    await waitFor(() => expect(findLabelled(t, 'Cylinder')).toBeDefined());
    expect(shownIn(t, 'Cylinder').startsWith('≈ ')).toBe(true);
    expect(textIn(t).some((line) => line.startsWith('usual in '))).toBe(true);
    const [site, cylinder, usual] = positionsOf(t, ['Site', 'Cylinder', 'You usually add']);
    expect(site).toBeLessThan(cylinder!);
    expect(cylinder).toBeLessThan(usual!);
  });

  /**
   * **A sidemount split on the added *Cylinder* row** (the PR review's finding): the side it adds
   * has no pressures, and when the diver records them the dive would be missing them again — so
   * the page asks for the new side too, rather than saving a dive still tagged after a *Fill in*
   * that never asked for that side.
   */
  describe('splitting the added cylinder into sidemount', () => {
    /** No site and no pressures, on the rental cylinder assumed for nowhere in particular. */
    const unpressured = () =>
      dive({
        id: 'target',
        date: '2026-11-28',
        maxDepthM: 18,
        durationMin: 44,
        tanks: [tank({ role: 'back', sizeBasis: 'assumed', startBar: null, endBar: null })],
      });

    /** Picks the Egyptian site, opens the *Cylinder* row it adds and presses a rig tile. */
    async function pickAndRig(t: RenderResult, rig: 'Single' | 'Sidemount') {
      if (findLabelled(t, 'Cylinder') === undefined) {
        await pickSite(t, { id: 'site-eg', name: 'Ras Mohammed' });
        await waitFor(() => expect(findLabelled(t, 'Cylinder')).toBeDefined());
      }
      const row = findLabelled(t, 'Cylinder');
      if (row?.props?.accessibilityState?.expanded !== true) await fireEvent.press(row!);
      const tile = findLabelled(t, 'Configuration')
        ? buttonsOf(t).find((n) => n.props?.accessibilityLabel === `Configuration: ${rig}`)
        : undefined;
      if (!tile) throw new Error(`no ${rig} tile`);
      await fireEvent.press(tile);
    }

    beforeEach(() => {
      mockUseDiveSite.mockImplementation((id: string | null) =>
        id === 'site-eg' ? catalogued('Ras Mohammed', 'site-eg', { country: 'EG' }) : null,
      );
    });

    it('asks both sides for their pressures, and filling both clears the mark', async () => {
      const target = unpressured();
      const others = habitOf({ durationMin: 45, tanks: [tank()] });
      mockUpdate.mockResolvedValue(target);
      const t = await renderFill(target, others);
      expect(findTextInput(t, 'Start pressure')).toBeDefined();

      await pickAndRig(t, 'Sidemount');

      expect(findTextInput(t, 'Left start pressure')).toBeDefined();
      expect(findTextInput(t, 'Right start pressure')).toBeDefined();
      await typeInto(t, 'Left start pressure', '200');
      await typeInto(t, 'Left end pressure', '90');
      await typeInto(t, 'Right start pressure', '210');
      await typeInto(t, 'Right end pressure', '80');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

      const patch = mockUpdate.mock.calls[0]?.[2] as Partial<Dive>;
      expect(patch.tanks).toEqual([
        expect.objectContaining({ role: 'left', startBar: 200, endBar: 90 }),
        expect.objectContaining({ role: 'right', startBar: 210, endBar: 80 }),
      ]);
      const saved = { ...target, ...patch };
      expect(missingBasics(saved, [saved, ...others], TODAY)).toEqual([]);
    });

    it('stops drawing the side a merge takes away, and asks it again on the next split', async () => {
      const t = await renderFill(unpressured(), habitOf({ durationMin: 45, tanks: [tank()] }));
      await pickAndRig(t, 'Sidemount');
      await pickAndRig(t, 'Single');

      expect(findTextInput(t, 'Start pressure')).toBeDefined();
      expect(findTextInput(t, 'Right start pressure')).toBeUndefined();
      expect(findTextInput(t, 'Left start pressure')).toBeUndefined();

      await pickAndRig(t, 'Sidemount');
      expect(findTextInput(t, 'Left start pressure')).toBeDefined();
      expect(findTextInput(t, 'Right start pressure')).toBeDefined();
    });

    it('asks nothing of the new side for a diver who does not record pressures', async () => {
      // The pressures are not this diver's habit, so neither side is missing them (`missingBasics`).
      const t = await renderFill(unpressured(), habitOf({ durationMin: 45 }));
      expect(findTextInput(t, 'Start pressure')).toBeUndefined();

      await pickAndRig(t, 'Sidemount');

      expect(findTextInput(t, 'Left start pressure')).toBeUndefined();
      expect(findTextInput(t, 'Right start pressure')).toBeUndefined();
    });
  });
});

// (f) — a stale link: nothing left to ask.
it('opens the full form for a dive with nothing to ask', async () => {
  const complete = dive({
    id: 'target',
    date: '2026-11-28',
    siteName: 'Blue Hole',
    maxDepthM: 22,
    durationMin: 48,
    tanks: [tank()],
  });
  const t = await renderFill(complete, recordsEverything());
  const text = textIn(t);
  expect(text).toContain('Edit dive');
  expect(text).not.toContain('Fill in dive #12');
  expect(text).not.toContain('Missing');
  for (const title of GROUP_TITLES) expect(findButton(t, title)).toBeDefined();
  expect(findButton(t, 'Open the full form')).toBeUndefined();
});

// (f′) — the same stale link to a dive that lacks only an extra the diver usually adds: extras
// accompany missing basics and never make a page of their own (the final review's ruling R5), so
// a complete dive is never asked anything here — as it wears no tag and no card.
it('opens the full form for a complete dive that lacks only a usual extra', async () => {
  const complete = dive({
    id: 'target',
    date: '2026-11-28',
    siteName: 'Blue Hole',
    maxDepthM: 22,
    durationMin: 48,
    tanks: [tank()],
    rating: null,
  });
  const history = habitOf({ durationMin: 45, tanks: [tank({ startBar: 210, endBar: 60 })], rating: 4 });
  expect(missingBasics(complete, [complete, ...history], TODAY)).toEqual([]);

  const t = await renderFill(complete, history);
  const text = textIn(t);
  expect(text).toContain('Edit dive');
  expect(text).not.toContain('Fill in dive #12');
  expect(text).not.toContain('You usually add');
  for (const title of GROUP_TITLES) expect(findButton(t, title)).toBeDefined();
  expect(findButton(t, 'Open the full form')).toBeUndefined();
});

// (g) — an id that names no dive: edit mode's own not-found state, never a write.
it('shows the edit form’s not-found state for an id that names no dive', async () => {
  stubDives(recordsEverything());
  const t = await render(<DiveFormScreen mode="fill" diveId="gone" />);
  expect(textIn(t)).toContain('Edit dive');
  await pressSave(t);

  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't find that dive"));
  expect(mockUpdate).not.toHaveBeenCalled();
});

// (h) — issue #46: the page is the form's own rows, so the rows it asks for keep their ⓘ — the
// page that asks for what is missing is where a diver most often wonders what a field is.
describe('field explanations on Fill in', () => {
  const marksIn = (t: RenderResult) =>
    buttonsOf(t)
      .map((n) => String(n.props?.accessibilityLabel ?? ''))
      .filter((label) => label.startsWith('About '));

  it('marks the usual avg depth, and nothing the page does not ask', async () => {
    const t = await renderFill(
      dive({ id: 'target', date: '2026-11-28', centerName: 'Aqua', maxDepthM: 18 }),
      habitOf({ avgDepthM: 12, rating: 4 }),
    );
    expect(marksIn(t)).toEqual(['About Avg depth']);
  });

  it('marks the pressure row it asks for', async () => {
    const t = await renderFill(startedOnly(), recordsEverything());
    expect(marksIn(t)).toContain('About Pressure');
  });
});

it('marks Full form as a fold', async () => {
  const t = await renderFill({ ...startedOnly(), timeIn: null }, recordsEverything());
  const row = findButton(t, 'Open the full form');
  if (!row) throw new Error('no Open the full form row');
  const marks = row.queryAll((n) => n.props?.testID === 'row-mark-fold');
  expect(marks.length).toBeGreaterThan(0);
  expect([marks[0]?.props.style].flat(5)).not.toContain(makeStyles('light').disclosureChevronExpanded);
});

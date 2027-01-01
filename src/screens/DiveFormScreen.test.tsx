// The package's own official Jest mock — see the jest.mock call below, and
// DivesScreen.test.tsx's own copy of this exact preamble, for why this screen's test needs
// it too: DiveFormScreen.tsx calls useSafeAreaInsets() for the same reason DivesScreen.tsx
// does (clearing the home indicator, DESIGN.md §0.6), gets a real SafeAreaProvider for free
// from expo-router's root layout in the app, and has no such ancestor when rendered bare
// here. Imported first, and named `mock...`, for the same babel-plugin-jest-hoist reason
// DivesScreen.test.tsx's own copy documents: a jest.mock() factory may only close over
// out-of-scope identifiers starting with `mock`/`require`, and every jest.mock() call is
// hoisted above every import regardless of where it sits textually.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { useLayoutEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, TextInput } from 'react-native';
import { router, useFocusEffect, useNavigation, usePreventRemove } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { WORD_JOINER } from '../components/CarriedMark';
import { useAuthSession } from '../cloud/useAuthSession';
import { getDiveSite } from '../db/catalogue';
import { createDive, updateDive } from '../db/dives';
import { useDiveCenter } from '../db/useDiveCenter';
import { useDiveCenters } from '../db/useDiveCenters';
import { useDives } from '../db/useDives';
import { useDiveSite } from '../db/useDiveSite';
import { useDiveSites } from '../db/useDiveSites';
import { useGearItems } from '../db/useGearItems';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { useOpenFormGroups } from '../db/useOpenFormGroups';
import { setOpenFormGroups } from '../db/settings';
import { useUnitSystem } from '../db/useUnitSystem';
import { CARRIED_FIELDS, TANK_PRESSURE_FIELDS } from '../domain/carryOver';
import { BACK_GAS_SIZES, GAS_KINDS, namedCylinder } from '../domain/cylinders';
import { dive } from '../domain/diveFixture';
import { diveFormSchema, outOfScaleNote, TANK_FIELDS } from '../domain/diveFormSchema';
import {
  formatCurrent,
  formatRig,
  formatSurge,
  formatTankMaterial,
  formatWaves,
  HE_LABEL,
  O2_LABEL,
  formatDiveDate as formatDiveDay,
} from '../format/display';
import {
  CONDITION_SCALE_VALUES,
  CONFIGURATION_VALUES,
  ENTRY_VALUES,
  RATING_MAX,
  RATING_VALUES,
  SALINITY_VALUES,
  SUIT_VALUES,
  TANK_MATERIAL_VALUES,
  VISIBILITY_VALUES,
  WATER_BODY_VALUES,
  WEATHER_VALUES,
  WEIGHTS_FEEL_VALUES,
  type Dive,
  type DiveCenter,
  type DiveFeature,
  type DiveSite,
  type GearItem,
  type Tank,
} from '../domain/types';
import { setActiveLanguage, t as translated } from '../i18n';
import { completeGearPick } from '../navigation/gearPick';
import { openPlacePicker, type PlacePick, type PlacePickRequest } from '../navigation/placePick';
import { themeFor } from '../theme/resolve';
import { fonts } from '../theme/fonts';
import { makeStyles } from '../theme/styles';
import { pressableStyleOf } from '../testing/pressableStyleOf';
import { paint, paintOf } from '../testing/svgPaint';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { drawnFields, walkedFields } from '../testing/walkFields';
import DiveFormScreen, {
  blankFormValues,
  CARRIED_WITHOUT_A_MARK,
  type FormGroupId,
  defaultOpenGroups,
  CORE_STRIP_FIELDS,
  FORM_GROUPS,
  FORM_GROUP_IDS,
  OFF_FORM_FIELDS,
  ON_THIS_DIVE_FIELDS,
} from './DiveFormScreen';
import { emptyRigWord } from './DiveFormGas';

jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// Task 6: DiveFormScreen.tsx now reads useDives() for carry-over and calls createDive on
// save, so this screen's test needs the same per-module mock split DivesScreen.test.tsx
// already established: the one read mocked here, the write mocked separately (below) so a
// save test can control exactly what it resolves or rejects with, without a real database.
// Task 7 gives updateDive a real caller: mode="edit" writes a patch of changed fields
// through it, and an edit never names `status`.
jest.mock('../cloud/catalogueDownload', () => ({ useCatalogueDownload: jest.fn(() => 'done') }));
jest.mock('../db/useDives', () => ({ useDives: jest.fn() }));
// M3m: the save footer now asks whether a keyboard is covering the bottom edge. Mocked so a
// test can raise one without a device — the hook's own behaviour is pinned in
// `useKeyboardShown.test.ts`, and this file is about what the footer does with the answer.
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
// The unit preference (§3), mocked per module exactly as `useDives` is above and for the
// same reason: it is a live database read, and this screen must be renderable in either
// system without one. Left on its own default, `metric`, by every test that does not care
// — which is what keeps the existing assertions below reading in metres, unchanged.
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));

// §2.2's remembered group state (M1h), mocked per module exactly as the three hooks above
// are, and for the identical reason: it is a live read of a settings row, and this screen must
// be renderable without a database. `stubOpenGroups` below is how a test says what was
// remembered; every test that does not call it gets §2.2's own defaults — nothing remembered,
// and the read has answered — which is what keeps every existing assertion here unchanged.
jest.mock('../db/useOpenFormGroups', () => ({ useOpenFormGroups: jest.fn() }));
// The write half of that memory. Mocked rather than left real because it reaches `db`, and
// because what these tests assert about it is exactly what it was HANDED — a screen that wrote
// the wrong set would look identical on screen.
jest.mock('../db/settings', () => ({ ...jest.requireActual('../db/settings'), setOpenFormGroups: jest.fn() }));
jest.mock('../db/dives', () => ({ createDive: jest.fn(), updateDive: jest.fn() }));
// Whether anybody is signed in — which the place rows' caption reads (*on this phone only* is a
// guest's). Mocked per module exactly as the database reads above are, and for a sharper
// reason: left real it answers off `cloud.configured`, which is a property of whether the test
// machine happens to have the two EXPO_PUBLIC variables set. **Its default here is a GUEST**,
// which makes the signed-in path something a test has to ask for out loud.
jest.mock('../cloud/useAuthSession', () => ({
  useAuthSession: jest.fn(() => ({ session: null, resolved: true })),
}));
// M2s: §2.1's site defaults ask `getDiveSite` what the paired row says about its own water.
// Mocked rather than left real because it reaches `db`, and what a `pickable` read actually
// returns for a merged, hidden or tombstoned row is `db/catalogue.test.ts`'s, not this file's.
jest.mock('../db/catalogue', () => ({ getDiveSite: jest.fn() }));
// Issue #19: the Site and Centre rows open the *Choose a site / Choose a centre* page, which is a
// route pushed over this form. Mocked at the hand-off rather than at the router, so a test can
// read the request the row made and answer it the way the picker (or the create page two screens
// up) does — through `onPick`. What the registry does with a token is `placePick.test.ts`'s.
jest.mock('../navigation/placePick', () => ({ openPlacePicker: jest.fn() }));
// The catalogue rows a paired name's caption is read from — live reads, mocked per module for
// `useDives`' reason. Both default to an empty catalogue in `beforeEach`.
jest.mock('../db/useDiveSites', () => ({ useDiveSites: jest.fn() }));
jest.mock('../db/useDiveCenters', () => ({ useDiveCenters: jest.fn() }));
// Since #36 each row reads its one catalogue row by id. A test still says what the device holds
// through the two table mocks above; the by-id reads answer from those rows (`beforeEach`), read
// without calling them, so a test can also say the form never reads a whole table.
jest.mock('../db/useDiveSite', () => ({ useDiveSite: jest.fn() }));
jest.mock('../db/useDiveCenter', () => ({ useDiveCenter: jest.fn() }));
// The diver's own gear (#58): which items a new dive offers, and so which of the last dive's
// carry. A live read, mocked per module for `useDives`' reason; `stubGear` says what it holds,
// and every test that does not call it gets a diver who owns no gear, read and answered.
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn() }));
// A successful save calls router.back()/canGoBack() (returnToList, DiveFormScreen.tsx) —
// the identical shape DiveDetailScreen.test.tsx's own mock already uses for the same
// canGoBack()-guarded pattern in that screen's BackButton.
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
  // M3m's discard guard reads these two. Left bare here and given their behaviour in
  // `beforeEach` below rather than in this factory, for the hoisting reason this file's own
  // preamble documents: a `jest.mock` factory runs when `expo-router` is first required, which
  // is before any `const` in this module has initialised, so an object built here and
  // referenced there would be read in its temporal dead zone.
  useNavigation: jest.fn(),
  usePreventRemove: jest.fn(),
  // The place rows release their one-shot claim when the form is focused again (issue #19).
  // Recorded rather than run, so a test says when the form regains focus (`regainFocus`).
  useFocusEffect: jest.fn(),
}));

/**
 * **The guard every exit from this form goes through** (M3m; `usePreventRemove` since #86).
 *
 * `‹ Cancel`, iOS' edge-swipe and Android's hardware back all dispatch an action that removes
 * this route, and expo-router holds back every one of them while the screen's latest
 * `usePreventRemove(true, …)` stands, calling the hook's callback instead. That is why the
 * discard guard is one hook rather than a handler bolted to each control, and it is why this
 * harness captures what the screen hands the hook rather than pressing anything: pressing
 * Cancel would only ever exercise one of the three doors.
 *
 * Modelled on expo-router's own implementation rather than stubbed: a removal is held back
 * exactly when the latest render asked for it and nothing has lifted it since — the returned
 * `disablePrevention`, or `repeat`, which lifts it and dispatches the stopped action. A change
 * of the hook's first argument arms it afresh, as the real hook's layout effect does.
 */
type PreventRemoveCallback = (options: { data: { action: { type: string } }; repeat: () => void }) => void;
const guard: { prevent: boolean; lifted: boolean; callback?: PreventRemoveCallback } = { prevent: false, lifted: false };
const mockDispatch = jest.fn();
const mockSetOptions = jest.fn();

/** A diver's exit, and whether the screen held it back — read back from the guard itself, so a
 * test learns whether the exit was actually stopped instead of merely whether a spy ran. */
interface LeaveEvent {
  data: { action: { type: string } };
  defaultPrevented: boolean;
}

/** Makes the exit a diver's gesture produces, and hands back the event so the test can read
 * whether the screen let it through. */
async function tryToLeave(): Promise<LeaveEvent> {
  const event: LeaveEvent = { data: { action: { type: 'POP' } }, defaultPrevented: false };
  await act(async () => {
    if (!guard.prevent || guard.lifted) return;
    event.defaultPrevented = true;
    guard.callback?.({
      data: event.data,
      repeat: () => {
        guard.lifted = true;
        mockDispatch(event.data.action);
      },
    });
  });
  return event;
}

/** The discard dialog's own destructive button, out of the real `confirmDestructive` —
 * spied at the `Alert` exactly as `DiveDetailScreen.test.tsx` spies on its delete. */
function discardButton(): { text?: string; style?: string; onPress?: () => void } | undefined {
  const buttons = (alertSpy.mock.calls[0]?.[2] ?? []) as { text?: string; style?: string; onPress?: () => void }[];
  return buttons.find((b) => b.style === 'destructive');
}

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

const mockUseDives = useDives as jest.Mock;
const mockKeyboardShown = useKeyboardShown as jest.Mock;
const mockCreate = createDive as jest.Mock;
const mockUpdate = updateDive as jest.Mock;
const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockUseOpenGroups = useOpenFormGroups as jest.Mock;
const mockSetOpenGroups = setOpenFormGroups as jest.Mock;
const mockUseAuthSession = useAuthSession as jest.Mock;
const mockGetSite = getDiveSite as jest.Mock;
const mockOpenPicker = openPlacePicker as jest.Mock;
const mockUseFocusEffect = useFocusEffect as jest.Mock;
const mockUseDiveSites = useDiveSites as jest.Mock;
const mockUseDiveCenters = useDiveCenters as jest.Mock;
const mockUseDiveSite = useDiveSite as jest.Mock;
const mockUseDiveCenter = useDiveCenter as jest.Mock;
const mockUseGearItems = useGearItems as jest.Mock;

/**
 * The one place this file stubs `useDives()`, and deliberately `mockImplementation`
 * rather than `mockReturnValue`.
 *
 * The real hook hands back a **brand-new object, holding a brand-new array, on every
 * render**: `composeDives`'s `toDives` is `rows.map(toDive).sort(...)` (db/dives.ts), and
 * the wrapper object is an object literal in `useDives`'s own return statement. A
 * `mockReturnValue` stub models the exact opposite contract — one object, referentially
 * stable forever — and that fiction is why 537 green tests never noticed that this screen
 * looped infinitely on mount in create mode: its render-phase `setState` was gated on
 * `initialValues !== carriedPathsSource`, a comparison that can only ever settle if
 * `dives` eventually stops changing identity, which it never does.
 *
 * Every stub goes through here, spreading into a fresh array and a fresh `Map` per call,
 * so no test in this file can quietly reintroduce the stable-object fiction — and so
 * every test here exercises the hook's real worst case rather than a friendlier one.
 *
 * **Its default is an EMPTY logbook, and since M1i that is a world with a rule of its own**
 * (§2.2: "the first dive opens everything"). So a create-mode test that takes this default
 * renders with all seven groups already open, which quietly does two things: `openGroup` becomes
 * a no-op, and "this label is not on screen" stops being a claim about a collapsed group.
 * `stubReturningDiver()` below is the ordinary world, and a test whose subject is which groups
 * are open — or which group a control lives in — has to say which of the two it means.
 */
function stubDives(
  state: { dives?: Dive[]; numbers?: Map<string, number>; error?: Error; resolved?: boolean } = {},
) {
  mockUseDives.mockImplementation(() => ({
    dives: [...(state.dives ?? [])],
    numbers: new Map(state.numbers ?? []),
    error: state.error,
    // Defaults to TRUE, and every test in this file that omits it means exactly that: it is
    // about a form whose read has already produced an answer. The renders BEFORE that answer
    // are their own describe block ("before the dives read has answered"), which passes
    // `false` explicitly — so this default cannot quietly re-hide the defect that block
    // exists for.
    resolved: state.resolved ?? true,
  }));
}

/**
 * What §2.2's remembered half says — what the diver decided about each group on their last dive,
 * and whether that read has answered yet.
 *
 * **Three states, and the default here is the third one**: `true` for a group they left open,
 * `false` for one they collapsed, and *absent* for one they have never touched, which is the
 * state `FormGroupSpec.startsOpen` answers. Every test that does not call this gets `{}` — a
 * diver who has decided nothing — so *Times & depth* and *Gas & cylinders* are open in most of
 * this file, exactly as they are for a diver opening the app for the first time.
 *
 * `mockImplementation` and a fresh object per call, on `stubDives`' own reasoning: the real hook
 * builds its answer inside `readOpenFormGroups`, so a stub handing back one referentially-stable
 * object for ever would model a contract it does not have.
 */
function stubOpenGroups(remembered: Record<string, boolean> = {}, resolved = true) {
  mockUseOpenGroups.mockImplementation(() => ({ remembered: { ...remembered }, resolved }));
}

/**
 * What `useGearItems()` holds (#58), whether it has answered, and whether that answer was a failure.
 * `mockImplementation` and a fresh array per call, on `stubDives`' reasoning: the real hook's list
 * is rebuilt when its rows change, and the screen must not lean on one array staying the same object.
 */
function stubGear(items: GearItem[] = [], resolved = true, error?: Error) {
  mockUseGearItems.mockImplementation(() => ({ items: [...items], resolved, error }));
}

/** One of the diver's own items (#58), with only what a case cares about. */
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

/** #44's size chips, in the order the form draws them — read by `it.each` tables, so declared
 * above all of them. */
const SIZE_CHOICES = ['not_specified', ...BACK_GAS_SIZES, 'other'] as const;

/** The two groups §2.2 gives a starting state of open, collapsed by the diver — the memory a
 * test stubs when it wants to see one group's own behaviour with no default underneath it. */
const COLLAPSE_DEFAULT_OPEN = { times: false, gas: false } as const;

/**
 * A logbook that is not empty, holding one dive that recorded nothing.
 *
 * `stubDives()`'s own default is an **empty** logbook, and since M1i that is a rule of its own:
 * §2.2's "the first dive opens everything" opens all seven groups, so a test whose subject is
 * which groups are open has to say which of the two worlds it means. This is the ordinary one —
 * a diver who has logged before — and the dive it holds records nothing at all, so carry-over
 * carries nothing and the value rule has nothing to act on. **The form's values are therefore
 * identical to the empty logbook's**, which is the whole point: what differs is the logbook, and
 * that is the distinction the rule turns on (`defaultOpenGroups`' own docblock).
 */
function stubReturningDiver() {
  stubDives({ dives: [dive({ date: '2026-08-10' })] });
}


beforeEach(() => {
  jest.clearAllMocks();
  alertSpy.mockClear();
  // Explicit for the reason `canGoBack` below is: `clearAllMocks` clears calls but not return
  // values, so one test raising a keyboard would leak it into every test after it.
  mockKeyboardShown.mockReturnValue(false);
  // A fresh guard per test, and a hook that really records into it: what the screen hands
  // `usePreventRemove` is the thing under test, so a stub that swallowed it would make every
  // discard assertion below vacuously true.
  guard.prevent = false;
  guard.lifted = false;
  guard.callback = undefined;
  (usePreventRemove as jest.Mock).mockImplementation((prevent: boolean, callback?: PreventRemoveCallback) => {
    if (prevent !== guard.prevent) guard.lifted = false;
    guard.prevent = prevent;
    guard.callback = callback;
    return () => {
      guard.lifted = true;
    };
  });
  (useNavigation as jest.Mock).mockReturnValue({ dispatch: mockDispatch, setOptions: mockSetOptions });
  stubDives();
  stubOpenGroups();
  stubGear();
  mockSetOpenGroups.mockResolvedValue(undefined);
  // Set explicitly rather than left to the module factory's own `jest.fn(() => true)`:
  // `clearAllMocks` clears calls but not return values, so one test overriding this would
  // otherwise leak its `false` into every test declared after it.
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  // Set explicitly for the same reason `canGoBack` is: `clearAllMocks` clears calls but not
  // return values, so one imperial test would otherwise leak into every test after it.
  mockUseUnitSystem.mockReturnValue('metric');
  // Set explicitly for the reason `canGoBack` and the unit system above are: `clearAllMocks`
  // clears calls but not return values, so one signed-in test would otherwise leak an account
  // into every test declared after it. **A guest is the default.**
  mockUseAuthSession.mockReturnValue({ session: null, resolved: true });
  // **A catalogue that has never heard of the site being paired**, which is the world every
  // test written before M2s was describing and — until a pull brings sites down — the world
  // most devices are actually in: the row is not there, so §2.1's site defaults leave
  // carry-over standing and nothing on the form moves. A test whose subject IS a site's own
  // defaults says so out loud, exactly as `signedIn()` does for the account.
  mockGetSite.mockResolvedValue(null);
  // **An empty catalogue on the device**, so a paired name has no row to caption it — the world
  // until a pull brings rows down. A test whose subject IS the caption says what the row holds.
  mockUseDiveSites.mockReturnValue({ sites: [], resolved: true, error: undefined });
  mockUseDiveCenters.mockReturnValue({ centers: [], resolved: true, error: undefined });
  mockUseDiveSite.mockImplementation(
    (id: string | null) =>
      (mockUseDiveSites.getMockImplementation()?.().sites as DiveSite[]).find((row) => row.id === id) ?? null,
  );
  mockUseDiveCenter.mockImplementation(
    (id: string | null) =>
      (mockUseDiveCenters.getMockImplementation()?.().centers as DiveCenter[]).find((row) => row.id === id) ?? null,
  );
});

// `nonCanonicalSource` (below) pins `Date` so the carry-over window can be reasoned about;
// nothing else here fakes anything. Restored for every test rather than only for those four,
// because a faked clock leaking into the next test in the file is exactly the kind of
// order-dependent green this suite's own stubbing docblock exists to prevent — and
// `useRealTimers()` is a no-op when nothing was faked.
afterEach(() => {
  jest.useRealTimers();
});

// Same RTL adaptation every screen test in this codebase uses (DivesScreen.test.tsx,
// DiveDetailScreen.test.tsx): `render` is async and its `root` is a test-renderer
// `TestInstance` exposing `queryAll(predicate)`. A single root `<View>` (DiveFormScreen.tsx
// has one) is required for `root` to resolve to something whose descendants `queryAll` can
// actually reach — a bare `<>...</>` Fragment root would leave `root` pointing at only the
// first top-level child, per M1d task 1's own probe finding.
//
// `TestNode` is that same instance type, named so a helper can take one as a parameter —
// `RenderResult['root']` types as possibly-null, and every query in this file already guards
// for that before handing anything on.
type TestNode = NonNullable<RenderResult['root']>;

function textNodesOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.type === 'Text') : [];
}

function textIn(t: RenderResult): string[] {
  return textNodesOf(t)
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function buttonsOf(t: RenderResult) {
  return t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : [];
}

function findButton(t: RenderResult, labelIncludes: string) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').includes(labelIncludes));
}

/**
 * The dive's own save control, matched by its WHOLE announced label.
 *
 * Every one of this file's dozen save queries used to be `findButton(t, 'Save')`, which
 * matches by substring — and `formFooter` is a sibling AFTER `formScroll`, so any button
 * inside an open group whose label merely contains "Save" is earlier in tree order and wins.
 * That is not a hypothetical: it is why a cylinder control once had to be labelled to route
 * around this helper instead of for the diver. Matching the whole label is what lets a control say what it does,
 * and it is what the next "Save and add another" or "Unsaved changes" will need too.
 *
 * The literal is the `form.saveDive` string, spelled here rather than imported because this
 * file already asserts those exact words directly, so the words are deliberately part of what
 * this suite pins — and a helper that silently followed a renamed key would stop pinning them.
 */
function findSaveControl(t: RenderResult) {
  return buttonsOf(t).find((n) => {
    const label = String(n.props?.accessibilityLabel ?? '');
    return label === 'Save dive';
  });
}

// Task 6 brief, Step 1: presses the one Save control via the query above rather than
// reimplementing it.
//
// `async`/awaited, unlike the brief's own un-awaited sample. `@testing-library/react-native`
// v14 makes `fireEvent.press` itself `async` — its returned promise chains all the way
// through `handleSubmit(onValid)` — and firing it without awaiting left a promise (`onValid`
// is async now, Task 6: it awaits `createDive`) still settling once the test that pressed
// Save had already returned. Confirmed by bisecting: with only `typeInto` below also fixed,
// this file's full suite still reproduced `console.error`'s "You seem to have overlapping
// act() calls" plus a demonstrably corrupted render on the NEXT test — a fresh
// `<DiveFormScreen>` whose core-strip fields, rendered unconditionally by that screen's own
// shell, `t.root`'s query helpers could no longer find. Awaiting both this and `typeInto`
// together is what made the leftover work settle before the test that started it returns,
// rather than bleeding into whichever test happens to run next.
const pressSave = async (t: RenderResult) => {
  const save = findSaveControl(t);
  if (!save) throw new Error('no Save control found');
  await fireEvent.press(save);
};

// Task 6 brief, Step 1, adapted two ways: this file's own null-safe `t.root` convention
// (textNodesOf/buttonsOf above) rather than the brief's un-guarded `t.root.queryAll`, and
// awaited — `fireEvent.changeText` is exactly as `async` as `fireEvent.press` is, and left
// un-awaited it reproduces the same cross-test corruption `pressSave`'s own comment above
// documents, via the same mechanism one control earlier.
const typeInto = async (t: RenderResult, label: string, value: string) => {
  const input = findTextInput(t, label);
  if (!input) throw new Error(`no field labelled ${label}`);
  await fireEvent.changeText(input, value);
};

/** What a control adds to its own name while its value came from the last dive (#156). */
const CARRIED_SAID = ', carried';

/** A field's own `TextInput`, by its exact accessibilityLabel (FormField.tsx), carried or not —
 * unlike `textIn`, which only ever sees `Text` children and so can never read a TextInput's
 * current `value`. */
function findTextInput(t: RenderResult, label: string) {
  return (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []).find((n) =>
    [label, `${label}${CARRIED_SAID}`].includes(String(n.props?.accessibilityLabel ?? '')),
  );
}

/** The unit a field's figure is measured in, as drawn: the muted suffix in the input's own value
 * slot (FormField.tsx), never the empty input's placeholder (2026-11-14). An empty row at rest reads
 * *Not set* instead (#5), so an empty field is read with the diver in it, beside the caret, and left
 * as it was found. `''` when the field draws none. */
async function unitSuffixOf(t: RenderResult, label: string): Promise<string> {
  const input = findTextInput(t, label);
  const empty = input?.props?.value === '';
  if (input && empty) await fireEvent(input, 'focus');
  const slot = findTextInput(t, label)?.parent;
  const drawn = slot ? slot.queryAll((n) => n.type === 'Text') : [];
  const unit = drawn.length === 0 ? '' : drawn[0]!.children.filter((c): c is string => typeof c === 'string').join('');
  if (input && empty) await fireEvent(input, 'blur');
  return unit;
}

/** The unit a pressure row draws once, after its second slot (#44) — found from the row the
 * named slot sits in, so a slot that had wandered into another row would answer for nothing. */
function pressureRowUnit(t: RenderResult, endLabel = 'End pressure'): string {
  const sheet = makeStyles('light');
  let row: TestNode | null | undefined = findTextInput(t, endLabel);
  while (row && !wears(row, sheet.formFieldRow)) row = row.parent;
  const unit = row?.queryAll((n) => n.type === 'Text' && wears(n, sheet.formFieldUnit))[0];
  return unit ? unit.children.filter((c): c is string => typeof c === 'string').join('') : '';
}

// --- M1d: `date` and `timeIn` are pickers now, not text fields (DESIGN.md §10) ---
//
// A picker-backed field has no `TextInput` to type into and no `value` prop to read back, so
// the three helpers below stand in for `typeInto`/`findTextInput` on exactly those two
// fields. They drive the real control end to end — press the field, then post the same
// `change` event the native side posts — rather than reaching for the component's props, so
// a screen wired to a picker that could never be opened would fail here rather than pass.

/** The field's own 48 dp control, by the `` `${label}: ${value}` `` shape `DateTimeField`
 * announces. */
function findPickerField(t: RenderResult, label: string) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').startsWith(`${label}: `));
}

/** What a picker field currently shows the diver — the counterpart of `findTextInput(...)
 * .props.value` for a control that holds no text of its own. The value alone: that it was carried
 * is `isCarried`'s to say. */
function shownIn(t: RenderResult, label: string): string {
  const announced = String(findPickerField(t, label)?.props?.accessibilityLabel ?? '').slice(`${label}: `.length);
  return announced.endsWith(CARRIED_SAID) ? announced.slice(0, -CARRIED_SAID.length) : announced;
}

/**
 * Picks a value in a picker field, the way the device does: open the field, then post the
 * native `change` event carrying an epoch timestamp, which the library's own JS layer turns
 * into the `Date` the component converts.
 *
 * The timestamp is built from LOCAL calendar components — `new Date(year, month - 1, day)`
 * — because that is what a real picker returns for a chosen day, and because building it
 * with `Date.parse('2026-08-16')` (UTC midnight) would quietly hand the screen a moment on
 * the previous day west of Greenwich and make this helper agree with a bug rather than
 * catch one.
 */
async function pickInto(t: RenderResult, label: string, moment: Date) {
  const field = findPickerField(t, label);
  if (!field) throw new Error(`no ${label} field found`);
  await fireEvent.press(field);
  const picker = (t.root ? t.root.queryAll((n) => n.type === 'RNDateTimePicker') : [])[0];
  if (!picker) throw new Error(`the ${label} field opened no picker`);
  await fireEvent(picker, 'change', { nativeEvent: { timestamp: moment.getTime(), utcOffset: 0 } });
  // Closed again afterwards, so only one picker is ever open at a time (the query above
  // takes the first) and so this leaves the screen the way a diver would.
  await fireEvent.press(field);
}

/**
 * The moment is built from LOCAL calendar components — `new Date(year, month - 1, day)` —
 * because that is what a real picker returns for a chosen day, and because building it with
 * `Date.parse('2026-08-16')` (UTC midnight) would quietly hand the screen a moment on the
 * previous day west of Greenwich, making this helper agree with a bug rather than catch one.
 */
async function pickDate(t: RenderResult, isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number);
  await pickInto(t, 'Date', new Date(Number(year), Number(month) - 1, Number(day)));
}

/**
 * Makes sure a §2.2 group is open, so a test can reach the fields inside it.
 *
 * **"Ensure open", not "press", since M1h**, and the change is not cosmetic. A group now opens
 * by itself when this dive already has a value in it or the diver left it open last time
 * (§2.2), so a helper that always pressed would CLOSE the group for exactly the tests that seed
 * a dive — which is most of the edit-mode ones. What each test means by this call has always
 * been "let me at these fields"; that is now what it says.
 *
 * The disclosure tests further down deliberately do NOT use this: they press the header
 * directly, because the press is what they are about.
 */
async function openGroup(t: RenderResult, title: string) {
  const header = findButton(t, title);
  if (!header) throw new Error(`no ${title} header found`);
  if (header.props?.accessibilityState?.expanded === true) return;
  await fireEvent.press(header);
}

/**
 * Opens §2.2's cylinder specification row, so a test can reach the four fields it reads back
 * (rig, size, material, working pressure). The group has to be open first — this is a row
 * inside *Gas & cylinders*, not a group of its own.
 *
 * **"Ensure open", not "press"**, unlike `openGroup` above, because this row's default depends
 * on the dive: it starts open when the cylinder records no specification (there is nothing to
 * summarise) and closed when it does. A helper that always pressed would close it for exactly
 * the tests that seed a cylinder — which is most of them.
 */
async function openCylinder(t: RenderResult) {
  const row = findPickerField(t, 'Cylinder');
  if (!row) throw new Error('no Cylinder row found');
  if (row.props?.accessibilityState?.expanded === true) return;
  await fireEvent.press(row);
}

/**
 * DESIGN.md §0.6's clear control of a carried group of chips, by the `` `Clear carried ${label}` ``
 * it announces. Only a group has one since #156: a place is cleared in its picker (`clearPlace`),
 * and a typed value on the keyboard.
 *
 * Matched on the WHOLE label, so `Suit` cannot answer for `Suit thickness`.
 */
function findClearCarried(t: RenderResult, label: string) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '') === `Clear carried ${label}`);
}

/**
 * **Whether one field is marked carried, as a screen reader hears it** — present only while that
 * exact field is in this screen's own carried paths, which is what tells "this field is marked
 * carried" from "this field merely has a value". A group of chips says it with its clear control; a
 * typed value and a place, which have none (#156), in their own name.
 */
function isCarried(t: RenderResult, label: string): boolean {
  if (findClearCarried(t, label) !== undefined) return true;
  const said = findTextInput(t, label) ?? findPickerField(t, label);
  return String(said?.props?.accessibilityLabel ?? '').endsWith(CARRIED_SAID);
}

// The §0.4/§0.1 guard now lives in `src/testing/unexpectedGraphics.ts` — one owner, because
// five files carried the same copy and all five were wrong in the same way: the check read
// `!style.some(known.includes)`, so one known style excused every literal beside it and
// `[styles.x, { backgroundColor: '#f00' }]` — the only shape anyone writes — passed. See that
// module and its own test for what it enforces and why the scheme is now explicit here.

// --- Task 4 brief, Step 1, verbatim ---

// §2.2's core strip, as M1i shrank it: **date · site · centre** — what identifies a dive rather
// than what measures it. The five measurements it held are back in the two groups that open by
// default, so nothing is hidden and a diver who never fills one can collapse it once.
//
// Written out here rather than read off `CORE_STRIP_FIELDS`, on `FIELD_LABELS`' own reasoning:
// a test derived from the layout it is checking agrees with that layout being wrong.
const CORE_STRIP_LABELS = ['Date', 'Site', 'Centre'] as const;

it('shows the core strip without opening anything', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const text = textIn(t).join(' ');
  for (const label of CORE_STRIP_LABELS) {
    expect(text).toContain(label);
  }
});

// The other half of the move, and the half a "does the label show" assertion cannot see: each
// measurement moved INTO its group rather than being copied there. A field rendered twice gives
// one form value two `Controller`s — two boxes a diver can type opposite numbers into, of which
// only the last one touched survives — and it is invisible from either place, because each looks
// right on its own.
it('moved the five measurements into their groups rather than repeating them', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  // Every group open at once, so nothing can hide inside a collapsed one. Read off the layout
  // rather than listed here, as every other "open them all" sweep in this file is: what this
  // test is about is the five labels below, and a group added to the form has to be opened by
  // it or a measurement could hide in the one group nobody listed.
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));
  // The two pressures are one row since #44, start → end, labelled *Pressure*.
  for (const label of ['Max depth', 'Duration', 'Time in', 'Pressure']) {
    expect(textIn(t).filter((s) => s === label)).toHaveLength(1);
  }
});

// ...and the strip itself holds the three and nothing else. The sweep above proves each label
// exists once somewhere; this proves WHERE — read off the `formCoreStrip` region, so a
// measurement left behind in the strip fails here rather than passing as "rendered once".
it('keeps the core strip to what identifies the dive, with no measurement in it', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const strip = regionWith(t, makeStyles('light').formCoreStrip);
  expect(strip).toBeDefined();
  const labelled = new Set(
    strip?.queryAll((n) => n.type === 'Text').flatMap((n) => n.children.filter((c) => typeof c === 'string')) ?? [],
  );
  for (const label of CORE_STRIP_LABELS) expect([...labelled]).toContain(label);
  for (const label of ['Max depth', 'Avg depth', 'Duration', 'Time in', 'Pressure']) {
    expect([...labelled]).not.toContain(label);
  }
});

it('keeps the deeper groups collapsed until asked', async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  const text = textIn(t).join(' ');
  expect(text).toContain('Conditions'); // the group's header shows
  expect(text).not.toContain('Water temp'); // its fields do not
});

it('saves a dive carrying nothing but a date', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  // only the date is required (§2.2) — the save must be reachable with nothing else set.
  // Same query the brief's own sample uses, through this file's `findButton` helper rather
  // than inlined a second time — `t.root` types as possibly-null in the installed RTL
  // version, which `findButton`/`buttonsOf` already guard against.
  const save = findSaveControl(t);
  expect(save?.props?.accessibilityState?.disabled).not.toBe(true);
});

// --- Beyond the brief's sample: the collapsed/expanded trap it warns about ---
//
// "An assertion that a group's header renders would pass whether or not its fields are
// actually hidden." The given test above only proves the COLLAPSED half of that; a
// FormGroup that never opened at all — its `expanded` state permanently stuck at
// `false`, or its press handler wired to the wrong group — would pass it just as well.
// Pressing the SAME header and checking the SAME field string against itself, collapsed
// then expanded, is what tells a real disclosure from a permanently-hidden one.

it("reveals Conditions' fields on press — the header text alone was never proof they exist", async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  expect(textIn(t).join(' ')).not.toContain('Water temp');
  const header = findButton(t, 'Conditions');
  if (!header) throw new Error('no Conditions header found');
  await fireEvent.press(header);
  expect(textIn(t).join(' ')).toContain('Water temp');
});

// A second, independent group, so "collapsed by default" is not proven only for the one
// group the brief's own sample happens to check. (Four of the six are collapsed by default;
// which two are not, and why, is the `startsOpen` block much further down.)
it('keeps a second group collapsed by default, not only the one the sample test checks', async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  expect(textIn(t).join(' ')).not.toContain('Buddy');
  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);
  expect(textIn(t).join(' ')).toContain('Buddy');
});

/**
 * **§2.2's table, written out from the spec — the group titles in the order it lists them, and
 * each group's rows in the order it lists those.**
 *
 * Deliberately not read off `FORM_GROUPS`, and that is the whole reason it exists. Until M1i the
 * only order assertion on this screen compared the rendered headers against
 * `FORM_GROUP_IDS.map(...)` — which is exactly as true of §2.2's order as of any other, because
 * both sides move together when someone reorders the object literal and the JSX in one commit.
 * §2.2 now makes a claim about order that carries meaning (*Gas & cylinders* sits above
 * *Conditions* so a diver reaches the pressures without a tap; *Weather* leads *Conditions*
 * because it is the first thing anyone notices), so the spec's own order needs a witness that
 * does not read the code.
 *
 * Field PATHS rather than labels, so `FIELD_LABELS` above stays the one place a row's visible
 * word is written down; the two assertions below map through it.
 */
const SECTION_ORDER: readonly (readonly [string, readonly string[]])[] = [
  ['Times & depth', ['maxDepthM', 'avgDepthM', 'durationMin', 'timeIn']],
  // One entry since #44: the cylinders are a field array with rows of their own, laid out in
  // the order *Gas · Cylinder · Pressure* ('lays the back gas out as…', in the #44 block).
  ['Gas & cylinders', ['tanks']],
  ['Conditions', ['weather', 'waterTempC', 'airTempC', 'visibility', 'visibilityM', 'waves', 'current', 'surge']],
  // §2.2 gives this group "where you are" — the three a site supplies. M2l's GPS row sat last
  // here until #39 took the position off the dive.
  ['Water & entry', ['entry', 'waterBody', 'salinity']],
  ['Equipment', ['suit', 'suitThicknessMm', 'gear', 'weightsKg', 'weightsFeel']],
  ['People', ['buddy', 'guide']],
  ['Notes & rating', ['title', 'notes', 'rating']],
];

it('names §2.2’s seven groups, in the order §2.2 lists them', async () => {
  // Read off the headers the screen announces, so this is the diver's own top-to-bottom order
  // and not a list of the same seven words in some other arrangement. The sibling assertion
  // below (`draws its groups in the order the layout declares`) ties that same order to
  // `FORM_GROUP_IDS`, which is what the persisted memory and every rule sweep are keyed on —
  // together they say the screen, the layout and the spec are one order rather than three.
  const t = await render(<DiveFormScreen mode="create" />);
  const headers = buttonsOf(t)
    .map((n) => String(n.props?.accessibilityLabel ?? ''))
    .filter((label) => label.startsWith('Expand ') || label.startsWith('Collapse '))
    .map((label) => label.replace(/^(Expand|Collapse) /, ''));
  expect(headers).toEqual(SECTION_ORDER.map(([title]) => title));
});

// --- §2.2: groups remember themselves ---
//
// "A group opens when the diver opened it last time **or** when this dive already has a value
// in it." The second half is not optional and §2.2 says why: carry-over fills groups nobody
// touched, so a group holding a carried value the diver cannot see is the same defect as the
// hidden pressures, one layer down.
//
// The three blocks below are three different kinds of claim, and none stands in for the others.
// The first is the LAYOUT INVARIANT: every field the schema declares is placed somewhere. The
// second sweeps the pure rule over every one of those fields. The third proves the screen
// actually wires each group to its own entry — which is the per-call-site hazard the field
// sweep further down was rewritten for, arriving one level up.

/** Every field path this form is responsible for: the schema's own fields, read off
 * `diveFormSchema` rather than typed out, so a field added to the domain shows up here on the
 * day it is added. `tanks` is one of them whole since #44 — a field array the gas group owns. */
const ALL_FORM_FIELDS = Object.keys(diveFormSchema.shape);

it('places every field the schema declares exactly once, and invents none', () => {
  // The checklist, and the reason `FORM_GROUPS` exists as data at all. §2.2's "already has a
  // value in it" is a rule about which fields belong to which group; a field rendered into a
  // group but missing from its entry leaves that group shut over a carried value, silently and
  // with every other test in this file green. A field named here but rendered nowhere is the
  // mirror image — a group that opens for a value no row shows.
  const placed = [
    ...CORE_STRIP_FIELDS,
    ...ON_THIS_DIVE_FIELDS,
    ...OFF_FORM_FIELDS,
    ...FORM_GROUP_IDS.flatMap((id) => FORM_GROUPS[id].fields),
  ];
  expect([...placed].sort()).toEqual([...ALL_FORM_FIELDS].sort());
  // ...and no field is in two places, which `toEqual` on sorted lists would report only as a
  // length mismatch with a confusing diff.
  expect(new Set(placed).size).toBe(placed.length);
});

it('draws its groups in the order the layout declares, under the titles it declares', async () => {
  // The other half of the constant being data: the screen must render FROM it. A screen that
  // kept its own titles beside `FORM_GROUPS`' would pass every rule test above while persisting
  // one id and showing another group's name.
  const t = await render(<DiveFormScreen mode="create" />);
  const headers = buttonsOf(t)
    .map((n) => String(n.props?.accessibilityLabel ?? ''))
    .filter((label) => label.startsWith('Expand ') || label.startsWith('Collapse '))
    .map((label) => label.replace(/^(Expand|Collapse) /, ''));
  expect(headers).toEqual(FORM_GROUP_IDS.map((id) => translated(FORM_GROUPS[id].titleKey)));
});

/**
 * **What each field's row actually reads on screen — written out here, and deliberately not
 * derived from anything the screen exports.**
 *
 * That is the whole point of this table, and it is the one place in this file where a
 * hand-maintained list is the correct answer rather than the defect §4.1 warns about. Every
 * other assertion about `FORM_GROUPS` is built FROM `FORM_GROUPS`, so all of them stay
 * self-consistent when an entry in it is simply wrong: moving `'weather'` from `conditions` to
 * `people` left **1398 of 1398 tests passing** and `tsc` clean, while producing exactly §2.2's
 * defect — an empty *People* opening while *Conditions*, holding the carried weather, stayed
 * shut. A test derived from the thing it tests cannot catch that thing being wrong.
 *
 * So this is an independent witness: it says what the SCREEN renders, the group test below
 * compares that against what the LAYOUT claims, and the two can only agree by being right. A
 * label that goes stale fails loudly as "the layout claims a field this group does not render"
 * rather than quietly passing.
 *
 * §4.1's "one deliberate exception, until i18next" already scopes duplicated **field labels** as
 * the acceptable duplication, which is exactly what these are.
 *
 * One entry is not a plain label row and says why here rather than in the assertion: `tanks`
 * is the gas group's field array, whose first row is *Gas* (#44). `features` is #63's set,
 * under the core strip, and *Course* beside it is drawn only while the set holds Training — so
 * the group sweep below sees the set and never the course. `gear` (#58) is the *My gear* section,
 * whose label row is drawn whether the diver owns items (the tiles) or not (the sentence and pill).
 */
const FIELD_LABELS: Record<string, string> = {
  date: 'Date',
  siteName: 'Site',
  centerName: 'Centre',
  features: 'On this dive',
  course: 'Course',
  maxDepthM: 'Max depth',
  durationMin: 'Duration',
  timeIn: 'Time in',
  avgDepthM: 'Avg depth',
  waterTempC: 'Water temp',
  airTempC: 'Air temp',
  visibility: 'Visibility',
  visibilityM: 'Visibility distance',
  waves: 'Waves',
  current: 'Current',
  surge: 'Surge',
  weather: 'Weather',
  entry: 'Entry',
  salinity: 'Salinity',
  waterBody: 'Water body',
  // The cylinders' probe is the group's first row, the gas chips (#44).
  tanks: 'Gas',
  suit: 'Suit',
  suitThicknessMm: 'Suit thickness',
  gear: 'My gear',
  weightsKg: 'Weights',
  weightsFeel: 'Weighting',
  buddy: 'Buddy',
  guide: 'Guide',
  title: 'Title',
  notes: 'Notes',
  rating: 'Rating',
};

it('has a label for every field that has a row, and none for the three that do not', () => {
  // Keeps the witness honest in the other direction: a field added to the schema and rendered
  // into a group has to get a probe here, or the sweep below would silently stop watching it.
  expect(Object.keys(FIELD_LABELS).sort()).toEqual(
    ALL_FORM_FIELDS.filter((field) => !(OFF_FORM_FIELDS as readonly string[]).includes(field)).sort(),
  );
  // Exact strings, matched against whole `Text` children — so `Suit` cannot match
  // `Suit thickness`, and `Visibility` cannot match `Visibility distance`. One label per row.
  // (The dive's GPS pair shared one row until #39 took it off the form.)
  expect(new Set(Object.values(FIELD_LABELS)).size).toBe(Object.keys(FIELD_LABELS).length);
});

it.each(FORM_GROUP_IDS)(
  'renders exactly the fields the layout claims for %s — read off the screen, not off the layout',
  async (id) => {
    // One group open, five shut, nothing seeded — so what is on screen is the core strip plus
    // this group and nothing else. Compared as a SET of field paths, so the failure names the
    // field rather than a diff of thirty labels.
    //
    // The two groups that start open are stubbed collapsed to get "five shut": left undecided
    // they would be open on every row of this sweep, and the comparison would then be satisfied
    // by any field of theirs appearing anywhere.
    stubReturningDiver();
    stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, translated(FORM_GROUPS[id].titleKey));

    const onScreen = new Set(textIn(t));
    const shown = Object.entries(FIELD_LABELS)
      .filter(([, label]) => onScreen.has(label))
      .map(([field]) => field);
    // #63's set is always in view under the strip; its *Course* row only on a training dive, which
    // this form is not.
    expect(shown.sort()).toEqual([...CORE_STRIP_FIELDS, 'features', ...FORM_GROUPS[id].fields].sort());
  },
);

it.each(SECTION_ORDER)(
  'lays %s out in the order §2.2 lists its rows, read off the screen',
  async (title, fields) => {
    // The order half of `SECTION_ORDER`, and the half that has to come off the SCREEN to mean
    // anything: `FORM_GROUPS[id].fields` does not drive rendering — the JSX below it is written
    // out by hand — so an assertion about that array's order would pin a list nobody reads.
    // "Weather leads Conditions" is a claim about what a diver sees, and this is where it lives.
    //
    // One group at a time, with the two default-open ones stubbed collapsed, so the sequence
    // read back belongs to this group alone and the failure names one group's rows.
    stubReturningDiver();
    stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, title);

    const expected = fields.map((field) => FIELD_LABELS[field]);
    const wanted = new Set(expected);
    expect(textIn(t).filter((shown) => wanted.has(shown))).toEqual(expected);
  },
);

it('has a §2.2 section for every group the layout holds, naming the same fields', () => {
  // The membership half, and what keeps the two tables from being two independent opinions:
  // `SECTION_ORDER` is §2.2 written out, `FORM_GROUPS` is what the rules and the persisted
  // memory are keyed on, and the sweep above only ever compares each against the screen one
  // group at a time. A field moved between two groups in the layout and in the JSX together
  // is invisible to every other assertion in this file — both sides agree, and the form is
  // simply not the one §2.2 describes.
  expect(SECTION_ORDER.map(([title, fields]) => [title, [...fields]])).toEqual(
    FORM_GROUP_IDS.map((id) => [translated(FORM_GROUPS[id].titleKey), [...FORM_GROUPS[id].fields]]),
  );
});

// --- No coordinate on the form at all (M1i's keypads; M2l's GPS row until #39) ---
//
// §10 records what the owner ruled out first — *"no one will ever type it manually"* — and then,
// with #39, the dive's own position altogether: a dive's place is its site. The schema no longer
// has the pair, so a coordinate control could only come back by being written in again; these
// hold the screen to that.

it('draws no Latitude or Longitude row with every group open', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));
  const shown = new Set(textIn(t));
  expect(shown.has('Latitude')).toBe(false);
  expect(shown.has('Longitude')).toBe(false);
  // The control that stops this from passing over a form that rendered nothing at all: the row
  // the coordinates sit under is really on screen.
  expect(shown.has('Water body')).toBe(true);
});

it('has no GPS row and no control for a coordinate anywhere on the form (#39)', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));
  for (const label of ['Latitude', 'Longitude', 'GPS']) {
    expect(findTextInput(t, label)).toBeUndefined();
    expect(findPickerField(t, label)).toBeUndefined();
  }
  // M2l's invitation is gone with its row.
  expect(textIn(t)).not.toContain('Use my location');
  // ...and the form does still have text fields and read-back rows, so neither finder is blind.
  expect(findTextInput(t, 'Buddy')).toBeDefined();
  expect(findPickerField(t, 'Site')).toBeDefined();
});

/** Every sentence currently under a field, in `formFieldErrorText`'s own treatment (§0.6: "a
 * field error is text, not a field"). Read off the style rather than by matching words, so
 * this cannot be satisfied by a sentence rendered somewhere else on the form. */
function fieldNotesIn(t: RenderResult): string[] {
  const sheet = makeStyles('light');
  return textNodesOf(t)
    .filter((n) => [n.props?.style].flat(3).includes(sheet.formFieldErrorText))
    .flatMap((n) => n.children)
    .filter((child): child is string => typeof child === 'string');
}

// The pure rule, swept over every placed field: a value in a group's field opens THAT group and
// no other.
//
// **It cannot see a field listed under the wrong group, and this comment said it could.** The
// sweep is built FROM `FORM_GROUPS`, so it stays perfectly self-consistent when an entry in it
// is wrong — moving `'weather'` to `people` left the whole suite green. What this defends is
// `holdsValue`, `valueAtPath` and the two halves of the rule; **the membership itself is pinned
// against the screen** by the label sweep above, which is the only assertion in this file that
// does not read `FORM_GROUPS` to decide what to expect. A false claim here is what let the gap
// read as covered, so it is corrected rather than deleted.
describe('defaultOpenGroups', () => {
  /** A form value that counts as recorded, for a field of each shape the schema holds. Chosen
   * per field rather than "any truthy thing", because `holdsValue`'s whole job is to tell a
   * recorded `0` and an empty accessory set apart. */
  const SAMPLE: Record<string, unknown> = {
    maxDepthM: 30,
    avgDepthM: 12,
    durationMin: 47,
    timeIn: '09:15',
    waterTempC: 20,
    airTempC: 24,
    visibility: 'high',
    visibilityM: 15,
    waves: 1,
    current: 0,
    surge: 2,
    weather: 'sunny',
    entry: 'shore',
    salinity: 'salt',
    waterBody: 'ocean',
    suit: 'wet',
    suitThicknessMm: 5,
    gear: ['an-item'],
    weightsKg: 0,
    weightsFeel: 'good',
    buddy: 'Petr',
    guide: 'Ana',
    title: 'Arch',
    notes: 'Nice',
    rating: 4,
    // A cylinder that records a size; the blank one an untouched form holds opens nothing.
    tanks: [{ ...blankFormValues().tanks?.[0], sizeL: 12 }],
  };

  /** The form's own blank values, with one field set — built through the same path setter the
   * screen's own `valueAtPath` reads, so a mismatch between the two is impossible. */
  function valuesWith(path: string, value: unknown) {
    const values = { ...blankFormValues() } as Record<string, unknown>;
    const steps = path.split('.');
    let target = values;
    for (const step of steps.slice(0, -1)) {
      target[step] = Array.isArray(target[step]) ? [...(target[step] as unknown[])] : { ...(target[step] as object) };
      target = target[step] as Record<string, unknown>;
    }
    target[steps[steps.length - 1]!] = value;
    return values as unknown as Parameters<typeof defaultOpenGroups>[0];
  }

  /** A memory in which the diver has collapsed both groups that start open (M1i) — so what the
   * sweeps below see is the VALUE rule alone, with no default underneath it to hide behind.
   * Spelled as a decision rather than as `{}`, because `{}` means "never decided" and that is
   * exactly the state `startsOpen` answers. */
  const NOTHING_STARTS_OPEN = { times: false, gas: false } as const;

  /** The third argument, named at every call site below rather than left as a bare `false`
   * beside two objects. §2.2's empty-logbook rule (M1i) opens EVERY group, so a sweep that
   * passed it by accident would open all seven and stop being a claim about the rule under
   * test — it is the one input in this block that can make every assertion here vacuous. */
  const HAS_DIVES = false;
  const EMPTY_LOGBOOK = true;

  /** The fourth argument: the diver's gear as `useGearItems()` holds it (#58). `SAMPLE.gear` names
   * the one live item here, so its sweep row is a list the device can resolve. */
  const OWNED = [gearItem('an-item')];

  it.each(FORM_GROUP_IDS.flatMap((id) => FORM_GROUPS[id].fields.map((field) => [field, id] as const)))(
    'opens the group %s belongs to, and only that one',
    (field, id) => {
      const sample = SAMPLE[field];
      // Every placed field needs a sample; a new one added to a group without one would
      // otherwise sweep through as "nothing recorded" and prove nothing.
      expect(sample).toBeDefined();
      expect([...defaultOpenGroups(valuesWith(field, sample), NOTHING_STARTS_OPEN, HAS_DIVES, OWNED)]).toEqual([id]);
    },
  );

  it('opens nothing for a dive that records nothing, once the two default groups are collapsed', () => {
    expect([...defaultOpenGroups(blankFormValues(), NOTHING_STARTS_OPEN, HAS_DIVES, OWNED)]).toEqual([]);
  });

  it('does not open Equipment for a gear list that holds nothing', () => {
    // The one input on which this rule and the carried-mark rule deliberately disagree
    // (`holdsValue` vs `hasCarriedValue`): `[]` is a real carried answer, and it is also what
    // every untouched form holds — so opening the group for it would open it on every dive.
    expect([...defaultOpenGroups(valuesWith('gear', []), NOTHING_STARTS_OPEN, HAS_DIVES, OWNED)]).toEqual([]);
  });

  it('does not open Equipment for a gear list that names no item this device holds (#58)', () => {
    // Readers skip: a number, a null, a blank, an id never seen and a deleted item's id show no
    // tile, so a group opened for them would open over nothing to see.
    const gone = gearItem('gone', { deletedAt: '2026-08-02T00:00:00.000Z' });
    const unresolved = valuesWith('gear', [3, null, '', '<unknown id>', 'gone']);
    expect([...defaultOpenGroups(unresolved, NOTHING_STARTS_OPEN, HAS_DIVES, [...OWNED, gone])]).toEqual([]);
    // ...and before the gear list has answered, nothing resolves yet.
    expect([...defaultOpenGroups(valuesWith('gear', ['an-item']), NOTHING_STARTS_OPEN, HAS_DIVES, [])]).toEqual([]);
  });

  it('opens Equipment for a retired item the dive holds, which the form draws first (#58)', () => {
    const retired = gearItem('old', { retiredAt: '2026-08-02T00:00:00.000Z' });
    expect([...defaultOpenGroups(valuesWith('gear', [3, 'old']), NOTHING_STARTS_OPEN, HAS_DIVES, [retired])]).toEqual([
      'equipment',
    ]);
  });

  it('opens a group the diver left open last time even though this dive has nothing in it', () => {
    expect([...defaultOpenGroups(blankFormValues(), { ...NOTHING_STARTS_OPEN, people: true }, HAS_DIVES, OWNED)]).toEqual([
      'people',
    ]);
  });

  it('keeps an id it has never heard of, so an older build cannot forget a newer one’s group', () => {
    // §10's "kept, not refused". The set is what gets written back, so an id dropped here is a
    // memory deleted for the build that understands it.
    expect([...defaultOpenGroups(blankFormValues(), { ...NOTHING_STARTS_OPEN, profile: true }, HAS_DIVES, OWNED)]).toEqual([
      'profile',
    ]);
  });

  // --- §2.2's third state, as a rule (M1i) ---
  //
  // A group with no remembered preference falls back to `startsOpen`; one the diver decided
  // about does not, in EITHER direction. The two `false` cases are the ones that did not exist
  // before this milestone and the ones that a set-of-open-ids could not have stored.
  it('opens the groups that start open when the diver has decided nothing at all', () => {
    expect([...defaultOpenGroups(blankFormValues(), {}, HAS_DIVES, OWNED)].sort()).toEqual(['gas', 'times']);
  });

  it('leaves a group the diver collapsed shut, though it is one that starts open', () => {
    expect([...defaultOpenGroups(blankFormValues(), { times: false }, HAS_DIVES, OWNED)]).toEqual(['gas']);
  });

  it('does not reopen a collapsed group merely because a second one was left open', () => {
    // The two halves of the memory are read per group, not as one flag: a `true` for Conditions
    // must not drag Times open, and a `false` for Times must not shut Gas.
    expect([...defaultOpenGroups(blankFormValues(), { times: false, conditions: true }, HAS_DIVES, OWNED)].sort()).toEqual([
      'conditions',
      'gas',
    ]);
  });

  // --- §2.2's empty logbook (M1i) ---
  //
  // "The first dive opens everything." An addition to the STARTING STATE, in the same place
  // `startsOpen` sits, so the diver's own memory still outranks it in both directions.
  it('opens every group for an empty logbook, on the very same values that open two when it is not', () => {
    // The pair is the assertion, and neither half means anything alone. **Nothing about the
    // FORM differs between these two calls** — same blank values, same empty memory — so what
    // is measured is exactly the condition the rule turns on, and a version of it that read
    // "this form holds nothing" would pass the first line and fail the second.
    const blank = blankFormValues();
    expect([...defaultOpenGroups(blank, {}, EMPTY_LOGBOOK, OWNED)].sort()).toEqual([...FORM_GROUP_IDS].sort());
    expect([...defaultOpenGroups(blank, {}, HAS_DIVES, OWNED)].sort()).toEqual(['gas', 'times']);
  });

  it('leaves a group the first-time diver collapsed shut, though the logbook is empty', () => {
    // The precedence, unchanged: a diver who collapses a group on their very first dive has
    // DECIDED something, and reopening it on the next form would be exactly the defect M1i's
    // third state was built to close. `notes` because it starts closed anyway — the assertion
    // is that the empty logbook did not open it, not that something else kept it shut.
    expect([...defaultOpenGroups(blankFormValues(), { notes: false }, EMPTY_LOGBOOK, OWNED)].sort()).toEqual(
      [...FORM_GROUP_IDS].filter((id) => id !== 'notes').sort(),
    );
  });

  // #63: on a training dive the guide is drawn beside the course as *Instructor*, so its value is
  // not a value in *People* — opening that group for it would show a buddy row and nothing else.
  // (Turning Training off brings the guide back, and the screen opens *People* then: 'opens People
  // when Training is turned off over a carried guide', in the *On this dive* block.)
  it('does not open People for a guide the set draws as the instructor', () => {
    const training = { ...valuesWith('guide', 'Ana'), features: ['training'] } as Parameters<typeof defaultOpenGroups>[0];
    expect([...defaultOpenGroups(training, NOTHING_STARTS_OPEN, HAS_DIVES, OWNED)]).toEqual([]);
    // ...and a buddy beside it still opens it, which is the value the group does show.
    expect([...defaultOpenGroups({ ...training, buddy: 'Petr' }, NOTHING_STARTS_OPEN, HAS_DIVES, OWNED)]).toEqual(['people']);
  });

  // The boundary M1i deliberately did NOT move (`defaultOpenGroups`' own docblock): where the
  // memory and the value rule disagree, open still wins. Recorded as a test because it is a
  // decision with a visible cost — cylinders carry over, so a collapse of *Gas & cylinders*
  // will not survive to the next dive — and a silent flip of it should fail here.
  it('opens a collapsed group that this dive has a value in, which is the settled union', () => {
    expect([
      ...defaultOpenGroups(valuesWith('buddy', 'Petr'), { people: false, ...NOTHING_STARTS_OPEN }, HAS_DIVES, OWNED),
    ]).toEqual(['people']);
  });
});

// The screen half. Everything above is a rule; these are the assertions that the form ASKS it,
// of the values it was seeded with, and that a press reaches the row that remembers the answer.

/** Which groups are currently open, by title, read off the state each header announces rather
 * than off what happens to be in the tree — a group whose body rendered while its header said
 * "Expand" would be broken in the direction a screen reader cannot recover from. */
function expandedGroups(t: RenderResult): string[] {
  return buttonsOf(t)
    .filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Collapse '))
    .map((n) => String(n.props?.accessibilityLabel).replace('Collapse ', ''));
}

/** The memory the screen last asked `setOpenFormGroups` to store — a decision per group, since
 * M1i, so an id that is absent from it is one the diver has still never touched. */
function lastRemembered(): Record<string, boolean> | undefined {
  return mockSetOpenGroups.mock.calls.at(-1)?.[1] as Record<string, boolean> | undefined;
}

/** One recorded value per group, for the sweep below — named rather than inline so the
 * completeness guard under it can compare the table against the layout. A group added to
 * §2.2 without a row here would leave the wiring of its own `<FormGroup>` untested, which is
 * the per-call-site hazard the sweep exists for. */
const GROUP_VALUES: [FormGroupId, Partial<Dive>][] = [
  ['times', { avgDepthM: 12 }],
  [
    'gas',
    {
      tanks: [{ role: 'back', material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232, o2Pct: 32, hePct: null, startBar: null, endBar: null, sizeBasis: null }],
    },
  ],
  ['conditions', { waterTempC: 20 }],
  ['water', { entry: 'shore' }],
  ['equipment', { suit: 'wet' }],
  ['people', { buddy: 'Petr' }],
  ['notes', { notes: 'Arch at 30 m' }],
] as [FormGroupId, Partial<Dive>][];

it('has a recorded value for every group §2.2 declares', () => {
  expect(GROUP_VALUES.map(([id]) => id)).toEqual([...FORM_GROUP_IDS]);
});

it.each(GROUP_VALUES)('opens %s over a dive that has a value in it, and leaves the other six shut', async (id, recorded) => {
  // §2.2's second half, asked of a dive the diver opened for editing — where "already has a
  // value in it" means the dive's own stored values. Driven per group because the wiring is per
  // call site: a `<FormGroup>` handed another group's entry would open the wrong one with every
  // rule test above still green.
  //
  // The two groups that start open are stubbed collapsed, so what is measured here is the value
  // rule alone: with them left undecided, *Times & depth* and *Gas & cylinders* would be open on
  // every row of this table and "the other six shut" would stop being a claim about anything.
  //
  // Written as a `Partial<Dive>` rather than through this file's `tank()`/`existing()` helpers
  // because `it.each`'s table is built while the module is still evaluating and those are
  // declared further down.
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
  stubLogbookFor(dive({ id: 'target', ...recorded }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  expect(expandedGroups(t)).toEqual([translated(FORM_GROUPS[id].titleKey)]);
});

it('opens the group carry-over filled, which is the case §2.2 says makes this matter', async () => {
  // "The second half is not optional — carry-over fills groups nobody touched." §2.1 makes the
  // suit and the buddy carry and the water temperature fresh, so a new dive opens Equipment and
  // People over values nobody on this form typed, and leaves Conditions shut.
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
  stubDives({ dives: [dive({ date: '2026-08-16', suit: 'wet', buddy: 'Petr', waterTempC: 20 })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t).sort()).toEqual(['Equipment', 'People']);
});

// --- §2.2's empty logbook, on the screen (M1i) ---

it('opens every group on a first-ever dive, which is the one time nobody knows what the form holds', async () => {
  // `stubDives()`'s default is the empty logbook, and this is the one block that means it. Read
  // against `SECTION_ORDER` rather than a count, so "all seven" cannot be satisfied by seven of
  // something else, and unsorted, because `expandedGroups` reads them in the order they are
  // drawn.
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(SECTION_ORDER.map(([title]) => title));
  // ...and the bodies are really there, not seven headers announcing a state they do not have.
  expect(findTextInput(t, 'Buddy')).toBeDefined();
});

it('opens only the two default groups once one dive exists, though the form holds exactly the same nothing', async () => {
  // The discrimination, at the screen: the previous dive records NOTHING, so carry-over carries
  // nothing and this form's values are identical to the first-ever dive's above. The only thing
  // that changed is that the logbook has a dive in it — which is what §2.2 says the rule is
  // about, and what a condition written as "the form has no values" would get wrong.
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['Times & depth', 'Gas & cylinders']);
});

it('does not treat a logbook holding only a future-dated dive as an empty one', async () => {
  // The near-miss condition, and the only case that separates it from the real one: "there is
  // nothing to carry from" is true here — `carryOverSource` takes the newest dive dated today
  // or earlier and this one is dated ahead — while "the logbook is empty" is false. Written
  // the way `holdsValue` and `hasCarriedValue` are: two rules that agree on every input but
  // one, with the one named.
  stubDives({ dives: [dive({ date: '2099-12-31', siteName: 'Silfra' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['Times & depth', 'Gas & cylinders']);
});

it('does not treat an edit of the only dive there is as an empty logbook', async () => {
  // The other way to get this wrong: a logbook of one is not a logbook of none, and the dive
  // being edited is itself in `useDives()`'s list. Stubbed WITHOUT this file's decoys, so
  // `dives` really does hold exactly one row.
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
  stubDives({ dives: [dive({ id: 'target', date: '2026-08-16', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  expect(expandedGroups(t)).toEqual(['People']);
});

it('holds the seven open until the dives read answers, rather than opening them on an unread logbook', async () => {
  // `dives` is `[]` before the read resolves, which is indistinguishable from an empty logbook
  // — so an ungated rule would open all seven for one frame under EVERY diver and then shut
  // five of them. Gated, the unresolved frame shows the ordinary starting state and the
  // first-ever diver's groups grow into place instead.
  stubDives({ resolved: false });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['Times & depth', 'Gas & cylinders']);
});

it('keeps a group the first-time diver collapsed shut, which is a decision like any other', async () => {
  // The interaction that would actually break: the empty logbook opens everything, the diver
  // disagrees about one group, and the collapse has to reach the memory as a `false` and hold
  // on screen. A rule applied over the top of the diver's own gesture would spring it open
  // again — M1i's whole point, one starting state later.
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'Notes & rating');
  if (!header) throw new Error('no Notes & rating header found');
  await fireEvent.press(header);

  expect(expandedGroups(t)).toEqual(SECTION_ORDER.map(([title]) => title).filter((title) => title !== 'Notes & rating'));
  expect(lastRemembered()).toEqual({ notes: false });
});

it('leaves a group the first-time diver already collapsed shut on the next form', async () => {
  // ...and the same collapse arriving from the memory, which is where the next dive reads it.
  stubOpenGroups({ notes: false });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(SECTION_ORDER.map(([title]) => title).filter((title) => title !== 'Notes & rating'));
});

it('opens a group the diver left open last time, though this dive has nothing in it', async () => {
  stubReturningDiver();
  stubOpenGroups({ ...COLLAPSE_DEFAULT_OPEN, people: true });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['People']);
  // ...and the fields really are there, not merely a header claiming to be open.
  expect(findTextInput(t, 'Buddy')).toBeDefined();
});

it('lets the diver close a group the dive has a value in, which is what a control is for', async () => {
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
  stubDives({ dives: [dive({ buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['People']);

  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);
  expect(expandedGroups(t)).toEqual([]);
});

it('remembers a group the diver opens, alongside everything it already remembered', async () => {
  stubReturningDiver();
  stubOpenGroups({ conditions: true });
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);

  // Conditions is carried through untouched, and the two groups the diver has still said nothing
  // about stay absent — a write that helpfully filled them in would turn a starting state into a
  // decision nobody made, which is the whole distinction M1i's third state exists for.
  expect(lastRemembered()).toEqual({ conditions: true, people: true });
});

it('composes one memory out of two presses, rather than losing the first', async () => {
  stubReturningDiver();
  // The race this exists for: a write built from the STORED set plus the single group just
  // pressed is computed from a row the first write has not landed in yet, so opening two groups
  // in a second would store only the second. Every toggle of this form goes into every write.
  const t = await render(<DiveFormScreen mode="create" />);
  for (const title of ['People', 'Notes & rating']) {
    const header = findButton(t, title);
    if (!header) throw new Error(`no ${title} header found`);
    await fireEvent.press(header);
  }
  expect(lastRemembered()).toEqual({ notes: true, people: true });
});

it('writes a group the diver closes as closed, not as forgotten', async () => {
  // **The half M1i changed, and the one a set of open ids could not say.** Dropping the id would
  // read back as "never decided", so a group that starts open would start open again on the next
  // dive and the diver's gesture would silently undo itself. It has to be stored as `false`.
  stubOpenGroups({ people: true, notes: true });
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);

  expect(lastRemembered()).toEqual({ people: false, notes: true });
});

it('writes an id it has never heard of straight back, rather than deleting it', async () => {
  stubReturningDiver();
  // §10's "kept, not refused" at the write end, which is where it actually costs something: an
  // older build opening one form would otherwise wipe a newer build's memory of its own group.
  stubOpenGroups({ profile: true, atmosphere: false });
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);

  // Both of a newer build's states survive, not only the open one: a `false` dropped here is a
  // collapse that build would find undone.
  expect(lastRemembered()).toEqual({ profile: true, atmosphere: false, people: true });
});

it('writes nothing at all before the read has answered', async () => {
  stubReturningDiver();
  // `{}` is what the hook reads before it has looked, and it is also what "the diver has decided
  // about nothing" looks like — so a write composed then would store a memory built on an answer
  // nobody has, erasing whatever was really there. The press still opens the group; only the
  // memory of it is skipped.
  stubOpenGroups({}, false);
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'People');
  if (!header) throw new Error('no People header found');
  await fireEvent.press(header);

  expect(expandedGroups(t).sort()).toEqual(['Gas & cylinders', 'People', 'Times & depth']);
  expect(mockSetOpenGroups).not.toHaveBeenCalled();
});

it('draws its groups without waiting for a memory that has not arrived', async () => {
  // The one place this screen deliberately does not follow M1f's waiting frame. A collapsed
  // group states nothing untrue about the dive — the fields are there, unexpanded — where every
  // case that frame exists for was a screen asserting something false. So the half that needs
  // no read at all is answered at once, and the remembered half lands when it lands.
  stubDives({ dives: [dive({ buddy: 'Petr' })] });
  stubOpenGroups({}, false);
  const t = await render(<DiveFormScreen mode="create" />);

  expect(findButton(t, 'People')).toBeDefined();
  // The two groups that start open are drawn open on this first frame too, rather than waiting
  // to be told whether the diver collapsed them — see the screen's own note on which of the two
  // one-frame corrections is the rarer one.
  expect(expandedGroups(t).sort()).toEqual(['Gas & cylinders', 'People', 'Times & depth']);
});

it('opens a remembered group when the memory arrives after the first render', async () => {
  stubReturningDiver();
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN, false);
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual([]);

  stubOpenGroups({ ...COLLAPSE_DEFAULT_OPEN, notes: true });
  await t.rerender(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['Notes & rating']);
});

// The same arrival, in the direction only M1i can produce: the first frame draws *Times & depth*
// open because nothing is known, and the memory then says the diver collapsed it. A screen that
// read the memory as "the open ones" would leave it open for ever.
it('closes a group the arriving memory says the diver collapsed', async () => {
  stubReturningDiver();
  stubOpenGroups({}, false);
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t).sort()).toEqual(['Gas & cylinders', 'Times & depth']);

  stubOpenGroups({ times: false });
  await t.rerender(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual(['Gas & cylinders']);
});

it('never lets a late memory reopen a group the diver has closed', async () => {
  stubReturningDiver();
  // The diver's own gesture outranks both rules, and it has to outrank them across a read that
  // answers afterwards — otherwise a group they shut springs open again for no visible reason.
  stubOpenGroups(COLLAPSE_DEFAULT_OPEN, false);
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'Notes & rating');
  if (!header) throw new Error('no Notes & rating header found');
  await fireEvent.press(header);
  await fireEvent.press(header);
  expect(expandedGroups(t)).toEqual([]);

  stubOpenGroups({ ...COLLAPSE_DEFAULT_OPEN, notes: true });
  await t.rerender(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t)).toEqual([]);
});

// --- §2.2's "open by default", and the three states it needs to be true (M1i) ---
//
// **The whole cross product, on what the screen SHOWS.** Three memory states — never decided,
// explicitly opened, explicitly collapsed — crossed with the two the value rule has, for one
// group that starts open and one that does not. Twelve cells, and the reason all twelve are here
// rather than the four that look interesting is that a table covering *most* of a cross product
// reads as complete: the pair that would have shipped this feature broken is (collapsed, no
// value) on a group that starts open, which is exactly the cell a "does it open by default"
// test and a "does a remembered group open" test both skip.
//
// Read as a design, the two rows that state something not otherwise written down:
//
// - **collapsed + no value on *Times & depth*** is the one M1i exists for. It was unreachable
//   before, because the memory could not hold a collapse.
// - **collapsed + a value** opens anyway, on either group. That is §2.2's settled union — "a
//   group opens when the diver opened it last time OR when this dive already has a value in it"
//   — deliberately not relitigated here, and it has a cost worth knowing: cylinders carry over,
//   so a collapse of *Gas & cylinders* will not survive to the next dive that carries one.
//
// Driven in edit mode so "has a value in it" is the dive's own stored value rather than
// carry-over's, and asserted per group rather than over the whole set, so each row says one
// thing about the group it names.
it.each([
  ['starts open', 'Times & depth', {}, false, true],
  ['starts open', 'Times & depth', {}, true, true],
  ['starts open', 'Times & depth', { times: true }, false, true],
  ['starts open', 'Times & depth', { times: true }, true, true],
  ['starts open', 'Times & depth', { times: false }, false, false],
  ['starts open', 'Times & depth', { times: false }, true, true],
  ['starts closed', 'People', {}, false, false],
  ['starts closed', 'People', {}, true, true],
  ['starts closed', 'People', { people: true }, false, true],
  ['starts closed', 'People', { people: true }, true, true],
  ['starts closed', 'People', { people: false }, false, false],
  ['starts closed', 'People', { people: false }, true, true],
] as [string, string, Record<string, boolean>, boolean, boolean][])(
  'a group that %s (%s), remembered as %p, with a value: %p — open: %p',
  async (_kind, title, remembered, hasValue, expected) => {
    // One value per group, chosen to be a field of THAT group and of no other: a max depth is
    // *Times & depth* and a buddy is *People*, so a row cannot pass because some third group
    // happened to open.
    const recorded: Partial<Dive> = hasValue
      ? title === 'People'
        ? { buddy: 'Petr' }
        : { maxDepthM: 18 }
      : {};
    stubOpenGroups(remembered);
    stubLogbookFor(dive({ id: 'target', ...recorded }));
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    expect(expandedGroups(t).includes(title)).toBe(expected);
  },
);

// ...and the group really is open or shut, rather than a header announcing a state its body
// does not have. `expandedGroups` reads the announcement, which is the right thing for a screen
// reader and would pass over a body that never rendered — the failure `FormGroup`'s own test
// warns about, one level up.
it('draws the fields of the groups that start open, without a gesture and without a memory', async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  expect(expandedGroups(t).sort()).toEqual(['Gas & cylinders', 'Times & depth']);
  for (const label of ['Max depth', 'Avg depth', 'Duration', 'Start pressure', 'End pressure']) {
    expect(findTextInput(t, label)).toBeDefined();
  }
  // The one field in those two groups that is a picker rather than a text input, so a query
  // for TextInputs cannot see it: `Time in` announces itself as `` `Time in: ${value}` ``.
  expect(findPickerField(t, 'Time in')).toBeDefined();
});

// The other end of the same gesture, end to end rather than through the stubbed memory: what a
// diver does to a default-open group reaches the row that has to remember it. Without the
// `false` this writes, the collapse would be undone by the very default it disagreed with.
it('writes a collapse of a group that starts open, so the next dive keeps it collapsed', async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  const header = findButton(t, 'Times & depth');
  if (!header) throw new Error('no Times & depth header found');
  await fireEvent.press(header);

  expect(expandedGroups(t)).toEqual(['Gas & cylinders']);
  expect(lastRemembered()).toEqual({ times: false });
});

// --- §1, "never block a save," hardened beyond the brief's one snapshot ---

it('never sets a disabled state on the save control, before or after opening a group', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const before = findSaveControl(t);
  expect(before?.props?.disabled).not.toBe(true);
  expect(before?.props?.accessibilityState?.disabled).not.toBe(true);

  const header = findButton(t, 'Gas & cylinders');
  if (!header) throw new Error('no Gas & cylinders header found');
  await fireEvent.press(header);

  const after = findSaveControl(t);
  expect(after?.props?.disabled).not.toBe(true);
  expect(after?.props?.accessibilityState?.disabled).not.toBe(true);
});

it('lets the save control actually be pressed, with nothing set but the default date', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const save = findSaveControl(t);
  if (!save) throw new Error('no Save control found');
  // Awaited, not fire-and-forget: `handleSubmit` runs `zodResolver(diveFormSchema)`
  // internally, and awaiting is what lets a rejected promise inside that chain surface as
  // this test failing, rather than as an unhandled rejection after the test has already
  // moved on (the same reasoning ReorderControls.test.tsx's own `await fireEvent.press`
  // calls document).
  await fireEvent.press(save);
  expect(textIn(t).join(' ')).toContain('Date');
});

// --- §0.4/§0.1: no schematic graphic, and colour only from makeStyles(scheme) ---

it('draws nothing outside its own makeStyles treatment, collapsed or expanded', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  expect(unexpectedGraphics(t, 'light')).toHaveLength(0);

  // **Every group, not one**, and that is a correction rather than thoroughness for its own
  // sake. This opened *Gas & cylinders* alone until M1h — which held no drawn graphic at all —
  // so the sweep passed vacuously on the day the form grew two: the visibility bars in
  // *Conditions* and the rating dots in *Notes & rating* are `View`s with real geometry, and
  // neither was ever in front of the guard. A sweep that samples one group is a sweep of
  // whatever that group happens to contain, which is the same hole the field sweep further
  // down was rewritten for.
  for (const id of FORM_GROUP_IDS) {
    await openGroup(t, translated(FORM_GROUPS[id].titleKey));
    expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
  }

  // **And every state of the carried treatment**, which the sweep above cannot reach for
  // exactly the reason it already records about groups: a form with no previous dive draws no
  // return mark, no clear control, no caption and no cleared tag, so the guard would have been
  // in front of none of them. M1h added four drawn or painted things to this screen at once and
  // a sweep that never seeds carry-over is a sweep of the half of the form that has none.
  stubDives({ dives: [FULLY_CARRIED()] });
  const carried = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(carried, translated(FORM_GROUPS[id].titleKey));
  await openCylinder(carried);
  expect(unexpectedGraphics(carried, 'light')).toHaveLength(0);

  // ...and the third state, which is a `Text` the other two never draw.
  await pressClear(carried, 'Entry');
  expect(unexpectedGraphics(carried, 'light')).toHaveLength(0);
});

// --- §0.6's design pass: a field is a row, and focus is the only thing that draws a box ---

/** Every `backgroundColor` anything on screen is painted with, flattened the way RN composes
 * styles. `View`s and `Text`s alike, so a fill that moved onto a label would still be seen. */
function fillsOn(t: RenderResult): unknown[] {
  const nodes = t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
  return nodes
    .flatMap((n) => [n.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[])
    .map((s) => s.backgroundColor)
    .filter((c) => c !== undefined);
}

/**
 * The `backgroundColor` a node actually renders with — the LAST one its composed style array
 * declares, which is how RN flattens `[base, override]`. Not `.some(...)`: a selected chip
 * wears `[formChip, formChipSelected]`, so "does any layer mention `surface`" answers yes for
 * a chip that is painted `action` on screen, and a test built on that could not tell the
 * inverted state from the resting one at all.
 */
function effectiveFill(node: TestNode): unknown {
  return ([node.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[]).reduce(
    (fill: unknown, layer) => (layer.backgroundColor === undefined ? fill : layer.backgroundColor),
    undefined,
  );
}

/** Every node painted with `colour`. The counterpart of `fillsOn` above for a test that needs
 * to know WHICH object carries a fill rather than only that something does. */
function nodesFilledWith(t: RenderResult, colour: unknown): TestNode[] {
  const nodes = t.root ? [t.root, ...t.root.queryAll(() => true)] : [];
  return nodes.filter((n) => effectiveFill(n) === colour);
}

/** Whether a node wears one of `makeStyles`' own style objects, by reference. */
function wears(node: TestNode, style: unknown): boolean {
  return [node.props?.style].flat(5).includes(style);
}

// DESIGN.md §0.6: "**Focus is what draws the affordance.** The focused row fills with
// `surface`; nothing else does. The box appears where it is wanted instead of five times
// over" — and, since the owner's chip call in that same section, with exactly one named
// exception: "`surface` behind an unselected chip, `action` ink behind the selected one...
// This does put a `surface` fill on two different things (a chip, and the focused row);
// they are told apart by shape and scale rather than by colour, a small pill inside a row
// against a full-bleed fill. Recorded as a known trade-off, not an oversight."
//
// **This test asserted the opposite until that call, and was rewritten rather than
// satisfied.** It read `expect(fillsOn(t)).not.toContain(surface)` — no `surface` anywhere
// on screen until a field takes focus — which is now a claim §0.6 contradicts outright: an
// implementation that passed it would be one shipping unfilled chips. What the assertion was
// really protecting survives intact and is what stands here instead — the fill is not drawn
// down the column of FIELD ROWS in advance, which is the "five times over" the sentence
// rules out — with the exception pinned to its own boundary: every `surface` on screen
// belongs to a chip or to the one focused row, and to nothing else.
//
// Both groups holding chips are opened first, so this sees them.
//
// 'light' throughout: this screen resolves its own scheme from `useColorScheme()`, which
// reports light under Jest (the same note the monochrome test below carries).
it('fills chips and the focused row with surface, and nothing else — least of all a column of unfocused rows', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Conditions');
  await openGroup(t, 'Equipment');
  const styles = makeStyles('light');
  const surface = themeFor('light').surface;

  // The sweep is worth nothing if it sweeps nothing: the screen has to be painting SOMETHING
  // (the save control's inverted ink, the option chips' own `surface`) for the classification
  // below to mean anything at all. It used to name the `carried ×` chip's `border` fill here
  // too; M1h's carried treatment paints nothing at all — a drawn mark and a drawn ring, both
  // tinted rather than filled — so that half of the sentence went with the chip.
  expect(fillsOn(t).length).toBeGreaterThan(0);

  // Every `surface` before focus is a chip, and there are plenty of them: weather, visibility,
  // the three 0-3 scales, the suit and the weighting are all open at this point. (*Entry*,
  // *salinity* and *water body* were on this list until M1i moved them to their own group,
  // which this test does not open — the count only fell.)
  const atRest = nodesFilledWith(t, surface);
  expect(atRest.length).toBeGreaterThan(5);
  // A chip or a tile — issue #6's tiles are the same control drawn as a tile, on the same ground —
  // or one of #44's pressure slots, which the board draws as filled boxes: two inputs side by
  // side on one row need an edge each to aim at. Still not a row.
  expect(
    atRest.filter((n) => !wears(n, styles.formChip) && !wears(n, styles.formTile) && !wears(n, styles.pressureSlot)),
  ).toEqual([]);
  // ...and not one field row among them.
  expect(atRest.filter((n) => wears(n, styles.formField))).toEqual([]);
  expect(atRest.filter((n) => wears(n, styles.formFieldCard))).toEqual([]);

  const input = findTextInput(t, 'Max depth');
  if (!input) throw new Error('no Max depth field found');
  await fireEvent(input, 'focus');
  // Exactly one card, not the whole column: "the box appears where it is wanted." Since the
  // 2026-11-14 design pass the fill is the focused field's card rather than its full-bleed row.
  const focused = nodesFilledWith(t, surface).filter((n) => wears(n, styles.formFieldCard));
  expect(focused).toHaveLength(1);
  expect(focused.filter((n) => wears(n, styles.formFieldCardFocused))).toHaveLength(1);
  // And the chips did not change their minds about being filled while a row took focus.
  expect(nodesFilledWith(t, surface)).toHaveLength(atRest.length + 1);
});

// §0.6's chip rule, at the one place it is visible: the same invert the save control uses.
// Read off the rendered chip rather than off `makeStyles` alone, because a style object that
// is correct and never reaches a chip is the failure this is for — `formChipSelected` and
// `formChipTextSelected` were both already defined, and both would still be, if `selected`
// stopped being wired to the style array at all.
it('inverts the chip a diver picked, and leaves the rest on surface', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  const theme = themeFor('light');
  const styles = makeStyles('light');

  // Entry is a tile row since issue #6: the same control, the same invert, drawn as tiles.
  const before = findChip(t, 'Entry', 1);
  if (!before) throw new Error('no Entry chip found');
  expect(wears(before, styles.formTile)).toBe(true);
  expect(wears(before, styles.formTileSelected)).toBe(false);

  await pressChip(t, 'Entry', 1);
  const after = findChip(t, 'Entry', 1);
  if (!after) throw new Error('the Entry chip vanished when it was picked');

  // The chosen one is `action` on `action-fg`; every other chip in the same row stays on
  // `surface`. Both halves, because a fill that inverted every chip at once would satisfy
  // either one alone.
  expect(nodesFilledWith(t, theme.action)).toContain(after);
  expect(nodesFilledWith(t, theme.surface)).not.toContain(after);
  for (const index of [0, 2]) {
    const other = findChip(t, 'Entry', index);
    if (!other) throw new Error(`no Entry chip at position ${index}`);
    expect(nodesFilledWith(t, theme.surface)).toContain(other);
    expect(nodesFilledWith(t, theme.action)).not.toContain(other);
  }
  // ...and the label inverts with the ground, rather than staying `fg` on `action`.
  const label = after.queryAll((n) => n.type === 'Text')[0];
  expect([label?.props?.style].flat(5)).toContain(styles.formChipTextSelected);
});

// §0.6: "A field is a row, not a box... Separated by a hairline on each row's **top** edge,
// the same rule dive rows follow." The edge is not interchangeable — `diveRow` (theme/
// styles.ts) records at length what a bottom edge cost the dives list — so it is pinned as
// the edge, not merely as "a border somewhere".
//
// Counted across the whole core strip rather than asserted for one field, because the point
// is that EVERY field is a row: §2.2's eight names, plus the group header above them, is
// what makes the form one ruled column instead of eight boxes.
it('rules every field on its top edge, the way a dive row is ruled', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const styles = makeStyles('light');
  const strip = regionWith(t, styles.formCoreStrip);
  expect(strip).toBeDefined();

  const rows = strip?.queryAll((n) => [n.props?.style].flat(5).filter(Boolean).includes(styles.formField)) ?? [];
  // Date, site and centre (§2.2, as M1i shrank it) — counted from the layout the screen itself
  // declares rather than from a 3 written here, so a field added to the strip is a row this test
  // expects rather than one it reports as a surprise. The literal beside it is what stops the
  // count from agreeing with an empty strip.
  expect(rows).toHaveLength(CORE_STRIP_FIELDS.length);
  expect(CORE_STRIP_FIELDS).toHaveLength(3);
  expect(styles.formField.borderTopWidth).toBe(1);
  expect(styles.formField.borderTopColor).toBe(themeFor('light').border);
  // ...and no bottom edge beside it, which would double every rule between two rows and
  // leave one hanging under the last field of every group.
  expect((styles.formField as unknown as Record<string, unknown>).borderBottomWidth ?? 0).toBe(0);
});

// --- mode is a real prop, not a dead one, even though Task 7 owns loading the dive ---

it('shows an edit heading in edit mode, and a new-dive heading in create mode', async () => {
  const created = await render(<DiveFormScreen mode="create" />);
  expect(textIn(created).join(' ')).toContain('New dive');

  const edited = await render(<DiveFormScreen mode="edit" diveId="some-id" />);
  expect(textIn(edited).join(' ')).toContain('Edit dive');
});

// --- Task 6 brief, Step 1, verbatim — plus one positive assertion per test where the
// brief's own sample checked less than its test name claims. Every addition below is
// called out in its own comment; nothing the brief wrote is removed or weakened. ---

it('creates a dive and returns to the list', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(mockCreate.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ date: '2026-08-16' }));
  // Added: this test's own name says "...and returns to the list", but nothing above
  // actually checks that — only that createDive was called. canGoBack() is mocked true
  // (this file's own expo-router mock), so a real returnToList() calls router.back(), not
  // router.replace(). Without this, an onValid that called createDive and stopped there
  // would still pass the whole test — the same "passes for everything but the one value
  // it names" gap a bare `.not.toHaveBeenCalled()` on the failure test below would leave.
  await waitFor(() => expect(router.back).toHaveBeenCalled());
});

it('saves the depth a Czech keypad typed, comma and all', async () => {
  // The entry half of the decimal-comma defect. `decimal-pad` is the keyboard every
  // numeric field on this form asks for (FormField.tsx), and on a `cs`/`de`/`fr` device its
  // separator key types `,` — so this is the ordinary spelling for the app's first diver,
  // and it used to reach `createDive` as no depth at all.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await typeInto(t, 'Max depth', '18,4');
  await typeInto(t, 'Duration', '47');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  const input = mockCreate.mock.calls[0]?.[1] ?? {};
  expect(input).toEqual(expect.objectContaining({ maxDepthM: 18.4, durationMin: 47 }));
  // `toNewDiveInput` omits a null field entirely, so the failure this guards is a MISSING
  // key rather than a null one — which `objectContaining` above would also catch, but only
  // by accident of what it happens to name. Said outright.
  expect(input).toHaveProperty('maxDepthM');
});

/**
 * Every path in `value` that holds the literal `0`, however deeply nested.
 *
 * `Object.entries(input)` walks exactly one level, and the payload `createDive` receives is
 * `{ date, tanks: [{ ... }] }` — so applied to `{ date, tanks: [{ sizeL: 0, count: 0 }] }` a
 * one-level walk finds nothing to check and stays green, missing the one case DESIGN.md §10
 * calls *contradictory*: a `0` size or count voids the dive's whole gas figure, where an
 * absent one merely skips that cylinder. Returning the paths rather than a count is what
 * makes a failure name the offending field instead of just asserting a number.
 */
function zeroPaths(value: unknown, path = ''): string[] {
  if (typeof value === 'number' && value === 0) return [path || '(root)'];
  if (Array.isArray(value)) return value.flatMap((item, index) => zeroPaths(item, `${path}[${index}]`));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => zeroPaths(item, path === '' ? key : `${path}.${key}`));
  }
  return [];
}

it('sends no zeros for fields the diver left empty, cylinders included', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  const input = mockCreate.mock.calls[0]?.[1] ?? {};
  // An untouched gas group records nothing (#44), so no blank cylinder is written at all —
  // there is no zero to find in it, which is the point.
  expect((input as { tanks?: unknown[] }).tanks).toEqual([]);
  expect(zeroPaths(input)).toEqual([]);
});

// I2: a successful save leaves this screen the same way DiveDetailScreen's back control
// leaves that one — `backToDives` (navigation/leaveScreen.ts) owns the rule for both. The
// two tests below are DiveDetailScreen.test.tsx's own pair of branch tests, applied to this
// screen's own exit, because the `router.replace('/')` half had no coverage anywhere near
// this screen: `canGoBack` was mocked true everywhere, so deleting the fallback left every
// test green while a deep-linked diver saved and then sat on the form with no feedback.

it('pops the navigation stack after a save, when there is history to go back to', async () => {
  (router.canGoBack as jest.Mock).mockReturnValue(true);
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
  expect(router.replace).not.toHaveBeenCalled();
});

it('replaces to the dives list after a save reached by a deep link, with no history to pop', async () => {
  (router.canGoBack as jest.Mock).mockReturnValue(false);
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  expect(router.back).not.toHaveBeenCalled();
});

// --- I3, as it stands after M1d's pickers ---
//
// A date the schema cannot read used to make Save do nothing at all — no dive, no
// navigation, no message — and `31.8.2026`, the Czech spelling of a real date in an app that
// ships `cs`, was one keystroke away at any moment. Since `date` became a picker there is no
// keystroke to make: the control cannot produce an unreadable value, which is the owner's
// resolution of §1 versus §2.2 (DESIGN.md §10) — the case is removed rather than adjudicated.
//
// The three tests below therefore no longer type. They cover what is left, which is not
// nothing: **the schema rule and the message it raises both stay**, because the schema is
// the domain's guarantee rather than this form's, and a value the diver never entered can
// still reach the field. Carry-over is the live path for that today — this form prefills
// from the diver's own most recent logged dive (§2.1), and M2 sync will deliver those rows
// from other clients — so a row whose `date` is real but not canonical (`2099-8-17`, which
// `isCalendarDate` refuses and `normaliseCalendarDate` would accept) lands in the field
// without this screen's controls ever touching it.
//
// The first test below is the one that would catch a future "the UI is safe now, delete the
// rule" change; the second and third pin that the message clears and sits where it belongs.

/**
 * Everything Jest's modern fake timers can take over EXCEPT the clock — the same list, and
 * the same reasoning, as `DiveFormScreen.utc-plus-14.test.tsx`: `setSystemTime` is only
 * available under fake timers, but this screen is a real React tree whose render and RTL's
 * own `act`/cleanup run on microtasks and timers, so freezing those to pin a date would
 * replace one source of flakiness with a larger one. Listing them here fakes `Date` alone.
 */
const CLOCK_ONLY = [
  'hrtime', 'nextTick', 'performance', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame',
  'requestIdleCallback', 'cancelIdleCallback',
  'setImmediate', 'clearImmediate',
  'setInterval', 'clearInterval',
  'setTimeout', 'clearTimeout',
] as const;

/**
 * A logged dive whose stored date is real but not canonical — the shape an M2 sync from
 * another client can deliver, and the only thing that still puts an unreadable value in
 * front of this form. Getting it *into* the field is the mechanics, not the point being
 * made, so the mechanics are stated here once for the four tests below.
 *
 * **The clock is pinned to the day this dive was logged**, because carry-over hands the
 * date forward only when the previous dive was today or yesterday (`carryOverDate`,
 * domain/carryOver.ts). This used to lean on `date: '2099-8-17'` instead, with a comment
 * saying the 48-hour rule "keeps it rather than substituting today" — which was true only
 * because that rule was one-sided and carried *any* future date for ever, the very defect
 * the m1d carry-over fix closed. Four tests about the Date field's blocking message were
 * therefore standing on a bug in a different module; a far-future source now correctly
 * yields today's date and no message at all. Pinning the clock is what makes the mechanics
 * say what they mean, and only `Date` is faked (see `CLOCK_ONLY` above).
 */
const NON_CANONICAL_DATE = '2026-8-17';

function nonCanonicalSource() {
  jest.useFakeTimers({ now: new Date(2026, 7, 17, 10, 0), doNotFake: [...CLOCK_ONLY] });
  stubDives({ dives: [dive({ date: NON_CANONICAL_DATE })] });
}

it('says why Save did nothing for a date this form itself could never have produced', async () => {
  nonCanonicalSource();
  const t = await render(<DiveFormScreen mode="create" />);
  await pressSave(t);

  // The schema's own message (diveFormSchema.ts: "Enter a real date (YYYY-MM-DD)."), not a
  // second sentence written in the screen — asserted on its distinctive half so this fails
  // if the screen ever starts inventing its own wording.
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Enter a real date'));
  expect(mockCreate).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  // And §1's other direction: the value is shown as it stands rather than blanked or
  // silently "corrected" into a different day. Read from the same constant the source dive
  // is built from, so the two cannot drift into a test that passes on a value nobody set.
  expect(shownIn(t, 'Date')).toBe(NON_CANONICAL_DATE);
});

// §1 again, one field over — and the policy behind it, settled after M1d (DESIGN.md §10:
// "a value outside the expected range is saved and can be flagged; it is not refused").
//
// An option or boolean field holding something outside its fixed list used to fail
// `zodResolver`, and `handleSubmit` then refuses to call `onValid` for the WHOLE form. Wave
// A gave that refusal a message, which turned silence into an explanation but left the
// diver's save refused over a value they never entered and cannot see. The refusal itself is
// what had to go: a value from a future client that this one cannot represent must not stop
// a diver saving a note on that dive.
//
// The value has to come from outside the form, because that is the only place it can come
// from: `OptionChips` hands back a member of its own list or `''`, and the boolean chip
// hands back true or false. M2 sync is the real source — a row written by a client whose
// `Entry` has a member this one has never heard of — and edit mode is where it lands.
describe('a value the form itself could not have produced, in a field that is not the date', () => {
  /** A dive carrying a value from a newer client. Cast, because the whole point is that the
   * domain types say this cannot happen and the network does not care. */
  const fromANewerClient = (over: Record<string, unknown>) =>
    dive({ id: 'target', date: '2026-08-16', siteName: 'Blue Hole', ...over } as Parameters<typeof dive>[0]);

  it('flags an option field holding an unknown value, and still saves the dive', async () => {
    const target = fromANewerClient({ entry: 'liveaboard' });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');

    // The schema's own sentence (diveFormSchema.ts), not one written in the screen — and it
    // is there before anything is pressed, because the value is already on screen.
    expect(textIn(t).join(' ')).toContain('saved as it is');

    // The diver came here for something else entirely, and gets it.
    await typeInto(t, 'Max depth', '28');
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).toHaveProperty('maxDepthM', 28);
    // Kept, not cleared: the patch does not NAME `entry`, so the stored value stands. A
    // patch carrying `entry: null` would be the other way to "not refuse" — dropping a
    // column the diver never touched — and it would satisfy an assertion about the save
    // succeeding just as well.
    expect(writtenPatch()).not.toHaveProperty('entry');
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('keeps a gear list it cannot resolve, and still saves the dive (#58)', async () => {
    // The list's version of the rule (#65): a number, a null, a blank and an id this device has
    // never seen are no item, and a save over them keeps every one. The form has nothing to
    // change in the list, so the patch does not name it and the stored list stands whole.
    const target = fromANewerClient({ gear: [3, null, '', '<unknown id>', 'gear-torch'] });
    stubLogbookFor(target);
    stubGear([gearItem('gear-torch')]);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

    await typeInto(t, 'Max depth', '28');
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).toHaveProperty('maxDepthM', 28);
    expect(writtenPatch()).not.toHaveProperty('gear');
  });

  it('carries an unknown option into a NEW dive rather than dropping it on the way', async () => {
    // Carry-over is the path that turns one synced row into a value on a form the diver is
    // filling in now, and `toNewDiveInput` writes every non-null field — so this is where
    // "kept" would quietly become "dropped" without the patch diff to hide behind.
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    stubDives({ dives: [fromANewerClient({ entry: 'liveaboard' })] });
    const t = await render(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(mockCreate.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ entry: 'liveaboard' }));
  });

  it('lets the diver replace the flagged value by tapping a chip, and drops the note with it', async () => {
    // The note names a way out, and it has to work: picking any option replaces the value
    // this client cannot represent, and the note goes with it.
    const target = fromANewerClient({ entry: 'liveaboard' });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');
    expect(textIn(t).join(' ')).toContain('saved as it is');

    const boat = buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Entry: Boat'));
    if (!boat) throw new Error('no Entry chip found');
    await fireEvent.press(boat);
    expect(textIn(t).join(' ')).not.toContain('saved as it is');

    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).toHaveProperty('entry', 'boat');
  });

  it('says nothing at all about a field holding a value this client knows', async () => {
    // The control that stops the note from being a permanent fixture under every option and
    // boolean row: an ordinary dive shows none of it.
    stubLogbookFor(fromANewerClient({ entry: 'boat', suit: 'wet' }));
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');
    await openGroup(t, 'Equipment');
    expect(textIn(t).join(' ')).not.toContain('saved as it is');
  });
});

it('clears the date message once the diver picks a real date, rather than leaving a stale warning', async () => {
  nonCanonicalSource();
  mockCreate.mockResolvedValue(dive({ date: '2026-08-31' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pressSave(t);
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Enter a real date'));

  await pickDate(t, '2026-08-31');
  await waitFor(() => expect(textIn(t).join(' ')).not.toContain('Enter a real date'));
  // Two taps in the picker is the whole repair — and the field now reads as a diver writes
  // a date, through formatDiveDate.
  expect(shownIn(t, 'Date')).toBe('31 Aug 2026');

  // And the save the message was blocking now goes through, so this proves a corrected
  // form recovers rather than merely that one string disappeared.
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(mockCreate.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ date: '2026-08-31' }));
});

/**
 * The `formField` row a control belongs to — the node §0.6 makes a field's own root.
 *
 * **Walked for, not counted in `.parent` hops.** The assertion below is about a
 * RELATIONSHIP (the message is the field's sibling), and counting hops pins the depth of the
 * tree between them instead: §0.6's design pass put a `formFieldRow` between a field's root
 * and its control, which moved every hop by one while leaving the relationship exactly as it
 * was — a red that says nothing about what the test is for.
 */
function fieldRootOf(node: TestNode | undefined): TestNode | null {
  const field = makeStyles('light').formField;
  let current: TestNode | null = node?.parent ?? null;
  while (current !== null) {
    if ([current.props?.style].flat(5).filter(Boolean).includes(field)) return current;
    current = current.parent;
  }
  return null;
}

it('shows a blocking field message under the field it belongs to, not somewhere else', async () => {
  nonCanonicalSource();
  const t = await render(<DiveFormScreen mode="create" />);
  await pressSave(t);
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Enter a real date'));

  // The message is a sibling of the Date field's own root, not a screen-level banner that
  // happens to mention a date — "near the control that caused it" is the whole point, and a
  // top-of-screen notice would satisfy a bare text assertion just as well.
  const message = textNodesOf(t).find((n) => String(n.children[0] ?? '').includes('Enter a real date'));
  const dateField = findPickerField(t, 'Date');
  expect(message).toBeDefined();
  expect(dateField).toBeDefined();
  // The message's own wrapper (`formFieldError`) and the Date field's `formField` root sit
  // in the same container, one directly after the other — §0.6: "under the row it belongs
  // to."
  const fieldRoot = fieldRootOf(dateField);
  expect(fieldRoot).not.toBeNull();
  expect(message?.parent?.parent).toBe(fieldRoot?.parent);
});

it('tells the diver when a save fails instead of pretending it worked', async () => {
  mockCreate.mockRejectedValue(new Error('disk full'));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  // §1's "never block a save" does not mean "never admit a save failed"
  await waitFor(() => expect(textIn(t).join(' ').toLowerCase()).toContain("couldn't"));
  expect(router.back).not.toHaveBeenCalled();
  // Added: "the form keeps its values on failure" (this task's own brief) is not actually
  // checked above — router.back() not firing only proves the screen didn't navigate away,
  // not that the diver's entry survived. Verified by mutation: a catch branch that clears
  // the date via `reset({ date: '' }, { keepDirtyValues: false })` still passes both
  // assertions above (a bare `reset()` alone does not — this screen's own `resetOptions:
  // { keepDirtyValues: true }`, DiveFormScreen.tsx, already protects a dirty field from
  // that simpler case) — only reading the field back catches the explicit-override one.
  expect(shownIn(t, 'Date')).toBe('16 Aug 2026');
});

// --- Task 6 coverage: computeCarriedPaths and its ten ControlledTextField call sites
// (DiveFormScreen.tsx) had no committed test before this task supplied the real carry-over
// data (`useDives()` + `carryOverFrom`) needed to exercise them. Every check below is a
// positive assertion of one exact field's value or marker, or a marker checked absent on a
// field proven wired to the same mechanism — never a blanket "nothing looks wrong," which
// this project's own review history keeps finding passes for the wrong reason (a
// permanently collapsed group, an always-false flag) as readily as the right one.

const tank = (over: Partial<Tank> = {}): Tank => ({
  role: null, sizeBasis: null, material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232,
  o2Pct: 32, hePct: null, startBar: 200, endBar: 50, ...over,
});

/**
 * A dive that is deliberately **not** the one under edit, filled in every field an edit-mode
 * test reads back — and filled with different values from the ones those tests expect, so a
 * form that loaded this dive instead fails on the value rather than merely on the id.
 */
const decoy = (over: Partial<Dive> = {}): Dive =>
  dive({
    siteName: 'Wrong Reef',
    centerName: 'Wrong Centre',
    maxDepthM: 9.9,
    durationMin: 9,
    timeIn: '23:59',
    notes: 'A different dive entirely',
    buddy: 'Nobody',
    tanks: [tank({ sizeL: 3, endBar: 7 })],
    ...over,
  });

/**
 * The logbook an edit-mode test opens against: the dive under edit with **another dive ahead
 * of it** and a third behind it.
 *
 * Every `mode="edit"` test used to stub a logbook holding exactly one dive, which made
 * `DiveFormScreen.tsx`'s own `dives.find((d) => d.id === diveId)` indistinguishable from
 * `dives[0]` — the two agree on a one-dive list, and every one of the ~18 tests below stayed
 * green with the lookup replaced by the index. A diver editing dive #47 would then have
 * loaded, displayed and `updateDive`d the NEWEST dive instead: the form shows one dive's
 * values under another dive's id, and the save writes them there.
 *
 * `useDives()` hands its list back newest-first (`toDives`, db/dives.ts), so the decoy ahead
 * of the target is dated later and the one behind it earlier — the real shape, not an
 * arbitrary shuffle. `alsoLive` is for a test that needs a specific extra dive on the list.
 */
function stubLogbookFor(target: Dive, ...alsoLive: Dive[]) {
  stubDives({
    dives: [
      decoy({ id: 'decoy-newer', date: '2026-12-31' }),
      target,
      ...alsoLive,
      decoy({ id: 'decoy-older', date: '2019-01-01' }),
    ],
  });
}

it('prefills a carried field from the most recent logged dive, and marks it carried', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
  expect(isCarried(t, 'Buddy')).toBe(true);
  // Guide is the People group's other carried-capable field (DiveFormScreen.tsx), left
  // null on this same previous dive — must not be marked, proving the chip is per-field
  // rather than "something on this dive carried, so mark every field."
  expect(isCarried(t, 'Guide')).toBe(false);
});

it('carry-over skips a dive dated after today', async () => {
  // The clock is pinned (only `Date`, see `CLOCK_ONLY`) so "after today" does not depend on
  // the day the suite runs. The order a real useDives() call hands back is newest first, so
  // the future-dated dive sorts AHEAD of the one that has happened.
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 10, 0), doNotFake: [...CLOCK_ONLY] });
  stubDives({
    dives: [
      dive({ id: 'ahead', date: '2026-12-05', buddy: 'A' }),
      dive({ id: 'past', date: '2026-11-30', buddy: 'B' }),
    ],
    numbers: new Map([['ahead', 8], ['past', 7]]),
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('B');
  expect(textIn(t).join(' ')).toContain('Carried from #7');
});

it('carry-over takes a dive dated today', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 10, 0), doNotFake: [...CLOCK_ONLY] });
  stubDives({ dives: [dive({ id: 'now', date: '2026-12-01', buddy: 'C' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('C');
});

it('carry-over never takes a dive whose date cannot be read', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 1, 10, 0), doNotFake: [...CLOCK_ONLY] });
  stubDives({
    dives: [
      dive({ id: 'junk', date: 'next tuesday', buddy: 'Nobody' }),
      dive({ id: 'real', date: '2026-11-30', buddy: 'D' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('D');
});

it('drops the carried chip the moment the diver types over it', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(isCarried(t, 'Buddy')).toBe(true);

  await typeInto(t, 'Buddy', 'Jana');

  expect(isCarried(t, 'Buddy')).toBe(false);
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Jana');
});

it('prefills and marks a carried cylinder field too, not just top-level ones', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ sizeL: 12, configuration: null })] })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  // The cylinder collapses into one row when it has a size (#44), and this dive's carried
  // cylinder does — so the rows behind it have to be opened to be read.
  await openCylinder(t);

  // The carried 12 l steel is the chosen size chip, and the size row wears the mark; so does the
  // gas the cylinder carried.
  expect(findChip(t, 'Size', 2)?.props?.accessibilityState?.selected).toBe(true);
  expect(isCarried(t, 'Size')).toBe(true);
  expect(isCarried(t, 'Gas')).toBe(true);
  // The rig is the same cylinder's own null field — must not be marked, the tanks-array
  // analogue of the Buddy/Guide check above: it proves computeCarriedPaths' per-key
  // iteration over one cylinder, not an all-or-nothing flag for the whole tank.
  expect(isCarried(t, 'Configuration')).toBe(false);
});

/** What one text draws, in order: its words, and by its name each symbol standing among them. A mark
 * beside the text would not be in it, and a value that wraps would leave such a mark behind (#156). */
function drawnIn(text: TestNode): string[] {
  return text.children.flatMap((child) => {
    if (typeof child === 'string') return child === WORD_JOINER ? [] : [child];
    return symbolsInside(child).map((n) => String(n.props.name));
  });
}

/** What a cylinder row draws in its marked value. */
function valueLine(t: RenderResult, announced: string): string[] {
  const mark = findButton(t, announced)?.queryAll((n) => wears(n, makeStyles('light').formCarriedInline))[0];
  if (!mark?.parent) throw new Error(`no marked value on ${announced}`);
  return drawnIn(mark.parent);
}

it('marks the closed cylinder row when its size or rig was carried, as an extra cylinder’s head is', async () => {
  // The simulator pass found the closed back-gas row bare while the deco row under it wore the
  // mark: the carried size was invisible until the row was opened. Both wear it right before the
  // value (#156), and say it.
  const marksIn = (node: TestNode | undefined) =>
    node ? node.queryAll((n) => n.props?.name === 'return').length : 0;
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ sizeL: 12, configuration: 'twinset' })] })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  expect(marksIn(findButton(t, 'Cylinder: '))).toBe(1);
  expect(valueLine(t, 'Cylinder: ')).toEqual(['return', '2 × 12 l steel · 232 bar']);
  expect(isCarried(t, 'Cylinder')).toBe(true);

  // A size the diver picks is theirs, so the mark goes — but the rig is still the carried one.
  await openCylinder(t);
  await fireEvent.press(findChip(t, 'Size', 3)!);
  expect(marksIn(findButton(t, 'Cylinder: '))).toBe(1);
  await fireEvent.press(findChip(t, 'Configuration', 0)!);
  expect(marksIn(findButton(t, 'Cylinder: '))).toBe(0);
  expect(isCarried(t, 'Cylinder')).toBe(false);
});

it('keeps the closed cylinder row marked for a carried sidemount rig once the size is the diver’s', async () => {
  const marksIn = (node: TestNode | undefined) =>
    node ? node.queryAll((n) => n.props?.name === 'return').length : 0;
  stubDives({
    dives: [dive({
      date: '2026-08-10',
      tanks: [tank({ role: 'left', sizeL: 12 }), tank({ role: 'right', sizeL: 12 })],
    })],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  await openCylinder(t);
  await fireEvent.press(findChip(t, 'Size', 3)!);
  expect(marksIn(findButton(t, 'Cylinder: '))).toBe(1);
});

it('sets the cylinder summaries in Archivo, as the board and the detail do', async () => {
  // The owner's call on #44's pull request: the closed back-gas row and an extra cylinder's head
  // read their cylinder in the sans face, not the form's mono picker face.
  stubDives({
    dives: [dive({
      date: '2026-08-10',
      tanks: [tank({ role: 'back', sizeL: 12, workingBar: null }), tank({ role: 'deco', sizeL: 7, workingBar: null, o2Pct: 50 })],
    })],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  const faceOf = (text: string) => {
    // Among the text's children, not all of them: a carried value has its mark in the text too (#156).
    const node = textNodesOf(t).find((n) => n.children.includes(text));
    return node === undefined ? undefined : StyleSheet.flatten(node.props.style).fontFamily;
  };
  expect(faceOf('12 l steel')).toBe(fonts.sans);
  expect(faceOf('7 l steel · EAN50')).toBe(fonts.sans);
});

it('leaves the closed cylinder row unmarked when nothing it shows was carried', async () => {
  // The gas and a single rig came from the last dive, but the row shows neither — it shows the
  // assumption, and a mark beside `≈ 12 l steel` would say the assumed size was carried.
  const marksIn = (node: TestNode | undefined) =>
    node ? node.queryAll((n) => n.props?.name === 'return').length : 0;
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ sizeL: null, material: null, workingBar: null, configuration: 'single', o2Pct: 32 })] })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  expect(isCarried(t, 'Gas')).toBe(true);
  expect(marksIn(findButton(t, 'Cylinder: '))).toBe(0);
});

// The same for a rig the row does show: *2 ×* came from the last dive and the size under the ≈ did not.
it('leaves an assumed size unmarked in a carried twinset or sidemount pair', async () => {
  const marksIn = (node: TestNode | undefined) =>
    node ? node.queryAll((n) => n.props?.name === 'return').length : 0;
  stubDives({
    dives: [dive({
      date: '2026-08-10',
      tanks: [tank({ sizeL: 12, material: 'steel', workingBar: 232, configuration: 'twinset', sizeBasis: 'assumed' })],
    })],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  const row = findButton(t, 'Cylinder: ');
  expect(row?.props?.accessibilityLabel).toBe('Cylinder: ≈ 2 × 12 l steel');
  expect(marksIn(row)).toBe(0);
  await openCylinder(t);
  expect(isCarried(t, 'Configuration')).toBe(true);

  // Nor in a pair whose other side was carried with its size: the row is one line, and part of it is
  // the assumption.
  stubDives({
    dives: [dive({
      date: '2026-08-10',
      tanks: [
        tank({ role: 'left', sizeL: 12, material: 'steel', workingBar: 232, configuration: 'single' }),
        tank({ role: 'right', sizeL: null, material: null, workingBar: null, configuration: 'single' }),
      ],
    })],
  });
  const pair = await render(<DiveFormScreen mode="create" />);
  await openGroup(pair, 'Gas & cylinders');
  const pairRow = findButton(pair, 'Cylinder: ');
  expect(String(pairRow?.props?.accessibilityLabel)).toMatch(/^Cylinder: ≈ .*Sidemount$/);
  expect(marksIn(pairRow)).toBe(0);
});

// `hasCarriedValue`'s whole reason to exist is that `0` is a real answer and `null` is not,
// yet `if (!value) return false;` was a green mutation: every test above happens to carry a
// truthy value, so the function was only ever asked the easy question. The two cases below
// are the ones a diver actually produces — `hePct: 0` is how air is recorded on a cylinder
// that also records a real O₂ percentage, and `weightsKg: 0` is a dive done with no weight
// at all — and both are the previous dive's genuine answer, which is what the chip means.
it('marks a carried 0 as carried — a zero is an answer, an empty field is not', async () => {
  stubDives({
    // No O₂ beside the He 0, so the zero is the one thing that can mark the gas row below.
    dives: [dive({ date: '2026-08-10', weightsKg: 0, tanks: [tank({ o2Pct: null, hePct: 0 })] })],
  });
  const t = await render(<DiveFormScreen mode="create" />);

  await openGroup(t, 'Equipment');
  expect(findTextInput(t, 'Weights')?.props?.value).toBe('0');
  expect(isCarried(t, 'Weights')).toBe(true);

  // The He 0 belongs to the gas row (#44's chips), which is marked: the zero counted as a
  // carried answer rather than as nothing.
  await openGroup(t, 'Gas & cylinders');
  expect(isCarried(t, 'Gas')).toBe(true);
});

it('marks a carried suit thickness, and drops the mark the moment the diver types over it', async () => {
  // §0.6's carried treatment on the one field M1h added to `CARRIED_FIELDS`. Both halves in one
  // test because they were two different props on one call site — one put the mark there and
  // the other took it away — and either could be left off alone. The neighbouring `weightsKg`
  // had both since M1d; this one arrived without them being pinned, which is the per-call-site
  // prop hole the carried sweep further up now closes for every field at once, and the reason
  // M1h bundled the four into a single `carryOver` prop that cannot be passed by halves.
  stubDives({ dives: [dive({ date: '2026-08-10', suitThicknessMm: 5 })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Equipment');

  expect(findTextInput(t, 'Suit thickness')?.props?.value).toBe('5');
  expect(isCarried(t, 'Suit thickness')).toBe(true);

  await typeInto(t, 'Suit thickness', '7');
  expect(isCarried(t, 'Suit thickness')).toBe(false);
  expect(findTextInput(t, 'Suit thickness')?.props?.value).toBe('7');
});

// --- §0.6, M1h: three states, and the one the form knew and never showed ---
//
// "Nothing was carried here" and "I threw it away" were the same empty row until this
// milestone, so a diver who deliberately discarded a carried buddy could not tell that from
// the form simply not having one. Every test in this section renders more than one state at
// once, because the rule is a DISTINCTION: a screen that marked everything satisfies "a
// carried field is marked", one that marked nothing satisfies "a fresh field is not", and a
// screen with no cleared state at all satisfies both.

/** What the cleared tag reads on screen (*Not set · cleared* since #5), spelled here rather than
 * imported from the component that draws it — this file's witness tables are deliberately not
 * derived from the things they witness, and a tag read back off its own constant would agree with
 * any rewording of it. */
const CLEARED_ROW = 'Not set · cleared';

/**
 * **Which rows are saying they were cleared, by label.** Not a count: a count answers "how
 * many tags are on screen" and the failure this section exists to prevent is a tag on the
 * WRONG row, which a count cannot see at all. Reading the label back off the row the tag is
 * actually inside is what makes these tests about placement rather than about arithmetic.
 *
 * Every field on this form is one `formField` (§0.6's "a field is a row, not a box"), so the
 * row is the unit, and its first `Text` child is its label — the same structure `FormField`,
 * `OptionChips` and `DateTimeField` all share.
 */
function clearedRowLabels(t: RenderResult): string[] {
  const styles = makeStyles('light');
  const rows = t.root ? t.root.queryAll((n) => wears(n, styles.formField)) : [];
  return rows
    .filter((row) => row.queryAll((n) => n.type === 'Text').some((n) => String(n.children[0] ?? '') === CLEARED_ROW))
    .map((row) => String(row.queryAll((n) => n.type === 'Text')[0]?.children[0] ?? ''));
}

/** How many rows are saying it — read off the placement above, so the two can never disagree
 * about what "one cleared row" means. */
function clearedRows(t: RenderResult): number {
  return clearedRowLabels(t).length;
}

/** Presses a carried group's clear control, by the label `OptionChips` gives it. */
async function pressClear(t: RenderResult, label: string) {
  const clear = findClearCarried(t, label);
  if (!clear) throw new Error(`${label} was not marked carried to begin with`);
  await fireEvent.press(clear);
}

it('reads three different ways: never carried, carried, and cleared', async () => {
  // One previous dive, one place named and one not — so the same render holds a carried row and a
  // never-carried one, and clearing turns the first into the third.
  stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Silfra', siteId: 'site-silfra', centerName: null })] });
  const t = await render(<DiveFormScreen mode="create" />);

  expect(isCarried(t, 'Site')).toBe(true);
  expect(isCarried(t, 'Centre')).toBe(false);
  expect(clearedRows(t)).toBe(0);

  await clearPlace(t, 'Site');

  // The third state: the row says so — and it is SITE's row that says it, which is the half a
  // count cannot see. A tag drawn on the wrong row, or on every empty row, reads as three
  // states and is not.
  expect(clearedRowLabels(t)).toEqual(['Site']);
  expect(isCarried(t, 'Site')).toBe(false);
  // ...and Centre, which was never carried, reads the plain empty word — which is what makes the
  // cleared row a distinction rather than a decoration. Both rows are empty and exactly one of
  // them explains why.
  expect(shownIn(t, 'Centre')).toBe('Not set');
});

// The other gesture that empties a carried field, and it must NOT leave the tag: a value emptied on
// the keyboard has been edited, whoever filled it in. Since #156 that is the only way to empty a
// typed value, so a carried one goes straight to the plain empty word.
it('leaves no cleared tag behind when the diver empties a field by typing', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  await typeInto(t, 'Buddy', '');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('');
  expect(isCarried(t, 'Buddy')).toBe(false);
  expect(clearedRows(t)).toBe(0);

  await typeInto(t, 'Buddy', 'Jana');
  await typeInto(t, 'Buddy', '');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('');
  expect(clearedRows(t)).toBe(0);
});

// And the reverse, which is the direction a stale flag would fail in: clear a row, change
// your mind, fill it. The tag describes a blank, and the blank is gone.
it('takes the cleared tag back off the moment the diver picks a place into that row', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Silfra', siteId: 'site-silfra' })] });
  const t = await render(<DiveFormScreen mode="create" />);

  await clearPlace(t, 'Site');
  expect(clearedRows(t)).toBe(1);

  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  expect(clearedRows(t)).toBe(0);
  expect(shownIn(t, 'Site')).toBe('Blue Hole');
});

// **Clear, change your mind, pick, change it back** — the one sequence that can put the tag
// back over a row the diver has since taken ownership of, and the one the row's own value guard
// cannot catch, because by then the row really is empty again.
//
// Found by mutation: deleting the `else cleared.delete(name)` half of the screen's own
// `noteTouched` left the whole suite green, because every other test that fills a row after
// clearing leaves a value in it, and the row refuses to draw the tag over a value whatever the
// screen's state says. The two guards are on opposite sides of the boundary on purpose, and
// this is the case where only the screen's half is doing anything.
//
// The rule it defends: the tag is what throwing a CARRIED value away left behind. A diver who
// picked a place and then cleared it emptied the row of their own answer, and a row claiming they
// discarded a carried value would be describing a gesture they did not make.
it('does not put the cleared tag back when the diver empties a row they had filled', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Silfra', siteId: 'site-silfra' })] });
  const t = await render(<DiveFormScreen mode="create" />);

  await clearPlace(t, 'Site');
  expect(clearedRows(t)).toBe(1);
  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  await clearPlace(t, 'Site');

  expect(shownIn(t, 'Site')).toBe('Not set');
  expect(clearedRows(t)).toBe(0);
});

// **The cleared state survives a reseed**, which is the half `keepDirtyValues` makes necessary
// rather than optional: that option keeps the EMPTIED VALUE across the re-sync, so a form that
// re-derived its marks and forgot the gesture would show the blank and lose the sentence
// explaining it — the exact state this treatment exists to end, arrived at through a race.
//
// The reseed is driven the way the device drives it: `useDives()` starts empty and resolves a
// frame later, and here it resolves again from a DIFFERENT source dive, which is what actually
// re-runs `seedStateFor`.
it('keeps the cleared row through a reseed, tag and blank together', async () => {
  const last = { siteName: 'Silfra', siteId: 'site-silfra', centerName: 'Aqua Divers', centerId: 'centre-aqua' };
  stubDives({ dives: [dive({ date: '2026-08-10', ...last })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await clearPlace(t, 'Site');

  stubDives({ dives: [dive({ id: 'later', date: '2026-08-11', ...last })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(clearedRowLabels(t)).toEqual(['Site']);
  expect(isCarried(t, 'Site')).toBe(false);
  // Centre is the control: the reseed really did run and really did re-mark the row the diver
  // never touched, so the assertion above is about the gesture surviving rather than about
  // nothing having happened.
  expect(isCarried(t, 'Centre')).toBe(true);
});

// --- What a cleared field WRITES, which no assertion about a row can see ---
//
// DESIGN.md §1 and §10: "the `×` clears the field to a real blank, never a zero". That stopped
// being theoretical the moment M1h gave `0` a chip of its own — a dive genuinely logged with no
// weight records `weightsKg: 0`, and a diver who threw the carried figure away records nothing
// at all, and the two are the same falsy number to anything that reads them carelessly. One
// voids nothing; the other reaches `derived.ts` as *contradictory* data and takes the dive's
// whole gas figure with it.
//
// Driven through the real input and read off the real `createDive` call, because a test that
// set the value with `setValue` would bypass the control entirely and prove nothing about the
// gesture — which cost this milestone a round already.
it('writes an emptied field as null, not as the zero it was carrying', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', weightsKg: 0 })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Equipment');

  // The state the whole distinction rests on: a real, recorded 0 that carried forward.
  expect(findTextInput(t, 'Weights')?.props?.value).toBe('0');
  await typeInto(t, 'Weights', '');

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  const written = mockCreate.mock.calls[0]?.[1] as Record<string, unknown>;
  // A create-mode write OMITS an unrecorded field rather than naming it `null` —
  // `toNewDiveInput`'s own `value !== null` gate — and `createDive` stores the column's own
  // null for a key it was not given. So "emptied" reaches the repository as an absent key.
  expect(written.weightsKg).toBeUndefined();
  // The half §10 actually writes down, stated separately because it is the failure and the
  // line above is only its absence: **never a zero.** `zeroPaths` walks the whole payload, so
  // a 0 that arrived somewhere else in it — inside the cylinder, say — fails here too.
  expect(written.weightsKg).not.toBe(0);
  expect(zeroPaths(written)).toEqual([]);
});

it('writes a carried zero the diver left alone as the zero it is', async () => {
  // The control for the test above, and it is not a formality: "write null whenever the field
  // looks falsy" passes that test and destroys this one — a dive logged with no weight at all
  // would silently stop recording that it had none.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', weightsKg: 0 })] });
  const t = await render(<DiveFormScreen mode="create" />);

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect((mockCreate.mock.calls[0]?.[1] as Record<string, unknown>).weightsKg).toBe(0);
});

// --- Chip groups: one clear for the whole group ---

// The sheet's own instruction, and the two gestures that empty a chip row have to stay
// distinguishable: pressing the selected chip is the diver CHOOSING (a deselection), pressing
// the ring is the diver saying the value was never theirs. Only the second leaves the tag.
it('clears a carried chip group from its label row, and a deselection does not', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', entry: 'shore', salinity: 'salt' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  // Two groups since M1i: the carried chip rows are in *Water & entry* and the fresh ones
  // this test contrasts them with are in *Conditions*, which is the split §2.2 made.
  await openGroup(t, 'Water & entry');
  await openGroup(t, 'Conditions');

  expect(isCarried(t, 'Entry')).toBe(true);
  expect(isCarried(t, 'Salinity')).toBe(true);
  // Fresh chip rows are untouched by any of this — `weather` and the three 0–3 scales are in
  // §2.1's fresh half, so there is nothing on them to carry or to clear.
  expect(isCarried(t, 'Weather')).toBe(false);
  expect(isCarried(t, 'Waves')).toBe(false);

  // Deselecting: the mark goes, because choosing is overwriting (§0.6), and no tag is left.
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));
  expect(isCarried(t, 'Salinity')).toBe(false);
  expect(clearedRows(t)).toBe(0);

  // Clearing: the mark goes and the row says why.
  await pressClear(t, 'Entry');
  expect(isCarried(t, 'Entry')).toBe(false);
  expect(clearedRows(t)).toBe(1);
});

it('writes a cleared chip group as null', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', entry: 'shore' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressClear(t, 'Entry');

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  const written = mockCreate.mock.calls[0]?.[1] as Record<string, unknown>;
  // Absent, for the reason the weights test above states: a create-mode write omits what was
  // not recorded. What must never happen is the value surviving the clear — the diver threw
  // *shore* away, and a dive that still says `entry: 'shore'` is the same silent wrong value
  // a stale carried figure would be.
  expect(written.entry).toBeUndefined();
  expect(written.entry).not.toBe('shore');
});

// --- Every field §2.1 carries, and only those ---

/**
 * **Which rows wear the carried treatment, and what each one is called on screen** — written
 * out, and deliberately not derived from the screen.
 *
 * The same kind of independent witness `FIELD_LABELS` and `CHIP_MARKS` above are, and after
 * the same failure: `suitThicknessMm` shipped in M1h able to SHOW a carried mark and unable to
 * drop it, because one of the two props it needed was missing at its call site and every
 * assertion about the marks was written per field rather than swept. A per-call-site prop is
 * invisible from any test that does not ask about that call site.
 *
 * The membership below is checked against `CARRIED_FIELDS` (domain/carryOver.ts, §2.1's own
 * owner) rather than against the screen, and the labels are checked against the screen. The two
 * can only agree by both being right.
 *
 * **A cylinder's keys share rows since #44**: the gas chips answer for O₂ and He, the size chips
 * for size, material and working pressure (one answer, tapped as one chip), the rig tiles for the
 * configuration. So a label here names the ROW a path's mark is drawn on, and only one
 * cylinder's paths may share one.
 *
 * `mark` is where that row draws it (#156): right before a value the row holds, unless the row is a
 * group of chips or tiles, whose mark stands on its label's line beside the ring that clears it.
 */
const CARRIED_ROWS: Record<
  string,
  { label: string; group?: FormGroupId; cylinder?: true; training?: true; tile?: true; mark?: 'before the value' }
> = {
  siteName: { label: 'Site', mark: 'before the value' },
  centerName: { label: 'Centre', mark: 'before the value' },
  // #63: the set carries its Training alone, and its mark is that TILE's corner rather than a row's
  // ring — pressing the tile is how it is thrown away. The course and the guide are drawn beside
  // it while it is held, the guide as *Instructor* (`training`: a fresh form shows them once the
  // diver presses Training).
  features: { label: 'Training', tile: true },
  course: { label: 'Course', training: true, mark: 'before the value' },
  entry: { label: 'Entry', group: 'water' },
  salinity: { label: 'Salinity', group: 'water' },
  waterBody: { label: 'Water body', group: 'water' },
  'tanks.0.material': { label: 'Size', group: 'gas', cylinder: true },
  'tanks.0.sizeL': { label: 'Size', group: 'gas', cylinder: true },
  'tanks.0.configuration': { label: 'Configuration', group: 'gas', cylinder: true },
  'tanks.0.workingBar': { label: 'Size', group: 'gas', cylinder: true },
  'tanks.0.o2Pct': { label: 'Gas', group: 'gas' },
  'tanks.0.hePct': { label: 'Gas', group: 'gas' },
  suit: { label: 'Suit', group: 'equipment' },
  suitThicknessMm: { label: 'Suit thickness', group: 'equipment', mark: 'before the value' },
  // #58: the diver's items carry one tile each, and each carried tile wears #63's corner mark. The
  // sweeps below own one item, an unnamed torch, which the last dive took.
  gear: { label: 'Torch', group: 'equipment', tile: true },
  weightsKg: { label: 'Weights', group: 'equipment', mark: 'before the value' },
  buddy: { label: 'Buddy', group: 'people', mark: 'before the value' },
  guide: { label: 'Instructor', training: true, mark: 'before the value' },
};

/**
 * The two carried fields that deliberately have no row of their own to wear the treatment —
 * named here so "every carried field is covered" stays a checkable claim rather than one with a
 * silent exception. (#63's set and course joined them for one task while they had no row, and
 * left again with the *On this dive* section; #58's `gear` likewise, until the *My gear* tiles.)
 *
 * `siteId`/`centerId` are §6's half of the site snapshot: written by a pick on the Site or
 * Centre row, never typed, so there is no row to mark (`computeCarriedPaths` marks them all
 * the same, and nothing reads that mark).
 */
const CARRIED_WITHOUT_A_ROW = ['siteId', 'centerId'];

/** A previous dive that filled every carried field there is, so one render can be asked about
 * all of them. The two pressures are set and must NOT carry — `withoutPressures` strips them
 * (§2.1), which is what keeps them out of the table above. A training dive (#63), so the course
 * and the instructor are on screen; its wreck stays behind, as every set member but Training does
 * (carryOver.ts). */
const FULLY_CARRIED = () =>
  dive({
    date: '2026-08-10',
    siteName: 'Nautica Vis', centerName: 'Nautica',
    // A salt lake rather than an ocean (#53): an ocean's Salinity row is not drawn, and this
    // fixture has to carry every row there is.
    entry: 'shore', salinity: 'salt', waterBody: 'lake',
    // `hePct` explicitly, where `tank()`'s own default leaves it null: it is a carried field
    // like the rest, and a fixture that left it empty would sweep past its row reporting
    // "not carried" as a pass.
    tanks: [tank({ hePct: 20 })],
    suit: 'wet', suitThicknessMm: 5, gear: ['gear-torch'], weightsKg: 6,
    buddy: 'Petr', guide: 'Ondra',
    features: ['wreck', 'training'], course: 'AOW · Deep',
  });

it('has a carried row for every field §2.1 carries, and names the two that have none', () => {
  const expected = [
    ...CARRIED_FIELDS.filter((field) => field !== 'tanks' && !CARRIED_WITHOUT_A_ROW.includes(field)),
    // `tanks` carries only most of itself: `withoutPressures` blanks the two pressures on the
    // way over, so a cylinder's start and end can never be carried and can never be cleared.
    ...TANK_FIELDS.filter((field) => !(TANK_PRESSURE_FIELDS as readonly string[]).includes(field)).map(
      (field) => `tanks.0.${field}`,
    ),
  ];
  expect(Object.keys(CARRIED_ROWS).sort()).toEqual(expected.sort());
  // Exact, distinct labels, so `Suit` cannot match `Suit thickness` in the sweep below — except
  // where one cylinder's keys share a row (#44), and only there.
  const shared = Object.entries(CARRIED_ROWS).filter(
    ([, row]) => Object.values(CARRIED_ROWS).filter((other) => other.label === row.label).length > 1,
  );
  expect(shared.every(([path]) => path.startsWith('tanks.0.'))).toBe(true);
  expect(new Set(Object.values(CARRIED_ROWS).map((row) => row.label)).size).toBe(CARRIED_ROW_LIST.length);

  // The screen keeps its own copy of the two, for a different job — deciding whether the
  // carried caption has anything left to explain — and a fourth name added there would switch
  // that line off for a dive whose only carried field is the one just exempted, silently. The
  // list above is pinned against what the screen RENDERS by the sweep below, so comparing the
  // two transfers that pinning to the screen's copy rather than letting either agree with
  // itself.
  expect([...CARRIED_WITHOUT_A_MARK].sort()).toEqual([...CARRIED_WITHOUT_A_ROW].sort());
});

/** Each row the treatment is drawn on once, however many paths it answers for. */
const CARRIED_ROW_LIST = [...new Map(Object.values(CARRIED_ROWS).map((row) => [row.label, row])).values()].map(
  (row) => [row.label, row] as const,
);

it.each(CARRIED_ROW_LIST)(
  'offers the carried treatment on the %s row, and only when that field carried something',
  async (_label, { label, group, cylinder, training, tile }) => {
    // The diver owns the torch the full dive took (#58), in both halves: carried, its tile is
    // chosen and marked; fresh, it is offered and neither.
    stubGear([gearItem('gear-torch')]);
    const reveal = async (t: RenderResult) => {
      if (group !== undefined) await openGroup(t, translated(FORM_GROUPS[group].titleKey));
      if (cylinder === true) await openCylinder(t);
      // The course and instructor rows are drawn beside a held Training (#63).
      if (training === true && !trainingTile(t)?.props?.accessibilityState?.checked) await fireEvent.press(trainingTile(t)!);
    };
    // A tile's treatment is the mark in its corner; a row's is said by its control.
    const offersTreatment = (t: RenderResult) =>
      tile === true ? symbolsInside(tileNamed(t, label)).some((n) => n.props.name === 'return') : isCarried(t, label);

    // Carried: the row says where its value came from.
    stubDives({ dives: [FULLY_CARRIED()] });
    const carried = await render(<DiveFormScreen mode="create" />);
    await reveal(carried);
    expect(offersTreatment(carried)).toBe(true);

    // Not carried: the same row, from a previous dive that recorded nothing, says nothing. The
    // pair is the assertion — a screen that marked every row would pass the first half alone, and
    // it would be calling values the diver typed themselves carried.
    stubDives({ dives: [dive({ date: '2026-08-10' })] });
    const fresh = await render(<DiveFormScreen mode="create" />);
    await reveal(fresh);
    // **The row has to be on screen for "it is not marked" to be a claim about it.**
    // Found by mutation: `group` was pointed at the wrong group and the whole sweep stayed
    // green, because the CARRIED half opens the right group by the value rule anyway (that is
    // what carry-over does) and the FRESH half then looked for a mark inside a group that had
    // never been drawn — absent, and passing, over nothing at all. `reveal` is what makes the
    // row reachable, and this is what proves it did.
    expect(new Set(textIn(fresh)).has(label)).toBe(true);
    expect(offersTreatment(fresh)).toBe(false);
  },
);

/** A set's tile by its word — #63's Training, #58's items — announced as `` `${field}: ${word}` ``. */
function tileNamed(t: RenderResult, word: string) {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'checkbox') : []).find((n) =>
    String(n.props?.accessibilityLabel ?? '').endsWith(`: ${word}`),
  );
}

/** #63's Training tile, which the carried sweep above reveals rows with and reads a mark off. */
function trainingTile(t: RenderResult) {
  return tileNamed(t, 'Training');
}

// **The drawn mark, on every carried row at once** — the assertion the per-field sweep above
// structurally cannot make, because it asks what a row SAYS. Deleting the return mark from
// `OptionChips` once left the whole 1646-test suite green: six carried chip rows lost the
// sheet's mark and every test still passed.
//
// Read off the slots the marks stand in, so the count is per ROW rather than per screen: a form
// drawing thirty-two marks in sixteen slots and a form drawing them all in one are the same number
// and not the same form. A group of chips or tiles has the mark and its ring on the label's line; a
// row that holds a value has the mark right before it and no ring (#156); an owned item's tile and
// Training have it in the corner (#63).
it('marks every carried row where that row’s mark stands, and nothing a fresh row', async () => {
  stubGear([gearItem('gear-torch')]);
  stubDives({ dives: [FULLY_CARRIED()] });
  const styles = makeStyles('light');
  const slotsOf = (t: RenderResult, ...worn: object[]) =>
    t.root ? t.root.queryAll((n) => worn.some((style) => wears(n, style))) : [];
  const marks = (slot: TestNode) => symbolsInside(slot).map((n) => n.props.name);
  const groups = (t: RenderResult) => slotsOf(t, styles.formFieldCarryState);
  // A typed row's layer over its input, or the mark in a value the form reads back.
  const typed = (t: RenderResult) => slotsOf(t, styles.formFieldCarried);
  const readBack = (t: RenderResult) => {
    const inLayers = new Set(typed(t).flatMap((layer) => layer.queryAll((n) => wears(n, styles.formCarriedInline))));
    return slotsOf(t, styles.formCarriedInline).filter((slot) => !inLayers.has(slot));
  };
  const values = (t: RenderResult) => [...typed(t), ...readBack(t)];
  const corners = (t: RenderResult) => slotsOf(t, styles.formTileCarriedMark);

  const t = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));
  await openCylinder(t);

  // Exactly the rows `CARRIED_ROWS` names — which is itself checked against `CARRIED_FIELDS`
  // above, so this is the §2.1 rule arriving on screen rather than a number typed twice.
  const rows = CARRIED_ROW_LIST.map(([, row]) => row);
  const beforeValues = rows.filter((row) => row.mark === 'before the value');
  expect(corners(t)).toHaveLength(rows.filter((row) => row.tile === true).length);
  expect(groups(t)).toHaveLength(rows.length - beforeValues.length - corners(t).length);
  // The cylinder's own summary shows what its opened rows hold, so it is marked over them.
  expect(values(t)).toHaveLength(beforeValues.length + 1);
  for (const slot of groups(t)) expect(marks(slot)).toEqual(['return', 'xmark.circle']);
  for (const slot of [...values(t), ...corners(t)]) expect(marks(slot)).toEqual(['return']);

  // The control: a previous dive that recorded nothing draws no slot at all, so "every row"
  // cannot be satisfied by drawing them unconditionally.
  stubDives({ dives: [dive({ date: '2026-08-10' })] });
  const fresh = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(fresh, translated(FORM_GROUPS[id].titleKey));
  for (const slots of [groups, values, corners]) expect(slots(fresh)).toHaveLength(0);
});

// --- The header line that names the mark ---
//
// §0.6's carried caption: `↵ Carried from #127 — clear any of them`. It is the mark's legend,
// which is what earns it a row at all (§0.6's standing test is that a symbol needing a legend
// has already failed, and stating the legend in the same view as the marks is the difference
// between a caption and a thing to memorise).

/** What the caption currently reads, or `undefined` when the form is not drawing one. */
function captionIn(t: RenderResult): string | undefined {
  return textIn(t).find((s) => s.startsWith('Carried from '));
}

it('names the dive its carried values came from, by number', async () => {
  const previous = dive({ id: 'previous', date: '2026-08-10', buddy: 'Petr' });
  stubDives({ dives: [previous], numbers: new Map([[previous.id, 127]]) });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(captionIn(t)).toBe('Carried from #127 — clear any of them');
});

// **The caption draws the mark it names.** Deleting `<CarriedMark size={12} />` from that row
// left the whole suite green, because `captionIn()` matches on the sentence alone — and the
// mark is the load-bearing half of the line's whole justification: §0.6's standing test is that
// a symbol needing a legend has already failed, and this caption is what keeps a bare `↵` from
// being that symbol. A legend that has silently lost the symbol it names is a sentence about
// nothing.
//
// The size is asserted too, and it is not decoration: 12 against the row's mono 11 is the same
// "a shade larger than the text beside it" relationship the mark has at 16 beside a 15 px
// label, and a caption drawing the field-row size would put the loudest object on the form in
// its quietest line.
it('draws the mark its own sentence names, at the size that line takes', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  const styles = makeStyles('light');
  const note = (t.root ? t.root.queryAll((n) => wears(n, styles.formCarriedNote)) : [])[0];
  if (!note) throw new Error('no carried caption found');

  const marks = symbolsInside(note);
  expect(marks).toHaveLength(1);
  expect(marks[0]?.props.name).toBe('return');
  expect(marks[0]?.props.size).toBe(12);
});

it('names the dive some other way rather than saying #undefined', async () => {
  // `numbers` lands from a settings read that resolves independently of the dives themselves
  // (useDives.ts), so for a render or two the map can be empty while carry-over has already
  // filled the form. A caption reading `#undefined` would be worse than not naming the dive,
  // and dropping the line for those renders would flicker the legend out from under the marks
  // it explains.
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(captionIn(t)).toBe('Carried from your last dive — clear any of them');
});

it('says nothing about carry-over where there is none to explain', async () => {
  // A first-ever dive, an edit, and a form whose every mark the diver has dealt with: three
  // different reasons for an empty `paths`, and the legend has nothing to legend in any of
  // them. The third is the one a `mode === 'create'` check alone would miss.
  const empty = await render(<DiveFormScreen mode="create" />);
  expect(captionIn(empty)).toBeUndefined();

  stubDives({ dives: [dive({ id: 'target', date: '2026-08-10', buddy: 'Petr' })] });
  const editing = await render(<DiveFormScreen mode="edit" diveId="target" />);
  expect(captionIn(editing)).toBeUndefined();

  const cleared = await render(<DiveFormScreen mode="create" />);
  await openGroup(cleared, 'People');
  expect(captionIn(cleared)).toBeDefined();
  await typeInto(cleared, 'Buddy', '');
  expect(captionIn(cleared)).toBeUndefined();
});

// A cylinder's role names its row and wears no mark (#156), so it has nothing for the line to explain.
it('says nothing over a cylinder carried with its role alone', async () => {
  const unsaid = { sizeL: null, material: null, workingBar: null, configuration: null, sizeBasis: null, o2Pct: null, hePct: null } as const;
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ role: 'back', ...unsaid }), tank({ role: 'deco', ...unsaid })] })] });
  const bare = await render(<DiveFormScreen mode="create" />);
  expect(captionIn(bare)).toBeUndefined();

  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ role: 'back', ...unsaid, o2Pct: 32 })] })] });
  const mixed = await render(<DiveFormScreen mode="create" />);
  expect(captionIn(mixed)).toBeDefined();
});

// The line is a CAPTION, not a control — §0.6 records a different affordance in the same
// corner ("the form header's 'from #6' is tappable and starts the dive blank") which has never
// been built, and the two are opposite defects: a caption that silently wipes a form, or a
// control that reads as a label. Pinned because "make the line tappable" is the obvious next
// edit and it is the wrong one.
it('is a caption and not a control, so reading it cannot blank the form', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  const caption = textNodesOf(t).find((n) => String(n.children[0] ?? '').startsWith('Carried from '));
  expect(caption).toBeDefined();
  expect(caption?.props?.accessibilityRole).toBeUndefined();
  expect(caption?.props?.onPress).toBeUndefined();
});

it('still marks nothing on a field the previous dive left empty, beside one it filled with 0', async () => {
  // The control for the test above. "Mark everything" would satisfy it just as well, and
  // would put a `×` on fields carry-over never touched — so the same render has to show a
  // 0-valued field marked and a null one not.
  stubDives({ dives: [dive({ date: '2026-08-10', weightsKg: 0, buddy: null })] });
  const t = await render(<DiveFormScreen mode="create" />);

  await openGroup(t, 'Equipment');
  expect(isCarried(t, 'Weights')).toBe(true);
  await openGroup(t, 'People');
  expect(isCarried(t, 'Buddy')).toBe(false);
});

// --- C2: a double-tapped Save must not log the dive twice ---
//
// DESIGN.md §10 names this in as many words: "the save control also needs an in-flight
// disabled state, since the repository is safe under concurrency but a double-tap would
// create two dives." `handleSubmit` has no re-entrancy latch of its own, so the screen
// needs one — and the two halves of that guard are tested separately below, because a test
// that only ever exercised one of them would go green with the other deleted.

/**
 * A `createDive` that hangs until the test lets it finish. `releaseWrite` is assigned
 * synchronously by the `Promise` constructor, so it is callable before `createDive` has
 * been called even once — which matters, because these tests hold one write open across a
 * second press that has not happened yet.
 */
function hangingCreate(created: Dive): () => void {
  let releaseWrite!: () => void;
  const inFlight = new Promise<void>((resolve) => {
    releaseWrite = resolve;
  });
  mockCreate.mockImplementation(async () => {
    await inFlight;
    return created;
  });
  return releaseWrite;
}

/**
 * A second activation of the save control dispatched straight at the committed host node,
 * rather than through `fireEvent.press`.
 *
 * Two reasons, both load-bearing. `fireEvent.press` opens an `act` scope of its own, and
 * the first press's scope is still open here (its write is deliberately held), which React
 * rejects outright — "You seem to have overlapping act() calls" — and which leaves the NEXT
 * test rendering against a corrupted tree, the exact cross-test damage `pressSave`'s comment
 * above documents. And `onClick` is the activation path that does NOT consult the control's
 * `disabled` prop, which is what makes this test pin the re-entrancy LATCH specifically:
 * verified by mutation in both directions — deleting `savingRef`'s check makes this test
 * report two writes even with `disabled` still wired, and deleting the `disabled` prop
 * leaves it reporting one.
 */
function tapSaveAgain(t: RenderResult) {
  const save = findSaveControl(t);
  if (!save) throw new Error('no Save control found');
  save.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
}

/** Lets already-scheduled microtasks and timers run — enough for a press's own async
 * resolver chain to reach (or be turned away at) the latch. */
async function settle(times = 5) {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

it('creates one dive, not two, when Save is double-tapped while the write is in flight', async () => {
  const releaseWrite = hangingCreate(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');

  // Deliberately not awaited: `fireEvent.press` only settles once the handler's whole
  // chain has, and this write is held open on purpose — awaiting here would rule out the
  // very overlap this test exists to create.
  //
  // Wrapped in `act` rather than left bare, which is a change of bookkeeping and not of what
  // this test does: the press is still un-awaited and the overlap is still real, but the
  // renders it schedules while the write hangs are now inside a scope React knows about. Bare,
  // every one of them was reported as "an update ... was not wrapped in act(...)", and §2.2's
  // eight-field core strip made that louder rather than introducing it — `timeIn` and the two
  // pressures are permanently mounted `Controller`s now, where they used to sit inside a
  // collapsed group, so each save notified three more subscribers from outside the scope.
  let first!: Promise<unknown>;
  await act(async () => {
    first = fireEvent.press(findSaveControl(t)!) as unknown as Promise<unknown>;
    // The second tap in the SAME frame, before React has re-rendered the control as disabled
    // — which is what a double-tap actually is, and what leaves the re-entrancy latch as the
    // only thing that can turn it away. Dispatched even a tick later and the `disabled` prop
    // alone would swallow it, and this test would pass with the latch deleted.
    tapSaveAgain(t);
    await settle();
  });

  // Written to the phone, so nobody is kept waiting: shut while it is out, and no ring (#153).
  expect(findSaveControl(t)!.props.accessibilityState).toEqual({ disabled: true, busy: false });
  expect(t.queryByTestId('busy-ring')).toBeNull();

  // Recorded before the write is released, so this is genuinely "while in flight" and not
  // "after the latch had already let go".
  const writesInFlight = mockCreate.mock.calls.length;

  await act(async () => {
    releaseWrite();
    await first;
  });

  expect(writesInFlight).toBe(1);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  // One dive logged, one return to the list — not two of either.
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('lets the diver try again after a failed save, rather than latching the control shut', async () => {
  mockCreate.mockRejectedValue(new Error('disk full'));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));

  // A guard that never released would strand the diver on a form they cannot resubmit —
  // the same "told nothing, can do nothing" dead end §1 exists to prevent, reached from the
  // opposite direction.
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
});

it('marks the save control disabled while a write is in flight, and only then', async () => {
  const releaseWrite = hangingCreate(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  // §1 binds the control itself: nothing about form validity may disable it.
  expect(findSaveControl(t)?.props?.accessibilityState?.disabled).not.toBe(true);

  // `accessibilityState.disabled` is the half a screen reader announces, and the only half
  // observable from here: `Pressable` consumes the `disabled` prop itself rather than
  // forwarding it to the host `View` these queries reach. Both are set on the control; a
  // control that silently ignores a tap it still announces as available is its own kind of
  // dead button, and this is the one of the two a test can actually see.
  // `act` for the same bookkeeping reason the double-tap test above records: the press is held
  // open on purpose, and the renders it schedules meanwhile belong inside a scope.
  let press!: Promise<unknown>;
  await act(async () => {
    press = fireEvent.press(findSaveControl(t)!) as unknown as Promise<unknown>;
    await settle();
  });
  await waitFor(() => expect(findSaveControl(t)?.props?.accessibilityState?.disabled).toBe(true));

  await act(async () => {
    releaseWrite();
    await press;
  });
  await waitFor(() => expect(findSaveControl(t)?.props?.accessibilityState?.disabled).not.toBe(true));
});

// --- C1: the screen the `+` button opens must actually mount ---
//
// Deliberately placed AFTER the in-flight save tests above: those hold a write open across
// an un-awaited press, and the cheapest proof that they leave nothing settling into the
// next test is a block of fresh mounts that would fail loudly against a corrupted tree.
//
// `useDives()` returns a fresh object and a fresh `dives` array every render (see
// `stubDives` at the top of this file). This screen's render-phase `setState` used to be
// gated on `initialValues !== carriedPathsSource` — an object-identity comparison over a
// value recomputed from `dives` — so the gate could never close, React re-rendered after
// every render-phase update, and mounting create mode threw "Too many re-renders." The
// gate now compares the id of the dive carry-over came from, a string (or `null`), which
// compares by value and cannot churn.
//
// Three separate mounts, because the loop is not conditional on the data: it fired with
// an empty logbook, with a populated one, and in edit mode, and a regression that
// restored it in only one of those cases would otherwise slip through.

it('mounts in create mode with an empty logbook, without looping on a fresh dives array', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  // A positive assertion, not merely "render() did not throw": a screen that rendered
  // nothing at all would satisfy the absence of a throw just as well.
  expect(textIn(t).join(' ')).toContain('New dive');
  expect(findSaveControl(t)).toBeDefined();
});

it('mounts in create mode with a real carry-over source, without looping', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(textIn(t).join(' ')).toContain('New dive');
  // The carried value still lands — the fix must not have bought stability by dropping
  // carry-over on the floor.
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
});

it('mounts in edit mode too, where carry-over never applies but the same gate ran', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="edit" diveId="some-id" />);
  expect(textIn(t).join(' ')).toContain('Edit dive');
  expect(findSaveControl(t)).toBeDefined();
});

// The re-derivation the gate exists for still has to happen: `useDives()` starts empty and
// resolves asynchronously, so the carried set must be rebuilt when the carry-over source
// dive actually changes — not merely when its containing array is rebuilt. Without this,
// "compare a stable scalar" could be satisfied by comparing a constant.
it('re-derives the carried set when useDives resolves after the first render', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(isCarried(t, 'Buddy')).toBe(false);

  // The async read lands: a real logged dive appears where there was none. `rerender`
  // rather than pressing something on screen — `FormGroup` owns its own expanded state, so
  // pressing a group header re-renders that group and never this screen, which is precisely
  // the render `useDives()` would have to run again in.
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr' })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
  expect(isCarried(t, 'Buddy')).toBe(true);
});

// The other half of that re-sync, and the one thing that made it safe: `resetOptions:
// { keepDirtyValues: true }`. Flipping it to `false` left the whole suite green, even though
// a test comment already called it load-bearing — because every re-sync test above types
// AFTER the hook has resolved, and by then there is nothing left to arrive.
//
// On a device the race is the ordinary case, not an edge one: `useDives()` starts empty and
// resolves a frame or more later, and a diver who taps `+` and starts typing immediately is
// typing into a form whose real defaults have not landed yet.
it("keeps what the diver typed before carry-over landed, and still fills the fields they didn't", async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  await typeInto(t, 'Buddy', 'Jana');

  // The async read lands, carrying a different buddy — the value that would overwrite what
  // is already on screen.
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr', guide: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Jana');
  // ...while Guide, which the diver never touched, does receive it. Both halves are the
  // test: without this one, a form that simply stopped re-syncing at all — no `values`
  // option, `defaultValues` alone — would pass the line above and silently drop carry-over
  // for every diver whose hook resolves after the first render, which is all of them.
  expect(findTextInput(t, 'Guide')?.props?.value).toBe('Ondra');
});

// The chip means "this came from your last dive" (§0.6) and must mean nothing else.
//
// The value above is kept correctly, and the chip was offered over it anyway: the reseed ran
// `computeCarriedPaths` over the newly-arrived carry-over values, which of course name
// `buddy`, so the field the diver had typed themselves came back marked `carried` — with an
// `×` offering to clear their own text as though it were somebody else's. Found by reading
// §0.6 against the race the test above already sets up; the two run the same setup for
// exactly that reason.
//
// The guard is the `typed` set (`SeedState`, DiveFormScreen.tsx), which survives the reseed.
// Both fields are checked: without the Guide half, a fix that simply stopped marking anything
// after the first render would pass.
it('never re-marks a field the diver typed into before carry-over landed', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  await typeInto(t, 'Buddy', 'Jana');

  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr', guide: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(isCarried(t, 'Buddy')).toBe(false);
  expect(isCarried(t, 'Guide')).toBe(true);
});

// The same rule for the other gesture that means "this value is mine now": emptying. A diver
// who deletes a carried value has said the field is empty on purpose, and the reseed must not put
// the mark — or the old value — back.
it('never re-marks a field the diver emptied before carry-over landed', async () => {
  stubDives({ dives: [dive({ date: '2026-08-10', buddy: 'Petr', guide: 'Ondra' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(isCarried(t, 'Buddy')).toBe(true);
  await typeInto(t, 'Buddy', '');
  expect(isCarried(t, 'Buddy')).toBe(false);

  // A later render from a DIFFERENT source dive — the same reseed path the race above takes.
  stubDives({ dives: [dive({ id: 'later', date: '2026-08-11', buddy: 'Petr', guide: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(isCarried(t, 'Buddy')).toBe(false);
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('');
});

// --- M3: carrying over from a dive that recorded no cylinders ---
//
// `tanks` is the one Dive field that is never nullable, and `[]` is a legitimate value for
// it — "an empty array already means no cylinders recorded" (DESIGN.md §6, diveFormSchema's
// own comment). `carryOverFrom` copies it faithfully, which used to overwrite the single
// blank cylinder `blankFormValues()` guarantees, leaving this screen's `tanks.0.*` fields
// bound to an array element that does not exist: the form went on SHOWING one cylinder
// (§6 — it shows exactly one until "+ add cylinder" exists) while HOLDING none, and two
// divers who both left the cylinder group untouched wrote different data purely because of
// what their previous dives happened to record.

/** The `tanks` a save actually wrote, from the one `createDive` call. */
type WrittenTank = {
  sizeL?: number | null;
  configuration?: string | null;
  startBar?: number | null;
  endBar?: number | null;
};

function writtenTanks(): WrittenTank[] | undefined {
  return (mockCreate.mock.calls[0]?.[1] as { tanks?: WrittenTank[] })?.tanks;
}

it('writes no cylinder when carrying over from a dive that logged none and the gas group is untouched', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [], buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  // Untouched on purpose: this is the shape the form was already showing, so it is the
  // shape the write has to carry. Typing into the cylinder first would hide the defect —
  // react-hook-form creates `tanks[0]` on the first keystroke either way.
  // The form holds one blank cylinder, but an untouched one records nothing (#44), so the
  // write carries none — and nothing was invented: never a 0 (§10 — a 0 size or count is
  // *contradictory* and voids the dive's whole gas figure).
  expect(writtenTanks()).toEqual([]);
  expect(zeroPaths(mockCreate.mock.calls[0]?.[1] ?? {})).toEqual([]);
});

it('writes the same cylinder shape whether the previous dive logged none or there was no previous dive', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [] })] });
  const carried = await render(<DiveFormScreen mode="create" />);
  await pickDate(carried, '2026-08-16');
  await pressSave(carried);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  const afterEmptyCarryOver = writtenTanks();

  mockCreate.mockClear();
  stubDives();
  const fresh = await render(<DiveFormScreen mode="create" />);
  await pickDate(fresh, '2026-08-16');
  await pressSave(fresh);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  // Two divers, the same untouched form, the same write — the previous dive having
  // recorded no cylinders is not a fact about THIS dive.
  expect(afterEmptyCarryOver).toEqual(writtenTanks());
});

it('carries a real cylinder through unchanged, so the empty-tanks fix is not a blanket override', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ sizeL: 12, configuration: 'twinset' })] })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  expect(writtenTanks()).toHaveLength(1);
  expect(writtenTanks()?.[0]?.sizeL).toBe(12);
  expect(writtenTanks()?.[0]?.configuration).toBe('twinset');
});

// Every fixed-option field offers exactly the vocabulary `domain/types.ts` declares — read
// off those arrays rather than a list written here, so a member added there either shows up
// as a chip or fails this test. This screen used to keep a second copy of all five, typed
// `readonly Entry[]`, which type-checks a list that is MISSING a member perfectly happily:
// the missing value was a chip the diver never saw, plus a Zod rejection that blocked the
// whole save if it ever arrived from anywhere else, and nothing failed to build.
describe('the fixed-option chips, against the vocabulary they come from', () => {
  /** The chip labels for one field, by the `` `${label}: ${text}` `` shape `OptionChips`
   * announces — the values themselves, not the display strings, so this stays about which
   * options exist rather than about how they are capitalised. */
  function chipsFor(t: RenderResult, label: string): string[] {
    return buttonsOf(t)
      .map((n) => String(n.props?.accessibilityLabel ?? ''))
      .filter((announced) => announced.startsWith(`${label}: `))
      .map((announced) => announced.slice(`${label}: `.length));
  }

  // **Four rows were missing from this table until M1h's structure pass**, and they are the
  // same hole the field sweep further down was rewritten for: `Visibility`, `Weather`,
  // `Weighting` and `Configuration` all arrived in Task 1 and joined the *write* sweep without
  // joining this one. A chip row offering five of a vocabulary's six values passes every other
  // test in this file — the write sweep taps `values[1]` and never looks at how many chips
  // there are — so a member could be added to the domain and never reach a diver's thumb,
  // which is precisely the defect the paragraph above this describes for the copy that used to
  // live in the screen. The rule is the same: a fixed-choice field added to this form joins
  // this table on the same commit.
  it.each([
    ['Entry', 'Water & entry', ENTRY_VALUES],
    ['Salinity', 'Water & entry', SALINITY_VALUES],
    ['Water body', 'Water & entry', WATER_BODY_VALUES],
    ['Visibility', 'Conditions', VISIBILITY_VALUES],
    ['Weather', 'Conditions', WEATHER_VALUES],
    // The three 0–3 scales, which M1h turned from `0-3` text boxes into chip rows. They share
    // one vocabulary because the levels are one fact; what differs is the words, which
    // display.ts owns and this table deliberately does not pin.
    ['Waves', 'Conditions', CONDITION_SCALE_VALUES],
    ['Current', 'Conditions', CONDITION_SCALE_VALUES],
    ['Surge', 'Conditions', CONDITION_SCALE_VALUES],
    ['Suit', 'Equipment', SUIT_VALUES],
    ['Weighting', 'Equipment', WEIGHTS_FEEL_VALUES],
    // #44's gas chips and size chips join the two cylinder rows that were here.
    ['Gas', 'Gas & cylinders', GAS_KINDS],
    ['Size', 'Gas & cylinders', SIZE_CHOICES],
    ['Material', 'Gas & cylinders', TANK_MATERIAL_VALUES],
    ['Configuration', 'Gas & cylinders', CONFIGURATION_VALUES],
  ] as const)('offers one %s chip per value the domain declares', async (label, group, values) => {
    // A returning diver, so `group` is doing work: an empty logbook opens every group (§2.2),
    // which would make `openGroup` a no-op and this table's middle column decorative — a
    // column nothing checks is a column that goes stale in silence.
    stubReturningDiver();
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, group);
    await revealCylinderRows(t, label);
    // Compared as a count and as a set of the underlying values: the labels themselves are
    // display strings (`formatEntry` and friends), so this asserts one chip per member
    // without pinning the wording, which format/display.ts owns.
    expect(chipsFor(t, label)).toHaveLength(values.length);
  });

  /**
   * **Which formatter each scale reads its words from** — the one thing the sweep above
   * deliberately does not pin, and until this round the one thing nothing else pinned either.
   *
   * The three 0–3 rows share a single vocabulary, so every count-and-membership assertion in
   * this file passes with all three wired to the same words. Measured, at 1553 green:
   * repointing Waves' `displayLabel` at `formatCurrent` put *None · Light · Medium · Strong*
   * over the sea state; repointing Surge's put *Light* where the design says *Some*; and
   * `displayLabel={(level) => String(level)}` put the bare digits `0 1 2 3` back on the chips
   * — the owner's original complaint about this form, restored in silence. §4.1's opening
   * example is `Steel`/`steel` one screen apart; this is the same drift one row apart.
   *
   * **Asserted through the formatters, not against words typed here.** `format/display.ts`
   * owns "every conversion of a stored value into diver-facing text" (§4.1) and
   * `display.test.ts` pins what each of the three actually says; what this file owns is
   * which one each row *asks*, which is a fact about the screen. The two halves together are
   * the chain, and neither alone is worth anything: a formatter nothing calls is dead code,
   * and a row calling the wrong one is a lie a passing suite would keep.
   */
  it.each([
    ['Waves', formatWaves],
    ['Current', formatCurrent],
    ['Surge', formatSurge],
  ] as [string, (level: number) => string | null][])(
    'reads the %s chips through the formatter that scale owns',
    async (label, format) => {
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Conditions');
      expect(chipsFor(t, label)).toEqual(CONDITION_SCALE_VALUES.map((level) => format(level)));
    },
  );

  // ...and the three formatters are actually three, which is what makes the assertion above
  // able to fail. Two scales that happened to agree word for word would let either be wired
  // to the other with everything green — and the words genuinely do overlap (level 2 is
  // *Medium* on all three, level 3 *Strong* on two), so this is a live condition and not a
  // ceremonial one.
  it('is asserting against three distinguishable vocabularies, not three copies of one', () => {
    const said = [formatWaves, formatCurrent, formatSurge].map((format) =>
      CONDITION_SCALE_VALUES.map((level) => format(level)).join('·'),
    );
    expect(new Set(said).size).toBe(said.length);
  });
});

// --- §0.6: "An icon appears only where the value has one" ---

/** The SF Symbols drawn inside one chip. Same `SymbolModule` host-node match
 * SearchCapsule.test.tsx and CarriedMark.test.tsx use — see either for why that name, and not
 * "some icon-shaped element", is what tells a real SF Symbol from a drawn approximation. */
function symbolsInside(node: TestNode | undefined) {
  return node ? node.queryAll((n) => typeof n.type === 'string' && n.type.includes('SymbolModule')) : [];
}

/** Every drawn mark inside one control, of either kind this form still uses: a real SF Symbol,
 * or a rating dot. One counter rather than two, because the question the witness below asks is
 * "how many marks does this option carry" and the mechanism is exactly what must not be pinned —
 * a mark that changed from a symbol to a drawn shape would still be the same claim to a diver.
 * (It counted a third kind, the visibility bars, until M1i took the scale marks out; a drawn
 * mark that comes back off §9's shelf will need an arm here again.) */
function marksInside(node: TestNode | undefined) {
  if (!node) return [];
  const sheet = makeStyles('light');
  return node.queryAll((n) => {
    if (typeof n.type === 'string' && n.type.includes('SymbolModule')) return true;
    // One of Ponor's drawn icons (issue #6): `ConditionIcon` is one svg, whatever it holds.
    if (n.type === 'RNSVGSvgView') return true;
    if (n.type !== 'View') return false;
    const worn = [n.props?.style].flat(3);
    return worn.includes(sheet.ratingDot) || worn.includes(sheet.ratingDotField);
  });
}

/**
 * **How many marks each option of each control carries — written out, and deliberately not
 * derived from the screen or from the mark components.**
 *
 * The same kind of independent witness `FIELD_LABELS` above is, for the same reason and after
 * the same failure. An assertion built FROM the thing it checks stays perfectly self-consistent
 * while that thing is wrong — `ConditionIcon.test.tsx` asks the component what it drew and
 * cannot see which field the *form* wires it to (Salinity, say). This table says what the
 * SCREEN shows, so the two can only agree by both being right.
 *
 * It is also the only place that states §0.6's boundary as a whole. The rule is a boundary and
 * either half alone is satisfiable by the wrong implementation: a mark on every chip passes
 * "shore has one", and a mark on none passes "salinity has none". The version of this test
 * before M1h checked four fields and claimed "no other chip anywhere" — which was true when it
 * was written and silently stopped being true the moment four more rows grew marks, because
 * those four were simply not in its list. Every option control on the form is a row here now,
 * and the sweep below keeps it that way.
 *
 * Read the numbers as the design:
 *
 * - **Entry** — *shore* and *boat* have one, *other* has none. §0.6 names all three, and after
 *   M1i they are the only marked chips on the form: "*Shore* and *boat* pass trivially."
 * - **Every other row is zero, and that is now one decision rather than twelve.** M1h gave the
 *   scales marks that encoded themselves — visibility bars counting up, current and surge
 *   arrows accumulating, a sky per weather — and §10 records the owner taking them out again:
 *   they passed §0.6's no-legend test and still cost *Current* and *Surge* a wrapped second
 *   line, and made *Visibility low* read as a word with a full stop in front of it. §9's shelf
 *   holds what replaces them, and it is a drawn set for this app rather than a mark per row.
 *   **If a future change gives one of these rows a mark, this table is what fails** — which is
 *   the point: it should cost a deliberate edit here, not a silent arrival.
 * - **Rating** — one drawn dot per target, which is §0.6's "drawn, not typed" for the one
 *   control whose marks *are* the control.
 */
//
// **Issue #6 rewrote this table, deliberately and in one edit, as the paragraph above asks:** §9's
// drawn set arrived. Entry, water body, weather, waves, configuration and suit are tiles with one
// drawn icon each — except entry *other* and suit *none*, which are words by design (§0.6's
// table). Visibility, current and surge stay word chips on the form (their one-per-field icon is
// the dive detail's), as do salinity, material and weighting, which have no shape at all.
const CHIP_MARKS: [string, string, number[]][] = [
  ['Entry', 'Water & entry', [1, 1, 0]],
  ['Salinity', 'Water & entry', [0, 0]],
  ['Water body', 'Water & entry', [1, 1, 1, 1, 1, 1]],
  ['Visibility', 'Conditions', [0, 0, 0]],
  ['Waves', 'Conditions', [1, 1, 1, 1]],
  ['Current', 'Conditions', [0, 0, 0, 0]],
  ['Surge', 'Conditions', [0, 0, 0, 0]],
  ['Weather', 'Conditions', [1, 1, 1, 1, 1, 1]],
  ['Suit', 'Equipment', [0, 1, 1, 1, 1]],
  ['Weighting', 'Equipment', [0, 0, 0]],
  ['Gas', 'Gas & cylinders', [0, 0, 0]],
  ['Size', 'Gas & cylinders', [0, 0, 0, 0, 0, 0]],
  ['Material', 'Gas & cylinders', [0, 0]],
  ['Configuration', 'Gas & cylinders', [1, 1, 1]],
  ['Rating', 'Notes & rating', [1, 1, 1, 1, 1]],
];

// The other half of #6 on this form: the fields with a drawing are TILES, the rest stay chips.
// The marks table above cannot tell the two apart (a chip could carry an icon too), so the layout
// is pinned on its own.
const TILE_FIELDS: [string, string, boolean][] = [
  ['Entry', 'Water & entry', true],
  ['Water body', 'Water & entry', true],
  ['Weather', 'Conditions', true],
  ['Waves', 'Conditions', true],
  ['Configuration', 'Gas & cylinders', true],
  ['Suit', 'Equipment', true],
  ['Salinity', 'Water & entry', false],
  ['Visibility', 'Conditions', false],
  ['Current', 'Conditions', false],
  ['Surge', 'Conditions', false],
  ['Material', 'Gas & cylinders', false],
  ['Gas', 'Gas & cylinders', false],
  ['Size', 'Gas & cylinders', false],
  ['Weighting', 'Equipment', false],
];

it.each(TILE_FIELDS)('draws %s as tiles only if its values have drawings (%s): %p', async (label, group, tiles) => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, group);
  await revealCylinderRows(t, label);
  const sheet = makeStyles('light');
  const worn = [findChip(t, label, 0)?.props.style].flat(5);
  expect(worn.includes(sheet.formTile)).toBe(tiles);
  expect(worn.includes(sheet.formChip)).toBe(!tiles);
});

// Issue #6's figure glyphs: the two depth rows say which depth they hold with a drawing, not only
// a word, and the other figures (duration, time in) stay plain.
it('leads the max and average depth rows with their glyphs, and no other row of the group', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, translated('group.timesDepth'));
  const sheet = makeStyles('light');
  // The field's own label row, found by walking up from its label to the row style FormField uses.
  const rowOf = (label: string) => {
    let node: TestNode | null | undefined = (t.root?.queryAll((n) => n.type === 'Text' && n.children.join('') === label) ?? [])[0];
    while (node && ![node.props?.style].flat(3).includes(sheet.formFieldRow)) node = node.parent;
    return node ?? undefined;
  };
  // A row's drawings other than #46's ⓘ, which sits in its own `About …` button and says nothing
  // about which depth a row holds.
  const glyphsIn = (row: TestNode | undefined) => {
    const marks = row?.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('About ')) ?? [];
    const inMark = new Set(marks.flatMap((mark) => mark.queryAll((n) => n.type === 'RNSVGSvgView')));
    return (row?.queryAll((n) => n.type === 'RNSVGSvgView') ?? []).filter((svg) => !inMark.has(svg));
  };
  for (const label of ['Max depth', 'Avg depth']) {
    expect(glyphsIn(rowOf(label))).toHaveLength(1);
  }
  for (const label of ['Duration', 'Time in']) {
    expect(glyphsIn(rowOf(label))).toHaveLength(0);
  }
});

it.each(CHIP_MARKS)('draws the marks §0.6 gives %s, and no others', async (label, group, marks) => {
  // A returning diver, so the group column is load-bearing — see the vocabulary sweep above.
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, group);
  await revealCylinderRows(t, label);
  const counts = marks.map((_, index) => marksInside(findChip(t, label, index)).length);
  expect(counts).toEqual(marks);
});

// Keeps the witness honest in the other direction, exactly as the `FIELD_LABELS` sweep does:
// a control added to this form has to get a row above, or the table would silently stop being
// a statement about the whole form and quietly become a statement about twelve of its
// controls. Derived from what actually announces itself on screen, with every group open.
it('has a marks row for every option control on the form, and none for a control that is not there', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));
  // ...and the rows behind the cylinder row and its *Other* size (#44).
  await revealCylinderRows(t, 'Material');

  // **What makes a control one of these is that it can be *chosen*** — `accessibilityState
  // .selected` — not that its label happens to contain a colon. `Date`, `Time in` and
  // `Cylinder` all announce `` `${label}: ${value}` `` too and are not options at all: the
  // first two open a picker over the row and the third discloses rows beneath it (§0.6's
  // chevron rule draws exactly that distinction). Filtering on the label's shape would have
  // dragged all three in, which is how this check ends up loosened until it says nothing.
  const announced = new Set(
    buttonsOf(t)
      .filter((n) => n.props?.accessibilityState?.selected !== undefined)
      .map((n) => String(n.props?.accessibilityLabel ?? ''))
      .filter((label) => label.includes(': '))
      .map((label) => label.slice(0, label.indexOf(': '))),
  );
  // The five accessory toggles announce differently again — they are `switch`es carrying
  // `checked`, not a `label: value` pair — so none of them is one of these.
  expect([...announced].sort()).toEqual(CHIP_MARKS.map(([label]) => label).sort());

  // ...and each row's length is the number of options that control actually offers, so a
  // vocabulary that grew a member cannot leave the last chip unwitnessed.
  for (const [label, , marks] of CHIP_MARKS) {
    const offered = buttonsOf(t).filter(
      (n) =>
        n.props?.accessibilityState?.selected !== undefined &&
        String(n.props?.accessibilityLabel ?? '').startsWith(`${label}: `),
    );
    expect(offered).toHaveLength(marks.length);
  }
});

// M1h's `REPEATED_MARK_SYMBOLS` witness stood here — which symbol *Current* and *Surge* each
// repeated, by name, because `CHIP_MARKS` counts nodes and their counts were identical, so it
// was satisfied by the two rows being swapped. It went out with the marks (M1i, §10), and its
// completeness half — "name the symbol of every row that repeats one" — went with it rather
// than being left asserting that no row does: `CHIP_MARKS` above already fails on the first
// mark that comes back, which is the same guard without a table standing over an empty subject.

// §0.6: the icon "**supplements the label rather than replacing it** — never an icon alone."
// The failure this guards is a chip that swapped its word for a picture, which would still
// draw an icon in the right place and still save the right value: only the word's presence,
// and what a screen reader is told, tell the two apart.
it('keeps the word on an entry chip that has an icon, and announces it unchanged', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  const shore = findChip(t, 'Entry', 0);

  // Ponor's own drawing since issue #6, where an SF Symbol stood before.
  expect(shore?.queryAll((n) => n.type === 'RNSVGSvgView')).toHaveLength(1);
  expect(symbolsInside(shore)).toHaveLength(0);
  expect(shore?.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toContain('Shore');
  // The announcement is the label alone — an icon that added its own accessibility label
  // would have a screen reader read the same control twice over.
  expect(String(shore?.props?.accessibilityLabel)).toBe('Entry: Shore');
});

// The icon is a companion to the label, so it inverts with it (§0.6's chip rule): on the
// selected chip both are `action-fg`, everywhere else both are `fg`. An icon holding its own
// colour would be `fg` ink on an `action` ground — invisible on exactly the one chip the
// diver picked, which is the state nobody tests by accident.
it('inverts the entry icon along with the label it sits beside', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  const theme = themeFor('light');
  // The ink a drawn icon's strokes were painted with (issue #6): the first stroked path inside it.
  const inkOf = (index: number) =>
    paintOf(findChip(t, 'Entry', index)!.queryAll((n) => n.type === 'RNSVGPath' && paintOf(n, 'stroke') !== undefined)[0]!, 'stroke');

  expect(inkOf(1)).toEqual(paint(theme.fg));
  await pressChip(t, 'Entry', 1);
  expect(inkOf(1)).toEqual(paint(theme.actionFg));
  // ...and its unselected neighbour did not invert with it.
  expect(inkOf(0)).toEqual(paint(theme.fg));
});

// --- Every field that would otherwise be dead to this suite ---
//
// `ControlledOptionField`'s `onChange={field.onChange}` could be replaced by `() => {}` with
// the whole suite green, and so could `OptionChips`' "tapping the selected chip clears it"
// and M1h's accessory chips' own toggle. Between them that was entry, salinity, water body,
// suit, cylinder material and the three accessory booleans: eight fields that could
// silently never save, or save but never clear, with nothing to say so.
//
// The seam is between the control and the WRITE, so every assertion below reads the payload
// `createDive` was handed and not the component's own state — a control that updates itself
// and never reaches the form is exactly the failure, and reading the chip back would report
// it as working. Driven per field rather than once for the wrapper, because **`name` is a
// per-call-site prop: a chip row wired to the wrong field would save the wrong column.**
//
// **M1h added seven fields to this screen and only three of them joined this sweep**, which
// is exactly the hole the paragraph above was written about. The accessory set and
// `tanks.0.configuration` were covered; `visibility`, `weather`, `weightsFeel` and
// `suitThicknessMm` were not, and every one of them could be repointed at another column
// with 1285 tests green — tapping *High* under Visibility would have written
// `waterBody: 'high'`, a value that vocabulary does not contain and that §10 keeps rather
// than refuses, while `visibility` stayed null for ever and §7 carried the wrong column to
// every device. The lesson is not "write more tests": it is that a field added to this
// screen belongs in the table below on the same commit, and that the last row of that table
// is the checklist.

/** One of a field's chips, by its position in the domain's own `*_VALUES` order — never by
 * its display string, which `format/display.ts` owns and this file has no business pinning
 * a second time. */
function findChip(t: RenderResult, label: string, index: number) {
  return buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith(`${label}: `))[index];
}

async function pressChip(t: RenderResult, label: string, index: number) {
  const chip = findChip(t, label, index);
  if (!chip) throw new Error(`no ${label} chip at position ${index}`);
  await fireEvent.press(chip);
}


/**
 * Brings a cylinder's chip rows on screen (#44): the rig and the size sit behind the cylinder
 * row, which starts closed over a size or an assumption, and *Material* behind the *Other* size.
 * Any other label is already where its group puts it.
 */
async function revealCylinderRows(t: RenderResult, label: string) {
  if (!['Configuration', 'Size', 'Material'].includes(label)) return;
  await openCylinder(t);
  if (label === 'Material') await pressChip(t, 'Size', SIZE_CHOICES.indexOf('other'));
}

/** The input `createDive` was handed on the nth save of this test. */
function writtenInput(call = 0): Record<string, unknown> {
  return (mockCreate.mock.calls[call]?.[1] ?? {}) as Record<string, unknown>;
}

/** The table itself, named rather than inline, because a second sweep below is derived from
 * it — the one that taps the chip this one deliberately never taps. */
const CHIP_WRITES = [
  ['Entry', 'Water & entry', 'entry', ENTRY_VALUES],
  ['Salinity', 'Water & entry', 'salinity', SALINITY_VALUES],
  ['Water body', 'Water & entry', 'waterBody', WATER_BODY_VALUES],
  ['Visibility', 'Conditions', 'visibility', VISIBILITY_VALUES],
  ['Weather', 'Conditions', 'weather', WEATHER_VALUES],
  // M1h's three, joining on the commit that adds them — which is the rule this table's own
  // header states and which four fields broke last time. Each could be repointed at another
  // column and stay green without a row here: tapping *Light* under Current would write
  // `waves: 1`, and `waves` is a bare number that nothing would refuse.
  ['Waves', 'Conditions', 'waves', CONDITION_SCALE_VALUES],
  ['Current', 'Conditions', 'current', CONDITION_SCALE_VALUES],
  ['Surge', 'Conditions', 'surge', CONDITION_SCALE_VALUES],
  ['Suit', 'Equipment', 'suit', SUIT_VALUES],
  ['Weighting', 'Equipment', 'weightsFeel', WEIGHTS_FEEL_VALUES],
] as const;

it.each(CHIP_WRITES)('saves the %s a diver picked, and clears it when they pick it again', async (label, group, field, values) => {
  // A returning diver, so the group column is load-bearing — see the vocabulary sweep above.
  stubReturningDiver();
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, group);

  // Deliberately not the first chip: an `onChange` hard-wired to `options[0]` would pass
  // against index 0 and be wrong for every other value the field can hold.
  await pressChip(t, label, 1);
  expect(findChip(t, label, 1)?.props?.accessibilityState?.selected).toBe(true);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenInput(0)[field]).toBe(values[1]);

  // The same chip again, which §2.2's "only the fields you use" needs to mean "and unuse":
  // `OptionChips` hands back `''`, `optionalPicked` turns that into `null`, and
  // `toNewDiveInput` omits a null outright. A chip that could only ever be set would leave
  // a diver who mis-tapped with no way back to "not recorded".
  await pressChip(t, label, 1);
  expect(findChip(t, label, 1)?.props?.accessibilityState?.selected).toBe(false);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  expect(writtenInput(1)).not.toHaveProperty(field);
});

// --- The chip the sweep above never taps ---
//
// **That sweep is blind to level 0 by construction, and level 0 is M1h's new semantic.** It
// taps `values[1]` on purpose — "an `onChange` hard-wired to `options[0]` would pass against
// index 0" — so the one value in the app that is *falsy* is the one value it never writes.
// The answer is not to move its index, which would hand back the defect it was written for;
// it is this second tap.
//
// What it holds is one character in `toNewDiveInput` (domain/diveFormSchema.ts): the loop
// omits a field whose value is `null`, and narrowing that to `value !== null && value !== 0`
// left the entire suite green while a diver tapping *Flat* on Waves or *None* on Current
// saved their reading as "not recorded" — the chip lit, the note absent, the column empty.
// `diveFormSchema.test.ts` pins the same line at the domain boundary; this pins the path a
// thumb actually takes, which is the half that could still break with that boundary intact
// (`OptionChips` compares with `===` today, and `value || ''` anywhere between the chip and
// the form would swallow the same 0 with the domain test still green).
//
// Derived from the table above rather than listed again, so a vocabulary that grows a zero
// joins on the day it does rather than on the day someone remembers this sweep exists.
const ZERO_LEVEL_CHIP_WRITES = CHIP_WRITES.filter(([, , , values]) =>
  (values as readonly (string | number)[]).includes(0),
);

it('sweeps every chip vocabulary that has a level 0, and there is at least one', () => {
  // A filter that matched nothing would leave `it.each` below running against an empty table
  // — the vacuous-guard failure this file has already paid for twice (the marks witness, the
  // graphics sweep). The names are asserted rather than only the count, because the point is
  // *which* rows a diver can tap a falsy value on.
  expect(ZERO_LEVEL_CHIP_WRITES.map(([label]) => label)).toEqual(['Waves', 'Current', 'Surge']);
});

it.each(ZERO_LEVEL_CHIP_WRITES)(
  'saves the level 0 a diver picked on %s, which is a reading and not an absence',
  async (label, group, field, values) => {
    // *Flat* water and *no* current are readings. A diver who looked at the sea and saw
    // nothing moving recorded that, and it has to reach the column as `0` — not be dropped
    // because zero is falsy, and not be confused with the untouched field beside it.
    expect(values[0]).toBe(0);
    stubReturningDiver();
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, group);

    await pressChip(t, label, 0);
    expect(findChip(t, label, 0)?.props?.accessibilityState?.selected).toBe(true);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(writtenInput(0)[field]).toBe(0);
    // ...and it is the KEY that must be there: `undefined` is falsy too, so a written
    // payload missing the field entirely would satisfy a looser assertion and mean exactly
    // the failure this test exists for.
    expect(Object.keys(writtenInput(0))).toContain(field);
  },
);

it("saves the cylinder material picked under Other, which lives inside the dive's tanks", async () => {
  // The only option field whose value is not a column of its own: it is `tanks.0.material`
  // inside §6's one JSON blob, so it reaches the write through a different path from the rows
  // above. Since #44 it is one of *Other*'s rows — a named size chip writes its own material —
  // so it is reached through that chip.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  await revealCylinderRows(t, 'Material');

  await pressChip(t, 'Material', 1);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenTanks()?.[0]).toEqual(expect.objectContaining({ material: TANK_MATERIAL_VALUES[1] }));

  // Deselected, the material is not recorded; the size *Other* kept is still the cylinder's.
  await pressChip(t, 'Material', 1);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  const cleared = (mockCreate.mock.calls[1]?.[1] as { tanks?: { material?: unknown; sizeL?: unknown }[] })?.tanks;
  expect(cleared?.[0]).toEqual(expect.objectContaining({ material: null, sizeL: 12 }));
});

it("saves the cylinder configuration a diver picked, which lives inside the dive's tanks too", async () => {
  // The rig `count` was replaced by (§10). It was once red under a repointed `name` only through
  // a test that reads the chip's own selected state back, which is precisely the coverage this
  // section's header warns is not coverage — so this drives it to the write.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  await revealCylinderRows(t, 'Configuration');

  await pressChip(t, 'Configuration', 1);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenTanks()?.[0]).toEqual(expect.objectContaining({ configuration: CONFIGURATION_VALUES[1] }));

  // A rig always has an answer (#44): the chosen tile pressed again leaves it chosen rather than
  // clearing to no rig at all, and the write says the same.
  await pressChip(t, 'Configuration', 1);
  expect(findChip(t, 'Configuration', 1)?.props?.accessibilityState?.selected).toBe(true);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  const again = (mockCreate.mock.calls[1]?.[1] as { tanks?: { configuration?: unknown }[] })?.tanks;
  expect(again?.[0]).toEqual(expect.objectContaining({ configuration: CONFIGURATION_VALUES[1] }));
});

// --- The rating, which is not a chip row (§0.6: "Rating marks are drawn, not typed") ---
//
// It reaches the write through `ControlledRatingField` rather than through
// `ControlledOptionField`, so none of the sweep above covers it: its `name` is a per-call-site
// prop like every other, and wired at `waves` it would save a rating into the sea state with
// nothing red. That is the same hole the sweep's own header describes, one control over.

/** One rating dot's tap target, by the level it sets. Found by its announcement rather than by
 * position, because the announcement is the thing a screen reader user actually has, and a row
 * of five identical circles is exactly where "the third one" is not a usable handle. */
function findRatingDot(t: RenderResult, level: number) {
  return buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '') === `Rating: ${level} of ${RATING_MAX}`);
}

async function pressRatingDot(t: RenderResult, level: number) {
  const dot = findRatingDot(t, level);
  if (!dot) throw new Error(`no rating dot for level ${level}`);
  await fireEvent.press(dot);
}

it('saves the rating a diver tapped, and clears it when they tap the same dot again', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Notes & rating');

  // Deliberately not the last dot: a control hard-wired to `RATING_MAX` would pass against 5
  // and be wrong for every other rating a diver can give.
  await pressRatingDot(t, 3);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenInput(0).rating).toBe(3);

  // **There is deliberately no assertion here that the control wrote a NUMBER rather than the
  // string `'3'`, because no such assertion can exist**, and one was written and deleted
  // rather than left green. `optionalNumber` coerces `'3'` to `3` at the write boundary and
  // `toFormNumber` reads both back identically, so a control writing text would save the same
  // `3` and light the same dot — proven by mutation, which left `String(level)` passing every
  // test in this file. The reason the vocabulary is numeric is therefore a *compile-time* one
  // and `tsc` is what enforces it: a digit-string list would derive `'0' | '1' | '2' | '3'` as
  // the type of an integer column (see `domain/types.ts`). `types.test.ts` pins the half that
  // is checkable at runtime — that the levels really are whole ascending numbers.

  // The same "and unuse" §2.2 asks of every chip: `RatingField` hands back `''`,
  // `optionalNumber` turns that into `null`, and `toNewDiveInput` omits a null outright. A
  // rating that could only ever be set would leave a mis-tap permanent.
  await pressRatingDot(t, 3);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  expect(writtenInput(1)).not.toHaveProperty('rating');
});

it('fills the dots up to the rating and no further, and marks only the one that IS the rating', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Notes & rating');
  await pressRatingDot(t, 3);

  // Three filled circles are what "3" looks like...
  const sheet = makeStyles('light');
  const filled = RATING_VALUES.map((level) => {
    const dot = findRatingDot(t, level);
    const marks = dot ? dot.queryAll((n) => n.type === 'View' && [n.props?.style].flat(3).includes(sheet.ratingDotField)) : [];
    return marks.some((n) => [n.props?.style].flat(3).includes(sheet.ratingDotFilled));
  });
  expect(filled).toEqual([true, true, true, false, false]);

  // ...but only the third is the value, and a screen reader must not be told the diver picked
  // three ratings.
  const selected = RATING_VALUES.filter((level) => findRatingDot(t, level)?.props?.accessibilityState?.selected === true);
  expect(selected).toEqual([3]);
});

it('gives every dot its own 48 dp target, since each one is its own control', async () => {
  // §0.5: "Tap targets never below 48 dp." Per dot rather than per row, because tapping the
  // third dot means three — so the row being tall enough is not the same claim.
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Notes & rating');
  const sheet = makeStyles('light');
  for (const level of RATING_VALUES) {
    const worn = [findRatingDot(t, level)?.props?.style].flat(3);
    expect(worn).toContain(sheet.ratingTarget);
  }
  expect(sheet.ratingTarget.width).toBeGreaterThanOrEqual(48);
  expect(sheet.ratingTarget.height).toBeGreaterThanOrEqual(48);
});

// --- §10's "still owed", discharged: a stored value no chip can show ---

it('says out loud what a rating outside the scale actually is, since no dot can show it', async () => {
  // A dive holding 9 — from M2 sync, or typed into the text box this control replaced. Before
  // M1h it was simply visible in that box. With dots it matches nothing, so without a note the
  // row reads as "not rated" over a value that is recorded and about to be saved again.
  const target = dive({ id: 'target', date: '2026-08-16', rating: 9 });
  stubLogbookFor(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Notes & rating');

  const shown = textIn(t).join(' ');
  expect(shown).toContain('9');
  // **The schema's own sentence, asked for by calling it** — not a phrase of it copied here.
  // What this screen owes is that the note reaches the diver at all; what the note SAYS is
  // `diveFormSchema.ts`'s, and what can be checked about it is checked there against the rule
  // rather than against a spelling — that it names the number, and that it promises the value
  // is kept. Its third property, that it blames nobody, is only *approximated* there by a ban
  // on the words blame is usually written with; that test's own docblock says so and says what
  // slips past. Do not read this line as leaning on a guarantee that exists. Quoting a fragment
  // instead — this line read `toContain('saved as it is')` — made every rewording of that
  // sentence a failure on a screen test that has no opinion about the wording, which is half of
  // the defect this round is fixing.
  expect(shown).toContain(outOfScaleNote(RATING_VALUES, 9));
  // And NOT the sibling note's attribution: a 9 could have come from the diver's own keypad,
  // so blaming a newer version of Ponor would be a guess stated as a fact.
  expect(shown).not.toContain('newer version');
});

it('says the same for a condition scale, and nothing at all for a level it does offer', async () => {
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', waves: 7, current: 2 }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Conditions');

  const shown = textIn(t).join(' ');
  expect(shown).toContain('7');
  // `current: 2` is a level the row offers, so it is shown as a selected chip and said nothing
  // about — the half that keeps the note from firing on ordinary dives.
  expect(shown).not.toContain('2 is not one of these options');
  expect(findChip(t, 'Current', 2)?.props?.accessibilityState?.selected).toBe(true);
});

it('keeps an out-of-scale rating rather than quietly correcting it to the nearest dot', async () => {
  // The other half of §10's rule, and the one a clamp would break silently: `filledDotCount`
  // draws five filled dots for a 9, which is the only honest drawing available — but the SAVE
  // must still carry 9. A control that wrote back what it drew would round the diver's data to
  // fit its own picture.
  const target = dive({ id: 'target', date: '2026-08-16', rating: 9 });
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Notes & rating');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
  // Untouched: `toDivePatch` sees no change, so `rating` is not in the patch at all — which is
  // the strongest form of "kept", since nothing was written over it.
  expect(writtenPatch()).not.toHaveProperty('rating');
});

it('saves the start pressure a diver typed, which reaches the write inside the dive’s tanks', async () => {
  // §2.2's core strip reaches into `tanks.0` for the two pressures, which makes them the only
  // rows on this form whose position is dive-level and whose column is not — so a repointed
  // `name` here writes a gauge reading into another cylinder field with the row still looking
  // perfect. `endBar` has had a payload assertion since M1d and `timeIn` has one too; this one
  // was simply absent, which is the hole this whole section exists to close.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);

  // No group opened: the point is that it is reachable without one.
  await typeInto(t, 'Start pressure', '210');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenTanks()?.[0]).toEqual(expect.objectContaining({ startBar: 210 }));
  // ...and it did not land in the field beside it, which is what a repointed `name` looks like
  // from the write side: the right value, the wrong column, nothing to say so.
  expect(writtenTanks()?.[0]?.endBar).toBeNull();

  // Emptying it is a real instruction, exactly as it is for every other optional field.
  await typeInto(t, 'Start pressure', '');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  const cleared = (mockCreate.mock.calls[1]?.[1] as { tanks?: { startBar?: unknown }[] })?.tanks;
  // The only recorded thing in the only cylinder was cleared, so no cylinder is written.
  expect(cleared).toEqual([]);
});

it('saves the suit thickness a diver typed, and clears it when they empty the field', async () => {
  // The one field M1h added that is TYPED rather than tapped, so it cannot ride the chip
  // table above — but it carries the identical per-call-site `name` hazard, and
  // `name="weightsKg"` in its place would quietly put millimetres in the weights column.
  // Driven to the write for the same reason everything else in this section is.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Equipment');

  await typeInto(t, 'Suit thickness', '5');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
  expect(writtenInput(0).suitThicknessMm).toBe(5);
  // ...and it did not land in the column next to it, which is exactly what a repointed
  // `name` looks like from the write side: the right value, the wrong field, nothing to say so.
  expect(writtenInput(0)).not.toHaveProperty('weightsKg');

  // Emptying it is a real instruction (§2.2's "only the fields you use", and unuse):
  // `optionalNumber` turns `''` into null and `toNewDiveInput` omits a null outright.
  await typeInto(t, 'Suit thickness', '');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
  expect(writtenInput(1)).not.toHaveProperty('suitThicknessMm');
});

it('carries an option into an edit through its control', async () => {
  // The write is `updateDive` here, not `createDive`, and the diff (`toDivePatch`) is what
  // decides whether the field is named at all — so the create-mode tests above cannot stand in
  // for this one. The field starts unset on the stored dive, so a patch that names it is the
  // control having reached the form.
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', 1);
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  expect(writtenPatch()).toHaveProperty('entry', ENTRY_VALUES[1]);
});

it('labels the material chips from the one owner of that string, not a private copy', async () => {
  // The drift this closes was visible: this screen's own `materialLabel` said "Steel"
  // while DiveDetailScreen rendered the raw stored 'steel', so one cylinder read two ways
  // one screen apart. Asserted against `formatTankMaterial` itself rather than against the
  // literal "Steel", so the day that formatter changes — a unit/locale pass, an i18next
  // milestone — this screen either follows it or fails here.
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  await revealCylinderRows(t, 'Material');
  const labels = buttonsOf(t)
    .map((n) => String(n.props?.accessibilityLabel ?? ''))
    .filter((label) => label.startsWith('Material: '));
  expect(labels).toEqual([
    `Material: ${formatTankMaterial('steel')}`,
    `Material: ${formatTankMaterial('alu')}`,
  ]);
  // The formatter is not returning null here, which would make the two expectations above
  // read "Material: null" and agree with each other for the wrong reason.
  expect(formatTankMaterial('steel')).toBe('Steel');
});

it('names the cylinder gas fields from the one owner of those words, with the unit on the figure', async () => {
  // The same drift as the material chips above, one row down and found the same way: this
  // screen labelled the two gas fields `O2 %` and `He %` while DiveDetailScreen labelled them
  // `O₂` and `He`. Asserted against `O2_LABEL`/`HE_LABEL` (format/display.ts) rather than
  // against a literal, so a screen that re-inlines a spelling of its own fails here instead
  // of quietly disagreeing with the detail page a diver reaches next.
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  // Since #44 the two figures are what the Trimix chip asks for; Air asks for neither.
  await pressChip(t, 'Gas', GAS_KINDS.indexOf('trimix'));
  expect(findTextInput(t, O2_LABEL)).toBeDefined();
  expect(findTextInput(t, HE_LABEL)).toBeDefined();
  // The constants are not empty strings, which would make the two queries above match the
  // first unlabelled input in the tree and agree for the wrong reason.
  expect(O2_LABEL).toBe('O₂');
  expect(HE_LABEL).toBe('He');

  // And the `%` the old label carried is on the FIGURE now, not lost in the rename — the
  // same place *Other*'s `Size` keeps its `l` and `Working pressure` its `bar`, and the place the
  // detail screen has always kept it (`formatPercent` renders "32 %"). `unit` is drawn as the
  // field's suffix even while it is empty, once the diver is in the row (FormField.tsx, §0.6; at
  // rest the row reads *Not set*, #5), which is what makes it readable here on a form nobody has
  // typed into.
  expect(await unitSuffixOf(t, O2_LABEL)).toBe('%');
  expect(await unitSuffixOf(t, HE_LABEL)).toBe('%');
});

it('asks for the rig with chips, and asks for no cylinder count at all', async () => {
  // This replaces a test that pinned `number-pad` on a typed Count, because a fractional
  // count was *contradictory* in derived.ts and voided the dive's whole gas figure. §10
  // removed the field: the count is derived from the rig (`cylinderCount`), so the hazard
  // has no way in. Both halves are asserted — the chips exist, and no typed count survives
  // anywhere on the form, which is what would quietly reintroduce it.
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  // Behind the cylinder row and its *Other* size since #44, where a size is typed at all.
  await revealCylinderRows(t, 'Material');
  expect(findChip(t, 'Configuration', 0)).toBeDefined();
  expect(findTextInput(t, 'Count')).toBeUndefined();
  expect(findTextInput(t, 'Size')?.props?.keyboardType).toBe('decimal-pad');
});

// --- §2.2: the cylinder reads back as one row ---
//
// The owner's complaint was six cylinder fields on a form where he changes only the gas and
// the pressures. §10's snapshot ruling is what makes the answer a display question: the dive
// stores its own full copy of the cylinder, and *storing and showing are different questions*.
// Since #44 the row reads the back gas back in the dive detail's own words (`formatRig`) and
// opens onto the rig tiles and the size chips when the diver wants to correct them.
//
// **Every test below drives the row rather than the component's props**, for the reason the
// field sweep's own header gives: a summary that renders correctly and cannot be opened, or
// one that opens onto rows wired to nothing, both look right from the outside.

/** Whether the rows behind the cylinder row are on screen: the rig tiles and the size chips. */
function cylinderRowsShown(t: RenderResult): boolean {
  return findChip(t, 'Configuration', 0) !== undefined && findChip(t, 'Size', 0) !== undefined;
}

/** A dive whose cylinder records a full specification and a mix — the ordinary carried case. */
const cylinderDive = () =>
  dive({
    id: 'target',
    date: '2026-08-16',
    tanks: [tank({ role: 'back', material: 'steel', configuration: 'single', sizeL: 12, workingBar: 232, o2Pct: 32 })],
  });

it('reads a recorded cylinder back as one line instead of its rows', async () => {
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');

  // The line comes from `formatRig` (format/display.ts) rather than being spelled out here, so a
  // screen that grew a private copy of the words fails this instead of quietly disagreeing with
  // the dive detail.
  expect(shownIn(t, 'Cylinder')).toBe(formatRig([cylinderDive().tanks[0] as Tank], 'metric'));
  // The formatter is not returning null, which would make the line above read *Not specified*
  // and agree with a broken screen for the wrong reason.
  expect(shownIn(t, 'Cylinder')).toBe('12 l steel · 232 bar');
  expect(cylinderRowsShown(t)).toBe(false);
});

it('gives the rig and the size back on a press — the cylinder is summarised, never removed', async () => {
  // §10 is explicit that the cylinder stays amendable: the dive stores its own copy, "or the
  // snapshot is a snapshot nobody can amend". A row that summarised and could not be opened
  // would pass the test above.
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');
  await openCylinder(t);

  expect(cylinderRowsShown(t)).toBe(true);
  expect(findChip(t, 'Size', SIZE_CHOICES.indexOf('12'))?.props?.accessibilityState?.selected).toBe(true);
  expect(findChip(t, 'Configuration', 0)?.props?.accessibilityState?.selected).toBe(true);
  // The working pressure a 12 l steel was stored with is *Other*'s to show, and still there.
  await pressChip(t, 'Size', SIZE_CHOICES.indexOf('other'));
  expect(findTextInput(t, 'Size')?.props?.value).toBe('12');
  expect(findTextInput(t, 'Working pressure')?.props?.value).toBe('232');

  // ...and closes again, so this is a disclosure rather than a one-way door.
  await fireEvent.press(findPickerField(t, 'Cylinder')!);
  expect(cylinderRowsShown(t)).toBe(false);
});

it('follows a correction the diver makes, rather than the value it was seeded with', async () => {
  // The summary reads the LIVE form values. A row that formatted the seed would show the old
  // cylinder back to a diver who had just corrected it, which is the same "says one thing,
  // does another" defect §2.4's own control was rebuilt to end.
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');
  await openCylinder(t);
  await pressChip(t, 'Size', SIZE_CHOICES.indexOf('15'));

  // A chip writes its whole spec, the working pressure included (a steel chip has none).
  expect(shownIn(t, 'Cylinder')).toBe('15 l steel');
});

it('says nothing about the gas or the gauge readings, which stay directly editable', async () => {
  // The split §10's ruling actually draws: the cylinder is what kind of cylinder this is, the
  // mix and the pressures are what happened on this dive. Both halves are asserted — the summary
  // omits them, and they are reachable without opening the row at all.
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');

  expect(shownIn(t, 'Cylinder')).not.toContain('EAN');
  expect(findTextInput(t, O2_LABEL)?.props?.value).toBe('32');
  expect(findTextInput(t, 'Start pressure')).toBeDefined();
  expect(findTextInput(t, 'End pressure')).toBeDefined();
});

it('shows the rows themselves when there is no size to summarise and none will be assumed', async () => {
  // §0.6: an empty labelled row reads as a control that failed to load. So the rule is §2.2's
  // group rule turned around: a group opens when it HOLDS something, a summary opens when it
  // holds nothing — and since #44 an assumption is something, so the case is a stored dive with
  // no size (never assumed into: *Not set* since #5) or a carried *Not specified*.
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', tanks: [tank({ role: 'back', sizeL: null, material: null, workingBar: null })] }));
  const stored = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(stored, 'Gas & cylinders');
  expect(shownIn(stored, 'Cylinder')).toBe('Not set');
  expect(cylinderRowsShown(stored)).toBe(true);

  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank({ role: 'back', sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified' })] })] });
  const carried = await render(<DiveFormScreen mode="create" />);
  await openGroup(carried, 'Gas & cylinders');
  expect(shownIn(carried, 'Cylinder')).toBe('Not specified');
  expect(cylinderRowsShown(carried)).toBe(true);
});

it('does not flash the rows open before the read that would have closed them', async () => {
  // `resolved` (db/liveQuery.ts) is what makes the difference: the first render always precedes
  // carry-over, and a row that opened for a frame and closed again when the previous dive's
  // cylinder landed would move under the diver. Collapsed is the honest answer while nothing
  // has been read.
  stubDives({ dives: [], resolved: false });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  expect(cylinderRowsShown(t)).toBe(false);
  // The assumption is live before the read; the carried cylinder replaces it when it lands.
  expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');

  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [tank()] })] });
  await t.rerender(<DiveFormScreen mode="create" />);
  // Still closed, and now holding the carried cylinder: nothing on screen changed state.
  expect(cylinderRowsShown(t)).toBe(false);
  expect(shownIn(t, 'Cylinder')).toBe('12 l steel · 232 bar');
});

it('marks the cylinder row with the app’s one disclosure chevron, and rotates it with the row', async () => {
  // §0.6, as M1h generalised it: *a control that discloses further rows in place carries the
  // chevron; one that opens a picker over the row does not.* This row discloses four fields, so
  // it wears the mark — and it must be the SAME object `FormGroup`'s header wears
  // (`disclosureChevron`, renamed from `formGroupChevron` for exactly this reason), never a
  // second drawing that happens to look alike. Asserted by reference against the sheet, which
  // is what a private copy would fail.
  //
  // Found by mutation: deleting this mark from the row changed no test at all.
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');
  const styles = makeStyles('light');

  const row = findPickerField(t, 'Cylinder');
  if (!row) throw new Error('no Cylinder row found');
  const markOf = () => {
    const current = findPickerField(t, 'Cylinder');
    return (current ? current.queryAll((n) => [n.props?.style].flat(5).includes(styles.disclosureChevron)) : [])[0];
  };
  expect(markOf()).toBeDefined();
  // Closed over a recorded spec, so the mark is in its resting rotation.
  expect([markOf()?.props?.style].flat(5)).not.toContain(styles.disclosureChevronExpanded);

  await fireEvent.press(row);
  expect([markOf()?.props?.style].flat(5)).toContain(styles.disclosureChevronExpanded);
});

it('reads the cylinder in the diver’s own units', async () => {
  // §6 stores bar and the form holds what the diver types, so the summary rounds the trip
  // through `toStoredTanks` and back out through `formatRig`. An imperial diver whose cylinder
  // read `232 bar` here would be reading the stored figure rather than their own.
  mockUseUnitSystem.mockReturnValue('imperial');
  stubLogbookFor(cylinderDive());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');

  expect(shownIn(t, 'Cylinder')).toBe('12 l steel · 3365 psi');
});

it('carries a rig this build has no chip for into a new dive rather than dropping it', async () => {
  // What the rounding test that stood here defended against, arriving through the door that
  // is still open: a value from somewhere this form's controls do not govern — carry-over
  // from a row an M2 client wrote. There is no rounding to do any more (a rig is a tap on a
  // closed list), so what is left to defend is §10's "kept, not refused": the cylinder must
  // reach `createDive` with the foreign rig intact, not silently nulled on the way.
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({
    dives: [dive({ date: '2026-08-16', tanks: [tank({ sizeL: 12, configuration: 'rebreather' as Tank['configuration'] })] })],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  expect(writtenTanks()?.[0]?.configuration).toBe('rebreather');
  // ...and the rest of the cylinder came through beside it, so this is not passing because
  // the whole array was handed over untouched by a form that never read it.
  expect(writtenTanks()?.[0]?.sizeL).toBe(12);
});

it('lets the diver size the cylinder, after carrying over from a dive that logged none', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-10', tanks: [] })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Gas & cylinders');
  await openCylinder(t);
  await pressChip(t, 'Size', SIZE_CHOICES.indexOf('15'));
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  expect(writtenTanks()).toHaveLength(1);
  expect(writtenTanks()?.[0]?.sizeL).toBe(15);
});

// --- M1d: date and time are pickers, so an invalid value cannot be entered (§10) ---
//
// The owner's call, and the reason this screen no longer has a text field for either: a
// mistyped date was the one thing on this form that could refuse a save (§1), and a mistyped
// time silently dropped a dive out of §2.5's time-ordering and voided its surface interval.
// Every test below is about the SCREEN's wiring — that the right control is on the right
// field and that what it produces reaches `createDive` in the stored string form.
// `DateTimeField.test.tsx` owns the control's own behaviour, and does it in UTC+14.

it('offers no free-text field for the date or the entry time', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  // The regression this whole task exists to prevent, stated directly: a future edit that
  // put either field back on the keyboard fails here.
  expect(findTextInput(t, 'Date')).toBeUndefined();
  expect(findPickerField(t, 'Date')).toBeDefined();

  expect(findTextInput(t, 'Time in')).toBeUndefined();
  expect(findPickerField(t, 'Time in')).toBeDefined();

  // And a field near them IS still a text field, so none of the above is passing merely
  // because `findTextInput` stopped finding anything. `Start pressure` rather than the
  // `Avg depth` this used to name: both pickers sit in the core strip now (§2.2), and a
  // neighbour that needed a group opened to be found would make this test's own sanity check
  // depend on a group's disclosure state. (The strip's other two rows, Site and Centre, are
  // chosen on a page of their own since issue #19 and are no text fields either.)
  expect(findTextInput(t, 'Start pressure')).toBeDefined();
});

it('opens on a real date the diver can read, without anyone typing one', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  // The form's own default (today) reaches the field already formatted the way a diver
  // writes a date — "16 Aug 2026", never the stored "2026-08-16" — and it is a date the
  // schema accepts, which is why an untouched form saves.
  expect(shownIn(t, 'Date')).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
});

it('stores a picked date as the YYYY-MM-DD string, never a Date', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  expect(shownIn(t, 'Date')).toBe('16 Aug 2026');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  // §10: the domain, the database and the sync protocol all speak the string form, so the
  // `Date` the picker deals in must not survive as far as the write.
  const written = (mockCreate.mock.calls[0]?.[1] ?? {}) as { date?: unknown };
  expect(written.date).toBe('2026-08-16');
  expect(typeof written.date).toBe('string');
});

it('stores a picked entry time as the HH:MM string the domain sorts and computes on', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  // 07:05 rather than a round hour: a single-digit hour and a leading-zero minute are
  // exactly what used to be typed as '7:5' and sort after '19:00' (datetime.ts's own
  // docblock), so this pins the canonical spelling and not just "some time".
  await pickInto(t, 'Time in', new Date(2026, 7, 16, 7, 5));
  expect(shownIn(t, 'Time in')).toBe('07:05');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(mockCreate.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ timeIn: '07:05' }));
});

it('saves a dive with no entry time at all, which stays optional', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  // §2.2: only the date is required. An untouched time field reads as unrecorded and must
  // reach the write as nothing at all — `toNewDiveInput` omits a null rather than sending it.
  expect(shownIn(t, 'Time in')).toBe('Not set');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(mockCreate.mock.calls[0]?.[1]).not.toHaveProperty('timeIn');
});

it('clears a picked entry time back to unrecorded, and still saves', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickInto(t, 'Time in', new Date(2026, 7, 16, 7, 5));

  const clear = buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '') === 'Clear Time in');
  if (!clear) throw new Error('no clear control on the entry time');
  await fireEvent.press(clear);
  expect(shownIn(t, 'Time in')).toBe('Not set');

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  // Cleared means absent, never a stored `''` — which used to sort an untimed dive to the
  // head of its day instead of the tail (§2.5, storedTimeOfDay's own docblock).
  expect(mockCreate.mock.calls[0]?.[1]).not.toHaveProperty('timeIn');
});

it('asks for no exit time, which is computed rather than entered', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Times & depth');
  // §0.6: `timeOut` is derived from time in plus duration (derived.ts) and is marked as
  // computed where it is shown. A control for it would be a second, contradictable source.
  expect(findTextInput(t, 'Time out')).toBeUndefined();
  expect(findPickerField(t, 'Time out')).toBeUndefined();
  expect(textIn(t).join(' ')).not.toContain('Time out');
});

// --- Task 7: editing a dive and leaving without saving ---
//
// Everything below drives `mode="edit"`, which had never been exercised by a test before
// this task: the screen accepted the prop, showed a different heading, and wrote nothing.
// `stubDives` (top of this file) is what puts the dive on screen — edit mode finds it inside
// `useDives()`'s own list, exactly as DiveDetailScreen does, rather than through a second
// query — so a fresh array and a fresh object still arrive on every render here too.

/** The dive under edit in most of the tests below. A function, not a shared constant: each
 * test gets its own object, so one test mutating what it was handed cannot reach another. */
const existing = () =>
  dive({ id: 'target', date: '2026-08-16', siteName: 'Blue Hole', maxDepthM: 32.4, notes: 'Arch at 30 m' });

/** The patch `updateDive(db, id, patch)` was called with — the third argument, and the
 * whole point of every test in this section. */
function writtenPatch(): Record<string, unknown> {
  return (mockUpdate.mock.calls[0]?.[2] ?? {}) as Record<string, unknown>;
}

// The lookup itself, stated once and directly: which dive `diveId` names, out of a logbook
// that holds more than one. Everything else in this section exercises it in passing (see
// `stubLogbookFor` above for why they now all can); this is the test whose failure names the
// defect. The mutation it exists for is `dives.find((d) => d.id === diveId)` → `dives[0]`,
// which is silent cross-dive data corruption: the newest dive's values shown under the
// edited dive's heading, and written back to the edited dive's id on save.
it('loads and patches the dive the id names, not whichever dive happens to be first', async () => {
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  // What the diver is looking at is the TARGET's data, not the newest dive's — in the core
  // strip and inside a collapsed group alike, so this covers the whole seeding path rather
  // than one field that might be special.
  expect(shownIn(t, 'Site')).toBe('Blue Hole');
  expect(findTextInput(t, 'Max depth')?.props?.value).toBe('32.4');
  expect(shownIn(t, 'Date')).toBe('16 Aug 2026');
  await openGroup(t, 'Notes & rating');
  expect(findTextInput(t, 'Notes')?.props?.value).toBe('Arch at 30 m');

  await typeInto(t, 'Max depth', '28');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // ...and the write goes to that same dive. Both halves are needed: loading the wrong dive
  // and patching the right id is how a diver's dive #47 quietly becomes a copy of their
  // newest one, and the id alone would not have shown it.
  expect(mockUpdate.mock.calls[0]?.[1]).toBe('target');
  expect(writtenPatch()).toEqual({ maxDepthM: 28 });
});

it('sends only the fields that changed', async () => {
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await typeInto(t, 'Max depth', '28.0');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  expect(writtenPatch()).toHaveProperty('maxDepthM', 28);
  // The other half of `updateDive`'s contract (db/dives.ts): a field the patch does not
  // name is left alone. Sending `siteName: 'Blue Hole'` here would look harmless and is
  // not — under §7's whole-row last-write-wins it overwrites whatever another device wrote
  // to a field this diver never opened, while advancing `updated_at` so that write wins.
  expect(writtenPatch()).not.toHaveProperty('siteName');
  // The right dive, through the right function: an edit that reached `createDive` would
  // leave the original untouched and duplicate it, which no assertion about the patch alone
  // would notice.
  expect(mockUpdate.mock.calls[0]?.[1]).toBe('target');
  expect(mockCreate).not.toHaveBeenCalled();
});

it('clears a field the diver emptied, rather than leaving the old value', async () => {
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  // `notes` lives inside a collapsed §2.2 group, so it has to be opened first — and the
  // value has to actually be there before emptying it means anything.
  await openGroup(t, 'Notes & rating');
  expect(findTextInput(t, 'Notes')?.props?.value).toBe('Arch at 30 m');

  await typeInto(t, 'Notes', '');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // `null`, not absent and not `''`: absent means "don't touch" to the repository, which
  // would silently keep the note the diver just deleted.
  expect(writtenPatch().notes).toBeNull();
  expect(writtenPatch()).toHaveProperty('notes');
});

it('keeps a depth typed with a decimal comma, rather than clearing the one already there', async () => {
  // The whole chain, not just the schema (diveFormSchema.test.ts covers that): a Czech
  // device's `decimal-pad` types `,` for the separator, and this is what a diver correcting
  // 32.4 m to 32.6 m on that keypad actually produces. `Number('32,6')` is NaN, which the
  // coercion contract maps to null — so the patch carried `maxDepthM: null` and the save
  // ERASED a depth that was on screen a moment earlier.
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await typeInto(t, 'Max depth', '32,6');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  expect(writtenPatch()).toHaveProperty('maxDepthM', 32.6);
  // Stated separately, because `toHaveProperty(..., 32.6)` and "did not clear it" are two
  // different claims and it is the second one that cost a diver their reading.
  expect(writtenPatch().maxDepthM).not.toBeNull();
});

it('leaves a logged dive logged — status is not written on every save', async () => {
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await typeInto(t, 'Max depth', '28');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // `status: 'logged'` on every edit would be invisible on a logged dive, while quietly
  // touching a column no edit asked about.
  expect(writtenPatch()).not.toHaveProperty('status');
  expect(textIn(t).join(' ')).toContain('Edit dive');
});

it("opens both pickers on the dive's own date and time, not on today", async () => {
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', timeIn: '07:05' }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  // Read the way a diver writes a date (`formatDiveDate`), never the stored ISO string —
  // and it is the DIVE's date, which is what an unseeded picker (today, or "Not set") would
  // fail to be.
  expect(shownIn(t, 'Date')).toBe('16 Aug 2026');
  expect(shownIn(t, 'Time in')).toBe('07:05');
});

it("seeds the entry-time picker on the dive's own day, not on today", async () => {
  // What the field SHOWS and what its picker OPENS on are two different values, and only
  // the first was ever checked. `timeOfDayToLocalDate` has to put an `HH:MM` on some day so
  // the picker has a moment to open at, and it used to be today: on the two Sundays a year
  // the clocks move, that day has no 02:30 in it, `new Date(y, m, d, 2, 30)` normalises to
  // 03:30, and confirming the picker unchanged wrote the hour back changed (Android).
  //
  // Asserted on the seed's calendar day rather than by moving the clock: today is not
  // 2026-08-16, so a picker seeded from today fails this outright, in every zone and on
  // every day of the year. `datetime.dst.test.ts` covers the hour itself, in a forced zone
  // whose clocks actually move.
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', timeIn: '02:30' }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  const field = findPickerField(t, 'Time in');
  if (!field) throw new Error('no Time in field found');
  await fireEvent.press(field);
  const picker = (t.root ? t.root.queryAll((n) => n.type === 'RNDateTimePicker') : [])[0];
  if (!picker) throw new Error('the Time in field opened no picker');

  // The native side takes the seed as an epoch number on the `date` prop, not as the `Date`
  // the JS component is given — read back through `new Date(...)` and local getters, because
  // "which day did it open on" is a question about the diver's own calendar.
  const seed = new Date(picker.props.date as number);
  expect(seed.getFullYear()).toBe(2026);
  expect(seed.getMonth()).toBe(7);
  expect(seed.getDate()).toBe(16);
  // And it is still the dive's own time on that day, not merely the right day at midnight.
  expect(seed.getHours()).toBe(2);
  expect(seed.getMinutes()).toBe(30);
});

it('follows the date the diver just picked, rather than the one the dive was loaded with', async () => {
  // The seed is the form's LIVE date, not the stored one: a diver who corrects the date
  // before setting the entry time must get a picker that already knows the new day, or the
  // rewrite this fix closes simply moves to the corrected date.
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', timeIn: '02:30' }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await pickDate(t, '2026-03-08');

  const field = findPickerField(t, 'Time in');
  if (!field) throw new Error('no Time in field found');
  await fireEvent.press(field);
  const picker = (t.root ? t.root.queryAll((n) => n.type === 'RNDateTimePicker') : [])[0];
  if (!picker) throw new Error('the Time in field opened no picker');

  const seed = new Date(picker.props.date as number);
  expect(seed.getMonth()).toBe(2);
  expect(seed.getDate()).toBe(8);
});

it('marks nothing as carried in edit mode — a dive already holds its own values', async () => {
  stubLogbookFor(dive({ id: 'target', date: '2026-08-16', siteName: 'Blue Hole', buddy: 'Petr' }));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'People');

  // Both halves matter. The value IS seeded (this is the dive's own data)...
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
  expect(shownIn(t, 'Site')).toBe('Blue Hole');
  // ...but §0.6's chip means "this came from your LAST DIVE", which is not true of any
  // field here: the diver stored it.
  expect(isCarried(t, 'Buddy')).toBe(false);
  expect(isCarried(t, 'Site')).toBe(false);
});

it('sends an empty patch, and still returns to the list, when nothing was changed', async () => {
  const target = existing();
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // The strongest statement of the whole diff: a dive read into the form, parsed back out
  // by the schema and compared against itself must produce NOTHING. Any field that fails to
  // round-trip — a number reformatted, a null turned into '', the blank cylinder the form
  // always shows — shows up here as a key that should not exist.
  expect(writtenPatch()).toEqual({});
  await waitFor(() => expect(router.back).toHaveBeenCalled());
});

it('leaves a recorded cylinder alone when the diver never opens the cylinder group', async () => {
  const target = dive({ id: 'target', date: '2026-08-16', tanks: [tank({ sizeL: 12, startBar: 200, endBar: 50 })] });
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // `tanks` is the one field a diff cannot do with `===`, and the one the form rebuilds on
  // every render (it always shows a cylinder, recorded or not) — so an untouched cylinder
  // group is exactly where a whole-array rewrite would hide.
  expect(writtenPatch()).not.toHaveProperty('tanks');
});

it('writes a cylinder the diver actually changed', async () => {
  const target = dive({ id: 'target', date: '2026-08-16', tanks: [tank({ sizeL: 12 })] });
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Gas & cylinders');
  await openCylinder(t);
  // The stored 12 l reads as its chip (#44).
  expect(findChip(t, 'Size', SIZE_CHOICES.indexOf('12'))?.props?.accessibilityState?.selected).toBe(true);
  await typeInto(t, 'End pressure', '40');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // The other side of the test above: "never writes tanks" would pass that one and be
  // completely wrong. The whole cylinder goes, because `tanks` is one JSON column (§6) —
  // so the fields the diver did not touch have to survive the write.
  const tanks = writtenPatch().tanks as { sizeL?: number; endBar?: number }[] | undefined;
  expect(tanks).toHaveLength(1);
  expect(tanks?.[0]?.endBar).toBe(40);
  expect(tanks?.[0]?.sizeL).toBe(12);
});

it('seeds the form from a dive that only arrives after the first render', async () => {
  // `useDives()` answers asynchronously, so this is the ordinary case on a real device, not
  // an edge one: `defaultValues` is read once at construction, and edit mode built on it
  // alone would show a blank new-dive form over a real dive forever.
  //
  // The first render is stubbed the way the real hook actually behaves there — `resolved:
  // false`, no answer yet (M1f) — which is also the half this test used to model wrongly, as
  // an answered read holding no dives. Those are two different facts now, and the form draws
  // no fields at all for the first, so the seeding this test exists for has to survive the
  // fields MOUNTING late rather than merely being re-synced in place.
  stubDives({ resolved: false });
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  expect(findPickerField(t, 'Site')).toBeUndefined();

  stubLogbookFor(existing());
  await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);

  expect(shownIn(t, 'Site')).toBe('Blue Hole');
  expect(shownIn(t, 'Date')).toBe('16 Aug 2026');
});

/**
 * M1f, and the third face of the same defect `DiveDetailScreen` shows
 * as a sentence. Here it is thirty empty rows: on the renders before `useDives()` answers,
 * `target` is `null`, edit mode seeds from `blankFormValues()`, and the diver is shown a form
 * asserting that their dive has no site, no depth and no duration — then it corrects itself.
 * `target === null` meant "not read yet" and "no such dive" at once, and the form said the
 * second out loud while the first was true.
 *
 * So edit mode holds the frame — §0.6's way out and the heading, the two things that are true
 * before anything is read — and draws the fields only once there is an answer. What that
 * answer turns out to be is untouched: a dive that really is gone still gets today's blank
 * form and `missingDiveMessage` on save (the test above), because a save against a missing
 * dive refusing is the direction that must never loosen.
 */
describe('before the dives read has answered', () => {
  it('draws no fields over a dive it has not read yet', async () => {
    stubDives({ resolved: false });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    expect(findPickerField(t, 'Site')).toBeUndefined();
    expect(findTextInput(t, 'Max depth')).toBeUndefined();
    // Nor the control that would write them: there is nothing on screen for it to save, and
    // §1's "never block a save" is about a control that refuses, not about one that has no
    // form under it yet.
    expect(findSaveControl(t)).toBeUndefined();
  });

  it('still offers the way out while it waits', async () => {
    stubDives({ resolved: false });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    // §0.6: "A form with no visible way out was shipped once and only found by using the
    // app." A frame drawn while waiting is exactly the screen where that would recur.
    expect(findLeave(t)).toBeDefined();
  });

  it('does not name what it is while it does not know, and names it once it does', async () => {
    // Withheld, not dropped: "Edit dive" over a dive nobody has read would be a sentence said
    // before there is anything to say it about. It says nothing instead, exactly as
    // `DiveDetailScreen` does.
    stubDives({ resolved: false });
    const t = await render(<DiveFormScreen mode="edit" diveId="p1" />);
    expect(textIn(t).join(' ')).not.toContain('Edit dive');

    // The moment the dive arrives it is named.
    stubLogbookFor(dive({ id: 'p1', date: '2026-09-05' }));
    await t.rerender(<DiveFormScreen mode="edit" diveId="p1" />);
    expect(textIn(t).join(' ')).toContain('Edit dive');
  });

  it('does not make a NEW dive wait for a read it does not need', async () => {
    // Create mode's blank form is the honest one — there is no dive for it to be blank ABOUT
    // — and it is the app's most-used gesture (§2.2). Carry-over lands later through
    // `keepDirtyValues`, which is a fill, not the correction of a false statement. A gate
    // that forgot `mode === 'edit'` would delay every new dive behind a database read.
    stubDives({ resolved: false });
    const t = await render(<DiveFormScreen mode="create" />);
    expect(findPickerField(t, 'Site')).toBeDefined();
    expect(findSaveControl(t)).toBeDefined();
  });
});

/**
 * **The diver's gear on a new dive (#58)**: the last dive's items carry, but only the ones the
 * form offers — live and not retired — so a retired item stays behind with the members no item
 * answers to. What is read here is the save; the tiles' own behaviour is the block below.
 *
 * `useGearItems()` answers on its own schedule, before or after `useDives()`, and the seed has to
 * be taken again when it does (`SeedState.offeredKey`): a seed from before it had answered
 * offered nothing and carried nothing.
 */
describe('the diver’s gear on a new dive (#58)', () => {
  const lastDive = () =>
    dive({ date: '2026-08-16', gear: ['gear-reg', 'gear-old-torch', 3 as unknown as string, '<unknown id>'] });
  const owned = [
    gearItem('gear-reg', { type: 'regulator' }),
    gearItem('gear-old-torch', { retiredAt: '2026-08-01T00:00:00.000Z' }),
  ];

  it('carries the last dive’s items that are still in use, and nothing else', async () => {
    stubDives({ dives: [lastDive()] });
    stubGear(owned);
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0).gear).toEqual(['gear-reg']);
  });

  it('carries them once the gear list answers after the dives', async () => {
    // Review Focus 1's mechanism: the dives are read, the gear is not yet, so the first seed
    // offers nothing. The list answering is what has to re-seed the untouched form.
    stubDives({ dives: [lastDive()] });
    stubGear([], false);
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);

    stubGear(owned);
    await t.rerender(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0).gear).toEqual(['gear-reg']);
  });

  it('carries them when the gear list answers before the dives', async () => {
    stubDives({ resolved: false });
    stubGear(owned);
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);

    stubDives({ dives: [lastDive()] });
    await t.rerender(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0).gear).toEqual(['gear-reg']);
  });

  it('carries nothing for a diver who owns no gear', async () => {
    stubDives({ dives: [lastDive()] });
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0).gear).toEqual([]);
  });
});

/**
 * **The *My gear* tiles (#58, option B)**: one grid in type order between *Thickness* and
 * *Weights* — each tile the type's drawing and the item's label — with *Add item* last. The last
 * dive's items arrive chosen and wear #63's return mark; tapping one off is how a carried item is
 * cleared, and a tile put on is the diver's own and wears none. A retired item the dive already
 * holds is drawn first, chosen, captioned *retired*; every member no item answers to is kept.
 */
describe('the My gear tiles (#58)', () => {
  const reg = gearItem('gear-reg', { type: 'regulator', name: 'Apeks XTX50' });
  const computer = gearItem('gear-computer', { type: 'computer', name: 'Perdix' });
  const torch = gearItem('gear-torch', { type: 'torch', name: 'Big torch' });
  const oldTorch = gearItem('gear-old-torch', { type: 'torch', name: 'Old torch', retiredAt: '2026-08-01T00:00:00.000Z' });
  const owned = [torch, oldTorch, computer, reg];

  /** The last dive took the regulator, the computer and the torch since retired. */
  const lastDive = () => dive({ date: '2026-08-16', gear: ['gear-reg', 'gear-computer', 'gear-old-torch'] });

  /** The tiles, one host node each — not deduplicated by label, so two items with one name are two. */
  function gearTiles(t: RenderResult) {
    return (t.root ? t.root.queryAll((n) => typeof n.type === 'string' && n.props?.accessibilityRole === 'checkbox') : []).filter(
      (n) => String(n.props?.accessibilityLabel ?? '').startsWith('My gear: '),
    );
  }

  function gearWords(t: RenderResult): string[] {
    return gearTiles(t).map((n) => String(n.props.accessibilityLabel).slice('My gear: '.length));
  }

  function gearTile(t: RenderResult, word: string) {
    const tile = gearTiles(t).find((n) => n.props.accessibilityLabel === `My gear: ${word}`);
    if (!tile) throw new Error(`no ${word} tile under My gear`);
    return tile;
  }

  function checkedGear(t: RenderResult): string[] {
    return gearTiles(t)
      .filter((n) => n.props.accessibilityState?.checked === true)
      .map((n) => String(n.props.accessibilityLabel).slice('My gear: '.length));
  }

  /** Whether a tile wears the return mark in its corner. */
  function gearMarked(t: RenderResult, word: string): boolean {
    return symbolsInside(gearTile(t, word)).some((n) => n.props.name === 'return');
  }

  async function pressGear(t: RenderResult, word: string) {
    await fireEvent.press(gearTile(t, word));
  }

  function addItemTile(t: RenderResult) {
    return findButton(t, 'My gear: Add item');
  }

  /** The token the form's last `openNewGearItem` pushed `/gear/new` with. */
  function pushedToken(): string {
    const calls = (router.push as jest.Mock).mock.calls;
    const target = calls[calls.length - 1]?.[0] as { pathname?: string; params?: { token?: string } } | undefined;
    if (target?.pathname !== '/gear/new' || target.params?.token === undefined) throw new Error('no item page pushed');
    return target.params.token;
  }

  describe('carried from the last dive', () => {
    it('draws the items in type order, the last dive’s chosen and marked, and never a retired one', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      expect(gearWords(t)).toEqual(['Apeks XTX50', 'Perdix', 'Big torch']);
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(true);
      expect(gearMarked(t, 'Perdix')).toBe(true);
      expect(gearMarked(t, 'Big torch')).toBe(false);
      // The carried row's words, on the tile whose press clears it.
      expect(gearTile(t, 'Perdix').props.accessibilityHint).toBe('Clear carried Perdix');
      expect(textIn(t)).toContain('what you dived with');
    });

    it('sits between Thickness and Weights, the type’s drawing over each word', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      const said = textIn(t);
      expect(said.indexOf('Suit thickness')).toBeLessThan(said.indexOf('My gear'));
      expect(said.indexOf('My gear')).toBeLessThan(said.indexOf('Apeks XTX50'));
      expect(said.indexOf('Big torch')).toBeLessThan(said.indexOf('Weights'));
      // A drawing per tile, and no symbol but the carried mark.
      for (const word of ['Apeks XTX50', 'Perdix', 'Big torch']) {
        expect(gearTile(t, word).queryAll((n) => n.type === 'RNSVGSvgView').length).toBeGreaterThan(0);
      }
      expect(unexpectedGraphics(t, 'light')).toHaveLength(0);
    });

    it('clears a carried item and its mark when its tile is tapped off, the others keeping theirs', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Apeks XTX50');
      expect(checkedGear(t)).toEqual(['Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(false);
      expect(gearMarked(t, 'Perdix')).toBe(true);
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).gear).toEqual(['gear-computer']);
    });

    it('does not mark a tile the diver puts on, nor take the marks off the carried ones', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Big torch');
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix', 'Big torch']);
      expect(gearMarked(t, 'Big torch')).toBe(false);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(true);
      expect(gearMarked(t, 'Perdix')).toBe(true);
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).gear).toEqual(['gear-reg', 'gear-computer', 'gear-torch']);
    });

    it('counts carried gear for the Carried from caption, until the last carried mark goes', async () => {
      // A last dive that carried its gear and nothing else: the marks are on the tiles, so the
      // caption explains them — and leaves with the last one.
      stubDives({ dives: [dive({ date: '2026-08-16', gear: ['gear-reg', 'gear-computer'] })] });
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      expect(captionIn(t)).toBe('Carried from your last dive — clear any of them');

      await pressGear(t, 'Apeks XTX50');
      expect(captionIn(t)).toBeDefined();
      await pressGear(t, 'Perdix');
      expect(captionIn(t)).toBeUndefined();
      // Put back on, it is the diver's own now: the carried list was dealt with.
      await pressGear(t, 'Perdix');
      expect(gearMarked(t, 'Perdix')).toBe(false);
      expect(captionIn(t)).toBeUndefined();
    });

    // The owner's call on ruling R8 (2026-12-01): a carried tile behaves as #63's Training and every
    // carried row do — once the diver has pressed it, either way, its mark is gone for this form.
    it('a carried tile pressed off and on again stays unmarked, the others keeping theirs', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Apeks XTX50');
      await pressGear(t, 'Apeks XTX50');
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(false);
      expect(gearTile(t, 'Apeks XTX50').props.accessibilityHint).not.toBe('Clear carried Apeks XTX50');
      expect(gearMarked(t, 'Perdix')).toBe(true);
      expect(captionIn(t)).toBeDefined();
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).gear).toEqual(['gear-reg', 'gear-computer']);
    });

    it('drops the Carried from caption once every carried tile was pressed, though all are chosen again', async () => {
      stubDives({ dives: [dive({ date: '2026-08-16', gear: ['gear-reg', 'gear-computer'] })] });
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Apeks XTX50');
      await pressGear(t, 'Apeks XTX50');
      expect(captionIn(t)).toBeDefined();
      await pressGear(t, 'Perdix');
      await pressGear(t, 'Perdix');
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(false);
      expect(gearMarked(t, 'Perdix')).toBe(false);
      expect(captionIn(t)).toBeUndefined();
    });

    it('keeps a pressed carried tile unmarked across the re-seed a changed gear list brings', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      await pressGear(t, 'Apeks XTX50');
      await pressGear(t, 'Apeks XTX50');

      // A new item changes what the form offers, which re-seeds it (`SeedState.offeredKey`).
      stubGear([...owned, gearItem('gear-smb', { type: 'other', name: 'SMB' })]);
      await t.rerender(<DiveFormScreen mode="create" />);
      expect(gearWords(t)).toContain('SMB');
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(false);
      expect(gearMarked(t, 'Perdix')).toBe(true);
      expect(captionIn(t)).toBeDefined();
    });

    it('says nothing about carry-over for a gear list that carried no item', async () => {
      // `[]` carries on every dive (§6: never null), and a list of items the diver retired carries
      // none of them: neither puts a mark on a tile, so neither may keep the caption up.
      stubDives({ dives: [dive({ date: '2026-08-16', gear: ['gear-old-torch'] })] });
      stubGear(owned);
      const retiredOnly = await render(<DiveFormScreen mode="create" />);
      expect(captionIn(retiredOnly)).toBeUndefined();

      stubDives({ dives: [dive({ date: '2026-08-16' })] });
      const none = await render(<DiveFormScreen mode="create" />);
      expect(captionIn(none)).toBeUndefined();
    });

    it('marks them once the gear list answers after the dives (Review Focus 1)', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear([], false);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      expect(gearTiles(t)).toHaveLength(0);
      // Nothing claims the diver owns no gear before the list has said so.
      expect(findButton(t, '+ Add your gear')).toBeUndefined();

      stubGear(owned);
      await t.rerender(<DiveFormScreen mode="create" />);
      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(true);
      expect(gearMarked(t, 'Perdix')).toBe(true);
      expect(captionIn(t)).toBeDefined();
    });

    it('keeps what the diver typed, unmarked, when the gear list answers after it', async () => {
      // The re-seed the gear list triggers re-seeds an untouched form only (`keepDirtyValues`),
      // and a field the diver typed over is never re-marked (`SeedState.typed`).
      stubDives({ dives: [dive({ date: '2026-08-16', weightsKg: 6, gear: ['gear-reg'] })] });
      stubGear([], false);
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      expect(isCarried(t, 'Weights')).toBe(true);
      await typeInto(t, 'Weights', '8');
      await typeInto(t, 'Max depth', '30');

      stubGear(owned);
      await t.rerender(<DiveFormScreen mode="create" />);
      expect(findTextInput(t, 'Weights')?.props?.value).toBe('8');
      expect(isCarried(t, 'Weights')).toBe(false);
      expect(findTextInput(t, 'Max depth')?.props?.value).toBe('30');
      // ...while the gear the list brought carries, marked.
      expect(checkedGear(t)).toEqual(['Apeks XTX50']);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(true);
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0)).toMatchObject({ weightsKg: 8, maxDepthM: 30, gear: ['gear-reg'] });
    });
  });

  it('toggles two items with one name independently (Review Focus 2)', async () => {
    // Two unnamed torches read *Torch* and *Torch*: the tiles are told apart by id, not by word.
    const first = gearItem('torch-a', { createdAt: '2026-08-01T00:00:00.000Z' });
    const second = gearItem('torch-b', { createdAt: '2026-08-02T00:00:00.000Z' });
    stubReturningDiver();
    stubGear([second, first]);
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Equipment');
    const checked = () => gearTiles(t).map((n) => n.props.accessibilityState?.checked === true);

    expect(gearWords(t)).toEqual(['Torch', 'Torch']);
    await fireEvent.press(gearTiles(t)[0]!);
    expect(checked()).toEqual([true, false]);
    await fireEvent.press(gearTiles(t)[1]!);
    expect(checked()).toEqual([true, true]);
    await fireEvent.press(gearTiles(t)[0]!);
    expect(checked()).toEqual([false, true]);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0).gear).toEqual(['torch-b']);
  });

  describe('editing a dive that holds a retired item and members no item answers to (Review Focus 3)', () => {
    /** Cast: the domain types say a list holds strings, and the network does not care. */
    const target = () =>
      dive({
        id: 'target',
        date: '2026-08-16',
        gear: ['gear-old-torch', 3, null, '', '<unknown id>'],
      } as unknown as Parameters<typeof dive>[0]);

    it('draws the retired item first, chosen and captioned retired, with no carried mark anywhere', async () => {
      const styles = makeStyles('light');
      stubLogbookFor(target());
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Equipment');

      expect(gearWords(t)).toEqual(['Old torch, retired', 'Apeks XTX50', 'Perdix', 'Big torch']);
      expect(checkedGear(t)).toEqual(['Old torch, retired']);
      const caption = gearTile(t, 'Old torch, retired').queryAll((n) => n.type === 'Text' && wears(n, styles.formTileNote));
      expect(caption.flatMap((n) => n.children)).toEqual(['retired']);
      for (const word of gearWords(t)) expect(gearMarked(t, word)).toBe(false);
    });

    it('keeps every member when another tile is put on', async () => {
      stubLogbookFor(target());
      stubGear(owned);
      mockUpdate.mockResolvedValue(target());
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Big torch');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().gear).toEqual(['gear-old-torch', 'gear-torch', 3, null, '', '<unknown id>']);
    });

    it('takes off only the retired item when its tile is tapped, and offers it no more', async () => {
      stubLogbookFor(target());
      stubGear(owned);
      mockUpdate.mockResolvedValue(target());
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Equipment');

      await pressGear(t, 'Old torch, retired');
      expect(gearWords(t)).toEqual(['Apeks XTX50', 'Perdix', 'Big torch']);
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().gear).toEqual([3, null, '', '<unknown id>']);
    });
  });

  describe('the group', () => {
    it('opens on a dive holding an item, and stays shut over a list that names none', async () => {
      stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
      stubGear(owned);
      stubLogbookFor(dive({ id: 'target', date: '2026-08-16', gear: ['gear-reg'] }));
      const holding = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(expandedGroups(holding)).toContain('Equipment');

      stubLogbookFor(
        dive({ id: 'target', date: '2026-08-16', gear: [3, '<unknown id>'] } as unknown as Parameters<typeof dive>[0]),
      );
      const unresolved = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(expandedGroups(unresolved)).not.toContain('Equipment');
    });
  });

  describe('a gear list that could not be read', () => {
    it('says so, offers nothing to add, and saves the dive’s list exactly as it was', async () => {
      // A failed read answers with no items, which is not "you own none": telling this diver to add
      // their gear would invite a second copy of every item, beside a dive that holds them.
      const target = dive({
        id: 'target',
        date: '2026-08-16',
        gear: ['gear-reg', 3, '<unknown id>'],
      } as unknown as Parameters<typeof dive>[0]);
      stubLogbookFor(target);
      stubGear([], true, new Error('disk I/O error'));
      mockUpdate.mockResolvedValue(target);
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Equipment');

      expect(textIn(t)).toContain('My gear');
      expect(textIn(t)).toContain("Couldn't load your gear. Try again.");
      expect(textIn(t)).not.toContain('Your own regulator, computer, torch … Add them once, then tick what went on each dive.');
      expect(findButton(t, '+ Add your gear')).toBeUndefined();
      expect(addItemTile(t)).toBeUndefined();
      expect(gearTiles(t)).toHaveLength(0);

      await typeInto(t, 'Max depth', '28');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch()).toHaveProperty('maxDepthM', 28);
      expect(writtenPatch()).not.toHaveProperty('gear');
    });
  });

  describe('adding an item', () => {
    it('says what the tiles would be and offers + Add your gear to a diver with none', async () => {
      stubReturningDiver();
      // A retired item the dive does not hold is no tile, so it does not count as gear to show.
      stubGear([oldTorch]);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');

      expect(gearTiles(t)).toHaveLength(0);
      expect(addItemTile(t)).toBeUndefined();
      expect(textIn(t)).toContain('Your own regulator, computer, torch … Add them once, then tick what went on each dive.');
      const pill = findButton(t, '+ Add your gear');
      if (!pill) throw new Error('no + Add your gear');
      await fireEvent.press(pill);
      expect(router.push).toHaveBeenCalledWith({ pathname: '/gear/new', params: { token: pushedToken() } });
    });

    it('opens the item page from Add item and chooses the new item, unmarked, when it is added', async () => {
      stubDives({ dives: [lastDive()] });
      stubGear(owned);
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      const add = addItemTile(t);
      if (!add) throw new Error('no Add item tile');
      expect(textIn(t)).toContain('Add item');

      await fireEvent.press(add);
      const token = pushedToken();
      expect(router.push).toHaveBeenCalledTimes(1);
      // The page adds the item and hands its id back; the list then answers with it.
      await act(async () => completeGearPick(token, 'gear-new'));
      stubGear([...owned, gearItem('gear-new', { type: 'other', name: 'SMB' })]);
      await t.rerender(<DiveFormScreen mode="create" />);

      expect(checkedGear(t)).toEqual(['Apeks XTX50', 'Perdix', 'SMB']);
      expect(gearMarked(t, 'SMB')).toBe(false);
      expect(gearMarked(t, 'Apeks XTX50')).toBe(true);
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).gear).toEqual(['gear-reg', 'gear-computer', 'gear-new']);
    });

    it('opens one page for a double tap, and another once the form is back', async () => {
      stubReturningDiver();
      stubGear(owned);
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Equipment');
      await fireEvent.press(addItemTile(t)!);
      await fireEvent.press(addItemTile(t)!);
      expect(router.push).toHaveBeenCalledTimes(1);

      await regainFocus();
      await fireEvent.press(addItemTile(t)!);
      expect(router.push).toHaveBeenCalledTimes(2);
    });
  });
});

it('writes nothing, and says so, when the dive being edited cannot be found', async () => {
  const t = await render(<DiveFormScreen mode="edit" diveId="gone" />);
  await pressSave(t);

  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't find that dive"));
  expect(mockUpdate).not.toHaveBeenCalled();
  // The failure that matters most: falling back to `createDive` would duplicate the dive on
  // every device that still has it, and again on every retry.
  expect(mockCreate).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
});

it('tells the diver when an edit fails to save, instead of pretending it worked', async () => {
  stubLogbookFor(existing());
  mockUpdate.mockRejectedValue(new Error('disk full'));
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await typeInto(t, 'Max depth', '28');
  await pressSave(t);

  await waitFor(() => expect(textIn(t).join(' ').toLowerCase()).toContain("couldn't"));
  expect(router.back).not.toHaveBeenCalled();
  // §1 cuts both ways: what the diver typed survives a failed write.
  expect(findTextInput(t, 'Max depth')?.props?.value).toBe('28');
});

// --- Amendment D: the form had no visible way out at all ---

/** The form's exit control, by the label that says what it does. Deliberately checked
 * against `findSaveControl(t)` in the test below, because the one thing this control must
 * never be mistaken for is the primary action. */
const findLeave = (t: RenderResult) => findButton(t, 'Leave without saving');

it('offers a visible way out of a new dive, which saves nothing', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const leave = findLeave(t);
  expect(leave).toBeDefined();
  // Visible text, not only an accessibility label: swipe-back already existed and was
  // invisible, which is the entire defect this fixes.
  expect(textIn(t).join(' ')).toContain('Cancel');

  await fireEvent.press(leave!);
  expect(mockCreate).not.toHaveBeenCalled();
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalled();
});

it('offers the same way out of an edit, and writes nothing on the way', async () => {
  stubLogbookFor(existing());
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await typeInto(t, 'Max depth', '28');

  const leave = findLeave(t);
  expect(leave).toBeDefined();
  await fireEvent.press(leave!);
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(router.back).toHaveBeenCalled();
});

it('gives the way out the wayfinding treatment, never the primary action one', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const styles = makeStyles('light');
  const leaveStyle = [findLeave(t)?.props?.style].flat(5);
  const saveStyle = [findSaveControl(t)?.props?.style].flat(5);

  // §0.5/§0.6: the same mono, muted, 48 dp control DiveDetailScreen's `‹ Dives` uses — and
  // emphatically not `action`, the app's one filled-ink button, which the save control
  // beside it does carry.
  expect(leaveStyle).toContain(styles.formBack);
  expect(leaveStyle).not.toContain(styles.action);
  expect(saveStyle).toContain(styles.action);
  expect(styles.formBack.minHeight).toBe(48);
});

// --- Amendment E: the blocking-field message was shaped like an empty text input ---

it('shows a blocking field message as a line of text, not as a second empty field', async () => {
  nonCanonicalSource();
  const t = await render(<DiveFormScreen mode="create" />);
  await pressSave(t);
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Enter a real date'));

  const message = textNodesOf(t).find((n) => String(n.children[0] ?? '').includes('Enter a real date'));
  const container = [message?.parent?.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  const box = Object.assign({}, ...container) as {
    borderWidth?: number;
    borderTopWidth?: number;
    backgroundColor?: string;
    minHeight?: number;
  };
  const styles = makeStyles('light');

  // Nothing that makes a field a field. Directly beneath one, this used to carry
  // `noticeBanner`'s border, `surface` fill and 12 px radius at the same width — the same
  // object one row down, which is why it read as a second empty field rather than as a
  // sentence about the first.
  //
  // The three properties it must not have are the same three, but §0.6's design pass moved
  // where they live: a field is a ROW now, not a box, so the border it must not draw is the
  // row's own top hairline, the fill is the one a FOCUSED row draws, and the height is the
  // row's 48 dp floor. A message that grew any of them would be a row of the form again.
  expect(box.borderWidth ?? 0).toBe(0);
  expect(box.borderTopWidth ?? 0).toBe(0);
  expect(box.backgroundColor).toBeUndefined();
  expect(box.minHeight ?? 0).toBe(0);
  // ...and a real field does have all three, so the difference above is a real one rather
  // than the whole form having quietly lost its rows.
  expect(styles.formField.borderTopWidth).toBeGreaterThan(0);
  expect(styles.formFieldCardFocused.backgroundColor).toBeDefined();
  expect(styles.formField.minHeight).toBe(48);
  // Weight and size are the lever §0.1 leaves (no red): smaller than the input's own text,
  // and muted rather than full ink. §0.6 adds one more — "muted, **trailing**, under the row
  // it belongs to" — so it lands in the value's column rather than under the label, which
  // names the field and is not what went wrong.
  const text = [message?.props?.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  const ink = Object.assign({}, ...text) as { fontSize?: number; color?: string; textAlign?: string };
  // `fontSize` types as optional on the shared `rowValueSans` this style is built from, so
  // it is pinned present before being compared — an `undefined` slipping through as `NaN`
  // would make the comparison below meaningless rather than red.
  const inputSize = styles.formFieldInput.fontSize;
  expect(inputSize).toBeDefined();
  expect(ink.fontSize).toBeLessThan(inputSize ?? 0);
  expect(ink.color).toBe(styles.formFieldLabel.color);
  expect(ink.textAlign).toBe('right');
});

// --- The form has no status (#40) ---
//
// The Logged/Planned control, its plan headings and its "Save plan" label are gone: every save
// is a dive being logged, and what a dive is still missing is read off its fields.

/** The one View carrying a given `makeStyles` entry, so a test can ask what is INSIDE it. */
function regionWith(t: RenderResult, style: object) {
  return (t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).filter(Boolean).includes(style)) : [])[0];
}

it('the form has no status control', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const styles = makeStyles('light');

  // Neither the switch nor anything labelled for it, and none of the words it wore.
  expect(
    (t.root ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '') === 'Planned dive') : []),
  ).toHaveLength(0);
  expect(textIn(t).join(' ')).not.toContain('Planned');
  expect(textIn(t).join(' ')).not.toContain('Logged');
  // The header row is the heading alone.
  const header = regionWith(t, styles.formHeadingRow);
  expect(header).toBeDefined();
  expect(header?.queryAll((n) => n.props?.accessibilityRole === 'switch')).toHaveLength(0);
  expect(header?.queryAll((n) => n.type === 'Text').flatMap((n) => n.children)).toContain('New dive');
});

it('reads New dive / Edit dive and Save dive, never a plan', async () => {
  const create = await render(<DiveFormScreen mode="create" />);
  expect(textIn(create).join(' ')).toContain('New dive');
  expect(textIn(create).join(' ')).not.toContain('plan');
  expect(findSaveControl(create)?.props?.accessibilityLabel).toBe('Save dive');
  await create.unmount();

  // An older build's plan is just a dive here: its heading and button say so.
  stubLogbookFor(dive({ id: 'p1', date: '2026-09-05' }));
  const edit = await render(<DiveFormScreen mode="edit" diveId="p1" />);
  expect(textIn(edit).join(' ')).toContain('Edit dive');
  expect(textIn(edit).join(' ')).not.toContain('Edit plan');
  expect(textIn(edit).join(' ')).not.toContain('Complete dive');
  expect(findSaveControl(edit)?.props?.accessibilityLabel).toBe('Save dive');
});

it('creates a dive without naming a status — the db default logs it', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickDate(t, '2026-08-16');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  expect(mockCreate.mock.calls[0]?.[1]).not.toHaveProperty('status');
});

it('carries from the newest past dive even when a future-dated one sorts first', async () => {
  stubDives({
    dives: [
      dive({ id: 'p', date: '2099-09-05', buddy: 'Nobody' }),
      dive({ id: 'l', date: '2026-08-16', buddy: 'Petra' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petra');
});

it('never names status in an edit patch, which carries only what the diver changed', async () => {
  const fixed = dive({ id: 'p1', date: '2026-09-05', siteName: 'Sifra' });
  stubLogbookFor(fixed);
  mockUpdate.mockResolvedValue(fixed);
  const t = await render(<DiveFormScreen mode="edit" diveId="p1" />);
  await pickPlace(t, 'Site', { id: 'site-silfra', name: 'Silfra' });
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  // Status is not a form field; `updateDive` writes `'logged'` itself (db/dives.test.ts).
  expect(writtenPatch()).not.toHaveProperty('status');
  expect(writtenPatch().siteName).toBe('Silfra');
});

// --- DESIGN.md §3's unit setting on the form (m/ft · bar/psi · °C/°F · kg/lb) ---
//
// The form is the one screen where getting this half-right is a data bug rather than a
// display one: a field labelled `ft` holding a figure in metres would be written to a
// metres column on the next save. So these cover the whole loop — what the suffix says,
// what the field is seeded with, and what reaches the repository — rather than the label
// alone.
describe('the unit setting', () => {
  const imperial = () => mockUseUnitSystem.mockReturnValue('imperial');

  /** A field's unit suffix, as `unitSuffixOf` reads it — with the diver in an empty row, since at
   * rest it reads *Not set* (#5). */
  const unitOf = unitSuffixOf;

  it('labels every unit-bearing field in the chosen system', async () => {
    imperial();
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Times & depth');
    await openGroup(t, 'Conditions');
    await openGroup(t, 'Gas & cylinders');
    await openGroup(t, 'Equipment');
    // #44: the typed size and working pressure are *Other*'s rows, and O₂ is Nitrox's figure.
    await revealCylinderRows(t, 'Material');
    await pressChip(t, 'Gas', GAS_KINDS.indexOf('nitrox'));

    expect(await unitOf(t, 'Max depth')).toBe('ft');
    expect(await unitOf(t, 'Avg depth')).toBe('ft');
    expect(await unitOf(t, 'Visibility distance')).toBe('ft');
    expect(await unitOf(t, 'Water temp')).toBe('°F');
    expect(await unitOf(t, 'Air temp')).toBe('°F');
    expect(await unitOf(t, 'Working pressure')).toBe('psi');
    // The pressure row says its unit once, after the second slot.
    expect(pressureRowUnit(t)).toBe('psi');
    expect(await unitOf(t, 'Weights')).toBe('lb');

    // The four that have no pair (format/units.ts) must NOT move: minutes are minutes,
    // a cylinder's litres are water capacity rather than the cubic feet of free gas an
    // imperial cylinder is named for, a suit's neoprene is stated in millimetres on every
    // label ever printed, and a gas fraction is a percentage in any system.
    expect(await unitOf(t, 'Duration')).toBe('min');
    expect(await unitOf(t, 'Size')).toBe('l');
    expect(await unitOf(t, 'Suit thickness')).toBe('mm');
    expect(await unitOf(t, O2_LABEL)).toBe('%');
  });

  it('labels them in metric for a metric diver', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Conditions');
    expect(await unitOf(t, 'Max depth')).toBe('m');
    expect(await unitOf(t, 'Water temp')).toBe('°C');
  });

  it('seeds an edited dive with the figures the diver reads, not the metres it stores', async () => {
    imperial();
    const target = dive({ id: 'target', date: '2026-08-16', maxDepthM: 24.6, weightsKg: 6.5 });
    stubLogbookFor(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Equipment');

    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('81');
    expect(findTextInput(t, 'Weights')?.props?.value).toBe('14');
  });

  it('writes SI whatever the diver typed in', async () => {
    imperial();
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await typeInto(t, 'Max depth', '81');
    await pressSave(t);

    // 81 ft x 0.3048 m/ft, exactly — the column is metres and stays metres (§6).
    expect(writtenInput().maxDepthM).toBeCloseTo(24.6888, 10);
  });

  // The defect `storedValueFor` exists for, reached through the real screen rather than
  // through the function alone: an imperial diver who opens a dive to fix a typo must not
  // have its stored depth quietly re-quantised to the nearest foot on the way out.
  it('writes nothing for a figure the imperial diver only looked at', async () => {
    imperial();
    const target = dive({ id: 'target', date: '2026-08-16', siteName: 'Blue Hole', maxDepthM: 24.6 });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await pickPlace(t, 'Site', { id: 'site-blue-ii', name: 'Blue Hole II' });
    await pressSave(t);

    expect(writtenPatch()).toEqual({ siteName: 'Blue Hole II', siteId: 'site-blue-ii' });
    expect(Object.keys(writtenPatch())).not.toContain('maxDepthM');
  });

  it('writes the depth in SI once the imperial diver actually changes it', async () => {
    imperial();
    const target = dive({ id: 'target', date: '2026-08-16', maxDepthM: 24.6 });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await typeInto(t, 'Max depth', '82');
    await pressSave(t);

    expect(Object.keys(writtenPatch())).toEqual(['maxDepthM']);
    expect(writtenPatch().maxDepthM).toBeCloseTo(24.9936, 10);
  });

  // `useUnitSystem` resolves asynchronously exactly as `useDives` does, so the first render
  // always sees the metric default. Without `units` in the reseed gate an imperial diver's
  // form would seed metres under `ft` labels and never correct itself.
  it('reseeds when the preference arrives after the first render', async () => {
    const target = dive({ id: 'target', date: '2026-08-16', maxDepthM: 24.6 });
    stubLogbookFor(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('24.6');

    imperial();
    await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);
    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('81');
    expect(await unitOf(t, 'Max depth')).toBe('ft');
  });
});

// --- §2.3: autocomplete from the diver's own history ---
//
// The list itself is FormField.test.tsx's, and the ranking is suggest.test.ts's. What is
// this screen's, and is tested here, is the wiring: which fields get a list — buddy and guide,
// since issue #19 moved site and centre to the picker — which dives it is drawn from, and — the
// correctness half — that §6's `site_id` + `site_name` snapshot pair moves together.

/** Focuses a field the way a diver does, which is what draws its list (§0.6: the list
 * belongs under the FOCUSED row). `fireEvent(input, 'focus')` rather than a prop, so a
 * field wired to a condition it could never satisfy fails here instead of passing. */
async function focusField(t: RenderResult, label: string) {
  const input = findTextInput(t, label);
  if (!input) throw new Error(`no field labelled ${label}`);
  await fireEvent(input, 'focus');
  return input;
}

/** What one field is currently offering, in the order it offers it — read off the
 * `` `Fill ${label} with ${value}` `` label FormField gives each row, so this sees exactly
 * what a screen reader would and can tell one field's list from another's. */
function suggestionsUnder(t: RenderResult, label: string): string[] {
  const prefix = `Fill ${label} with `;
  return buttonsOf(t)
    .map((n) => String(n.props?.accessibilityLabel ?? ''))
    .filter((announced) => announced.startsWith(prefix))
    .map((announced) => announced.slice(prefix.length));
}

async function pickSuggestion(t: RenderResult, label: string, value: string) {
  const row = buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '') === `Fill ${label} with ${value}`);
  if (!row) throw new Error(`no suggestion offering ${value} under ${label}`);
  await fireEvent.press(row);
}

/** A two-dive logbook whose older dive holds a different value in every autocompleting
 * field, so each field can be asked for a value only IT could supply — a screen that
 * suggested from one column for every field would fail on the value, not just on a count. */
const historyOfTwo = () => [
  dive({ date: '2026-08-20', siteName: 'Silfra', centerName: 'Dive.is', buddy: 'Petr', guide: 'Jana', title: 'Best dive yet', notes: 'Arch at 30 m' }),
  dive({ date: '2026-08-10', siteName: 'Blue Hole', centerName: 'Aqua Divers', buddy: 'Anna', guide: 'Karel' }),
];

// §2.3's other two fields keep the inline list under the row (issue #19 moved only site and
// centre to a page), each from its own column.
it('buddy and guide still suggest from history inline', async () => {
  stubDives({ dives: historyOfTwo() });
  const t = await render(<DiveFormScreen mode="create" />);

  await openGroup(t, 'People');
  await focusField(t, 'Buddy');
  await typeInto(t, 'Buddy', 'ann');
  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Anna']);

  await focusField(t, 'Guide');
  await typeInto(t, 'Guide', 'kar');
  expect(suggestionsUnder(t, 'Guide')).toEqual(['Karel']);
});

// --- 2026-11-14: the design canvas's suggestion row, and a return key that walks the form ---

// The canvas draws each suggestion with what the diver has done with it beneath it, under a
// "YOUR BUDDIES · n" header. The words are display.test.ts's and the counting suggest.test.ts's;
// what is this screen's is that every row gets its own history, read from the same dives the
// list itself is drawn from.
it('draws what the diver has done with each suggested buddy', async () => {
  stubDives({
    dives: [
      dive({ date: '2026-08-20', buddy: 'Petr' }),
      dive({ date: '2026-08-12', buddy: 'Anna' }),
      dive({ date: '2026-08-10', buddy: 'Anna' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  await focusField(t, 'Buddy');
  await typeInto(t, 'Buddy', 'ann');

  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Anna']);
  expect(textIn(t)).toContain('Your buddies · 1');
  expect(textIn(t)).toContain(`2 dives · last ${formatDiveDay('2026-08-12')}`);
});

// Found on a phone: the return key closed the keyboard, so walking down the form meant
// re-opening it on every row. It reads "next" now and lands in the next text field on screen —
// Buddy to Guide here — through react-hook-form's own focus, which is the input instance the
// field handed over.
it('gives a name field a return key that walks to the next field on screen', async () => {
  stubDives({ dives: historyOfTwo() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  const buddy = findTextInput(t, 'Buddy');
  if (!buddy) throw new Error('no Buddy field');
  expect(buddy.props.returnKeyType).toBe('next');

  // The test double's `focus` is one spy on the class every input shares; `contexts` records the
  // instance each call was made on, and an input instance carries its own props.
  const focus = (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
  const before = focus.mock.calls.length;
  await act(() => buddy.props.onSubmitEditing());
  // react-hook-form's `setFocus` focuses on the next tick (a `setTimeout` inside it), so wait.
  await waitFor(() => expect(focus.mock.calls.length).toBe(before + 1));
  const focused = focus.mock.contexts.at(-1) as { props?: { accessibilityLabel?: string } } | undefined;
  expect(focused?.props?.accessibilityLabel).toBe('Guide, carried');
});

// Notes is a paragraph, so its return key is a new line, never a step.
it('leaves the notes return key writing a new line', async () => {
  stubDives({ dives: historyOfTwo() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Notes & rating');
  expect(findTextInput(t, 'Notes')?.props.returnKeyType).toBeUndefined();
});

// The other half of the same rule: §2.3 names four fields, and title and notes are prose a
// diver wrote about one dive rather than names they reuse. `Max depth` stands for the
// numeric fields, which have nothing to autocomplete from at all.
//
// **What this can and cannot fail on.** Stated because the obvious reading is wrong twice
// over, and both readings were checked by mutation rather than reasoned about.
//
// A row draws a list only when BOTH gates open: `asInlineSuggestedField(name)` names it one of
// the two §2.3 fields still suggested under their own row, and its call site passed `history`. So this cannot catch a screen that handed
// every `ControlledTextField` a list (the name still decides), and it cannot catch `title`
// being added to `SUGGESTED_FIELDS` either — that mutation was run, and this test stayed
// green, because the `Title` call site passes no `history` for the new membership to act on.
// No single edit reaches it.
//
// The half that IS single-edit falsifiable lives with the decision: `suggest.test.ts`'s
// `covers exactly the four fields, and not the prose ones` fails the moment `title` or
// `notes` joins that list, and `PAIRED_ID_FIELD`'s `Record` makes the same edit a build
// error. What this test adds is the end-to-end statement that the wiring agrees with the
// list — that no row outside those four was handed the other gate's key — which is the
// claim a reader of this screen actually wants checked.
it('offers nothing to the fields §2.3 does not name', async () => {
  stubDives({ dives: historyOfTwo() });
  const t = await render(<DiveFormScreen mode="create" />);

  await focusField(t, 'Max depth');
  expect(suggestionsUnder(t, 'Max depth')).toEqual([]);

  await openGroup(t, 'Notes & rating');
  await focusField(t, 'Title');
  await typeInto(t, 'Title', 'best');
  expect(suggestionsUnder(t, 'Title')).toEqual([]);

  await focusField(t, 'Notes');
  await typeInto(t, 'Notes', 'arch');
  expect(suggestionsUnder(t, 'Notes')).toEqual([]);
});

// §6's pair in an edit, both ways at once: a pick writes the new site's id beside its name, and
// clearing the centre writes its two halves as a real `null` — not absent, which means "don't
// touch" to the repository (db/dives.ts's patch contract) and would leave the old centre's id
// under no name at all. Edit mode marks nothing, so emptying the centre there is an edit: the
// row reads *Not set* again, never *Not set · cleared*.
it('writes a new pair whole in an edit, and an emptied centre as a real null', async () => {
  const target = dive({
    id: 'target', date: '2026-08-16',
    siteName: 'Blue Hole', siteId: 'site-blue',
    centerName: 'Aqua Divers', centerId: 'centre-aqua',
  });
  stubLogbookFor(target);
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  await pickPlace(t, 'Site', { id: 'site-silfra', name: 'Silfra' });
  await clearPlace(t, 'Centre');
  expect(shownIn(t, 'Centre')).toBe('Not set');
  expect(clearedRowLabels(t)).toEqual([]);
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());

  expect(writtenPatch()).toMatchObject({ siteName: 'Silfra', siteId: 'site-silfra' });
  expect(writtenPatch()).toHaveProperty('centerName', null);
  expect(writtenPatch()).toHaveProperty('centerId', null);
});

// §0.6: "overwriting is just typing, and drops the chip" — and picking a suggestion is
// overwriting by another gesture. The carried value is a PREFIX of the offered one, which
// is what lets a field still holding its carried text have anything to offer at all (a
// suggestion never repeats the value the field already holds).
it('drops the carried mark when a suggestion is picked, not only when one is typed', async () => {
  stubDives({
    dives: [
      dive({ date: '2026-08-20', buddy: 'Petr' }),
      dive({ date: '2026-08-10', buddy: 'Petra' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(isCarried(t, 'Buddy')).toBe(true);

  await focusField(t, 'Buddy');
  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Petra']);
  await pickSuggestion(t, 'Buddy', 'Petra');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petra');
  expect(isCarried(t, 'Buddy')).toBe(false);
});

// Edit mode reads the same one list every screen reads, so the dive under edit is IN it —
// and it must not offer its own values back to the field they came from. Its spelling would
// also be the most recent one, so it would decide how every other dive's version of that
// name is displayed, which is the wrong dive to ask.
it('does not offer the dive under edit its own values back', async () => {
  const target = dive({ id: 'target', date: '2026-08-16', buddy: 'Petr' });
  stubDives({ dives: [target, dive({ date: '2026-08-01', buddy: 'Petra' })] });
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  await openGroup(t, 'People');
  await focusField(t, 'Buddy');
  await typeInto(t, 'Buddy', 'pe');
  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Petra']);
});

// The case §2.3's own wiring is mostly FOR, end to end: carry-over fills the buddy, so a diver
// out with somebody else deletes it and is then looking at an empty field. That empty query is
// not "no suggestions" — it is §2.1's "the app learns: pickers order options by your usage
// frequency" applied to a text field, and it is the only path where the list appears without
// a letter typed. Both halves are asserted in one test because they are one gesture: the
// field holding its carried value offers nothing (it would be offering itself), and the same
// field emptied offers the diver's most-used buddies.
it('offers the most-used buddies the moment a carried one is emptied', async () => {
  stubDives({
    dives: [
      dive({ date: '2026-08-20', buddy: 'Petr' }),
      dive({ date: '2026-08-10', buddy: 'Anna' }),
      dive({ date: '2026-08-05', buddy: 'Anna' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  await focusField(t, 'Buddy');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
  expect(suggestionsUnder(t, 'Buddy')).toEqual([]);

  await typeInto(t, 'Buddy', '');

  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('');
  // Most-used first, most recent breaking the tie — not the order the dives arrived in.
  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Anna', 'Petr']);
});

/**
 * **The gesture that writes into the form without going through a `Controller`.** `setPairedId`
 * writes the id through `setValue`, and the next `values` re-sync must not replace it from
 * carry-over: the paired id would revert to the id of a site the diver has already picked over
 * (`siteName: "Blue Hole"` with `siteId: "site-silfra"`, which is verbatim the defect §10's
 * autocomplete entry was amended for).
 *
 * **The first test below pins the outcome, not what holds it**: its id and its name both differ from
 * the seed's, so `keepDirtyValues` keeps them with `SeedState.pairs` gone, and `pairs` keeps them
 * without it. The tests after it are the ones that fail when `pairs` does.
 *
 * **The second dive must DIFFER from the first, and that is the whole trick.** The gate in
 * this screen reopens on a new `sourceId`, but react-hook-form skips the reset entirely when
 * the new `values` object is deep-equal to the old one — so a probe whose two carry-over
 * sources held identical values passed with nothing holding the id. The `buddy` below is what makes
 * these tests able to fail; it is not scenery.
 *
 * The same race every other re-sync test here models (`useDives()` starts empty and resolves a
 * frame or more later), except that those all exercise TYPING, which a `Controller` marks
 * dirty on its own — so the gesture that bypasses the `Controller` is exactly the one the
 * suite never reached.
 */

it('keeps a picked paired id when carry-over resolves again afterwards', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({
    dives: [
      dive({ date: '2026-08-20', siteName: 'Silfra', siteId: 'site-silfra', buddy: 'Petr' }),
      dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });

  // A newer dive lands, so carry-over re-derives from a different source — and differs in a
  // field nothing here touches, so the re-sync actually runs.
  stubDives({
    dives: [
      dive({ date: '2026-08-21', siteName: 'Silfra', siteId: 'site-silfra', buddy: 'Ondra' }),
      dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
    ],
  });
  await t.rerender(<DiveFormScreen mode="create" />);
  // The re-sync did happen: a field the diver never touched took the new source's value.
  // Without this line the test could pass against a screen that stopped re-syncing at all,
  // which is the other way to keep a picked id and is not the one being pinned.
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  // Asserted on the WRITE, because `siteId` has no row of its own — nothing on screen would
  // ever show the mismatch.
  expect(writtenInput().siteName).toBe('Blue Hole');
  expect(writtenInput().siteId).toBe('site-blue');
});

/**
 * **§6's pair has to cross a reseed whole, and `shouldDirty` cannot keep a half the seed already
 * held.**
 *
 * Carry-over put `Kotelna` in the row with no id, and the diver picks the catalogue's
 * `Kotelna`. The name the pick writes is EQUAL to the seed's, and a pristine write records
 * nothing however it is flagged — while the id beside it differs from the seed and is recorded
 * like any other. So a newer dive landing afterwards kept the id and re-synced the name, and the
 * dive was saved as this row's id under the newer source's name: verbatim §10's autocomplete
 * defect, reached through a race, and invisible without the row to show it.
 *
 * `SeedState.pairs` is what closes it, by putting the pair back into the seed the form resets to.
 * Asserted on both the row and the write, because those are two different failures: a form that
 * showed the right name and saved the wrong one would be the worse.
 */
it('keeps both halves of the pair when a newer dive lands on a picked name', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Kotelna', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await pickPlace(t, 'Site', { id: 'site-kotelna', name: 'Kotelna' });
  await act(async () => {});

  stubDives({ dives: [dive({ date: '2026-08-21', siteName: 'Silfra', buddy: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  expect(shownIn(t, 'Site')).toBe('Kotelna');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput().siteName).toBe('Kotelna');
  expect(writtenInput().siteId).toBe('site-kotelna');
});

/**
 * **A centre emptied in its picker survives the reseed a newer dive brings** — and the centre was the
 * diver's own pick, so the row reads *Not set* rather than *Not set · cleared*.
 */
it('keeps an emptied centre through a reseed after a pick', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({ dives: [dive({ date: '2026-08-20', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await pickPlace(t, 'Centre', { id: 'centre-aqua', name: 'Aqua Divers' });
  await clearPlace(t, 'Centre');

  stubDives({ dives: [dive({ date: '2026-08-21', buddy: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  expect(shownIn(t, 'Centre')).toBe('Not set');
  expect(clearedRowLabels(t)).toEqual([]);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(Object.keys(writtenInput())).not.toContain('centerName');
  expect(Object.keys(writtenInput())).not.toContain('centerId');
});

/**
 * **The pair is the diver's whole, whichever half of it the seed happened to hold already.** A half
 * written over an equal seed is recorded by nothing, so a newer dive landing under the open form put
 * its own place into that half alone: a centre picked and cleared over an empty row came back as
 * *Unnamed centre*, and the last dive's own place picked again was saved as the newer dive's id under
 * the name on screen. `SeedState.pairs` holds both halves through the reseed.
 */
describe('a place the diver answered, when a newer dive with another place lands', () => {
  const PLACES = [
    { row: 'Site', id: 'siteId', name: 'siteName' },
    { row: 'Centre', id: 'centerId', name: 'centerName' },
  ] as const;

  /** Stated, so that a site pick assumes no size: that write alone would count as the diver's work. */
  const cylinder = [tank({ sizeL: 12 })];

  async function openOver(last: Partial<Dive>): Promise<RenderResult> {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    stubDives({ dives: [dive({ date: '2026-08-20', buddy: 'Petr', tanks: cylinder, ...last })] });
    return render(<DiveFormScreen mode="create" />);
  }

  /** Lands the newer dive, and proves it did by a field nothing here touches. */
  async function landNewer(t: RenderResult, newer: Partial<Dive>, buddy = 'Ondra') {
    stubDives({ dives: [dive({ id: buddy, date: '2026-08-21', buddy, tanks: cylinder, ...newer })] });
    await t.rerender(<DiveFormScreen mode="create" />);
    await openGroup(t, 'People');
    expect(findTextInput(t, 'Buddy')?.props?.value).toBe(buddy);
  }

  const asks = () => (usePreventRemove as jest.Mock).mock.lastCall?.[0] as boolean;

  it.each(PLACES)('leaves $row empty when it was picked and cleared over an empty row', async ({ row, id, name }) => {
    const t = await openOver({});
    await pickPlace(t, row, { id: 'picked', name: 'Blue Hole' });
    await clearPlace(t, row);
    await landNewer(t, { [id]: 'newer', [name]: 'Silfra' });

    expect(shownIn(t, row)).toBe('Not set');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(Object.keys(writtenInput())).not.toContain(id);
    expect(Object.keys(writtenInput())).not.toContain(name);
  });

  it.each(PLACES)('keeps $row whole when the pick is the place carried over', async ({ row, id, name }) => {
    const t = await openOver({ [id]: 'carried', [name]: 'Kotelna' });
    await pickPlace(t, row, { id: 'carried', name: 'Kotelna' });
    await landNewer(t, { [id]: 'newer', [name]: 'Silfra' });

    expect(shownIn(t, row)).toBe('Kotelna');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput()).toMatchObject({ [id]: 'carried', [name]: 'Kotelna' });
  });

  it.each(PLACES)('keeps $row whole when the newer dive has another place of the same name', async ({ row, id, name }) => {
    const t = await openOver({ [id]: 'carried', [name]: 'Kotelna' });
    await pickPlace(t, row, { id: 'carried', name: 'Kotelna' });
    await landNewer(t, { [id]: 'namesake', [name]: 'Kotelna' });

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput()).toMatchObject({ [id]: 'carried', [name]: 'Kotelna' });
  });

  it.each(PLACES)('keeps $row whole through a second newer dive', async ({ row, id, name }) => {
    const t = await openOver({ [id]: 'carried', [name]: 'Kotelna' });
    await pickPlace(t, row, { id: 'carried', name: 'Kotelna' });
    await landNewer(t, { [id]: 'newer', [name]: 'Silfra' });
    await landNewer(t, { [id]: 'newest', [name]: 'Zenobia' }, 'Jana');

    expect(shownIn(t, row)).toBe('Kotelna');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput()).toMatchObject({ [id]: 'carried', [name]: 'Kotelna' });
  });

  // Edit mode seeds again when the unit preference arrives, from the stored dive as it is by then.
  it.each(PLACES)('keeps $row whole on a stored dive that a sync moved elsewhere', async ({ row, id, name }) => {
    mockUpdate.mockResolvedValue(dive());
    const stored = { id: 'target', date: '2026-08-20', maxDepthM: 30 };
    stubDives({ dives: [dive({ ...stored, [name]: 'Kotelna' })] });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await pickPlace(t, row, { id: 'picked', name: 'Kotelna' });

    stubDives({ dives: [dive({ ...stored, [id]: 'synced', [name]: 'Silfra' })] });
    mockUseUnitSystem.mockReturnValue('imperial');
    await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);
    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('98');

    expect(shownIn(t, row)).toBe('Kotelna');
    expect(asks()).toBe(true);
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(mockUpdate.mock.calls[0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ [id]: 'picked', [name]: 'Kotelna' })]),
    );
  });

  // The seed holds the diver's pair by then, so the form no longer differs from it.
  it.each(PLACES)('still asks before a picked $row is thrown away', async ({ row, id, name }) => {
    const t = await openOver({ [id]: 'carried', [name]: 'Kotelna' });
    expect(asks()).toBe(false);
    await pickPlace(t, row, { id: 'picked', name: 'Blue Hole' });
    expect(asks()).toBe(true);
    await landNewer(t, { [id]: 'newer', [name]: 'Silfra' });
    expect(asks()).toBe(true);
  });

  it.each(PLACES)('still asks before a cleared $row is thrown away', async ({ row, id, name }) => {
    const t = await openOver({ [id]: 'carried', [name]: 'Kotelna' });
    await clearPlace(t, row);
    expect(asks()).toBe(true);
    await landNewer(t, { [id]: 'newer', [name]: 'Silfra' });
    expect(asks()).toBe(true);
  });
});

// The other gesture that moves §6's snapshot pair: the picker's *Clear*. Picking is pinned on the
// write payload above; clearing was not, and deleting its `onPairedId` line once left all 1012
// tests green.
//
// **Create mode, because that is the only mode the mark exists in** — it means "this came
// from your last dive", so `seedStateFor` marks nothing at all under edit. That makes the
// assertion an absence rather than an explicit `null`: `toNewDiveInput` omits null fields, so
// a cleared pair leaves neither half in the payload. It is still exactly falsifiable — with
// the clear removed the payload carries `siteId: 'site-blue'` under no site name at all,
// which is the defect in its purest form: a dive that names no site while pointing at one.
it('clears the paired id with the carried name', async () => {
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  stubDives({
    dives: [dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue', centerName: 'Aqua Divers', centerId: 'centre-aqua' })],
  });
  const t = await render(<DiveFormScreen mode="create" />);

  expect(isCarried(t, 'Site')).toBe(true);
  await clearPlace(t, 'Site');
  expect(isCarried(t, 'Centre')).toBe(true);
  await clearPlace(t, 'Centre');

  expect(clearedRowLabels(t)).toEqual(['Site', 'Centre']);
  expect(isCarried(t, 'Centre')).toBe(false);

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());

  // Neither half of either pair. `siteId` alone would be a dive pointing at a site it does
  // not name — and every id is null today, so nothing on screen could ever have shown it.
  expect(Object.keys(writtenInput())).not.toContain('siteName');
  expect(Object.keys(writtenInput())).not.toContain('siteId');
  expect(Object.keys(writtenInput())).not.toContain('centerName');
  expect(Object.keys(writtenInput())).not.toContain('centerId');
});

// This is the right call, and a decision nothing defends is one an innocent refactor deletes:
// filtering the screen's `history` the way `carryOverSource` filters its source would leave
// every other test green. A dive dated ahead of today is a buddy the diver typed an hour ago
// for tomorrow's dive, which is the buddy they are most likely to type next.
//
// It also pins the deliberate DIFFERENCE from `carryOverSource`, which takes the newest dive
// dated today or earlier: the field opens on Petr (carry-over skipped the dive dated ahead)
// while that dive's own buddy is still offered. One list, two questions, two answers.
it('offers a buddy from a dive dated ahead, though carry-over skips it', async () => {
  stubDives({
    dives: [
      dive({ date: '2099-09-15', buddy: 'Kamila' }),
      dive({ date: '2026-08-01', buddy: 'Petr' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');

  await focusField(t, 'Buddy');
  await typeInto(t, 'Buddy', 'kam');
  expect(suggestionsUnder(t, 'Buddy')).toEqual(['Kamila']);
});

// **The form is the screen that does NOT read the device at its bottom, and this is why**
// (M1h, DESIGN.md §4.1's "a deliberate near-duplicate names its siblings"). Its scroll content
// and Settings' were one style with `paddingBottom: 40` until Settings' copy was found to be
// 43 pt short of what a screen under the tab bar reports. The obvious follow-up — give the
// form the same device-read fix — would be wrong, and wrong invisibly: this scroll is a
// SIBLING ABOVE `formFooter`, and that footer already composes `insets.bottom + 24`, so the
// scroll's frame stops at the footer's top edge and nothing the device puts at the bottom of
// the display is ever in front of it. Reading the safe area here would spend the tab bar's
// height a second time and open a gap the size of a tab bar above the save button.
//
// So the assertion is the unusual one: the scroll's own clearance must be the SAME under two
// very different devices, while the footer beside it must differ under exactly those two. One
// test, both halves, because separately either reads as an arbitrary claim about a number.
it('leaves the form scroll indifferent to the device, and its footer is what spends the inset', async () => {
  const measure = async (bottom: number) => {
    stubDives({ dives: [], numbers: new Map(), error: undefined });
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}
      >
        <DiveFormScreen mode="create" />
      </SafeAreaProvider>,
    );
    const [scroll] = t.root ? t.root.queryAll((n) => n.props?.contentContainerStyle !== undefined) : [];
    if (!scroll) throw new Error('DiveFormScreen did not render its scroll');
    const scrollStyle = [scroll.props.contentContainerStyle].flat(5).filter(Boolean) as Record<string, unknown>[];
    const [footer] = t.root
      ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFooter))
      : [];
    if (!footer) throw new Error('DiveFormScreen did not render its footer');
    const footerStyle = [footer.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
    // LAST wins, not first: RN resolves a style array in order, and `formFooter` carries a
    // base `paddingBottom` that the call site's device value overrides. Reading the first
    // would report the sheet's number and quietly conclude the footer ignores the device.
    const pick = (style: Record<string, unknown>[]) => {
      const value = style.reduce<unknown>((acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc), undefined);
      if (typeof value !== 'number') throw new Error('no paddingBottom composed');
      return value;
    };
    return { scroll: pick(scrollStyle), footer: pick(footerStyle) };
  };

  const underTabBar = await measure(83);
  const underNothing = await measure(0);

  // The scroll does not move, because what is below it is the footer and not the device.
  expect(underTabBar.scroll).toBe(underNothing.scroll);
  // The footer does, because it is the thing actually standing on the bottom edge. Without
  // this half the assertion above would also pass on a form that had simply stopped asking
  // the device anywhere at all.
  expect(underTabBar.footer).toBeGreaterThan(underNothing.footer);
  expect(underTabBar.footer).toBeGreaterThanOrEqual(83);
});

// =========================================================================================
// Issue #19 — the Site and Centre rows open the picker
// =========================================================================================
//
// The two rows stopped being text inputs: a place on a dive is always a catalogue row, picked or
// created on the *Choose a site / Choose a centre* page. The page, the list and the create page
// are `PlacePickerScreen.test.tsx`'s and `NewPlaceScreen.test.tsx`'s, and the hand-off is
// `placePick.test.ts`'s. What is this screen's, and is tested here, is the row: what it reads, what
// it hands the picker, and that the pick lands through the one path that sets §6's pair.

/** A signed-in diver. The session object is only ever compared against `null` by this screen
 * (§5 asks whether anyone is signed in, never who), so this is the smallest thing that is not
 * one — the same stand-in `syncTriggers.test.tsx` uses. */
function signedIn() {
  mockUseAuthSession.mockReturnValue({ session: { user: { id: 'diver' } }, resolved: true });
}

/** Presses a place row, by the `label: value` it announces, and hands back the request it opened
 * the picker with. */
async function openPlace(t: RenderResult, label: string): Promise<PlacePickRequest> {
  const row = findPickerField(t, label);
  if (!row) throw new Error(`no ${label} row found`);
  const before = mockOpenPicker.mock.calls.length;
  await fireEvent.press(row);
  const request = mockOpenPicker.mock.calls[before]?.[0] as PlacePickRequest | undefined;
  if (request === undefined) throw new Error(`the ${label} row opened no picker`);
  return request;
}

/** Picks a place on a row the way the picker hands one back: press the row, then deliver. */
/** The form becoming the focused screen again — the picker closing by any of its ways out. Runs
 * every focus effect the form has registered, as React Navigation does on focus. */
async function regainFocus() {
  const effects = new Set(mockUseFocusEffect.mock.calls.map(([effect]) => effect as () => void));
  await act(async () => {
    for (const effect of effects) effect();
  });
}

/** Picks a place on a row the way the picker hands one back: press the row, deliver the pick,
 * and the picker closes back to the form. */
async function pickPlace(t: RenderResult, label: string, pick: PlacePick) {
  const request = await openPlace(t, label);
  await act(async () => {
    request.onPick(pick);
  });
  await regainFocus();
}

/** Clears a place row the way the picker does (#156): press the row, then *Clear* on the picker's
 * *Selected* card, and the picker closes back to the form. The card stands only over a held place, so
 * a row that hands the picker none could not be cleared there. */
async function clearPlace(t: RenderResult, label: string) {
  const request = await openPlace(t, label);
  if (request.selected === null) throw new Error(`the ${label} row holds no place to clear`);
  await act(async () => {
    request.onClear();
  });
  await regainFocus();
}

/** A catalogue row as the device holds it. Only the columns a test names carry a meaningful
 * value; the rest are the nulls `dive_sites` allows (§6), spelled out so this is a real
 * `DiveSite` rather than something cast into the shape of one. */
const catalogued = (name: string, id: string): DiveSite => ({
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
});

// The empty row reads the form's one empty word, its › saying a press opens a page (#5), and the
// press hands the picker what it needs to rank places and prefill a new
// one: the dive's water and entry — read at the press, so the chips the diver just set are in it.
// (No pin since #39: a dive has no position of its own.)
it("an empty Site row reads Not set and opens the site picker with the dive's context", async () => {
  stubReturningDiver();
  const t = await render(<DiveFormScreen mode="create" />);
  expect(shownIn(t, 'Site')).toBe('Not set');
  expect(shownIn(t, 'Centre')).toBe('Not set');

  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'));
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));
  await pressChip(t, 'Water body', 0);

  const site = await openPlace(t, 'Site');
  expect(site.kind).toBe('site');
  expect(site.selected).toBeNull();
  expect(site.dive).toEqual({
    // As a new site would inherit it: a set of the dive's one way in (#31, `siteFactsFrom`).
    entry: ['boat'],
    // The ocean's salt is the water body's answer, not a fact the dive recorded (#53): the
    // New dive site page re-derives it from the water body it is handed.
    salinity: null,
    waterBody: WATER_BODY_VALUES[0],
    siteId: null,
    // A new dive is not in the logbook yet, so the picker leaves nothing out of Dived here.
    diveId: null,
  });

  // The site picker closes with nothing picked, which frees the form for the next one.
  await regainFocus();
  const centre = await openPlace(t, 'Centre');
  expect(centre.kind).toBe('center');
});

// The dive under edit is not its own history (`history` in the screen): the picker is told which
// dive it is, so a wrong site paired by this dive alone is not offered back under Dived here.
it('an edited dive tells both pickers which dive it is', async () => {
  const target = dive({ id: 'target', date: '2026-08-16', siteName: 'Silfra', siteId: 'site-silfra' });
  stubDives({ dives: [target] });
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  const site = await openPlace(t, 'Site');
  expect(site.dive).toMatchObject({ siteId: 'site-silfra', diveId: 'target' });
  await regainFocus();
  const centre = await openPlace(t, 'Centre');
  expect(centre.dive).toMatchObject({ diveId: 'target' });
});

// §6's pair and §2.1's site defaults, through the one path both go through. Asserted on the
// WRITE, because `siteId` has no row of its own — and the carried id belongs to a DIFFERENT site,
// so a form that kept carry-over's id under the picked name fails on provenance.
it("a pick sets the name and id and the site's defaults", async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Silfra', siteId: 'site-silfra', entry: 'shore' })] });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'] }) });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);

  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  await act(async () => {});
  expect(shownIn(t, 'Site')).toBe('Blue Hole');

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ siteName: 'Blue Hole', siteId: 'site-blue', entry: 'boat' });
});

// #19's defect 2 — *adding shows nothing* — from the form's side: the create page hands back the
// new row's id and name, and the row shows them at once, with the caption that says where the row
// lives. A guest's row is on this phone only until they sign in; a signed-in diver's reads its
// country. A carried name with no id is old data and gets no caption at all.
it('a site created from the picker shows on the row with its caption', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Kotelna' })] });
  mockUseDiveSites.mockReturnValue({
    sites: [{ ...catalogued('Kotelna', 'new-site'), country: 'HR', dirty: true }],
    resolved: true,
    error: undefined,
  });

  const guest = await render(<DiveFormScreen mode="create" />);
  expect(shownIn(guest, 'Site')).toBe('Kotelna');
  expect(textIn(guest)).not.toContain('on this phone only');
  expect(textIn(guest)).not.toContain('HR');
  await pickPlace(guest, 'Site', { id: 'new-site', name: 'Kotelna' });
  expect(shownIn(guest, 'Site')).toBe('Kotelna');
  expect(textIn(guest)).toContain('on this phone only');
  expect(textIn(guest)).not.toContain('HR');
  // ...and a screen reader is told too: the row's label hides what is drawn inside it.
  expect(findPickerField(guest, 'Site')?.props.accessibilityHint).toBe('on this phone only');

  signedIn();
  const diver = await render(<DiveFormScreen mode="create" />);
  await pickPlace(diver, 'Site', { id: 'new-site', name: 'Kotelna' });
  expect(textIn(diver)).toContain('HR');
  expect(textIn(diver)).not.toContain('on this phone only');
});

// §0.6: "overwriting drops the chip" — a pick is the diver putting a value there. And the picker
// is told what the row holds, so it can mark the carried site as the selected one.
it('picking replaces a carried site and drops its mark', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Silfra', siteId: 'site-silfra' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(isCarried(t, 'Site')).toBe(true);

  const request = await openPlace(t, 'Site');
  expect(request.selected).toEqual({ id: 'site-silfra', name: 'Silfra' });
  await act(async () => {
    request.onPick({ id: 'site-blue', name: 'Blue Hole' });
  });

  expect(shownIn(t, 'Site')).toBe('Blue Hole');
  expect(isCarried(t, 'Site')).toBe(false);
  expect(clearedRowLabels(t)).toEqual([]);
});

// Any place the row holds can be cleared, not only a carried one — a mistaken pick must be
// undoable — and emptying a place the diver put there is an edit (§0.6): the row goes back to
// *Not set*, with no cleared tag, and neither half of the pair is written.
it('empties a picked site, and leaves no cleared tag', async () => {
  stubReturningDiver();
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });

  await clearPlace(t, 'Site');

  expect(shownIn(t, 'Site')).toBe('Not set');
  expect(clearedRowLabels(t)).toEqual([]);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(Object.keys(writtenInput())).not.toContain('siteName');
  expect(Object.keys(writtenInput())).not.toContain('siteId');
});

// A second tap before the page has covered the form must not stack a second picker over the
// first; the form being focused again — the picker closed, by any of its ways out — frees it.
it('opens one picker for one press, and opens again once the form is back in focus', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await fireEvent.press(findPickerField(t, 'Site')!);
  await fireEvent.press(findPickerField(t, 'Site')!);
  expect(mockOpenPicker).toHaveBeenCalledTimes(1);

  await regainFocus();
  await fireEvent.press(findPickerField(t, 'Site')!);
  expect(mockOpenPicker).toHaveBeenCalledTimes(2);
});

// ...and one claim for the two rows, not one each: a tap on Site and a tap on Centre before the
// page has covered the form would otherwise stack two pickers.
it('opens one picker between the two rows until the form is back in focus', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  await fireEvent.press(findPickerField(t, 'Site')!);
  await fireEvent.press(findPickerField(t, 'Centre')!);
  expect(mockOpenPicker).toHaveBeenCalledTimes(1);

  await regainFocus();
  await fireEvent.press(findPickerField(t, 'Centre')!);
  expect(mockOpenPicker).toHaveBeenCalledTimes(2);
  expect((mockOpenPicker.mock.calls[1]?.[0] as PlacePickRequest).kind).toBe('center');
});

// §0.6: "the whole row is the field". A press on the label opens the picker as a press on the
// value does — delivered the way a finger delivers it, to the nearest thing that handles it —
// while the row is ONE control, and says in its own name that the value was carried: nothing else on
// it does since the ring went (#156).
it('opens the picker from a press on the label, and is one control that says carried', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Silfra', siteId: 'site-silfra' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  const label = textNodesOf(t).find((n) => n.children.includes('Site'));
  if (!label) throw new Error('no Site label drawn');

  await fireEvent.press(label);
  expect(mockOpenPicker).toHaveBeenCalledTimes(1);
  expect((mockOpenPicker.mock.calls[0]?.[0] as PlacePickRequest).kind).toBe('site');
  expect(
    buttonsOf(t)
      .map((n) => String(n.props?.accessibilityLabel ?? ''))
      .filter((announced) => announced.includes('Site')),
  ).toEqual(['Site: Silfra, carried']);

  await cleanup();
  setActiveLanguage('cs');
  try {
    const czech = await render(<DiveFormScreen mode="create" />);
    expect(findPickerField(czech, 'Lokalita')?.props?.accessibilityLabel).toBe('Lokalita: Silfra, převzato');
  } finally {
    await cleanup();
    setActiveLanguage('en');
  }
});

// The picker is a page that can stay open while the form reseeds under it, so whether *Clear* throws
// a carried value away is decided by the row as it stands then, not as it stood when it opened.
it('decides the cleared tag by the row as it stands when Clear arrives', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', centerName: 'Aqua Divers', centerId: 'centre-aqua', buddy: 'Petr' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  const request = await openPlace(t, 'Centre');

  stubDives({ dives: [dive({ date: '2026-08-21', buddy: 'Ondra' })] });
  await t.rerender(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  await act(async () => {
    request.onClear();
  });
  await regainFocus();
  expect(shownIn(t, 'Centre')).toBe('Not set');
  expect(clearedRowLabels(t)).toEqual([]);
});

// The centre row reads its own table for the caption, exactly as the site row reads its own.
it('shows a paired centre’s country under its name', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', centerName: 'Aqua Divers', centerId: 'centre-aqua' })] });
  const centre: DiveCenter = {
    id: 'centre-aqua',
    name: 'Aqua Divers',
    country: 'EG',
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
  };
  mockUseDiveCenters.mockReturnValue({ centers: [centre], resolved: true, error: undefined });
  const t = await render(<DiveFormScreen mode="create" />);

  expect(shownIn(t, 'Centre')).toBe('Aqua Divers');
  expect(textIn(t)).toContain('EG');
  expect(findPickerField(t, 'Centre')?.props.accessibilityHint).toBe('EG');
});

// #36: each row reads its one catalogue row by id, never the table it comes from — a pull of
// thousands of sites would otherwise hand the form the whole table, on every write, for a caption.
it('reads the Site and Centre rows’ own catalogue rows by id, never a whole table', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Kotelna', siteId: 'site-k', centerName: 'Aqua', centerId: 'centre-a' })] });
  await render(<DiveFormScreen mode="create" />);
  expect(mockUseDiveSite).toHaveBeenCalledWith('site-k');
  expect(mockUseDiveCenter).toHaveBeenCalledWith('centre-a');
  expect(mockUseDiveSites).not.toHaveBeenCalled();
  expect(mockUseDiveCenters).not.toHaveBeenCalled();
});

// Review Focus 3: the read follows the id, so a pick re-captions the row from the new site's row.
it('captions the newly picked site after a pick', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Kotelna', siteId: 'site-k' })] });
  signedIn();
  mockUseDiveSites.mockReturnValue({
    sites: [
      { ...catalogued('Kotelna', 'site-k'), country: 'CZ' },
      { ...catalogued('Blue Hole', 'site-b'), country: 'MT' },
    ],
    resolved: true,
    error: undefined,
  });
  const t = await render(<DiveFormScreen mode="create" />);
  expect(textIn(t)).toContain('CZ');
  await pickPlace(t, 'Site', { id: 'site-b', name: 'Blue Hole' });
  expect(mockUseDiveSite).toHaveBeenLastCalledWith('site-b');
  expect(textIn(t)).toContain('MT');
  expect(textIn(t)).not.toContain('CZ');
});

// #19's defect 5 — *a known name typed in full is saved unlinked* — closed at the root: there is
// no keyboard on either row, so no name can reach a dive except as a picked or created row.
it('the row never takes typing', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  for (const id of FORM_GROUP_IDS) await openGroup(t, translated(FORM_GROUPS[id].titleKey));

  expect(findTextInput(t, 'Site')).toBeUndefined();
  expect(findTextInput(t, 'Centre')).toBeUndefined();
  expect(findPickerField(t, 'Site')).toBeDefined();
  expect(findPickerField(t, 'Centre')).toBeDefined();
});

// =========================================================================================
// M2s — §2.1's site defaults, the half that reads
// =========================================================================================
//
// *"Picking a site prefills entry, salinity, and water body from the site's own defaults — and
// those win over carry-over when you switch sites."* M2o built the half that WRITES those three
// onto a site made from a dive; M2r found that nothing read them back, so the rule worked in
// the direction that fills the catalogue and not in the direction a diver would notice.
//
// The precedence itself is `domain/siteDefaults.test.ts`'s, and what a `pickable` read returns
// for a merged or hidden row is `db/catalogue.test.ts`'s. What is this screen's, and is tested
// here, is the wiring: WHEN it runs, which row it asks about, what it does to §0.6's marks, and
// that nothing in it can reach the dive (§1).

/** A catalogue row that says something about its own water — `catalogued` above plus the three
 * columns §2.2 calls properties of the place. */
const siteSaying = (name: string, id: string, says: Partial<DiveSite>): DiveSite => ({
  ...catalogued(name, id),
  ...says,
});

/** What the catalogue answers, by id — `getDiveSite`'s own `(db, id)` shape, so a test that
 * needs two sites can tell which one was asked for rather than trusting call order. */
function stubCatalogueRows(rows: Record<string, DiveSite>) {
  mockGetSite.mockImplementation((_db: unknown, id: string) => Promise.resolve(rows[id] ?? null));
}

/** Picks a site on the Site row the way the picker hands one back, and lets the catalogue read
 * that follows answer — the fill is a promise, so the three rows it writes land a tick after. */
async function pickSite(t: RenderResult, name: string, id: string) {
  await pickPlace(t, 'Site', { id, name });
  await act(async () => {});
}

/**
 * **Which chip a row is showing as chosen**, by value rather than by position — so a failure
 * reads `expected 'salt', received 'fresh'` instead of naming an index nobody can picture.
 * Position is still how a chip is found (`findChip`), which is the order the vocabulary
 * declares and the order the chip sweep above already relies on.
 */
function chosenChip(t: RenderResult, label: string, values: readonly string[]): string | undefined {
  return values.find((_value, index) => findChip(t, label, index)?.props?.accessibilityState?.selected === true);
}

/** The three rows at once, which is what every assertion here is really about: a rule that
 * moved one row and not the others would pass a single-field check. */
function waterRows(t: RenderResult) {
  return {
    entry: chosenChip(t, 'Entry', ENTRY_VALUES),
    salinity: chosenChip(t, 'Salinity', SALINITY_VALUES),
    waterBody: chosenChip(t, 'Water body', WATER_BODY_VALUES),
  };
}

/**
 * A logbook whose most recent dive answers all three water rows, at a *different* site from the
 * one every test below then picks.
 *
 * The carried answers are deliberately the ones no site fixture here repeats, so a row still
 * reading `shore`/`fresh`/`lake` is a row carry-over is still answering for and a row reading
 * anything else is one the catalogue reached.
 */
const carriedFromAQuarry = () => [
  dive({
    date: '2026-08-20',
    siteName: 'Silfra', siteId: 'site-silfra',
    entry: 'shore', salinity: 'fresh', waterBody: 'lake',
  }),
  dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
];

// --- The rule itself ---

/**
 * **The three tiers, told apart by nine distinct values.**
 *
 * `entry` is the diver's, `salinity` is the site's and `waterBody` is carry-over's, and every
 * one of the three holds a value no other tier offers for it — which is what makes this a test
 * of the ORDERING rather than of the fill. A case where two tiers happen to agree looks
 * identical on screen and proves neither: a rule that let the site win over the diver would
 * still read `boat` here, and one that let carry-over win over the site would still read
 * `fresh`.
 */
it('lets the site set what it knows over the diver, and keeps the diver’s value where it says nothing', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt' }) });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('other'));
  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));

  await pickSite(t, 'Blue Hole', 'site-blue');

  // #53: the site's one way in replaces the diver's *Other*; it names no water body, so the
  // diver's *River* stands; and its salt, said for no water body in particular, is the salinity.
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'river' });
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ entry: 'boat', salinity: 'salt', waterBody: 'river', siteId: 'site-blue' });
});

/** The last dive was in a salt lake: Lake · Salt, the pair #53's carry-over keeps together. */
const carriedFromASaltLake = () => [
  dive({
    date: '2026-08-20',
    siteName: 'Silfra', siteId: 'site-silfra',
    entry: 'shore', salinity: 'salt', waterBody: 'lake',
  }),
  dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
];

it('lets a picked site replace a water body and entry the diver tapped', async () => {
  stubDives({ dives: carriedFromASaltLake() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['shore'], waterBody: 'ocean' }) });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'));
  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(chosenChip(t, 'Entry', ENTRY_VALUES)).toBe('shore');
  expect(chosenChip(t, 'Water body', WATER_BODY_VALUES)).toBe('ocean');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ entry: 'shore', waterBody: 'ocean', salinity: 'salt' });
});

it('keeps the diver’s entry when the picked site knows only its water body', async () => {
  stubDives({ dives: carriedFromASaltLake() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { waterBody: 'river' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'));

  await pickSite(t, 'Blue Hole', 'site-blue');

  // The carried salt was the lake's; the river the site names brings fresh.
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'fresh', waterBody: 'river' });
});

it('gives a site’s own pair, Lake · Salt', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { waterBody: 'lake', salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'salt', waterBody: 'lake' });
});

it.each([
  ['a salinity for no water body in particular', { salinity: 'salt' as const }, 'salt'],
  ['a salt lake', { waterBody: 'lake' as const, salinity: 'salt' as const }, 'fresh'],
])('derives the salinity from the water body the diver tapped while %s was being read', async (_what, says, salinity) => {
  stubDives({ dives: carriedFromAQuarry() });
  let answer: (site: DiveSite | null) => void = () => {};
  mockGetSite.mockReturnValue(new Promise<DiveSite | null>((resolve) => { answer = resolve; }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
  await act(async () => {
    answer(siteSaying('Blue Hole', 'site-blue', says));
  });

  // The tap came after the pick, so the river is the diver's and the site does not override it.
  expect(waterRows(t)).toMatchObject({ waterBody: 'river', salinity });
});

// **"A site that says nothing must not say something."** A `null` column means the catalogue
// does not know, not that the answer is empty — so the row keeps what carry-over gave it rather
// than being blanked by a site that has an opinion about one column and none about the other
// two. The site here knows exactly one thing, which is the ordinary state of `dive_sites`.
it('leaves carry-over standing in the rows a site says nothing about', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'salt', waterBody: 'lake' });
});

/**
 * **Switching sites re-applies, and what it falls back to is carry-over — never the site the
 * diver has left.**
 *
 * This is the property the whole shape exists for and the one place it can fail: the screen
 * accumulates state across gestures where `siteDefaultFills` cannot. The second site is silent
 * about `entry`, and a rule that merely layered each site's answer over the last would leave
 * `boat` standing in a row belonging to a site this dive is no longer at — which would also
 * hand a site created next (the *New dive site* page prefills from this dive, through
 * `siteFactsFrom`) a *neighbouring* row's defaults to publish under the diver's name.
 */
it('falls back to carry-over, not to the site the diver has left', async () => {
  stubDives({
    dives: [
      ...carriedFromAQuarry(),
      dive({ date: '2026-08-05', siteName: 'Kotelna', siteId: 'site-kotelna' }),
    ],
  });
  stubCatalogueRows({
    'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt' }),
    'site-kotelna': siteSaying('Kotelna', 'site-kotelna', { salinity: 'fresh', waterBody: 'quarry' }),
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });

  await pickSite(t, 'Kotelna', 'site-kotelna');
  // `entry` is back to the diver's last dive's answer rather than still reading Blue Hole's.
  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'quarry' });
});

// The same rule with tier 2 emptied: the diver empties the site they picked, with *Clear* in the
// picker (`setPairedId(field, null)`), so no site is answering for these rows and carry-over gets
// the question back. Without this the form would go on showing a site's answers for a dive that
// is no longer at it — and would hand them to whatever site the diver creates next.
it('hands the rows back to carry-over when the diver empties the site', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });

  await clearPlace(t, 'Site');
  await act(async () => {});
  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
});

// §0.6's third state is a diver's gesture, and `SeedState.typed` records it as one. Under #53's
// hierarchy a site that knows the water body sets it all the same — the diver who threw the last
// dive's lake away and then picked an ocean site has said where they are — and the cleared tag
// goes with the value it was about. The site answers for that very column, which is what makes
// the assertion about the rule rather than about a site with nothing to offer.
it('puts a cleared row back when the picked site knows it, and drops the cleared tag', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { waterBody: 'ocean' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressClear(t, 'Water body');
  expect(clearedRowLabels(t)).toEqual(['Water body']);

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(chosenChip(t, 'Water body', WATER_BODY_VALUES)).toBe('ocean');
  expect(clearedRowLabels(t)).toEqual([]);
});

// The other half: a site with nothing to say about the cleared row leaves it cleared.
it('leaves a cleared row cleared when the picked site says nothing about it', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'] }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressClear(t, 'Water body');

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(chosenChip(t, 'Water body', WATER_BODY_VALUES)).toBeUndefined();
  expect(clearedRowLabels(t)).toEqual(['Water body']);
});

/**
 * **The site's answers have to outlive the next reseed, and nothing here reached that.**
 *
 * Every test above this one stops at the fill. If the rows went back to carry-over's answers when a
 * newer dive landed a second later, that would be §2.1's rule undone by a race rather than by a
 * gesture: the diver looking at the site they picked and the water of the site they left. Here the
 * site says something else than the last dive. Where it says the same, react-hook-form has recorded no
 * change, and that is *when a newer dive with others lands*, below.
 *
 * The second source repeats the first's three answers, so what is being watched is the RE-SYNC
 * and not a second opinion — and it differs in `buddy`, which is what makes the reset actually
 * run (react-hook-form skips a `values` reset that is deep-equal to the last) and what proves
 * here that it did.
 */
it('keeps the site’s answers when carry-over resolves again afterwards', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pickSite(t, 'Blue Hole', 'site-blue');
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });

  stubDives({
    dives: [
      dive({
        date: '2026-08-21',
        siteName: 'Silfra', siteId: 'site-silfra',
        entry: 'shore', salinity: 'fresh', waterBody: 'lake',
        buddy: 'Ondra',
      }),
      dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
    ],
  });
  await t.rerender(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });
});

// --- What §0.6's return mark says, and where it stops being true ---

/**
 * **The mark means "this came from your last dive", and it comes off exactly where the site
 * replaced that value — not merely where the site had an opinion.**
 *
 * Both halves in one render, because the rule is a distinction: a screen that dropped every
 * mark on a pick satisfies the first, one that dropped none satisfies the second, and only a
 * screen that tells the two rows apart satisfies both. `Salinity` is replaced (`salt` over a
 * carried `fresh`) and `Entry` is agreed with (`shore` over a carried `shore`), so the site
 * answered for both and only one of them stops being the diver's last dive's value.
 */
it('takes the carried mark off a row the site replaced, and leaves it on one the site merely agrees with', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['shore'], salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  expect(isCarried(t, 'Entry')).toBe(true);
  expect(isCarried(t, 'Salinity')).toBe(true);

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(isCarried(t, 'Salinity')).toBe(false);
  expect(isCarried(t, 'Entry')).toBe(true);
  // The row the site never mentioned is untouched in both respects.
  expect(isCarried(t, 'Water body')).toBe(true);
});

// ...and the mark comes BACK when carry-over gets the row back, because at that point it is
// telling the truth again: the diver moved to a site that says nothing about salinity. Asserted
// because the marks are recomputed from the value rather than remembered, and a rule that only
// ever removed them would leave the diver's own last dive's answer sitting in a row with
// nothing to say where it came from.
it('gives the carried mark back to a row the next site says nothing about', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({
    'site-blue': siteSaying('Blue Hole', 'site-blue', { salinity: 'salt' }),
    // #53: a site that leaves the water body alone. One naming another water body would hand the
    // salinity to that water body instead, and carry-over's fresh (the lake's) would not be the
    // answer coming back.
    'site-kotelna': siteSaying('Kotelna', 'site-kotelna', { entry: ['boat'] }),
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');
  expect(isCarried(t, 'Salinity')).toBe(false);

  await pickSite(t, 'Kotelna', 'site-kotelna');
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(isCarried(t, 'Salinity')).toBe(true);
});

/**
 * **Creating a site leaves this form exactly as it found it** — the *New dive site* page,
 * reached from the picker, prefills the row FROM this very dive (`diveContext`), and the pick
 * that comes back pairs the dive to it.
 *
 * So the read that follows can only ever agree with carry-over, nothing is replaced, and the
 * three marks stay. It is the case a rule keyed on *"the site supplied a value"* rather than on
 * *"the site replaced one"* would get wrong in the quietest possible way: three marks stripped
 * off three rows whose values did not move a millimetre.
 */
it('leaves the marks alone when the diver creates the site this dive is at', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', entry: 'shore', salinity: 'fresh', waterBody: 'lake' })] });
  stubCatalogueRows({
    'new-site': siteSaying('Kotelna', 'new-site', { entry: ['shore'], salinity: 'fresh', waterBody: 'lake' }),
  });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Kotelna', 'new-site');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
  expect(isCarried(t, 'Entry')).toBe(true);
  expect(isCarried(t, 'Salinity')).toBe(true);
  expect(isCarried(t, 'Water body')).toBe(true);
});

// --- When it runs, and when it must not ---

/**
 * **Edit mode is a record, not a prefill.**
 *
 * §2.1 is carry-over's section and its site defaults are one of carry-over's tiers; edit mode
 * has no carry-over at all (`seedStateFor` marks nothing there, for the same reason). Those
 * three columns on a stored dive are the diver's own account of the water they were in, so a
 * site's generic answer replacing them because somebody came back to fix a site name is the
 * overwrite-what-someone-entered failure the first tier exists to prevent — arriving through
 * the one mode with nothing to outrank.
 */
it('prefills a dive it is editing when the diver moves it to another site', async () => {
  const target = dive({
    id: 'target', date: '2026-08-16',
    siteName: 'Silfra', siteId: 'site-silfra',
    entry: 'shore', salinity: 'fresh', waterBody: 'lake',
  });
  stubDives({ dives: [target, dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' })] });
  stubCatalogueRows({
    'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat', 'shore'], salinity: 'salt', waterBody: 'ocean' }),
  });
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');

  // #53: the diver moved the dive, so the site sets what it knows — its water body and its salt —
  // and its two ways in say nothing, so the stored entry stands.
  expect(chosenChip(t, 'Entry', ENTRY_VALUES)).toBe('shore');
  expect(chosenChip(t, 'Water body', WATER_BODY_VALUES)).toBe('ocean');
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
  expect(writtenPatch()).toMatchObject({ siteName: 'Blue Hole', siteId: 'site-blue', waterBody: 'ocean', salinity: 'salt' });
  expect(writtenPatch()).not.toHaveProperty('entry');
});

// Opening is not a gesture: a dive the diver only looks at and saves keeps its own water, even
// at a site whose catalogue row now says something else.
it('opens a dive it is editing without touching its water', async () => {
  const target = dive({
    id: 'target', date: '2026-08-16',
    siteName: 'Blue Hole', siteId: 'site-blue',
    entry: 'shore', salinity: 'fresh', waterBody: 'lake',
  });
  stubDives({ dives: [target] });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt', waterBody: 'ocean' }) });
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
  expect(writtenPatch()).not.toHaveProperty('entry');
  expect(writtenPatch()).not.toHaveProperty('salinity');
  expect(writtenPatch()).not.toHaveProperty('waterBody');
});

// **A centre has nothing to give back**, which is §2.3's own asymmetry read backwards: a new
// centre inherits its name alone, because a dive knows a great deal about the site it happened
// at and nothing about the shop on shore. So pairing one asks the catalogue nothing at all — the
// read that would answer is never even made.
it('asks the catalogue nothing when the dive is paired to a centre', async () => {
  stubDives({
    dives: [
      dive({ date: '2026-08-20', centerName: 'Dive.is', centerId: 'centre-dive-is', salinity: 'fresh' }),
      dive({ date: '2026-08-10', centerName: 'Aqua Divers', centerId: 'centre-aqua' }),
    ],
  });
  const t = await render(<DiveFormScreen mode="create" />);

  await pickPlace(t, 'Centre', { id: 'centre-aqua', name: 'Aqua Divers' });
  await act(async () => {});

  expect(mockGetSite).not.toHaveBeenCalled();
});

// --- §1: none of this may reach the dive ---

/**
 * **The row this device has never seen**, which is most rows on most devices: `dive_sites`
 * arrives by pull, and a paired id can name one that has not come down — or one `pickable`
 * refuses, which is a tombstone, a merge (M2r) or a hidden entry. All four answer `null` and
 * all four mean the same thing, so carry-over goes on answering and the dive saves with §6's
 * name snapshot and the id it was given.
 */
it('changes nothing when the catalogue has never heard of the site', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({});
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ siteName: 'Blue Hole', siteId: 'site-blue' });
});

// The same answer from the other direction: a read that REJECTS is a prefill that did not
// happen, not a dive in trouble. §1 in the direction this whole feature has to hold in — the
// dive is the thing being logged and the fill is a convenience, so a database that could not
// answer must produce what a diver whose catalogue is empty already gets.
it('saves the dive when the catalogue read fails outright', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  mockGetSite.mockRejectedValue(new Error('no'));
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
  expect(fieldNotesIn(t)).toEqual([]);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ siteName: 'Blue Hole', siteId: 'site-blue' });
});

// --- The two races the read opens, one guard each ---

/**
 * **A chip pressed while the read was out is the diver's**, and the fill that lands afterwards
 * may not overwrite it.
 *
 * The read is held open on purpose — `deferred` below is the site's answer, released only after
 * the diver has answered for themselves — because that is the one arrangement in which the
 * gesture and the fill are genuinely simultaneous. A rule that read `typed` at the moment of the
 * tap rather than at the moment of the write passes every other test in this file and destroys
 * a value somebody entered by hand here, which is the worst outcome available to this feature.
 */
it('keeps a chip the diver pressed while the site was being read', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  let answer: (site: DiveSite | null) => void = () => {};
  mockGetSite.mockReturnValue(new Promise<DiveSite | null>((resolve) => { answer = resolve; }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  // Still in flight: nothing has moved, and the diver answers one row themselves.
  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));

  await act(async () => {
    answer(siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'fresh' }));
  });

  // The site's `entry` landed; its `salinity` did not, because that row is the diver's now.
  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });
});

/**
 * **The site the diver ended on, not the one they passed through.**
 *
 * The first read is made to answer LAST, which is the only ordering that can fail: a fill that
 * simply applied whatever came back would leave the dive showing the defaults of a site it is
 * no longer paired to, with the correct `site_id` sitting underneath — §6's pair disagreeing
 * with itself, and nothing on screen to say so.
 */
it('applies the site the diver ended on, not the one they passed through', async () => {
  stubDives({
    dives: [
      ...carriedFromAQuarry(),
      dive({ date: '2026-08-05', siteName: 'Kotelna', siteId: 'site-kotelna' }),
    ],
  });
  let answerBlue: (site: DiveSite | null) => void = () => {};
  mockGetSite.mockImplementation((_db: unknown, id: string) =>
    id === 'site-blue'
      ? new Promise<DiveSite | null>((resolve) => { answerBlue = resolve; })
      : Promise.resolve(siteSaying('Kotelna', 'site-kotelna', { salinity: 'fresh', waterBody: 'quarry' })),
  );
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
  await pickSite(t, 'Kotelna', 'site-kotelna');
  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'quarry' });

  await act(async () => {
    answerBlue(siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], salinity: 'salt', waterBody: 'ocean' }));
  });

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'fresh', waterBody: 'quarry' });
});

/**
 * **A reseed re-derives what the SEED decides, and the site is not the seed.**
 *
 * `useDives()` and `useUnitSystem()` both resolve after this screen's first render, so a diver
 * who picks a site and then has carry-over — or their own unit preference — land underneath it
 * gets `paths` recomputed from the carry-over values. A row whose value is not the last dive's loses
 * its mark there (`seedStateFor`): otherwise the marks come straight back onto rows the catalogue is
 * answering for, and the form offers to clear a site's answer under a caption naming a dive it has
 * never been near.
 */
it('keeps a site-filled row unmarked when the form reseeds under it', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { salinity: 'salt' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Blue Hole', 'site-blue');
  expect(isCarried(t, 'Salinity')).toBe(false);

  // The unit preference arriving late, which is the reseed this screen actually has (the
  // `units` half of the gate — `sourceId` is the other, and either one re-derives the marks).
  mockUseUnitSystem.mockReturnValue('imperial');
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('salt');
  expect(isCarried(t, 'Salinity')).toBe(false);
  // The rows the site never answered for kept theirs, so this is a distinction rather than a
  // reseed that happens to drop every mark.
  expect(isCarried(t, 'Entry')).toBe(true);
  expect(isCarried(t, 'Water body')).toBe(true);
});


// ---------------------------------------------------------------------------------------
// Czech (M3h) — and the other half of §4.1's discharged exception
// ---------------------------------------------------------------------------------------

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
   * **The seven group headers, which are §2.2's own list**, and the core strip's three rows.
   * Asserted as words rather than through `FORM_GROUPS`' keys, because a test comparing a key
   * with itself would stay green over a header that spelled its own title.
   */
  it('heads its groups and its core strip in Czech', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t)).toContain('Nový ponor');
    expect(textIn(t)).toContain('Datum');
    expect(textIn(t)).toContain('Lokalita');
    expect(textIn(t)).toContain('Centrum');
    expect(textIn(t)).toContain('Časy a hloubka');
    expect(textIn(t)).toContain('Plyn a láhve');
    expect(textIn(t)).toContain('Podmínky');
    expect(textIn(t)).toContain('Voda a vstup');
    expect(textIn(t)).toContain('Vybavení');
    expect(textIn(t)).toContain('Lidé');
    expect(textIn(t)).toContain('Poznámky a hodnocení');
    expect(textIn(t)).not.toContain('Times & depth');
  });

  /**
   * **§4.1's exception, discharged, and this is the assertion that says so.** Those ~25 labels
   * were duplicated literals on this screen and on the dive detail; they now come from one
   * `field.*` key each. The proof is that the FORM draws the same Czech words the DETAIL's own
   * Czech test asserts — a literal retyped on either screen would leave English standing here.
   */
  it('labels every field with the word the dive detail reads it back under', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Časy a hloubka');
    await openGroup(t, 'Podmínky');
    await openGroup(t, 'Voda a vstup');
    await openGroup(t, 'Vybavení');
    await openGroup(t, 'Lidé');
    const said = textIn(t);

    expect(said).toContain('Max. hloubka');
    expect(said).toContain('Prům. hloubka');
    expect(said).toContain('Doba ponoru');
    expect(said).toContain('Čas vstupu');
    expect(said).toContain('Počasí');
    expect(said).toContain('Teplota vody');
    expect(said).toContain('Teplota vzduchu');
    expect(said).toContain('Viditelnost');
    expect(said).toContain('Dohlednost');
    expect(said).toContain('Vlny');
    expect(said).toContain('Proud');
    expect(said).toContain('Vlnobití');
    expect(said).toContain('Vstup');
    expect(said).toContain('Slanost');
    expect(said).toContain('Vodní plocha');
    expect(said).toContain('Oblek');
    expect(said).toContain('Tloušťka obleku');
    expect(said).toContain('Zátěž');
    expect(said).toContain('Vyvážení');
    expect(said).toContain('Buddy');
    expect(said).toContain('Průvodce');
    expect(said).not.toContain('Max depth');
    expect(said).not.toContain('Water temp');
  });

  /** The rows behind the cylinder row, read under the same keys as the detail's (#44: the rig,
   * the size chips and *Other*'s three rows; the group's own head is in the #44 block). */
  it('labels the cylinder rows in Czech', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Plyn a láhve');
    await openCylinderIn(t, 'Láhev');
    await pressChip(t, 'Objem', SIZE_CHOICES.indexOf('other'));
    const said = textIn(t);
    expect(said).toContain('Láhev');
    expect(said).toContain('Konfigurace');
    expect(said).toContain('Objem');
    expect(said).toContain('Jiná');
    expect(said).toContain('Neuvedeno');
    expect(said).toContain('Materiál');
    expect(said).toContain('Provozní tlak');
  });

  /** The heading and the save control, with no status switch beside them any more (#40). */
  it('says what it is and what saving will do', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t)).toContain('Nový ponor');
    expect(textIn(t)).toContain('Uložit ponor');
    expect(textIn(t)).not.toContain('Zaznamenaný');
    expect(textIn(t)).not.toContain('Nový plán');
  });

  /** §0.6's carried caption, whose fallback has to be genitive because *z* governs it. */
  it('names where a carried value came from, in the case the preposition governs', async () => {
    stubDives({
      dives: [dive({ id: 'last', siteName: 'Vis', suit: 'wet' })],
      numbers: new Map([['last', 1]]),
    });
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t).join(' ')).toContain('Převzato z #1 — cokoli z toho můžete vymazat');
  });

  /** The way out, which the editors share (`back.cancel`). */
  it('offers the same way out the certification editor offers', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t)).toContain('‹ Zrušit');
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
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t)).toContain('New dive');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Nový ponor');
    expect(textIn(t)).not.toContain('New dive');
  });
});

/** `openCylinder`'s Czech-aware twin: the row is found by its own label, which is now a word
 * rather than a constant. */
async function openCylinderIn(t: RenderResult, label: string) {
  const row = findPickerField(t, label);
  if (!row) throw new Error(`no ${label} row found`);
  if (row.props?.accessibilityState?.expanded === true) return;
  await fireEvent.press(row);
}


/**
 * §0.5's bottom third, while the keyboard is away: Save stands below the scroll, in flow, the last
 * thing on the screen. (Where it goes while the keyboard is up is the next test but one's, #154.)
 */
it('keeps the save control in flow below the scroll while the keyboard is away', async () => {
  const t = await render(<DiveFormScreen mode="create" />);
  const save = findSaveControl(t);
  expect(save).toBeDefined();
  // The footer is the root's LAST child: nothing is drawn over or after it, so the lift
  // moves the bottom of the screen rather than something with a sibling still under it.
  const footer = save!.parent;
  const siblings = footer?.parent?.children ?? [];
  expect(siblings[siblings.length - 1]).toBe(footer);
  // ...and it genuinely has the scroll above it rather than being the only thing there.
  expect(siblings.length).toBeGreaterThan(1);
});

/**
 * M3m, found by the owner using the form: `‹ Cancel` threw away a half-filled dive without
 * asking, and so did the edge-swipe beside it. Deleting a dive has been confirmed since M1d;
 * abandoning one being written was not, which is the same loss arriving through a quieter
 * door — and on a boat, with one thumb, that door is easy to lean on.
 */
describe('leaving a form with unsaved work', () => {
  it('asks before throwing away a dive the diver has started', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await typeInto(t, 'Max depth', '18');

    const event = await tryToLeave();

    // The exit is actually stopped, not merely reported: the guard holding the removal back
    // is what keeps the dive on screen while the question is answered.
    expect(event.defaultPrevented).toBe(true);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('lets an untouched form go without asking', async () => {
    // The commonest exit there is: a diver opens `+`, changes their mind, and leaves. Nothing
    // has been typed, so there is nothing to lose and nothing to ask about.
    await render(<DiveFormScreen mode="create" />);

    const event = await tryToLeave();

    expect(event.defaultPrevented).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  /**
   * **The one that decides whether this guard is usable at all** (§2.1).
   *
   * Carry-over fills a new dive from the last one before the diver touches anything, and
   * `useDives()` resolves AFTER the first render — so the form is re-seeded through
   * react-hook-form's `values` while it is already on screen. If that counted as the diver's
   * own work, every dive after the first would be asked "discard this?" on the way out having
   * had nothing typed into it, and the guard would train them to dismiss it.
   */
  it('does not count carry-over as work the diver did', async () => {
    stubDives({
      dives: [dive({ id: 'previous', siteName: 'Kotelna', buddy: 'Jana', date: '2026-09-06' })],
      numbers: new Map([['previous', 12]]),
    });
    const t = await render(<DiveFormScreen mode="create" />);
    // The carried value really is on screen — otherwise this test would pass against a form
    // that simply never received the carry-over.
    await waitFor(() => expect(shownIn(t, 'Site')).toBe('Kotelna'));

    const event = await tryToLeave();

    expect(event.defaultPrevented).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('goes through with the exit the diver was making when they confirm', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await typeInto(t, 'Max depth', '18');
    const event = await tryToLeave();

    await act(async () => {
      discardButton()?.onPress?.();
    });

    // The SAME action that was blocked, repeated — so confirming a swipe-back swipes back
    // and confirming a Cancel cancels, rather than every exit collapsing into one hard-coded
    // route.
    expect(mockDispatch).toHaveBeenCalledWith(event.data.action);
  });

  it('does not ask on the way out after a save', async () => {
    // A successful save leaves through `router.back()`, which removes this route exactly as
    // Cancel does — and the form is at its dirtiest at that moment. Asking a diver whether to
    // discard the dive they just saved is the guard firing on its own success.
    mockCreate.mockResolvedValue(undefined);
    const t = await render(<DiveFormScreen mode="create" />);
    await typeInto(t, 'Max depth', '18');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());

    const event = await tryToLeave();

    expect(event.defaultPrevented).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
  });
});

/**
 * **The half of M3m's guard that its `beforeRemove` listener could not do**, found on the
 * device rather than here: swiping back from a dirty form showed the discard question *and left anyway*, with
 * React Navigation's own error underneath it — *"the screen was removed natively but didn't
 * get removed from JS state… not fully supported in native-stack"*. The native stack pops on
 * the gesture before JS is asked, so `preventDefault` has nothing left to prevent.
 *
 * So the gesture is switched off exactly while there is something to lose, which is React
 * Navigation's own documented answer for native-stack. `‹ Cancel` is then the one way out and
 * it is guarded, and no exit discards a dive silently — the same promise, kept by a different
 * mechanism than the listener alone could keep.
 */
describe('the swipe-back gesture on a form with unsaved work', () => {
  it('is switched off while there is work to lose', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await typeInto(t, 'Max depth', '18');

    expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  });

  it('is left alone on a form with nothing in it', async () => {
    // A diver who opened `+` and changed their mind keeps every way out they normally have —
    // the gesture is disabled for the dive's sake, not for the screen's.
    await render(<DiveFormScreen mode="create" />);

    expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
  });
});

/**
 * #154, undoing M3m's lift: the keyboard has a way out now, so Save gives its room over the keys back to
 * the form. It is the page's last thing while the keyboard is up, and back on the bottom edge after.
 */
it('moves Save to the end of the page while the keyboard is up', async () => {
  const saveIsInTheScroll = async (shown: boolean) => {
    mockKeyboardShown.mockReturnValue(shown);
    const t = await render(<DiveFormScreen mode="create" />);
    const [scroll] = t.container.queryAll((n) => n.props.contentContainerStyle !== undefined);
    if (!scroll || findSaveControl(t) === undefined) throw new Error('the form has no scroll or no Save');
    return scroll.queryAll((n) => n.props.accessibilityLabel === 'Save dive').length > 0;
  };
  expect(await saveIsInTheScroll(false)).toBe(false);
  expect(await saveIsInTheScroll(true)).toBe(true);
});

/**
 * **M3n, and it was found by typing a site name into the running app.** `Divoka Sarka - hlavni
 * lom` came out as `Divoká sarka - hlavni lom`: iOS' autocorrect added an accent to one word
 * and took the capital off the next, with nothing on screen to say it had happened.
 *
 * A site and a centre are named on their own pages since issue #19 (the picker's search and the
 * *New dive site* page hold the same rule); the two names still typed on this form are a buddy
 * and a guide, and a proper noun is exactly the kind of word a dictionary has no business having
 * an opinion about. `FormField`'s own docblock argued the other way ("a site name, a buddy and a
 * dive centre — every other text field in this app — must" be corrected); using it said
 * otherwise.
 *
 * Set explicitly per field rather than inferred from `history` — that prop means "this field
 * autocompletes", which is a different question, and `FormField` already records why the two
 * are not joined.
 */
describe('the two name fields', () => {
  const NAME_FIELDS = ['Buddy', 'Guide'];

  it('lets no keyboard rewrite a name the diver typed', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'People');

    for (const label of NAME_FIELDS) {
      const input = findTextInput(t, label);
      expect(input).toBeDefined();
      expect(input?.props.autoCorrect).toBe(false);
      // The red squiggle is the same dictionary having the same opinion, drawn rather than
      // applied — noise under every Czech name a diver enters.
      expect(input?.props.spellCheck).toBe(false);
    }
  });

  it('still capitalises them as names, since that is what they are', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'People');

    for (const label of NAME_FIELDS) {
      // `words`, not `sentences`: "jana nováková" is a person called Jana Nováková, and
      // §2.3's matching already ignores case — so this is cosmetic, and in the diver's favour
      // rather than the dictionary's.
      expect(findTextInput(t, label)?.props.autoCapitalize).toBe('words');
    }
  });
});

// --- #53: the water body sets the salinity ---
//
// Whatever sets the water body sets the salinity with it. The ocean is salt and its Salinity row
// is not drawn; any other water body brings fresh, *from the water body*, unless the last dive or
// the site said otherwise for that same water; a salinity set by hand lasts until the water body
// changes. The site's half is under M2s above.

/** How many rows say *from the water body* — only ever the Salinity row. */
const fromTheWaterBody = (t: RenderResult) => t.queryAllByText('from the water body').length;

it('hides Salinity for an ocean and saves salt', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('ocean'));

  expect(findChip(t, 'Salinity', 0)).toBeUndefined();
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'ocean', salinity: 'salt' });
});

it('brings Fresh, from the water body, when the diver taps Lake', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'ocean', salinity: 'salt' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
  expect(isCarried(t, 'Salinity')).toBe(false);
});

it('keeps a salt carried with its lake, marked as carried', async () => {
  stubDives({ dives: carriedFromASaltLake() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('salt');
  expect(isCarried(t, 'Salinity')).toBe(true);
  expect(fromTheWaterBody(t)).toBe(0);
});

it('seeds Fresh from the water body when the last dive named a lake and no salinity', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'lake', salinity: null })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
  expect(isCarried(t, 'Salinity')).toBe(false);
});

it('seeds salt and no row when the last dive was in the ocean', async () => {
  // Stored before #53, with a fresh nobody could see past an ocean: the new dive does not carry it.
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'ocean', salinity: 'fresh' })] });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-21' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  expect(findChip(t, 'Salinity', 0)).toBeUndefined();
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'ocean', salinity: 'salt' });
});

it('drops a Salt set by hand when the water body changes', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('salt');

  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
});

it('keeps the rule’s salinity when carry-over resolves again', async () => {
  stubDives({ dives: carriedFromASaltLake() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');

  stubDives({
    dives: [
      dive({
        date: '2026-08-21',
        siteName: 'Silfra', siteId: 'site-silfra',
        entry: 'shore', salinity: 'salt', waterBody: 'lake',
        buddy: 'Ondra',
      }),
      dive({ date: '2026-08-10', siteName: 'Blue Hole', siteId: 'site-blue' }),
    ],
  });
  await t.rerender(<DiveFormScreen mode="create" />);
  await openGroup(t, 'People');
  expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
  expect(isCarried(t, 'Salinity')).toBe(false);
});

it('lets the salinity fall back when the diver clears a carried water body', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'lake', salinity: null })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  expect(fromTheWaterBody(t)).toBe(1);

  await pressClear(t, 'Water body');

  // No water body is today's rule: the last dive said no salinity, so the row holds none.
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBeUndefined();
  expect(fromTheWaterBody(t)).toBe(0);
});

it('leaves a stored ocean dive’s fresh alone when it is saved untouched', async () => {
  const target = dive({ id: 'target', date: '2026-08-16', waterBody: 'ocean', salinity: 'fresh' });
  stubDives({ dives: [target] });
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);

  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
  expect(writtenPatch()).not.toHaveProperty('salinity');
});

// --- #53, the final review: the rule's salinity across a reseed ---
//
// `keepDirtyValues` keeps only what react-hook-form RECORDED as changed, and a value the rule
// wrote that equals the seed's — or one the seed itself wrote — is never recorded. These are the
// reseeds that used to lose it: the unit preference arriving late, and a newer dive landing.

it('keeps the rule’s Fresh and its caption when the unit preference arrives late', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'lake', salinity: null })] });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-21' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  mockUseUnitSystem.mockReturnValue('imperial');
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'lake', salinity: 'fresh' });
});

it('keeps the ocean’s salt when the unit preference arrives late', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'ocean', salinity: 'fresh' })] });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-21' }));
  const t = await render(<DiveFormScreen mode="create" />);

  mockUseUnitSystem.mockReturnValue('imperial');
  await t.rerender(<DiveFormScreen mode="create" />);

  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'ocean', salinity: 'salt' });
});

it('keeps the rule’s Fresh when a newer dive lands, even where it equals the old carry-over', async () => {
  // Carry-over says Lake · Fresh, so the River's fresh equals the seed and is never recorded.
  stubDives({ dives: carriedFromAQuarry() });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('river'));
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');

  stubDives({
    dives: [
      dive({ date: '2026-08-21', siteName: 'Silfra', siteId: 'site-silfra', entry: 'shore', salinity: 'salt', waterBody: 'lake' }),
      ...carriedFromAQuarry(),
    ],
  });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(chosenChip(t, 'Water body', WATER_BODY_VALUES)).toBe('river');
  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  expect(fromTheWaterBody(t)).toBe(1);
  expect(isCarried(t, 'Salinity')).toBe(false);
});

it('saves salt for an ocean that carry-over brings after the diver chose a salinity', async () => {
  stubDives({ dives: [] });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-21' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('fresh'));

  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'ocean', salinity: 'salt' })] });
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(findChip(t, 'Salinity', 0)).toBeUndefined();
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'ocean', salinity: 'salt' });
});

// --- #53, review round 1 on PR #80 ---

it('keeps a salinity the diver chose when the form reseeds, even one equal to the rule’s', async () => {
  // The seed's Fresh is the rule's; Salt then Fresh by hand leaves a value react-hook-form does
  // not record as changed, so only `SeedState.held` can carry it across the reseed.
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'lake', salinity: null })] });
  mockCreate.mockResolvedValue(dive({ date: '2026-08-21' }));
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('salt'));
  await pressChip(t, 'Salinity', SALINITY_VALUES.indexOf('fresh'));

  mockUseUnitSystem.mockReturnValue('imperial');
  await t.rerender(<DiveFormScreen mode="create" />);

  expect(chosenChip(t, 'Salinity', SALINITY_VALUES)).toBe('fresh');
  await pressSave(t);
  await waitFor(() => expect(mockCreate).toHaveBeenCalled());
  expect(writtenInput()).toMatchObject({ waterBody: 'lake', salinity: 'fresh' });
});

it('leaves a stored dive alone when the diver re-picks the site it is already at', async () => {
  const target = dive({
    id: 'target', date: '2026-08-16',
    siteName: 'Silfra', siteId: 'site-silfra',
    entry: 'shore', salinity: 'salt', waterBody: 'lake',
  });
  stubDives({ dives: [target] });
  stubCatalogueRows({ 'site-silfra': siteSaying('Silfra', 'site-silfra', { entry: ['boat'], salinity: 'fresh', waterBody: 'quarry' }) });
  mockUpdate.mockResolvedValue(target);
  const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
  await openGroup(t, 'Water & entry');

  await pickSite(t, 'Silfra', 'site-silfra');

  expect(waterRows(t)).toEqual({ entry: 'shore', salinity: 'salt', waterBody: 'lake' });
  await pressSave(t);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
  expect(writtenPatch()).not.toHaveProperty('entry');
  expect(writtenPatch()).not.toHaveProperty('salinity');
  expect(writtenPatch()).not.toHaveProperty('waterBody');
});

it('leaves a new dive’s rows alone when the diver re-picks the site carry-over brought', async () => {
  stubDives({ dives: carriedFromAQuarry() });
  stubCatalogueRows({ 'site-silfra': siteSaying('Silfra', 'site-silfra', { entry: ['shore'], waterBody: 'quarry' }) });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'));

  // Changing the site sets what it knows; picking the one the dive is already at changes nothing.
  await pickSite(t, 'Silfra', 'site-silfra');

  expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'fresh', waterBody: 'lake' });
});

it('hands New dive site no salinity the water body chose, so it says so itself', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'lake', salinity: null })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');
  expect(fromTheWaterBody(t)).toBe(1);

  const site = await openPlace(t, 'Site');

  expect(site.dive).toMatchObject({ waterBody: 'lake', salinity: null });
  await regainFocus();
});

it('hides Salinity for an ocean stored with stray spaces', async () => {
  stubDives({ dives: [dive({ date: '2026-08-20', waterBody: 'ocean ' as Dive['waterBody'], salinity: 'salt' })] });
  const t = await render(<DiveFormScreen mode="create" />);
  await openGroup(t, 'Water & entry');

  expect(findChip(t, 'Salinity', 0)).toBeUndefined();
});

/**
 * **What a gesture put in the three rows stays there when a newer dive lands, and a row that is still the
 * last dive's follows the newest one.** `keepDirtyValues` keeps only what react-hook-form RECORDED as
 * changed, and a site that says what the last dive already said, or a chip tapped back to it, records
 * nothing. So the dive at the picked site was saved with the water of a dive logged somewhere else.
 */
describe('the water and entry, when a newer dive with others lands', () => {
  /** Stated, so that a site pick assumes no size: that write alone would count as the diver's work. */
  const cylinder = [tank({ sizeL: 12 })];
  const reef = { siteName: 'Ras Reef', siteId: 'site-ras', entry: 'boat', salinity: 'salt', waterBody: 'ocean' } as const;
  const pond = { siteName: 'Kotelna', siteId: 'site-kotelna', entry: 'shore', salinity: 'fresh', waterBody: 'lake' } as const;

  async function openOver(last: Partial<Dive>): Promise<RenderResult> {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    stubDives({ dives: [dive({ id: 'last', date: '2026-08-20', buddy: 'Petr', tanks: cylinder, ...last })] });
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Water & entry');
    return t;
  }

  /** Lands a newer dive, and proves it did by a field nothing here touches. */
  async function land(t: RenderResult, newer: Partial<Dive>, buddy = 'Ondra') {
    stubDives({ dives: [dive({ id: buddy, date: '2026-08-21', buddy, tanks: cylinder, ...newer })] });
    await t.rerender(<DiveFormScreen mode="create" />);
    await openGroup(t, 'People');
    expect(findTextInput(t, 'Buddy')?.props?.value).toBe(buddy);
  }

  /** The three rows, with `↵` where the row says its value is the last dive's. */
  const marked = (t: RenderResult) => {
    const { entry, salinity, waterBody } = waterRows(t);
    const said = (label: string, value: string | undefined) => (isCarried(t, label) ? `${value} ↵` : value);
    return { entry: said('Entry', entry), salinity: said('Salinity', salinity), waterBody: said('Water body', waterBody) };
  };

  async function saved(t: RenderResult) {
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    return writtenInput();
  }

  const asks = () => (usePreventRemove as jest.Mock).mock.lastCall?.[0] as boolean;
  const tap = (t: RenderResult, label: 'Entry' | 'Salinity' | 'Water body', value: string) => {
    const values: readonly string[] = { Entry: ENTRY_VALUES, Salinity: SALINITY_VALUES, 'Water body': WATER_BODY_VALUES }[label];
    return pressChip(t, label, values.indexOf(value));
  };

  /** Picks a site whose row is read only when the returned function is called. */
  async function pickUnread(t: RenderResult, name: string, row: DiveSite): Promise<() => void> {
    let answer: () => void = () => {};
    mockGetSite.mockImplementationOnce(() => new Promise((resolve) => { answer = () => resolve(row); }));
    await pickSite(t, name, row.id);
    return () => answer();
  }

  it('are the picked site’s, where it says what the last dive said', async () => {
    stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }) });
    const t = await openOver(reef);
    await pickSite(t, 'Blue Hole', 'site-blue');
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: undefined, waterBody: 'ocean ↵' });

    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
    await land(t, { ...pond, waterBody: 'river' }, 'Jana');
    expect(marked(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
    // A dive that agrees with the site gives the mark back: the value is the last dive's again.
    await land(t, reef, 'Eva');
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: undefined, waterBody: 'ocean ↵' });

    expect(await saved(t)).toMatchObject({ siteId: 'site-blue', entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('are the picked site’s over what the diver had tapped before it', async () => {
    stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }) });
    const t = await openOver(pond);
    await tap(t, 'Entry', 'other');
    await tap(t, 'Water body', 'river');
    await pickSite(t, 'Blue Hole', 'site-blue');
    await land(t, { ...pond, waterBody: 'quarry' });
    expect(marked(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
    expect(await saved(t)).toMatchObject({ entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('are saved as the picked site’s', async () => {
    stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }) });
    const t = await openOver(reef);
    await pickSite(t, 'Blue Hole', 'site-blue');
    await land(t, pond);
    expect(await saved(t)).toMatchObject({ siteId: 'site-blue', entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('are the site’s own salinity, where the last dive’s was the same', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Salt Lake', 'site-lake', { salinity: 'salt', waterBody: 'lake' }) });
    const t = await openOver({ ...pond, salinity: 'salt' });
    await pickSite(t, 'Salt Lake', 'site-lake');
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'salt', waterBody: 'lake ↵' });
  });

  it('are the newer dive’s, and marked as its, where the picked site says nothing', async () => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver(reef);
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
    expect(await saved(t)).toMatchObject({ siteId: 'site-quiet', entry: 'shore', salinity: 'fresh', waterBody: 'lake' });
  });

  it.each([
    { newer: 'the same water, fresh', water: 'lake', salinity: 'fresh', reads: 'fresh ↵', caption: 0 },
    // Another water's salinity does not follow the dive into this one: the rule answers.
    { newer: 'another water', water: 'ocean', salinity: 'salt', reads: 'fresh', caption: 1 },
  ] as const)('leave the salinity to the newer dive when only the water is the site’s: $newer', async ({ water, salinity, reads, caption }) => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver({ ...pond, salinity: 'salt' });
    await pickSite(t, 'Long Lake', 'site-lake');
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake ↵' });

    await land(t, { ...pond, waterBody: water, salinity });
    expect(marked(t)).toMatchObject({ salinity: reads, waterBody: water === 'lake' ? 'lake ↵' : 'lake' });
    expect(fromTheWaterBody(t)).toBe(caption);
    expect(await saved(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
  });

  it('stay as they are when the diver picked the last dive’s own site again', async () => {
    stubCatalogueRows({});
    const t = await openOver(reef);
    await pickSite(t, reef.siteName, reef.siteId);
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: undefined, waterBody: 'ocean ↵' });
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
    expect(await saved(t)).toMatchObject({ siteId: reef.siteId, entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('are the newer dive’s again once the picked site is cleared', async () => {
    stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }) });
    const t = await openOver(reef);
    await pickSite(t, 'Blue Hole', 'site-blue');
    await clearPlace(t, 'Site');
    await act(async () => {});
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('are the newer dive’s again once the last dive’s own site, picked again, is cleared', async () => {
    const t = await openOver(reef);
    await pickSite(t, reef.siteName, reef.siteId);
    await clearPlace(t, 'Site');
    await act(async () => {});
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('are the newer dive’s where the site says nothing, however often the diver picked it', async () => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver(reef);
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('are let go by a site that answered them once the next one says nothing', async () => {
    stubCatalogueRows({
      'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }),
      'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}),
    });
    const t = await openOver(reef);
    await pickSite(t, 'Blue Hole', 'site-blue');
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    await land(t, pond);
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('follow every newer dive where the site says nothing, whatever the site before it said', async () => {
    stubCatalogueRows({
      'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }),
      'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}),
    });
    const t = await openOver(pond);
    await pickSite(t, 'Blue Hole', 'site-blue');
    await land(t, { ...pond, salinity: 'salt' });
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'salt ↵', waterBody: 'lake ↵' });
    await land(t, { ...pond, entry: 'other', waterBody: 'river' }, 'Jana');
    expect(marked(t)).toEqual({ entry: 'other ↵', salinity: 'fresh ↵', waterBody: 'river ↵' });
    await land(t, reef, 'Eva');
    expect(await saved(t)).toMatchObject({ entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  it('take the salinity of a newer dive in the site’s own water, where the last one named none', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver({ ...pond, salinity: null });
    await pickSite(t, 'Long Lake', 'site-lake');
    await land(t, { ...pond, salinity: 'salt' });
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake ↵' });
    expect(fromTheWaterBody(t)).toBe(0);
  });

  it('keep the salinity that came with the water the diver tapped', async () => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver({ ...pond, salinity: 'salt', siteName: 'Kotelna', siteId: 'site-kotelna' });
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake' });
    await land(t, pond);
    expect(marked(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
    // Neither a cleared site nor one that says nothing has an opinion on either.
    await clearPlace(t, 'Site');
    await act(async () => {});
    expect(marked(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
  });

  it.each([
    { brought: 'salt', next: 'fresh' },
    { brought: 'fresh', next: 'salt' },
  ] as const)('keep the $brought that came with the tapped water, whatever place is picked or cleared after', async ({ brought, next }) => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver({ ...pond, salinity: brought });
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    await land(t, { ...pond, salinity: next });
    expect(marked(t)).toMatchObject({ salinity: brought, waterBody: 'lake' });
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    expect(marked(t)).toMatchObject({ salinity: brought, waterBody: 'lake' });
    await clearPlace(t, 'Site');
    await act(async () => {});
    expect(marked(t)).toMatchObject({ salinity: brought, waterBody: 'lake' });
  });

  it('keep the salinity that stayed when the diver emptied the water, at a site that says nothing', async () => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver({ ...pond, salinity: 'salt' });
    await pressClear(t, 'Water body');
    await land(t, pond);
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    expect(marked(t)).toMatchObject({ salinity: 'salt', waterBody: undefined });
  });

  // The site has taken the water over from the tap, and the salinity goes with it.
  it('give up the salinity that came with the tapped water, once a site names that water itself', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver({ ...pond, salinity: 'salt' });
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    await pickSite(t, 'Long Lake', 'site-lake');
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake ↵' });
    await land(t, pond);
    expect(marked(t)).toMatchObject({ salinity: 'fresh ↵', waterBody: 'lake ↵' });
    await clearPlace(t, 'Site');
    await act(async () => {});
    await land(t, reef, 'Jana');
    await land(t, { ...pond, waterBody: 'river' }, 'Eva');
    expect(marked(t)).toMatchObject({ salinity: 'fresh ↵', waterBody: 'river ↵' });
    expect(fromTheWaterBody(t)).toBe(0);
  });

  it('are the newest dive’s salinity, too, where it landed before the site that names the tapped water', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver(reef);
    await tap(t, 'Water body', 'lake');
    await land(t, { ...pond, salinity: 'salt' });
    expect(marked(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
    await pickSite(t, 'Long Lake', 'site-lake');
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake ↵' });
  });

  it('keep the salinity of water tapped while the site was still being read, though it names that water', async () => {
    const t = await openOver({ ...pond, salinity: 'salt' });
    const read = await pickUnread(t, 'Long Lake', siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }));
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    await land(t, pond);
    await act(async () => read());
    expect(marked(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
  });

  it('keep a salinity the diver tapped themselves, at a site that names its water', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver(pond);
    await tap(t, 'Salinity', 'salt');
    await pickSite(t, 'Long Lake', 'site-lake');
    await land(t, { ...pond, entry: 'boat' });
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: 'salt', waterBody: 'lake ↵' });
  });

  it('give up the salinity the site gave the tapped water, once the site goes', async () => {
    stubCatalogueRows({ 'site-salt': siteSaying('Salt Pan', 'site-salt', { salinity: 'salt' }) });
    const t = await openOver({ ...pond, salinity: 'salt', waterBody: 'river' });
    await pickSite(t, 'Salt Pan', 'site-salt');
    await tap(t, 'Water body', 'lake');
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: 'lake' });
    await land(t, { ...pond, waterBody: 'river' });
    expect(marked(t)).toMatchObject({ salinity: 'salt', waterBody: 'lake' });
    await clearPlace(t, 'Site');
    await act(async () => {});
    expect(marked(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
    // It is the lake's from here on, whatever dive lands.
    await land(t, { ...pond, salinity: 'salt' }, 'Jana');
    expect(marked(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
    expect(fromTheWaterBody(t)).toBe(1);
  });

  // Salt with no water named is that dive's, and says nothing about the water of another.
  it('are both the newer dive’s where the last one named a salinity and no water', async () => {
    const t = await openOver({ ...pond, salinity: 'salt', waterBody: null });
    await pickSite(t, pond.siteName, pond.siteId);
    expect(marked(t)).toMatchObject({ salinity: 'salt ↵', waterBody: undefined });
    await land(t, pond);
    expect(marked(t)).toMatchObject({ salinity: 'fresh ↵', waterBody: 'lake ↵' });
  });

  it('keep the tapped water’s salinity at a site that says nothing, too', async () => {
    stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
    const t = await openOver({ ...pond, salinity: 'salt' });
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    await pickSite(t, 'Quiet Reef', 'site-quiet');
    await land(t, reef);
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: 'salt ↵', waterBody: 'lake' });
    expect(await saved(t)).toMatchObject({ entry: 'boat', salinity: 'salt', waterBody: 'lake' });
  });

  it('are the diver’s salinity again once an ocean dive that hid it is no longer the last', async () => {
    const t = await openOver(pond);
    await tap(t, 'Salinity', 'salt');
    await tap(t, 'Salinity', 'fresh');
    await land(t, reef);
    expect(marked(t)).toEqual({ entry: 'boat ↵', salinity: undefined, waterBody: 'ocean ↵' });
    await land(t, { ...pond, salinity: 'salt' }, 'Jana');
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'fresh', waterBody: 'lake ↵' });
    expect(fromTheWaterBody(t)).toBe(0);
  });

  it('are the last dive’s again, and marked, when its own site was picked and the water tapped away and back', async () => {
    const t = await openOver({ ...pond, salinity: 'salt' });
    await pickSite(t, pond.siteName, pond.siteId);
    await tap(t, 'Water body', 'river');
    expect(marked(t)).toMatchObject({ salinity: 'fresh', waterBody: 'river' });
    await tap(t, 'Water body', 'lake');
    expect(marked(t)).toEqual({ entry: 'shore ↵', salinity: 'salt ↵', waterBody: 'lake' });
  });

  it('keep what the diver tapped before picking the last dive’s own site again', async () => {
    const t = await openOver(reef);
    await tap(t, 'Entry', 'shore');
    await pickSite(t, reef.siteName, reef.siteId);
    await land(t, { ...pond, entry: 'other' });
    expect(marked(t)).toEqual({ entry: 'shore', salinity: undefined, waterBody: 'ocean' });
  });

  it('keep the salinity the site’s water body chose, and what it says of itself', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const t = await openOver({ ...pond, salinity: null });
    await pickSite(t, 'Long Lake', 'site-lake');
    expect(fromTheWaterBody(t)).toBe(1);
    await land(t, reef);
    expect(marked(t)).toMatchObject({ salinity: 'fresh', waterBody: 'lake' });
    expect(fromTheWaterBody(t)).toBe(1);
  });

  it.each([
    { row: 'Entry', away: 'shore', back: 'boat', field: 'entry' },
    { row: 'Water body', away: 'river', back: 'ocean', field: 'waterBody' },
  ] as const)('keep $row tapped away and back to what the last dive said', async ({ row, away, back, field }) => {
    const t = await openOver(reef);
    await tap(t, row, away);
    await tap(t, row, back);
    await land(t, pond);
    expect(marked(t)[field]).toBe(back);
    expect(await saved(t)).toMatchObject({ [field]: back });
  });

  it.each([
    { row: 'Entry', value: 'boat', field: 'entry' },
    { row: 'Water body', value: 'river', field: 'waterBody' },
  ] as const)('leave $row empty when it was tapped on and off over an empty row', async ({ row, value, field }) => {
    const t = await openOver({});
    await tap(t, row, value);
    await tap(t, row, value);
    await land(t, pond);
    expect(marked(t)[field]).toBeUndefined();
    expect(Object.keys(await saved(t))).not.toContain(field);
  });

  it.each([
    { row: 'Entry', value: 'boat' },
    { row: 'Water body', value: 'river' },
    { row: 'Salinity', value: 'salt' },
  ] as const)('still ask before a tapped $row is thrown away', async ({ row, value }) => {
    const t = await openOver(pond);
    expect(asks()).toBe(false);
    await tap(t, row, value);
    expect(asks()).toBe(true);
    await land(t, { ...pond, entry: 'other' });
    expect(asks()).toBe(true);
  });

  it('ask nothing when the diver put back what the last dive said', async () => {
    const unsaid = { ...pond, salinity: null };
    const t = await openOver(unsaid);
    await tap(t, 'Water body', 'river');
    await tap(t, 'Water body', 'lake');
    expect(asks()).toBe(false);
    await land(t, unsaid);
    expect(asks()).toBe(false);
    await land(t, reef, 'Jana');
    expect(asks()).toBe(true);
  });

  it('ask nothing over a form the diver has not touched', async () => {
    const t = await openOver(reef);
    await land(t, pond);
    expect(asks()).toBe(false);
  });

  // Edit mode seeds again when the unit preference arrives, from the stored dive as it is by then.
  it('are the picked site’s on a stored dive that a sync changed meanwhile', async () => {
    mockUpdate.mockResolvedValue(dive());
    stubCatalogueRows({ 'site-blue': siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' }) });
    const stored = { id: 'target', date: '2026-08-20', maxDepthM: 30 };
    stubDives({ dives: [dive({ ...stored, ...reef })] });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');
    await pickSite(t, 'Blue Hole', 'site-blue');

    stubDives({ dives: [dive({ ...stored, ...pond })] });
    mockUseUnitSystem.mockReturnValue('imperial');
    await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);
    expect(findTextInput(t, 'Max depth')?.props?.value).toBe('98');

    expect(waterRows(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).toMatchObject({ siteId: 'site-blue', entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
  });

  /**
   * **A sync lands between two of the diver's gestures, not inside one**, so React may draw the newer dive
   * and run the effects that reset the form to it a moment later. `inBetween` happens in that moment.
   */
  describe('and a gesture falls between the newer dive being drawn and the form being reset to it', () => {
    const river = { ...pond, entry: 'other', waterBody: 'river' } as const;
    const acting = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean };
    let show: (dives: Dive[]) => void;
    let inBetween: (() => void) | null = null;

    async function openLive(last: Partial<Dive>): Promise<RenderResult> {
      const first = [dive({ id: 'last', date: '2026-08-20', buddy: 'Petr', tanks: cylinder, ...last })];
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      mockUseDives.mockImplementation(function useLiveDives() {
        const [dives, setDives] = useState(first);
        useLayoutEffect(() => {
          show = setDives;
          const gesture = inBetween;
          inBetween = null;
          if (gesture !== null) queueMicrotask(gesture);
        }, [dives]);
        return { dives, numbers: new Map<string, number>(), error: undefined, resolved: true };
      });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Water & entry');
      return t;
    }

    async function landAround(t: RenderResult, newer: Partial<Dive>, gesture: () => void) {
      inBetween = gesture;
      acting.IS_REACT_ACT_ENVIRONMENT = false;
      show([dive({ id: 'newer', date: '2026-08-21', buddy: 'Ondra', tanks: cylinder, ...newer })]);
      await new Promise((done) => setTimeout(done, 100));
      acting.IS_REACT_ACT_ENVIRONMENT = true;
      await act(async () => {});
      expect(inBetween).toBeNull();
      await openGroup(t, 'People');
      expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Ondra');
    }

    const blue = siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' });

    it.each([
      { after: 'as the first gesture', last: reef, next: pond, before: false },
      { after: 'after a site that says nothing', last: pond, next: river, before: true },
    ])('are the site’s, read in that moment $after', async ({ last, next, before }) => {
      stubCatalogueRows({ 'site-quiet': siteSaying('Quiet Reef', 'site-quiet', {}) });
      const t = await openLive(last);
      if (before) await pickSite(t, 'Quiet Reef', 'site-quiet');
      const read = await pickUnread(t, 'Blue Hole', blue);
      await landAround(t, next, read);
      expect(marked(t)).toEqual({ entry: 'boat', salinity: undefined, waterBody: 'ocean' });
      expect(await saved(t)).toMatchObject({ siteId: 'site-blue', entry: 'boat', salinity: 'salt', waterBody: 'ocean' });
    });

    it('are what the diver tapped in that moment', async () => {
      const t = await openLive(pond);
      await tap(t, 'Entry', 'other');
      const boat = findChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'))!;
      // The press itself: `fireEvent` would run the waiting effects before it.
      const press = () => boat.props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
      await landAround(t, river, press);
      expect(marked(t)).toEqual({ entry: 'boat', salinity: 'fresh ↵', waterBody: 'river ↵' });
      expect(await saved(t)).toMatchObject({ entry: 'boat', salinity: 'fresh', waterBody: 'river' });
    });
  });

  it('say of a stored dive what its picked site’s water says, once a sync moved it to other water', async () => {
    stubCatalogueRows({ 'site-lake': siteSaying('Long Lake', 'site-lake', { waterBody: 'lake' }) });
    const stored = { id: 'target', date: '2026-08-20' };
    stubDives({ dives: [dive({ ...stored, ...pond })] });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');
    await pickSite(t, 'Long Lake', 'site-lake');

    stubDives({ dives: [dive({ ...stored, ...reef })] });
    mockUseUnitSystem.mockReturnValue('imperial');
    await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);
    expect(waterRows(t)).toEqual({ entry: 'boat', salinity: 'fresh', waterBody: 'lake' });
    expect(fromTheWaterBody(t)).toBe(1);
  });

  // The ocean is salt by the rule, and a dive stored before it keeps what it says until its water is asked for.
  it.each([
    { gesture: 'only the entry was tapped', again: false },
    { gesture: 'its own site was picked again', again: true },
  ])('leave a stored dive’s water as it says it when $gesture, then the site cleared', async ({ again }) => {
    mockUpdate.mockResolvedValue(dive());
    const stored = { id: 'target', date: '2026-08-20', waterBody: 'ocean', salinity: 'fresh', entry: 'boat', siteId: 'site-ras', siteName: 'Ras Reef' } as const;
    stubDives({ dives: [dive(stored)] });
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Water & entry');
    await tap(t, 'Entry', 'shore');
    if (again) await pickSite(t, 'Ras Reef', 'site-ras');
    await clearPlace(t, 'Site');
    await act(async () => {});
    mockUseUnitSystem.mockReturnValue('imperial');
    await t.rerender(<DiveFormScreen mode="edit" diveId="target" />);
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).toMatchObject({ siteId: null, entry: 'shore' });
    expect(Object.keys(writtenPatch())).not.toContain('salinity');
  });
});

// --- #44: the back gas — gas chips, one cylinder row, two pressures, the live assumption ---
//
// A recreational diver knows their gas and their two pressures, and not the cylinder the shop
// handed them. So the form assumes the usual rental cylinder of the site's country, marks it ≈,
// and keeps it only where a pressure makes it compute something. Everything below is read off
// the screen and the write, never off the components' props.
describe('Gas & cylinders (#44)', () => {
  /** A catalogue holding one site per country code, each `site-<code>` and named for it. */
  function stubSitesIn(...codes: string[]) {
    mockUseDiveSites.mockReturnValue({
      sites: codes.map((code) => ({ ...catalogued(`Site ${code}`, `site-${code.toLowerCase()}`), country: code })),
      resolved: true,
      error: undefined,
    });
  }

  /** The gas chip a row shows as chosen, by its word. */
  function chosenGas(t: RenderResult): string | undefined {
    return ['Air', 'Nitrox', 'Trimix'].find((_word, index) => findChip(t, 'Gas', index)?.props?.accessibilityState?.selected === true);
  }

  /** The size chips in the board's order: Not specified · 10 l · 12 l · 15 l · AL80 · Other. */
  const SIZE = { notSpecified: 0, l10: 1, l12: 2, l15: 3, al80: 4, other: 5 } as const;

  /** The cylinders the one save wrote, as whole tanks. */
  const saved = () => (writtenTanks() ?? []) as unknown as Tank[];


  it('opens a first dive on Air with an assumed 12 l steel, usual size, and empty pressures', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    expect(chosenGas(t)).toBe('Air');
    // Air needs no figure, so no O₂ box is drawn for it.
    expect(findTextInput(t, O2_LABEL)).toBeUndefined();
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    expect(textIn(t)).toContain('the usual size');
    expect(findPickerField(t, 'Cylinder')?.props?.accessibilityHint).toBe('the usual size');
    // A summary to read, not rows to fill: the row starts closed over an assumption.
    expect(findPickerField(t, 'Cylinder')?.props?.accessibilityState?.expanded).toBe(false);
    expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('');
    expect(findTextInput(t, 'End pressure')?.props?.value).toBe('');
    expect(pressureRowUnit(t)).toBe('bar');
  });

  it('lays the back gas out as Gas, then Cylinder, then Pressure', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    const rows = new Set(['Gas', 'Cylinder', 'Pressure']);
    expect(textIn(t).filter((said) => rows.has(said))).toEqual(['Gas', 'Cylinder', 'Pressure']);
  });

  it("assumes from the site's country: AL80 in Egypt, captioned usual in Egypt", async () => {
    stubSitesIn('EG');
    stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg' })] });
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    expect(textIn(t)).toContain('usual in Egypt');

    // Opened, the assumed size stands in the chips as a dashed outline, not as a choice, and the
    // helper line says what the ≈ means.
    await openCylinder(t);
    const al80 = findChip(t, 'Size', SIZE.al80);
    expect(al80?.props?.accessibilityLabel).toBe('Size: AL80');
    expect(wears(al80!, makeStyles('light').formChipAssumed)).toBe(true);
    expect(al80?.props?.accessibilityState?.selected).toBe(false);
    expect(textIn(t)).toContain(translated('form.assumedHelp'));
  });

  it('follows the latest of two quick site changes', async () => {
    stubSitesIn('EG', 'HR');
    const t = await render(<DiveFormScreen mode="create" />);
    const request = await openPlace(t, 'Site');
    await act(async () => {
      request.onPick({ id: 'site-eg', name: 'Site EG' });
      request.onPick({ id: 'site-hr', name: 'Site HR' });
    });
    await regainFocus();
    expect(shownIn(t, 'Site')).toBe('Site HR');
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    expect(textIn(t)).toContain('usual in Croatia');
    expect(textIn(t)).not.toContain('usual in Egypt');

    // ...and the other way round, so the answer is the latest site's and not the first's.
    await pickPlace(t, 'Site', { id: 'site-eg', name: 'Site EG' });
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    expect(textIn(t)).toContain('usual in Egypt');
  });

  it('never assumes from a site read that answers for another site', async () => {
    // The read of the site row can lag a pick by a moment. Modelled here as a read that goes on
    // answering with Egypt's row after the dive has moved to Croatia: the form must take no
    // country from it, rather than assume Egypt's AL80 into a dive at another site.
    stubSitesIn('EG', 'HR');
    const t = await render(<DiveFormScreen mode="create" />);
    await pickPlace(t, 'Site', { id: 'site-eg', name: 'Site EG' });
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    const egypt = { ...catalogued('Site EG', 'site-eg'), country: 'EG' };
    mockUseDiveSite.mockImplementation(() => egypt);
    await pickPlace(t, 'Site', { id: 'site-hr', name: 'Site HR' });
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    expect(textIn(t)).toContain('the usual size');
    expect(textIn(t)).not.toContain('usual in Egypt');
  });

  it('makes a tapped size a fact: no ≈, and the dive saves it with no basis', async () => {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openCylinder(t);
    await pressChip(t, 'Size', SIZE.l12);
    expect(shownIn(t, 'Cylinder')).toBe('12 l steel');
    expect(textIn(t)).not.toContain('the usual size');
    expect(textIn(t)).not.toContain(translated('form.assumedHelp'));
    expect(findChip(t, 'Size', SIZE.l12)?.props?.accessibilityState?.selected).toBe(true);
    // The size already chosen, tapped again, writes nothing — it stays the answer.
    await pressChip(t, 'Size', SIZE.l12);
    expect(findChip(t, 'Size', SIZE.l12)?.props?.accessibilityState?.selected).toBe(true);

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()).toEqual([
      expect.objectContaining({ role: 'back', sizeL: 12, material: 'steel', workingBar: null, sizeBasis: null, o2Pct: 21 }),
    ]);
  });

  describe('Other', () => {
    it('after Not specified: the typed size is a fact, and the assumption never writes over it', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openCylinder(t);
      await pressChip(t, 'Size', SIZE.notSpecified);
      await pressChip(t, 'Size', SIZE.other);
      // No size to keep, so *Other* opens empty and nothing is assumed beside it.
      expect(findTextInput(t, 'Size')?.props?.value).toBe('');
      expect(shownIn(t, 'Cylinder')).toBe('Not specified');
      expect(textIn(t)).not.toContain(translated('form.assumedHelp'));
      await typeInto(t, 'Size', '1');
      expect(findTextInput(t, 'Size')?.props?.value).toBe('1');
      await typeInto(t, 'Size', '15');
      expect(findTextInput(t, 'Size')?.props?.value).toBe('15');
      // A fact, no ≈: a 15 l with no material reads as the 15 l chip, which is steel.
      expect(shownIn(t, 'Cylinder')).toBe('15 l steel');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([expect.objectContaining({ sizeL: 15, material: null, workingBar: null, sizeBasis: null })]);
    });

    it('over the assumed 12 l: what is typed is a fact', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openCylinder(t);
      await pressChip(t, 'Size', SIZE.other);
      expect(findTextInput(t, 'Size')?.props?.value).toBe('12');
      await typeInto(t, 'Size', '15');
      expect(shownIn(t, 'Cylinder')).toBe('15 l steel');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([expect.objectContaining({ sizeL: 15, material: 'steel', sizeBasis: null })]);
    });

    it('after Not specified, with nothing typed: still Not specified', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openCylinder(t);
      await pressChip(t, 'Size', SIZE.notSpecified);
      await pressChip(t, 'Size', SIZE.other);
      await typeInto(t, 'Start pressure', '200');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([
        expect.objectContaining({ sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified', startBar: 200 }),
      ]);
    });
  });

  it('never assumes over a carried cylinder that recorded a material and a working pressure', async () => {
    // An older or imported dive: no size, but steel at 232 bar. At an AL80 site the assumption
    // must not replace what the diver recorded, nor leave the carried mark vouching for its own.
    stubSitesIn('EG');
    stubDives({
      dives: [dive({
        date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg',
        tanks: [tank({ role: 'back', sizeL: null, material: 'steel', workingBar: 232, o2Pct: 21 })],
      })],
    });
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).not.toContain('≈');
    expect(textIn(t)).not.toContain('usual in Egypt');
    await openCylinder(t);
    expect(isCarried(t, 'Size')).toBe(true);
    await typeInto(t, 'Start pressure', '200');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()).toEqual([
      expect.objectContaining({ sizeL: null, material: 'steel', workingBar: 232, sizeBasis: null, startBar: 200 }),
    ]);
  });

  it('saves Not specified as an answer, and assumes nothing', async () => {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openCylinder(t);
    await pressChip(t, 'Size', SIZE.notSpecified);
    expect(shownIn(t, 'Cylinder')).toBe('Not specified');
    expect(textIn(t)).not.toContain('the usual size');
    await typeInto(t, 'Start pressure', '200');
    await typeInto(t, 'End pressure', '50');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()).toEqual([
      expect.objectContaining({ sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified', startBar: 200, endBar: 50 }),
    ]);
  });

  describe('stores the assumed cylinder only when a pressure was typed', () => {
    it('with pressures: the assumed 12 l steel, marked assumed', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await typeInto(t, 'Start pressure', '210');
      await typeInto(t, 'End pressure', '60');
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([
        expect.objectContaining({ role: 'back', sizeL: 12, material: 'steel', sizeBasis: 'assumed', startBar: 210, endBar: 60 }),
      ]);
    });

    it('without pressures: nothing at all, so the next dive assumes again', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([]);
    });
  });

  it('asks nothing on Cancel straight after opening a new dive', async () => {
    stubSitesIn('EG');
    stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg' })] });
    const t = await render(<DiveFormScreen mode="create" />);
    // The assumption really was written...
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    // ...and it is not the diver's work, so leaving asks nothing and the swipe stays on.
    const event = await tryToLeave();
    expect(event.defaultPrevented).toBe(false);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
  });

  it('never assumes into a stored dive with no size', async () => {
    stubSitesIn('EG');
    const target = dive({
      id: 'target', date: '2026-08-16', siteName: 'Site EG', siteId: 'site-eg',
      tanks: [tank({ role: 'back', sizeL: null, material: null, workingBar: null, startBar: 200, endBar: 50 })],
    });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).toBe('Not set');
    expect(textIn(t)).not.toContain('usual in Egypt');
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).not.toHaveProperty('tanks');
  });

  it("re-assumes a stored assumed cylinder when the diver changes the dive's site", async () => {
    stubSitesIn('HR', 'EG');
    const target = dive({
      id: 'target', date: '2026-08-16', siteName: 'Site HR', siteId: 'site-hr',
      tanks: [tank({ role: 'back', sizeL: 12, material: 'steel', workingBar: null, sizeBasis: 'assumed', o2Pct: 21, startBar: 200, endBar: 50 })],
    });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    expect(textIn(t)).toContain('usual in Croatia');

    await pickPlace(t, 'Site', { id: 'site-eg', name: 'Site EG' });
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    expect(textIn(t)).toContain('usual in Egypt');
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect((writtenPatch().tanks as Tank[])[0]).toMatchObject({
      role: 'back', sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed', startBar: 200, endBar: 50,
    });
  });

  it('leaves a stored assumption alone until the dive moves to another site', async () => {
    // The site's country says AL80 now, but the dive was assumed a 12 l when it was saved: an
    // assumption, yet still the dive's own, and opening or saving it must not change it.
    stubSitesIn('EG');
    const target = dive({
      id: 'target', date: '2026-08-16', siteName: 'Site EG', siteId: 'site-eg',
      tanks: [tank({ role: 'back', sizeL: 12, material: 'steel', workingBar: null, sizeBasis: 'assumed', o2Pct: 21, startBar: 200, endBar: 50 })],
    });
    stubLogbookFor(target);
    mockUpdate.mockResolvedValue(target);
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    await pressSave(t);
    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    expect(writtenPatch()).not.toHaveProperty('tanks');
  });

  // #154: every text field on the form, the pressure slots included, in the order it is drawn. An empty
  // logbook opens every group.
  it('walks the arrows over the keys through every field of the form, both ways', async () => {
    mockKeyboardShown.mockReturnValue(true);
    const t = await render(<DiveFormScreen mode="create" />);
    const fields = drawnFields(t);
    expect(fields).toEqual(expect.arrayContaining(['Date', 'Max depth', 'Time in', 'Start pressure', 'End pressure', 'Water temp', 'Notes']));
    expect(await walkedFields(t, 'Next field', 0)).toEqual(fields);
    expect(await walkedFields(t, 'Previous field', fields.length - 1)).toEqual([...fields].reverse());
  });

  // Found in review (PR #207): the iPad's keyboard is kept to what a pad types, which has no minus.
  it('lets a temperature be below zero on an iPad, and a depth not', async () => {
    const pad = jest.spyOn(Platform as unknown as { isPad: boolean }, 'isPad', 'get').mockReturnValue(true);
    stubLogbookFor(dive({ id: 'target', date: '2026-08-16', airTempC: -3, waterTempC: -1 }));
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await typeInto(t, 'Air temp', '-3,5');
    await typeInto(t, 'Water temp', '-1,8');
    await typeInto(t, 'Max depth', '-18');
    expect(findTextInput(t, 'Air temp')?.props.value).toBe('-3,5');
    expect(findTextInput(t, 'Water temp')?.props.value).toBe('-1,8');
    expect(findTextInput(t, 'Max depth')?.props.value).toBe('18');
    pad.mockRestore();
  });

  // #155: an empty time fills as it opens and is empty again when the arrows lead on, so nothing has
  // changed and there is nothing to ask about.
  it('leaves the form as it was after the arrows have passed through an empty time', async () => {
    mockKeyboardShown.mockReturnValue(true);
    stubLogbookFor(dive({ id: 'target', date: '2026-08-16', timeIn: null }));
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await focusField(t, 'Duration');
    const arrow = () => {
      const [found] = t.container.queryAll((n) => n.props.accessibilityLabel === 'Next field' && n.props.accessibilityRole === 'button');
      if (!found) throw new Error('no arrow');
      return found;
    };
    await fireEvent.press(arrow());
    expect(shownIn(t, 'Time in')).toMatch(/^\d\d:\d\d$/);
    expect((usePreventRemove as jest.Mock).mock.lastCall?.[0]).toBe(true);
    await fireEvent.press(arrow());
    expect(shownIn(t, 'Time in')).toBe('Not set');
    expect((usePreventRemove as jest.Mock).mock.lastCall?.[0]).toBe(false);
  });

  it('keeps Nitrox chosen while its O₂ is still empty', async () => {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await pressChip(t, 'Gas', 1);
    expect(chosenGas(t)).toBe('Nitrox');
    // A nitrox diver knows the analysed mix, so the box opens empty rather than at 21.
    expect(findTextInput(t, O2_LABEL)?.props?.value).toBe('');
    expect(await unitSuffixOf(t, O2_LABEL)).toBe('%');
    // Another row moving does not take the choice back.
    await typeInto(t, 'Start pressure', '200');
    expect(chosenGas(t)).toBe('Nitrox');
    await typeInto(t, O2_LABEL, '32');
    expect(chosenGas(t)).toBe('Nitrox');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()[0]).toMatchObject({ o2Pct: 32, hePct: null, startBar: 200 });
  });

  it('turns Twinset into one cylinder and Sidemount into left and right, each with its own pressure row', async () => {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openCylinder(t);

    await pressChip(t, 'Configuration', 1);
    expect(findChip(t, 'Size', SIZE.l12)?.props?.accessibilityLabel).toBe('Size: 2 × 12 l');
    expect(shownIn(t, 'Cylinder')).toBe('≈ 2 × 12 l steel');
    expect(textIn(t).filter((said) => said === 'Pressure')).toHaveLength(1);

    await pressChip(t, 'Configuration', 2);
    expect(findChip(t, 'Configuration', 2)?.props?.accessibilityState?.selected).toBe(true);
    expect(shownIn(t, 'Cylinder')).toBe('≈ 2 × 12 l steel · Sidemount');
    expect(textIn(t)).not.toContain('Pressure');
    expect(textIn(t)).toContain('Left');
    expect(textIn(t)).toContain('Right');
    expect(findTextInput(t, 'Start pressure')).toBeUndefined();
    await typeInto(t, 'Left start pressure', '200');
    await typeInto(t, 'Left end pressure', '100');
    await typeInto(t, 'Right start pressure', '210');
    await typeInto(t, 'Right end pressure', '90');
    // One tap sizes both sides.
    await pressChip(t, 'Size', SIZE.al80);
    expect(shownIn(t, 'Cylinder')).toBe('2 × AL80 · Sidemount');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()).toEqual([
      expect.objectContaining({ role: 'left', configuration: 'single', sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: null, o2Pct: 21, startBar: 200, endBar: 100 }),
      expect.objectContaining({ role: 'right', configuration: 'single', sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: null, o2Pct: 21, startBar: 210, endBar: 90 }),
    ]);

    // Leaving sidemount merges back into one cylinder, from the left side, pressures and all.
    await pressChip(t, 'Configuration', 0);
    expect(textIn(t).filter((said) => said === 'Pressure')).toHaveLength(1);
    expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('200');
    expect(shownIn(t, 'Cylinder')).toBe('AL80');
  });

  it('reads and writes the pressure slots in psi for an imperial diver', async () => {
    mockUseUnitSystem.mockReturnValue('imperial');
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    expect(pressureRowUnit(t)).toBe('psi');
    // Litres in both systems, so the summary and the assumption read the same as in metric.
    expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
    await typeInto(t, 'Start pressure', '3000');
    await typeInto(t, 'End pressure', '2900');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    const [written] = saved();
    expect(written?.startBar).toBeCloseTo(206.84, 1);
    expect(written?.endBar).toBeCloseTo(199.95, 1);
    expect(written).toMatchObject({ sizeL: 12, material: 'steel', workingBar: null, sizeBasis: 'assumed' });
  });

  it('assumes an AL80 for an imperial diver at its own 207 bar, read by name alone', async () => {
    mockUseUnitSystem.mockReturnValue('imperial');
    stubSitesIn('EG');
    stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg' })] });
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
    await typeInto(t, 'Start pressure', '3000');
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()[0]).toMatchObject({ sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed' });
  });

  describe('Other, emptied', () => {
    it('keeps an emptied Size empty: Not specified, Other, 15, cleared, then 18 saves as a fact', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openCylinder(t);
      await pressChip(t, 'Size', SIZE.notSpecified);
      await pressChip(t, 'Size', SIZE.other);
      await typeInto(t, 'Size', '15');
      expect(findTextInput(t, 'Size')?.props?.value).toBe('15');
      await typeInto(t, 'Size', '');
      // Emptied, it is still the diver's answer: the assumption must not write 12 back into it.
      expect(findTextInput(t, 'Size')?.props?.value).toBe('');
      expect(shownIn(t, 'Cylinder')).toBe('Not specified');
      await typeInto(t, 'Size', '18');
      expect(findTextInput(t, 'Size')?.props?.value).toBe('18');
      await typeInto(t, 'Start pressure', '200');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([expect.objectContaining({ sizeL: 18, sizeBasis: null, startBar: 200 })]);
    });
  });

  it('saves an emptied Other size as Not specified, so the assumption cannot come back', async () => {
    mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
    const t = await render(<DiveFormScreen mode="create" />);
    await openCylinder(t);
    await pressChip(t, 'Size', SIZE.other);
    expect(findTextInput(t, 'Size')?.props?.value).toBe('12');
    await typeInto(t, 'Size', '');
    expect(findTextInput(t, 'Size')?.props?.value).toBe('');
    await typeInto(t, 'Start pressure', '200');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(saved()).toEqual([
      expect.objectContaining({ sizeL: null, sizeBasis: 'not_specified', startBar: 200 }),
    ]);
  });

  describe('Stage, deco and bailout', () => {
    /** The nth input carrying `label`: several cylinders share a label (O₂, Deco start pressure). */
    const nth = (t: RenderResult, label: string, n: number) =>
      (t.root ? t.root.queryAll((node) => node.type === 'TextInput') : []).filter(
        (node) => String(node.props?.accessibilityLabel ?? '') === label,
      )[n];
    const typeNth = async (t: RenderResult, label: string, n: number, value: string) => {
      const input = nth(t, label, n);
      if (!input) throw new Error(`no ${label} field #${n}`);
      await fireEvent.changeText(input, value);
    };
    const addCylinder = async (t: RenderResult) => {
      const add = findButton(t, '+ Add cylinder');
      if (!add) throw new Error('no add control');
      await fireEvent.press(add);
    };
    /** The size chips of a back gas of six, then each added cylinder's five. */
    const extraChip = (extra: number) => ({
      gas: 3 + 3 * extra,
      size: 6 + 5 * extra,
    });

    it('adds a deco cylinder that opens with its pressures focused', async () => {
      const t = await render(<DiveFormScreen mode="create" />);
      expect(findButton(t, '+ Add cylinder')).toBeDefined();
      const focus = (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
      const before = focus.mock.calls.length;
      await addCylinder(t);
      await waitFor(() => expect(focus.mock.calls.length).toBeGreaterThan(before));
      expect((focus.mock.contexts.at(-1) as { props?: { accessibilityLabel?: string } }).props?.accessibilityLabel).toBe(
        'Deco start pressure',
      );
      expect(findButton(t, 'Deco: ')?.props?.accessibilityState?.expanded).toBe(true);
      // Pressures start empty, and the role chip says what the block is.
      expect(nth(t, 'Deco start pressure', 0)?.props?.value).toBe('');
      expect(nth(t, 'Deco end pressure', 0)?.props?.value).toBe('');
      expect(findChip(t, 'Role', 1)?.props?.accessibilityState?.selected).toBe(true);
      expect(findChip(t, 'Role', 0)?.props?.accessibilityState?.selected).toBe(false);
    });

    it('saves back gas plus two deco, each with its role, mix, size and pressures', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openCylinder(t);
      await pressChip(t, 'Configuration', 1);
      await pressChip(t, 'Size', SIZE.l12);
      await pressChip(t, 'Gas', 2);
      await typeInto(t, HE_LABEL, '35');
      await typeInto(t, 'Start pressure', '220');
      await typeInto(t, 'End pressure', '120');

      await addCylinder(t);
      const first = extraChip(0);
      await pressChip(t, 'Gas', first.gas + 1);
      await typeNth(t, O2_LABEL, 1, '50');
      await pressChip(t, 'Size', first.size + 1);
      await typeNth(t, 'Deco start pressure', 0, '200');
      await typeNth(t, 'Deco end pressure', 0, '140');

      await addCylinder(t);
      const second = extraChip(1);
      await pressChip(t, 'Gas', second.gas + 1);
      await typeNth(t, O2_LABEL, 2, '100');
      await pressChip(t, 'Size', second.size + 1);
      await typeNth(t, 'Deco start pressure', 1, '200');
      await typeNth(t, 'Deco end pressure', 1, '160');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      const al40 = namedCylinder('AL40');
      expect(saved()).toEqual([
        expect.objectContaining({ role: 'back', configuration: 'twinset', sizeL: 12, o2Pct: 21, hePct: 35, startBar: 220, endBar: 120 }),
        expect.objectContaining({ role: 'deco', o2Pct: 50, sizeL: al40.sizeL, material: 'alu', sizeBasis: null, startBar: 200, endBar: 140 }),
        expect.objectContaining({ role: 'deco', o2Pct: 100, sizeL: al40.sizeL, material: 'alu', sizeBasis: null, startBar: 200, endBar: 160 }),
      ]);
    });

    it('never assumes a size for an added cylinder', async () => {
      stubSitesIn('EG');
      stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg' })] });
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
      await addCylinder(t);
      expect(findButton(t, 'Deco: ')?.props?.accessibilityLabel).toBe('Deco: Not set');
      expect(textIn(t).filter((said) => said.includes('≈'))).toEqual(['≈ AL80']);
      await typeInto(t, 'Start pressure', '200');
      await typeNth(t, 'Deco start pressure', 0, '160');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()[0]).toMatchObject({ role: 'back', sizeBasis: 'assumed' });
      expect(saved()[1]).toMatchObject({ role: 'deco', sizeL: null, material: null, workingBar: null, sizeBasis: null, startBar: 160 });
    });

    it('removes a cylinder', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await addCylinder(t);
      await typeNth(t, 'Deco start pressure', 0, '160');
      await fireEvent.press(findButton(t, 'Remove')!);
      expect(findButton(t, 'Deco: ')).toBeUndefined();
      expect(nth(t, 'Deco start pressure', 0)).toBeUndefined();
      expect(findButton(t, '+ Add cylinder')).toBeDefined();
      await typeInto(t, 'Start pressure', '200');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toHaveLength(1);
    });

    it('shows an imported second gas as Cylinder 2 with no role chosen', async () => {
      const target = dive({
        id: 'target', date: '2026-08-16',
        tanks: [
          tank({ role: 'back', sizeL: 12, material: 'steel', o2Pct: 21, startBar: 200, endBar: 50 }),
          tank({ role: null, sizeL: null, material: null, o2Pct: 50, startBar: 190, endBar: 120 }),
        ],
      });
      stubLogbookFor(target);
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Gas & cylinders');
      const head = findButton(t, 'Cylinder 2: ');
      expect(head?.props?.accessibilityLabel).toBe('Cylinder 2: EAN50');
      await fireEvent.press(head!);
      for (const index of [0, 1, 2]) {
        expect(findChip(t, 'Role', index)?.props?.accessibilityState?.selected).toBe(false);
      }
      expect(nth(t, 'Cylinder 2 start pressure', 0)?.props?.value).toBe('190');
    });

    describe('carried from the last dive', () => {
      const carriedDeco = () =>
        stubDives({
          dives: [dive({
            date: '2026-08-10',
            tanks: [
              tank({ role: 'back', sizeL: 12, material: 'steel', o2Pct: 21 }),
              tank({ role: 'deco', sizeL: namedCylinder('AL40').sizeL, material: 'alu', workingBar: 207, o2Pct: 50 }),
            ],
          })],
        });
      const clearControls = (t: RenderResult, label: string) =>
        buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '') === `Clear carried ${label}`);
      const marksIn = (node: TestNode | undefined) =>
        node ? node.queryAll((n) => n.props?.name === 'return').length : 0;

      it('marks the head and the opened fields of a carried extra', async () => {
        carriedDeco();
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        const head = findButton(t, 'Deco: ');
        expect(head?.props?.accessibilityLabel).toBe('Deco: AL40 · EAN50, carried');
        expect(valueLine(t, 'Deco: ')).toEqual(['return', 'AL40 · EAN50']);
        await fireEvent.press(head!);
        // The back gas's size rows are closed behind its summary; its gas and the extra's gas and
        // size each wear the clear control.
        expect(clearControls(t, 'Gas')).toHaveLength(2);
        expect(clearControls(t, 'Size')).toHaveLength(1);
      });

      // The role names the row and is no part of what it says, so a carried role never marks the
      // diver's own cylinder and gas.
      it('marks the head only for a cylinder or a gas that was carried', async () => {
        carriedDeco();
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        const said = () => String(findButton(t, 'Deco: ')?.props?.accessibilityLabel);
        await fireEvent.press(findButton(t, 'Deco: ')!);
        // The last of each: the back gas's own chips stand above the extra's.
        const press = async (label: string) =>
          fireEvent.press(buttonsOf(t).filter((n) => n.props?.accessibilityLabel === label).at(-1)!);
        await press('Size: AL80');
        // The gas is still the last dive's.
        expect(said()).toBe('Deco: AL80 · EAN50, carried');
        await press('Gas: Air');
        expect(said()).toBe('Deco: AL80 · Air');
        expect(marksIn(findButton(t, 'Deco: '))).toBe(0);
      });

      it('marks no empty word: a carried extra with only a role reads Not set', async () => {
        stubDives({
          dives: [dive({
            date: '2026-08-10',
            tanks: [
              tank({ role: 'back', sizeL: 12, material: 'steel', o2Pct: 21 }),
              tank({ role: 'deco', sizeL: null, material: null, workingBar: null, sizeBasis: null, o2Pct: null }),
            ],
          })],
        });
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        expect(findButton(t, 'Deco: ')?.props?.accessibilityLabel).toBe('Deco: Not set');
        expect(marksIn(findButton(t, 'Deco: '))).toBe(0);
      });

      // *Not specified* is an answer the diver gave (#44), so it carries like any other.
      it('marks a carried Not specified', async () => {
        const unsized = { sizeL: null, material: null, workingBar: null, sizeBasis: 'not_specified' } as const;
        stubDives({
          dives: [dive({
            date: '2026-08-10',
            tanks: [tank({ role: 'back', ...unsized }), tank({ role: 'deco', ...unsized, o2Pct: null })],
          })],
        });
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        expect(findButton(t, 'Deco: ')?.props?.accessibilityLabel).toBe('Deco: Not specified, carried');
        expect(findButton(t, 'Cylinder: ')?.props?.accessibilityLabel).toBe('Cylinder: Not specified, carried');
      });

      // A material or a working pressure without a size is nothing the row reads.
      it('marks no empty word on the Cylinder row either', async () => {
        stubDives({
          dives: [dive({
            date: '2026-08-10',
            tanks: [tank({ role: 'back', sizeL: null, material: 'steel', configuration: 'twinset', sizeBasis: null })],
          })],
        });
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        const row = findButton(t, 'Cylinder: ');
        expect(row?.props?.accessibilityLabel).toBe('Cylinder: Not set');
        expect(marksIn(row)).toBe(0);
      });

      it('drops the mark on the field whose mix was changed', async () => {
        carriedDeco();
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        await fireEvent.press(findButton(t, 'Deco: ')!);
        await typeNth(t, O2_LABEL, 0, '36');
        expect(clearControls(t, 'Gas')).toHaveLength(1);
        expect(clearControls(t, 'Size')).toHaveLength(1);
      });

      it('keeps the second extra marked when the first is removed', async () => {
        stubDives({
          dives: [dive({
            date: '2026-08-10',
            tanks: [
              tank({ role: 'back', sizeL: 12, material: 'steel', o2Pct: 21 }),
              tank({ role: 'deco', sizeL: namedCylinder('AL40').sizeL, material: 'alu', workingBar: 207, o2Pct: 50 }),
              tank({ role: 'bailout', sizeL: namedCylinder('AL80').sizeL, material: 'alu', workingBar: 207, o2Pct: 32 }),
            ],
          })],
        });
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        await fireEvent.press(findButton(t, 'Deco: ')!);
        await fireEvent.press(findButton(t, 'Bailout: ')!);
        expect(clearControls(t, 'Gas')).toHaveLength(3);
        await fireEvent.press(findButton(t, 'Remove')!);
        expect(findButton(t, 'Deco: ')).toBeUndefined();
        const head = findButton(t, 'Bailout: ');
        expect(marksIn(head)).toBeGreaterThan(0);
        expect(clearControls(t, 'Gas')).toHaveLength(2);
        expect(clearControls(t, 'Size')).toHaveLength(1);
      });

      it('keeps an extra marked when the back gas is split into sidemount', async () => {
        carriedDeco();
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        await openCylinder(t);
        await pressChip(t, 'Configuration', 2);
        const head = findButton(t, 'Deco: ');
        expect(head).toBeDefined();
        expect(marksIn(head)).toBeGreaterThan(0);
        await fireEvent.press(head!);
        // The extra's gas still clears as carried; the new right side's copy does not.
        expect(clearControls(t, 'Gas')).toHaveLength(2);
        expect(clearControls(t, 'Size')).toHaveLength(2);
      });

      it('leaves no carried path behind when the extra is removed', async () => {
        carriedDeco();
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        await fireEvent.press(findButton(t, 'Deco: ')!);
        await fireEvent.press(findButton(t, 'Remove')!);
        expect(findButton(t, 'Deco: ')).toBeUndefined();
        expect(clearControls(t, 'Gas')).toHaveLength(1);
        expect(clearControls(t, 'Size')).toHaveLength(0);
      });
    });

    // R13: the group is drawn from the back gas, so a form whose cylinders hold none showed no
    // gas, no cylinder row, no setups and no + Add cylinder — and a deco saved without a back-gas
    // pressure became the dive's only gas, then rode carry-over into every later dive.
    describe('the back gas is always there', () => {
      const al40 = () => namedCylinder('AL40');
      const decoOnly = (over: Partial<Tank> = {}) =>
        tank({ role: 'deco', sizeL: al40().sizeL, material: 'alu', workingBar: 207, o2Pct: 50, ...over });
      const setupChipCount = (t: RenderResult) =>
        buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Recent setups: ')).length;
      const marksIn = (node: TestNode | undefined) =>
        node ? node.queryAll((n) => n.props?.name === 'return').length : 0;

      it('saves the back gas on air beside a deco, though the back gas has no pressure', async () => {
        mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
        const t = await render(<DiveFormScreen mode="create" />);
        await addCylinder(t);
        await pressChip(t, 'Gas', extraChip(0).gas + 1);
        // The back gas is on air, which draws no O₂ box, so the deco's is the first.
        await typeNth(t, O2_LABEL, 0, '50');
        await typeNth(t, 'Deco start pressure', 0, '200');
        await typeNth(t, 'Deco end pressure', 0, '150');

        await pressSave(t);
        await waitFor(() => expect(mockCreate).toHaveBeenCalled());
        expect(saved()).toEqual([
          expect.objectContaining({
            role: 'back', o2Pct: 21, sizeL: null, material: null, sizeBasis: null, startBar: null, endBar: null,
          }),
          expect.objectContaining({ role: 'deco', o2Pct: 50, startBar: 200, endBar: 150 }),
        ]);
      });

      it('opens the dive after a deco-only one with the back gas, the deco, setups and + Add cylinder', async () => {
        mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
        stubDives({
          dives: [
            dive({ id: 'newest', date: '2026-08-10', tanks: [decoOnly()] }),
            dive({ id: 'older', date: '2026-08-05', tanks: [tank({ role: 'back', sizeL: 15, material: 'steel', workingBar: null, o2Pct: 32 })] }),
          ],
        });
        const t = await render(<DiveFormScreen mode="create" />);
        await openGroup(t, 'Gas & cylinders');
        expect(chosenGas(t)).toBe('Air');
        expect(shownIn(t, 'Cylinder')).toBe('≈ 12 l steel');
        expect(findTextInput(t, 'Start pressure')).toBeDefined();
        const head = findButton(t, 'Deco: ');
        expect(head?.props?.accessibilityLabel).toBe('Deco: AL40 · EAN50, carried');
        expect(setupChipCount(t)).toBeGreaterThan(0);
        expect(findButton(t, '+ Add cylinder')).toBeDefined();
        // The carried mark is the deco's: the back gas put in front of it was not carried.
        expect(marksIn(head)).toBeGreaterThan(0);
        expect(isCarried(t, 'Gas')).toBe(false);
        await fireEvent.press(head!);
        expect(buttonsOf(t).filter((n) => n.props?.accessibilityLabel === 'Clear carried Gas')).toHaveLength(1);

        await pressSave(t);
        await waitFor(() => expect(mockCreate).toHaveBeenCalled());
        expect(saved()).toEqual([
          expect.objectContaining({ role: 'back', o2Pct: 21, sizeL: null }),
          expect.objectContaining({ role: 'deco', o2Pct: 50, sizeL: al40().sizeL }),
        ]);
      });

      it('opens a stored deco-only dive with a back gas, and an untouched save writes no cylinders', async () => {
        const target = dive({ id: 'target', date: '2026-08-16', tanks: [decoOnly({ startBar: 200, endBar: 150 })] });
        stubLogbookFor(target);
        mockUpdate.mockResolvedValue(target);
        const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
        await openGroup(t, 'Gas & cylinders');
        expect(findPickerField(t, 'Cylinder')).toBeDefined();
        // Nothing was said about the back gas, so no gas is chosen for it — not even air.
        expect(chosenGas(t)).toBeUndefined();
        expect(findButton(t, 'Deco: ')).toBeDefined();
        expect(findButton(t, '+ Add cylinder')).toBeDefined();

        await pressSave(t);
        await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
        expect(writtenPatch()).not.toHaveProperty('tanks');
      });

      // R14: a dive stored with no cylinders at all opens on the Air blank as a new dive does —
      // Air alone records nothing, so an untouched save still writes none.
      it('opens a stored dive with no cylinders on Air, and an untouched save writes no cylinders', async () => {
        const target = dive({ id: 'target', date: '2026-08-16', tanks: [] });
        stubLogbookFor(target);
        mockUpdate.mockResolvedValue(target);
        const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
        await openGroup(t, 'Gas & cylinders');
        expect(chosenGas(t)).toBe('Air');
        // Edit mode never assumes into a stored dive, so the size is simply not said.
        expect(shownIn(t, 'Cylinder')).toBe('Not set');

        await pressSave(t);
        await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
        expect(writtenPatch()).not.toHaveProperty('tanks');
      });

      it('fills in a dive with no cylinders on Air, with the two pressures typed', async () => {
        const planned = dive({ id: 'p1', date: '2026-08-16', tanks: [] });
        stubLogbookFor(planned);
        mockUpdate.mockResolvedValue(planned);
        const t = await render(<DiveFormScreen mode="edit" diveId="p1" />);
        await openGroup(t, 'Gas & cylinders');
        expect(chosenGas(t)).toBe('Air');
        await typeInto(t, 'Start pressure', '200');
        await typeInto(t, 'End pressure', '60');

        await pressSave(t);
        await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
        expect(writtenPatch().tanks).toEqual([
          expect.objectContaining({
            role: 'back', o2Pct: 21, startBar: 200, endBar: 60, sizeL: null, material: null, sizeBasis: null,
          }),
        ]);
      });

      it('shows a first cylinder in a role this build does not know as the back gas', async () => {
        const target = dive({
          id: 'target', date: '2026-08-16',
          tanks: [tank({ role: 'sling' as Tank['role'], sizeL: 12, material: 'steel', workingBar: null, o2Pct: 32, startBar: 200, endBar: 50 })],
        });
        stubLogbookFor(target);
        mockUpdate.mockResolvedValue(target);
        const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
        await openGroup(t, 'Gas & cylinders');
        expect(shownIn(t, 'Cylinder')).toBe('12 l steel');
        expect(chosenGas(t)).toBe('Nitrox');
        expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('200');
        // Its word stays stored: an untouched save writes nothing.
        await pressSave(t);
        await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
        expect(writtenPatch()).not.toHaveProperty('tanks');
      });
    });

    it('labels the blocks in Czech', async () => {
      setActiveLanguage('cs');
      try {
        const t = await render(<DiveFormScreen mode="create" />);
        const add = findButton(t, '+ Přidat láhev');
        expect(add).toBeDefined();
        await fireEvent.press(add!);
        const said = textIn(t);
        expect(said).toContain('Deko');
        expect(said).toContain('Odebrat');
        expect(findButton(t, 'Deko: ')).toBeDefined();
      } finally {
        await cleanup();
        setActiveLanguage('en');
      }
    });
  });

  it('labels the group in Czech', async () => {
    setActiveLanguage('cs');
    try {
      stubSitesIn('HR');
      stubDives({ dives: [dive({ date: '2026-08-10', siteName: 'Site HR', siteId: 'site-hr' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Plyn a láhve');
      const said = textIn(t);
      expect(said).toContain('Plyn');
      expect(said).toContain('Vzduch');
      expect(said).toContain('Láhev');
      expect(said).toContain('obvyklá v zemi Chorvatsko');
      expect(said).toContain('Tlak');
      expect(findTextInput(t, 'Počáteční tlak')).toBeDefined();
      expect(findTextInput(t, 'Konečný tlak')).toBeDefined();
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });

  describe('recent setups', () => {
    const twelve = (over: Partial<Tank> = {}) =>
      tank({ role: 'back', sizeL: 12, material: 'steel', workingBar: null, o2Pct: 32, ...over });
    const aluminium = (over: Partial<Tank> = {}) =>
      tank({ role: 'back', sizeL: 11.1, material: 'alu', workingBar: 207, o2Pct: 36, ...over });

    /** The chips of the recent-setups row, by their words. */
    const setupChips = (t: RenderResult) =>
      buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Recent setups: '));
    const setupWords = (t: RenderResult) =>
      setupChips(t).map((n) => String(n.props?.accessibilityLabel).replace('Recent setups: ', ''));

    /** A last dive on the 12 l, and two older ones on the aluminium 80. */
    const logbook = () => [
      dive({ id: 'newest', date: '2026-08-10', tanks: [twelve()] }),
      dive({ id: 'older', date: '2026-08-05', tanks: [aluminium()] }),
      dive({ id: 'oldest', date: '2026-08-01', tanks: [aluminium()] }),
    ];

    it('offers no recent setups on a first dive', async () => {
      const t = await render(<DiveFormScreen mode="create" />);
      expect(setupChips(t)).toHaveLength(0);
      expect(textIn(t)).not.toContain('Recent setups');
    });

    it('offers the other setups, not the one carried, and fills cylinders and gas but not pressures on a tap', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      stubDives({ dives: logbook() });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      // The carried 12 l on EAN32 is the form's own setup, so only the aluminium 80 is offered.
      expect(setupWords(t)).toEqual(['AL80 · EAN36']);
      expect(textIn(t)).toContain('Recent setups');

      await typeInto(t, 'Start pressure', '210');
      await fireEvent.press(setupChips(t)[0]!);
      expect(shownIn(t, 'Cylinder')).toBe('AL80');
      // The tapped setup is now the form's own, and the 12 l one is offered in its place.
      expect(setupWords(t)).toEqual(['12 l · EAN32']);
      expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('210');
      expect(findTextInput(t, 'End pressure')?.props?.value).toBe('');

      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()).toEqual([
        expect.objectContaining({ role: 'back', sizeL: 11.1, material: 'alu', workingBar: 207, o2Pct: 36, startBar: 210, endBar: null }),
      ]);
    });

    // Review of #89, round 2: the form holds an imperial diver's working pressure in psi, so the
    // assumed AL80 a size-less setup keeps must come back as its spec, not as the form's psi
    // figure read as bar and converted a second time.
    it('keeps an imperial diver’s assumed AL80 at 207 bar under a setup that names no size', async () => {
      mockUseUnitSystem.mockReturnValue('imperial');
      stubSitesIn('EG');
      stubDives({
        dives: [
          dive({ id: 'newest', date: '2026-08-10', siteName: 'Site EG', siteId: 'site-eg' }),
          dive({ id: 'older', date: '2026-08-05', tanks: [twelve({ sizeL: null, material: null, o2Pct: 32 })] }),
        ],
      });
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
      expect(setupWords(t)).toEqual(['EAN32']);

      await typeInto(t, 'Start pressure', '3000');
      await fireEvent.press(setupChips(t)[0]!);
      expect(shownIn(t, 'Cylinder')).toBe('≈ AL80');
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(saved()[0]).toMatchObject({ sizeL: 11.1, material: 'alu', workingBar: 207, sizeBasis: 'assumed', o2Pct: 32 });
      expect(saved()[0]?.startBar).toBeCloseTo(206.84, 1);
    });

    it('drops the carried mark from what a setup wrote', async () => {
      stubDives({ dives: logbook() });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      await openCylinder(t);
      expect(isCarried(t, 'Gas')).toBe(true);
      expect(isCarried(t, 'Size')).toBe(true);

      await fireEvent.press(setupChips(t)[0]!);
      await openCylinder(t);
      expect(isCarried(t, 'Gas')).toBe(false);
      expect(isCarried(t, 'Size')).toBe(false);
    });

    it('takes the carried marks off the cylinders a setup replaced, extras included', async () => {
      const clearControls = (t: RenderResult) =>
        buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Clear carried'));
      stubDives({
        dives: [
          dive({ id: 'newest', date: '2026-08-10', tanks: [twelve(), tank({ role: 'deco', sizeL: 7, o2Pct: 50 })] }),
          dive({ id: 'older', date: '2026-08-05', tanks: [aluminium()] }),
        ],
      });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(findButton(t, 'Deco: ')!);
      expect(clearControls(t).length).toBeGreaterThan(0);

      // The offered setup is one cylinder: the carried deco goes, and no mark is left anywhere.
      expect(setupWords(t)).toEqual(['AL80 · EAN36']);
      await fireEvent.press(setupChips(t)[0]!);
      expect(findButton(t, 'Deco: ')).toBeUndefined();
      await openCylinder(t);
      expect(clearControls(t)).toHaveLength(0);
    });

    it('keeps no mark on an extra the setup wrote over a carried one', async () => {
      const clearControls = (t: RenderResult) =>
        buttonsOf(t).filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Clear carried'));
      const withDeco = (o2Pct: number) => [twelve(), tank({ role: 'deco', sizeL: 7, material: 'steel', workingBar: null, o2Pct })];
      stubDives({
        dives: [
          dive({ id: 'newest', date: '2026-08-10', tanks: withDeco(50) }),
          dive({ id: 'older', date: '2026-08-05', tanks: withDeco(80) }),
        ],
      });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      await fireEvent.press(setupChips(t)[0]!);
      await fireEvent.press(findButton(t, 'Deco: ')!);
      await openCylinder(t);
      expect(clearControls(t)).toHaveLength(0);
    });

    // R13: a setup learned from a dive stored with only a deco would leave the form with no back
    // gas, and the group drew nothing at all — no cylinder row, no pressures, no way back.
    it('gives a setup with no back gas one, which keeps the typed back-gas pressure', async () => {
      stubDives({
        dives: [
          dive({ id: 'newest', date: '2026-08-10', tanks: [twelve()] }),
          dive({ id: 'older', date: '2026-08-05', tanks: [tank({ role: 'deco', sizeL: 7, material: 'steel', workingBar: null, o2Pct: 50 })] }),
        ],
      });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'Gas & cylinders');
      expect(setupWords(t)).toEqual(['EAN50 deco']);
      await typeInto(t, 'Start pressure', '210');
      await fireEvent.press(setupChips(t)[0]!);
      expect(findPickerField(t, 'Cylinder')).toBeDefined();
      expect(findTextInput(t, 'Start pressure')?.props?.value).toBe('210');
      expect(findButton(t, 'Deco: ')).toBeDefined();
      expect(findButton(t, '+ Add cylinder')).toBeDefined();
    });

    it('offers recent setups in edit mode too', async () => {
      stubDives({
        dives: [
          dive({ id: 'target', date: '2026-08-12', tanks: [twelve()] }),
          dive({ id: 'older', date: '2026-08-05', tanks: [aluminium()] }),
        ],
      });
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Gas & cylinders');
      expect(setupWords(t)).toEqual(['AL80 · EAN36']);
    });
  });

});

// --- #63: *On this dive* — what one dive included, Night from sunset, and Training ---

describe('On this dive', () => {
  /** A wreck site with a position: three types, so the set offers them and keeps six back. */
  const wreckPoint = () =>
    siteSaying('Wreck Point', 'wreck-point', {
      siteTypes: ['wreck', 'wall', 'swim_through'],
      latitude: 43.0353,
      longitude: 16.1608,
    });

  /** The rows the device holds, which the live site row (`useDiveSite`) answers from. */
  function stubSites(...sites: DiveSite[]) {
    mockUseDiveSites.mockReturnValue({ sites, resolved: true, error: undefined });
  }

  /** A logbook whose last dive was at Wreck Point, so the next one opens there (the site carries). */
  function lastDiveAtWreckPoint(over: Partial<Dive> = {}) {
    stubSites(wreckPoint());
    stubDives({ dives: [dive({ date: '2026-05-17', siteId: 'wreck-point', siteName: 'Wreck Point', ...over })] });
  }

  /** The set's tiles, by what each announces — a set is heard as checkboxes, never as buttons. */
  function featureTiles(t: RenderResult) {
    return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'checkbox') : []).filter(
      (n, index, all) =>
        String(n.props?.accessibilityLabel ?? '').startsWith('On this dive: ') &&
        // One node per tile: the host view repeats its composite's props.
        all.findIndex((other) => other.props?.accessibilityLabel === n.props?.accessibilityLabel) === index,
    );
  }

  function featureWords(t: RenderResult): string[] {
    return featureTiles(t).map((n) => String(n.props.accessibilityLabel).slice('On this dive: '.length));
  }

  function findFeature(t: RenderResult, word: string) {
    return featureTiles(t).find((n) => n.props.accessibilityLabel === `On this dive: ${word}`);
  }

  async function pressFeature(t: RenderResult, word: string) {
    const tile = findFeature(t, word);
    if (!tile) throw new Error(`no ${word} tile in the set`);
    await fireEvent.press(tile);
  }

  function checkedFeatures(t: RenderResult): string[] {
    return featureTiles(t)
      .filter((n) => n.props.accessibilityState?.checked === true)
      .map((n) => String(n.props.accessibilityLabel).slice('On this dive: '.length));
  }

  /** Whether a tile wears the return mark in its corner. */
  function tileMarked(t: RenderResult, word: string): boolean {
    return symbolsInside(findFeature(t, word)).some((n) => n.props.name === 'return');
  }

  async function timeIn(t: RenderResult, hours: number, minutes: number) {
    await pickInto(t, 'Time in', new Date(2026, 4, 18, hours, minutes));
  }

  /** The dive's date, 18 May 2026, with the date's picker left shut: it closes itself on a pick,
   * so `pickInto`'s own closing press opens it again, and the next pick would land in it. */
  async function onTheDay(t: RenderResult) {
    await pickDate(t, '2026-05-18');
    const field = findPickerField(t, 'Date');
    if (field?.props?.accessibilityState?.expanded === true) await fireEvent.press(field);
  }

  const NIGHT_CAPTION = 'Night: after sunset, 20:14';

  describe('the set', () => {
    it('offers the site’s own types, then Night and Training, none of them chosen', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      expect(featureWords(t)).toEqual(['Wreck', 'Wall', 'Swim-through', 'Night', 'Training']);
      expect(checkedFeatures(t)).toEqual([]);
      expect(textIn(t)).toContain('On this dive');
      expect(textIn(t)).toContain('any that apply');
    });

    it('sits under the core strip and outside it, above the first group', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      const strip = regionWith(t, makeStyles('light').formCoreStrip);
      expect(strip?.queryAll((n) => n.props?.accessibilityRole === 'checkbox') ?? []).toHaveLength(0);
      const said = textIn(t);
      expect(said.indexOf('Centre')).toBeLessThan(said.indexOf('On this dive'));
      expect(said.indexOf('On this dive')).toBeLessThan(said.indexOf('Times & depth'));
    });

    it('opens the six other types under a line saying the site does not list them, moving nothing above', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      expect(textIn(t)).not.toContain('Not listed for this site');
      const more = findButton(t, '+ Other features');
      if (!more) throw new Error('no + Other features');
      await fireEvent.press(more);

      expect(textIn(t)).toContain('Not listed for this site');
      expect(featureWords(t)).toEqual([
        'Wreck', 'Wall', 'Swim-through', 'Night', 'Training',
        'Reef', 'Pinnacle', 'Canyon', 'Muck', 'Drift', 'Blue water',
      ]);
      expect(findButton(t, '+ Other features')).toBeUndefined();
      // A type picked down there stays where it was picked.
      await pressFeature(t, 'Reef');
      expect(checkedFeatures(t)).toEqual(['Reef']);
      expect(featureWords(t).slice(0, 5)).toEqual(['Wreck', 'Wall', 'Swim-through', 'Night', 'Training']);
    });

    it('offers Night and Training with no site, and all nine types behind + Features', async () => {
      stubReturningDiver();
      const t = await render(<DiveFormScreen mode="create" />);
      expect(featureWords(t)).toEqual(['Night', 'Training']);
      expect(findButton(t, '+ Other features')).toBeUndefined();
      const more = findButton(t, '+ Features');
      if (!more) throw new Error('no + Features');
      await fireEvent.press(more);
      expect(featureWords(t)).toEqual([
        'Night', 'Training',
        'Wreck', 'Reef', 'Wall', 'Pinnacle', 'Canyon', 'Swim-through', 'Muck', 'Drift', 'Blue water',
      ]);
      // No site, so there is no site that does not list them.
      expect(textIn(t)).not.toContain('Not listed for this site');
    });

    it('saves what the diver pressed', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-05-18' }));
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await pressFeature(t, 'Wreck');
      await pressFeature(t, 'Night');
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).features).toEqual(['wreck', 'night']);
    });

    // Review Focus 4: a newer build's token is kept and never drawn, and a type the site no longer
    // lists is still offered on the dive that holds it.
    it('shows a stored type the site no longer lists, draws no tile for a token it does not know, and writes nothing untouched', async () => {
      stubSites(siteSaying('Wall Site', 'wall-site', { siteTypes: ['wall'] }));
      stubLogbookFor(dive({ id: 'target', siteId: 'wall-site', siteName: 'Wall Site', features: ['reef', 'cavern' as DiveFeature] }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(featureWords(t)).toEqual(['Reef', 'Wall', 'Night', 'Training']);
      expect(checkedFeatures(t)).toEqual(['Reef']);
      expect(textIn(t).join(' ')).not.toContain('cavern');

      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch()).not.toHaveProperty('features');
      expect(writtenPatch()).not.toHaveProperty('course');
    });

    // A member is the word it holds (#69's rule, as for a place's sets): a synced `wreck ` is the wreck.
    it('reads a stored member with spaces around it as its word, and writes it back as that word', async () => {
      stubLogbookFor(dive({ id: 'target', features: ['wreck ' as DiveFeature] }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(featureWords(t)).toEqual(['Wreck', 'Night', 'Training']);
      expect(checkedFeatures(t)).toEqual(['Wreck']);
      await pressFeature(t, 'Night');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().features).toEqual(['wreck', 'night']);
    });

    it('keeps a token it does not know when the diver presses another', async () => {
      stubSites(siteSaying('Wall Site', 'wall-site', { siteTypes: ['wall'] }));
      stubLogbookFor(dive({ id: 'target', siteId: 'wall-site', siteName: 'Wall Site', features: ['reef', 'cavern' as DiveFeature] }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await pressFeature(t, 'Wall');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().features).toEqual(['reef', 'wall', 'cavern']);
    });
  });

  describe('Night, from sunset at the site', () => {
    it('checks Night for a time in after sunset and says why, and takes it back for a morning one', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await timeIn(t, 20, 40);
      expect(checkedFeatures(t)).toEqual(['Night']);
      expect(textIn(t)).toContain(NIGHT_CAPTION);

      await timeIn(t, 9, 42);
      expect(checkedFeatures(t)).toEqual([]);
      expect(textIn(t).join(' ')).not.toContain('Night: ');
    });

    it('leaves Night as the diver pressed it once they have, with no caption', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await pressFeature(t, 'Night');
      await timeIn(t, 20, 40);
      expect(checkedFeatures(t)).toEqual(['Night']);
      expect(textIn(t).join(' ')).not.toContain('Night: ');
      // ...and a morning time does not take the diver's Night away either.
      await timeIn(t, 9, 42);
      expect(checkedFeatures(t)).toEqual(['Night']);
    });

    it('stops for a press that turns Night off, too', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await timeIn(t, 20, 40);
      await pressFeature(t, 'Night');
      expect(checkedFeatures(t)).toEqual([]);
      await timeIn(t, 21, 5);
      expect(checkedFeatures(t)).toEqual([]);
    });

    it('keeps the rule going when the diver presses another tile', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await timeIn(t, 20, 40);
      await pressFeature(t, 'Wreck');
      expect(checkedFeatures(t)).toEqual(['Wreck', 'Night']);
      expect(textIn(t)).toContain(NIGHT_CAPTION);
      await timeIn(t, 9, 42);
      expect(checkedFeatures(t)).toEqual(['Wreck']);
    });

    // Review Focus 2: the rule follows the latest answer while it owns Night.
    it('checks Night when the site’s row answers after the time in, and takes it back for a site with no position', async () => {
      // The site carries, but its row has not reached the device yet.
      stubSites();
      stubDives({ dives: [dive({ date: '2026-05-17', siteId: 'wreck-point', siteName: 'Wreck Point' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await timeIn(t, 20, 40);
      expect(checkedFeatures(t)).toEqual([]);

      stubSites(wreckPoint(), siteSaying('Shore Reef', 'shore-reef', { siteTypes: ['reef'] }));
      await t.rerender(<DiveFormScreen mode="create" />);
      expect(checkedFeatures(t)).toEqual(['Night']);

      await pickSite(t, 'Shore Reef', 'shore-reef');
      expect(checkedFeatures(t)).toEqual([]);
      expect(textIn(t).join(' ')).not.toContain('Night: ');
    });

    // The rule's write is the dive's answer, so a newer dive landing under the form (a reseed)
    // does not take it away.
    it('keeps a preset Night through a reseed', async () => {
      lastDiveAtWreckPoint();
      const t = await render(<DiveFormScreen mode="create" />);
      await onTheDay(t);
      await timeIn(t, 20, 40);
      expect(checkedFeatures(t)).toEqual(['Night']);

      stubDives({ dives: [dive({ id: 'newer', date: '2026-05-18', siteId: 'wreck-point', siteName: 'Wreck Point', buddy: 'Petr' })] });
      await t.rerender(<DiveFormScreen mode="create" />);
      // The control: the reseed really ran — the newer dive's buddy is on the form.
      await openGroup(t, 'People');
      expect(findTextInput(t, 'Buddy')?.props?.value).toBe('Petr');
      expect(checkedFeatures(t)).toEqual(['Night']);
      expect(textIn(t)).toContain(NIGHT_CAPTION);
    });

    it('never flips Night on a stored dive', async () => {
      stubSites(wreckPoint());
      stubLogbookFor(
        dive({ id: 'target', date: '2026-05-18', timeIn: '20:40', siteId: 'wreck-point', siteName: 'Wreck Point', features: [] }),
      );
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(checkedFeatures(t)).toEqual([]);
      await timeIn(t, 20, 50);
      expect(checkedFeatures(t)).toEqual([]);
      expect(textIn(t).join(' ')).not.toContain('Night: ');
    });
  });

  describe('Training', () => {
    it('shows Course and the guide as Instructor under the set, and takes Guide out of People', async () => {
      stubDives({ dives: [dive({ date: '2026-08-10', guide: 'Ondra' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      await openGroup(t, 'People');
      expect(findTextInput(t, 'Guide')?.props?.value).toBe('Ondra');
      expect(findTextInput(t, 'Course')).toBeUndefined();

      await pressFeature(t, 'Training');
      expect(findTextInput(t, 'Course')).toBeDefined();
      expect(findTextInput(t, 'Instructor')?.props?.value).toBe('Ondra');
      expect(findTextInput(t, 'Guide')).toBeUndefined();
      const said = textIn(t);
      expect(said.indexOf('On this dive')).toBeLessThan(said.indexOf('Course'));
      expect(said.indexOf('Instructor')).toBeLessThan(said.indexOf('Times & depth'));

      // Off again, and the guide goes back to People.
      await pressFeature(t, 'Training');
      expect(findTextInput(t, 'Instructor')).toBeUndefined();
      expect(findTextInput(t, 'Course')).toBeUndefined();
      expect(findTextInput(t, 'Guide')?.props?.value).toBe('Ondra');
    });

    // The course has ended: the next dive turns Training off, and the carried instructor goes back to
    // *People* as the guide. People started closed (the guide was drawn above it), so the press
    // opens it — for this form only, written nowhere, since the diver did not choose it.
    it('opens People when Training is turned off over a carried guide, and remembers nothing', async () => {
      stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
      stubDives({ dives: [dive({ date: '2026-08-10', features: ['training'], course: 'AOW · Deep', guide: 'Ondra' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      expect(expandedGroups(t)).not.toContain('People');

      await pressFeature(t, 'Training');
      expect(expandedGroups(t)).toContain('People');
      expect(findTextInput(t, 'Guide')?.props?.value).toBe('Ondra');
      expect(isCarried(t, 'Guide')).toBe(true);
      expect(mockSetOpenGroups).not.toHaveBeenCalled();

      // The diver's own collapse is an ordinary toggle, and outranks it.
      const header = findButton(t, 'Collapse People');
      if (!header) throw new Error('no People header');
      await fireEvent.press(header);
      expect(expandedGroups(t)).not.toContain('People');
      expect(lastRemembered()).toMatchObject({ people: false });
    });

    it('leaves People as it was when Training is turned off with no guide', async () => {
      stubOpenGroups(COLLAPSE_DEFAULT_OPEN);
      stubDives({ dives: [dive({ date: '2026-08-10', features: ['training'], course: 'AOW · Deep' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      await pressFeature(t, 'Training');
      expect(expandedGroups(t)).not.toContain('People');
    });

    it('marks a carried Training in its corner, and the carried course and instructor on their rows', async () => {
      stubDives({ dives: [dive({ date: '2026-08-10', features: ['training'], course: 'AOW · Deep', guide: 'Ondra' })] });
      const t = await render(<DiveFormScreen mode="create" />);
      expect(checkedFeatures(t)).toEqual(['Training']);
      expect(tileMarked(t, 'Training')).toBe(true);
      expect(findTextInput(t, 'Course')?.props?.value).toBe('AOW · Deep');
      expect(isCarried(t, 'Course')).toBe(true);
      expect(findTextInput(t, 'Instructor')?.props?.value).toBe('Ondra');
      expect(isCarried(t, 'Instructor')).toBe(true);
    });

    it('keeps a carried Training’s mark when another tile is pressed, and drops it when Training is', async () => {
      lastDiveAtWreckPoint({ features: ['training'] });
      const t = await render(<DiveFormScreen mode="create" />);
      await pressFeature(t, 'Wreck');
      expect(tileMarked(t, 'Training')).toBe(true);
      await pressFeature(t, 'Training');
      await pressFeature(t, 'Training');
      expect(checkedFeatures(t)).toEqual(['Wreck', 'Training']);
      expect(tileMarked(t, 'Training')).toBe(false);
    });

    it('draws the carried caption for a carried Training alone, and not for a set that carried nothing', async () => {
      stubDives({ dives: [dive({ date: '2026-08-10', features: ['training'] })] });
      const carried = await render(<DiveFormScreen mode="create" />);
      expect(captionIn(carried)).toBeDefined();
      await pressFeature(carried, 'Training');
      expect(captionIn(carried)).toBeUndefined();

      // `features` is never null, so every previous dive carries an empty set — which marks nothing.
      stubDives({ dives: [dive({ date: '2026-08-10', features: [] })] });
      const fresh = await render(<DiveFormScreen mode="create" />);
      expect(captionIn(fresh)).toBeUndefined();
    });

    // Review Focus 5, through the screen.
    it('does not save a course typed before Training was turned off', async () => {
      mockCreate.mockResolvedValue(dive({ date: '2026-08-16' }));
      stubReturningDiver();
      const t = await render(<DiveFormScreen mode="create" />);
      await pressFeature(t, 'Training');
      await typeInto(t, 'Course', 'AOW · Deep');
      await pressFeature(t, 'Training');
      await pressSave(t);
      await waitFor(() => expect(mockCreate).toHaveBeenCalled());
      expect(writtenInput(0).course ?? null).toBeNull();
      expect(writtenInput(0).features).toEqual([]);
    });

    // A synced ` training` is Training: the course and instructor show, and the press that turns it
    // off takes the padded member with it — one member, not a second `training` beside it.
    it('reads a stored Training with spaces around it as Training, and turns it off', async () => {
      stubLogbookFor(dive({ id: 'target', features: [' training' as DiveFeature], course: 'AOW · Deep', guide: 'Ondra' }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(checkedFeatures(t)).toEqual(['Training']);
      expect(findTextInput(t, 'Course')?.props?.value).toBe('AOW · Deep');
      expect(findTextInput(t, 'Instructor')?.props?.value).toBe('Ondra');
      expect(findTextInput(t, 'Guide')).toBeUndefined();

      await pressFeature(t, 'Training');
      expect(checkedFeatures(t)).toEqual([]);
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().features).toEqual([]);
      expect(writtenPatch().course).toBeNull();
    });

    // Review round 1: only this form turning Training off drops the course. A course another client
    // stored without Training survives a save that changed something else.
    it('keeps a course stored without Training through an edit that changed the rating', async () => {
      stubLogbookFor(dive({ id: 'target', features: [], course: 'AOW · Deep' }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      await openGroup(t, 'Notes & rating');
      await pressRatingDot(t, 3);
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch()).toMatchObject({ rating: 3 });
      expect(writtenPatch()).not.toHaveProperty('course');
    });

    it('clears a stored course when an edit turns Training off', async () => {
      stubLogbookFor(dive({ id: 'target', features: ['training'], course: 'AOW · Deep' }));
      const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
      expect(findTextInput(t, 'Course')?.props?.value).toBe('AOW · Deep');
      await pressFeature(t, 'Training');
      await pressSave(t);
      await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
      expect(writtenPatch().course).toBeNull();
      expect(writtenPatch().features).toEqual([]);
    });
  });
});

// --- #63: Water & entry folds to one line when the site supplies it ---

describe('Water & entry, folded', () => {
  const boatOcean = () => siteSaying('Blue Hole', 'site-blue', { entry: ['boat'], waterBody: 'ocean' });
  const shoreOrBoat = () => siteSaying('Blue Hole', 'site-blue', { entry: ['boat', 'shore'], waterBody: 'ocean' });

  async function atSite(site: DiveSite, remembered: Record<string, boolean> = {}, dives: Dive[] = []) {
    stubOpenGroups(remembered);
    stubDives({ dives });
    mockUseDiveSites.mockReturnValue({ sites: [site], resolved: true, error: undefined });
    stubCatalogueRows({ [site.id]: site });
    const t = await render(<DiveFormScreen mode="create" />);
    await pickSite(t, site.name ?? '', site.id);
    return t;
  }

  const waterHeader = (t: RenderResult) => findButton(t, 'Water & entry');
  const entryTiles = (t: RenderResult) =>
    buttonsOf(t)
      .filter((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Entry: '))
      .map((n) => String(n.props.accessibilityLabel).slice('Entry: '.length));

  it('shows the group closed over the site’s water and way in, even when it was left open', async () => {
    for (const remembered of [{}, { water: true }] as Record<string, boolean>[]) {
      const t = await atSite(boatOcean(), remembered);
      expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);
      expect(textIn(t)).toContain('Ocean · Boat');
      expect(textIn(t)).toContain('from the site');
      expect(entryTiles(t)).toEqual([]);
      await cleanup();
    }
  });

  it('opens to today’s rows, and stays open when the water body changes there', async () => {
    const t = await atSite(boatOcean());
    await openGroup(t, 'Water & entry');
    expect(entryTiles(t).length).toBeGreaterThan(0);
    await pressChip(t, 'Water body', WATER_BODY_VALUES.indexOf('lake'));
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(true);
    expect(textIn(t)).not.toContain('from the site');
  });

  it('folds an edited dive whose water and way in equal its site’s, closed over its summary', async () => {
    const site = boatOcean();
    mockUseDiveSites.mockReturnValue({ sites: [site], resolved: true, error: undefined });
    stubCatalogueRows({ [site.id]: site });
    stubOpenGroups({ water: true });
    stubLogbookFor(
      dive({ id: 'target', siteId: site.id, siteName: 'Blue Hole', waterBody: 'ocean', salinity: 'salt', entry: 'boat' }),
    );
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await act(async () => {});
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);
    expect(textIn(t)).toContain('Ocean · Boat');
    expect(textIn(t)).toContain('from the site');
  });

  // Review round 1: a tap inside the open group is the diver working there, so the fold does not
  // shut the group under their finger — for this form only, remembered nowhere.
  it('stays open when a tap inside it makes the dive say what its site says, and remembers nothing', async () => {
    const site = boatOcean();
    mockUseDiveSites.mockReturnValue({ sites: [site], resolved: true, error: undefined });
    stubCatalogueRows({ [site.id]: site });
    stubOpenGroups({});
    stubLogbookFor(
      dive({ id: 'target', siteId: site.id, siteName: 'Blue Hole', waterBody: 'ocean', salinity: 'salt', entry: 'shore' }),
    );
    const t = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await act(async () => {});
    // Open by the value rule: the stored dive went in from the shore at a boat-only site.
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(true);

    await pressChip(t, 'Entry', ENTRY_VALUES.indexOf('boat'));
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(true);
    expect(chosenChip(t, 'Entry', ENTRY_VALUES)).toBe('boat');
    expect(mockSetOpenGroups).not.toHaveBeenCalled();

    // The diver's own collapse still wins, and the summary comes back.
    await fireEvent.press(waterHeader(t)!);
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);
    expect(textIn(t)).toContain('Ocean · Boat');
  });

  it('says a site’s own salinity in the summary when its water would say another', async () => {
    const t = await atSite(siteSaying('Salt Lake', 'site-salt', { entry: ['shore'], waterBody: 'lake', salinity: 'salt' }));
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);
    expect(textIn(t)).toContain('Lake · Salt · Shore');
  });

  it('is today’s group, with no hint, at no site', async () => {
    stubOpenGroups({});
    stubDives({ dives: [] });
    const t = await render(<DiveFormScreen mode="create" />);
    expect(textIn(t)).not.toContain('from the site');
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(true);
  });

  it('keeps an entry tapped away and back under the closed group when a newer dive lands', async () => {
    const last = (id: string, over: Partial<Dive>) => dive({ id, date: '2026-08-20', buddy: id, entry: 'boat', waterBody: 'ocean', ...over });
    const t = await atSite(shoreOrBoat(), {}, [last('Petr', {})]);
    const press = (way: string) => fireEvent.press(buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').startsWith(`Entry: ${way}`))!);
    await press('Shore');
    await press('Boat');

    stubDives({ dives: [last('Ondra', { date: '2026-08-21', entry: 'shore' })] });
    await t.rerender(<DiveFormScreen mode="create" />);
    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput()).toMatchObject({ buddy: 'Ondra', entry: 'boat' });
  });

  it('asks a several-way site its entry under the closed group, once', async () => {
    mockCreate.mockResolvedValue(dive({ id: 'new' }));
    const t = await atSite(shoreOrBoat());
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);
    expect(textIn(t)).toContain('Ocean');
    expect(textIn(t)).not.toContain('Ocean · ');
    expect(textIn(t)).toContain('the site’s ways in');
    expect(entryTiles(t)).toEqual(['Shore', 'Boat'].map((w) => expect.stringContaining(w)));

    const boat = buttonsOf(t).find((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Entry: Boat'));
    if (!boat) throw new Error('no Boat tile');
    await fireEvent.press(boat);
    expect(entryTiles(t)).toHaveLength(2);
    expect(waterHeader(t)?.props?.accessibilityState?.expanded).toBe(false);

    await openGroup(t, 'Water & entry');
    expect(entryTiles(t)).toHaveLength(ENTRY_VALUES.length);
    expect(textIn(t)).not.toContain('the site’s ways in');

    await pressSave(t);
    await waitFor(() => expect(mockCreate).toHaveBeenCalled());
    expect(writtenInput(0)).toMatchObject({ entry: 'boat' });
  });
});

// Issue #46: an ⓘ after the label of exactly the fields that need explaining, and nowhere else.
describe('field explanations', () => {
  const marksIn = (t: RenderResult) =>
    buttonsOf(t)
      .map((n) => String(n.props?.accessibilityLabel ?? ''))
      .filter((label) => label.startsWith('About '));

  const openEverything = async (t: RenderResult) => {
    for (const group of ['Times & depth', 'Gas & cylinders', 'Conditions', 'Water & entry', 'Equipment']) {
      await openGroup(t, group);
    }
  };

  it('marks exactly the fields #46 explains, in the form’s order', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openEverything(t);
    expect(marksIn(t)).toEqual([
      'About Avg depth',
      'About Time in',
      'About Gas',
      'About Cylinder',
      'About Pressure',
      'About Visibility',
      'About Waves',
      'About Current',
      'About Surge',
      'About Weighting',
    ]);
  });

  it('adds no mark to an extra cylinder', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    const add = findButton(t, '+ Add cylinder');
    if (!add) throw new Error('no add control');
    await fireEvent.press(add);
    await waitFor(() => expect(textIn(t)).toContain('Deco'));
    const gasMarks = marksIn(t).filter((label) => ['About Gas', 'About Cylinder', 'About Pressure'].includes(label));
    expect(gasMarks).toEqual(['About Gas', 'About Cylinder', 'About Pressure']);
  });

  it('marks only the first side of a sidemount pair, and names the field, not the side', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openCylinder(t);
    await pressChip(t, 'Configuration', 2);
    expect(textIn(t)).toContain('Right');
    expect(marksIn(t).filter((label) => label === 'About Pressure')).toHaveLength(1);
  });

  it('opens the cylinder’s sheet without opening or closing the row', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    const before = findPickerField(t, 'Cylinder')?.props?.accessibilityState?.expanded;
    await fireEvent.press(findButton(t, 'About Cylinder')!);
    // The sheet is a Modal, a tree of its own: queried through the screen, not `t.root`.
    expect(t.getByText('Stamped on the neck of the cylinder. Or ask the centre.')).toBeTruthy();
    expect(findPickerField(t, 'Cylinder')?.props?.accessibilityState?.expanded).toBe(before);
  });

  // Final review: the Cylinder row is one accessible button (it opens in place), and iOS hides
  // what is inside an accessible element — the nested ⓘ included. The row offers the explanation
  // as an action of its own, so a VoiceOver user reaches it with a swipe on the row.
  it('lets a screen reader reach the cylinder’s explanation from the row itself', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    const row = findPickerField(t, 'Cylinder');
    expect(row?.props?.accessibilityActions).toEqual([{ name: 'about', label: 'About Cylinder' }]);
    await act(async () => {
      fireEvent(row!, 'accessibilityAction', { nativeEvent: { actionName: 'about' } });
    });
    expect(t.getByText('Stamped on the neck of the cylinder. Or ask the centre.')).toBeTruthy();
  });

  it('opens a scale’s sheet with the picked step inverted', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Conditions');
    await pressChip(t, 'Waves', 2);
    await fireEvent.press(findButton(t, 'About Waves')!);
    const chosen = StyleSheet.flatten(makeStyles('light').infoStepLabelChosen);
    const medium = t.getAllByText('Medium');
    expect(medium.some((n) => StyleSheet.flatten(n.props.style).color === chosen?.color)).toBe(true);
  });
});

// =========================================================================================
// Issue #5 — the form's own rows say what a press does
// =========================================================================================
//
// *Site* and *Centre* open the place picker, a page. Empty, they end in ›; holding a place, in its
// name, which then ends where every other value on the form does (#156, over #5's pick 4 A). An empty
// place, cylinder or cylinder head reads the form's one empty word, *Not set*; *Not specified*
// is kept for the diver's own answer (#44). An extra cylinder's *Remove* is a quiet pill (pick 5 B).

describe('what the form’s own rows say (#5)', () => {
  const sheet = makeStyles('light');

  /** A place row's own line: the card its label, its value and the › stand in. */
  function placeRow(t: RenderResult, label: string): TestNode {
    let row: TestNode | null | undefined = findPickerField(t, label);
    while (row && !wears(row, sheet.formFieldRow)) row = row.parent;
    if (!row) throw new Error(`no ${label} row found`);
    return row;
  }

  /** What stands in a place row, in order — its label and, in the group beside it (`formFieldEnd`, #200),
   * the value and what follows it, each named by what it is. A › drawn inside the value would not be the
   * row's own. */
  function partsOf(row: TestNode, label: string): string[] {
    const name = (node: TestNode | string): string[] => {
      if (typeof node === 'string') return [];
      if (node.type === 'Text') return ['label'];
      const said = String(node.props?.accessibilityLabel ?? '');
      if (said.startsWith(`${label}: `)) return ['value'];
      // A place is emptied in its picker (#156), so none is expected here.
      if (said.startsWith('Clear ')) return ['ring'];
      if (wears(node, sheet.formFieldEnd)) return node.children.flatMap(name);
      if (node.props?.name === 'return') return ['return'];
      if (node.props?.testID === 'row-mark-page') return ['›'];
      if (node.queryAll((n) => n.props?.testID === 'row-mark-page').length > 0) return ['›'];
      return node.children.flatMap(name);
    };
    return row.children.flatMap(name);
  }

  const carriedSilfra = () =>
    stubDives({ dives: [dive({ date: '2026-08-20', siteName: 'Silfra', siteId: 'site-silfra' })] });

  it('reads Not set › in an empty Site and Centre', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    for (const label of ['Site', 'Centre']) {
      expect(shownIn(t, label)).toBe('Not set');
      const row = placeRow(t, label);
      expect(partsOf(row, label)).toEqual(['label', 'value', '›']);
      // The form's one empty word, in its one look — not the name's face in muted ink.
      const word = row.queryAll((n) => n.type === 'Text' && n.children.includes('Not set'))[0];
      expect(word !== undefined && wears(word, sheet.formFieldNotSet)).toBe(true);
      // Centred on the row's cross axis — not the detail row's box.
      const end = row.queryAll((n) => wears(n, sheet.formFieldEnd))[0];
      if (end === undefined) throw new Error('the value and its mark are not one group');
      expect(StyleSheet.flatten(row.props.style as never)?.alignItems).toBe('center');
      expect(StyleSheet.flatten(end.props.style as never)?.alignItems).toBe('center');
      const mark = end.children.find(
        (child): child is TestNode =>
          typeof child !== 'string' && child.queryAll((n) => n.props?.testID === 'row-mark-page').length > 0,
      );
      expect(mark !== undefined && !wears(mark, sheet.detailRowMark)).toBe(true);
    }
    expect(textIn(t)).not.toContain('Choose a site');
    expect(textIn(t)).not.toContain('Choose a centre');
  });

  /** What the text holding a name draws. */
  function nameLine(row: TestNode, name: string): string[] {
    const text = row.queryAll((n) => n.type === 'Text' && n.children.includes(name))[0];
    if (!text) throw new Error(`no text holding ${name}`);
    return drawnIn(text);
  }

  it('ends a picked site in its name', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await pickPlace(t, 'Site', { id: 'site-blue', name: 'Blue Hole' });
    expect(shownIn(t, 'Site')).toBe('Blue Hole');
    const row = placeRow(t, 'Site');
    expect(partsOf(row, 'Site')).toEqual(['label', 'value']);
    expect(symbolsInside(row)).toHaveLength(0);
    // The size of the other values, and it wraps rather than clips.
    const name = row.queryAll((n) => n.type === 'Text' && n.children.includes('Blue Hole'))[0];
    expect(StyleSheet.flatten(name?.props.style as never)).toMatchObject({ fontFamily: fonts.sans, fontSize: 15 });
    expect(name?.props.numberOfLines).toBeUndefined();
  });

  it('puts the return mark right before a carried name, and nothing after it', async () => {
    carriedSilfra();
    const t = await render(<DiveFormScreen mode="create" />);
    expect(shownIn(t, 'Site')).toBe('Silfra');
    const row = placeRow(t, 'Site');
    expect(partsOf(row, 'Site')).toEqual(['label', 'value']);
    expect(nameLine(row, 'Silfra')).toEqual(['return', 'Silfra']);
    // One control on the row: it opens the picker, which is where the name is cleared.
    expect(row.queryAll((n) => n.props?.accessibilityRole === 'button')).toHaveLength(1);
  });

  // Review Focus 5: the third state reads the empty word and its tag, and the row still opens a page.
  it('reads Not set · cleared with › after clearing a carried place', async () => {
    carriedSilfra();
    const t = await render(<DiveFormScreen mode="create" />);
    await clearPlace(t, 'Site');
    const row = placeRow(t, 'Site');
    expect(row.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''))).toEqual(['Site', 'Not set · cleared']);
    // A screen reader hears the word, not the typography (`field.clearedSpoken`).
    expect(shownIn(t, 'Site')).toBe('cleared');
    expect(partsOf(row, 'Site')).toEqual(['label', 'value', '›']);
    expect(clearedRowLabels(t)).toEqual(['Site']);
  });

  // Every Pressable answers the finger (#5): the place row is a row on `bg`, so it fills `surface`
  // while held — the whole card, whether the finger lands on the label or on the value.
  it('fills the whole place row while it is held', async () => {
    const theme = themeFor('light');
    carriedSilfra();
    const t = await render(<DiveFormScreen mode="create" />);
    const fillOf = (style: unknown) => StyleSheet.flatten(style as never)?.backgroundColor;

    expect(fillOf(placeRow(t, 'Site').props.style)).toBeUndefined();
    expect(fillOf(pressableStyleOf(placeRow(t, 'Site'))({ pressed: true, hovered: false }))).toBe(theme.surface);

    await fireEvent(findPickerField(t, 'Site')!, 'pressIn');
    expect(fillOf(placeRow(t, 'Site').props.style)).toBe(theme.surface);
    await fireEvent(findPickerField(t, 'Site')!, 'pressOut');
    expect(fillOf(placeRow(t, 'Site').props.style)).toBeUndefined();
  });

  it('reads Not set on a cylinder with no size, Not specified on one the diver marked so', async () => {
    expect(emptyRigWord([])).toBe('Not set');
    expect(emptyRigWord([tank({ sizeBasis: 'not_specified' })])).toBe('Not specified');
    expect(emptyRigWord([tank({ sizeBasis: 'not_specified' }), tank({ sizeBasis: null })])).toBe('Not set');

    const blank = { sizeL: null, material: null, workingBar: null } as const;
    stubLogbookFor(
      dive({
        id: 'target',
        date: '2026-08-16',
        tanks: [
          tank({ role: 'back', ...blank }),
          tank({ role: 'deco', ...blank, o2Pct: null }),
          tank({ role: 'bailout', ...blank, o2Pct: null, sizeBasis: 'not_specified' }),
        ],
      }),
    );
    const unsaid = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(unsaid, 'Gas & cylinders');
    expect(shownIn(unsaid, 'Cylinder')).toBe('Not set');
    expect(findButton(unsaid, 'Deco: ')?.props?.accessibilityLabel).toBe('Deco: Not set');
    expect(findButton(unsaid, 'Bailout: ')?.props?.accessibilityLabel).toBe('Bailout: Not specified');

    stubLogbookFor(
      dive({ id: 'target', date: '2026-08-16', tanks: [tank({ role: 'back', ...blank, sizeBasis: 'not_specified' })] }),
    );
    const said = await render(<DiveFormScreen mode="edit" diveId="target" />);
    await openGroup(said, 'Gas & cylinders');
    expect(shownIn(said, 'Cylinder')).toBe('Not specified');
  });

  it('draws an extra cylinder’s Remove as a pill with muted words', async () => {
    const t = await render(<DiveFormScreen mode="create" />);
    await openGroup(t, 'Gas & cylinders');
    await fireEvent.press(findButton(t, '+ Add cylinder')!);
    const remove = buttonsOf(t).find((n) => n.props?.accessibilityLabel === 'Remove');
    if (!remove) throw new Error('no Remove control');
    expect(remove.queryAll((n) => wears(n, sheet.outlinePillShape))).toHaveLength(1);
    const words = remove.queryAll((n) => n.type === 'Text')[0];
    expect(words?.children).toEqual(['Remove']);
    expect(StyleSheet.flatten(words?.props.style as never)?.color).toBe(themeFor('light').fgMuted);
    // A pill among acts: the wrapping row at the content inset, not a bare word.
    expect(remove.parent !== null && wears(remove.parent, sheet.pillRow)).toBe(true);
    await fireEvent.press(remove);
    expect(findButton(t, 'Deco: ')).toBeUndefined();
  });
});

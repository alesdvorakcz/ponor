// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason SettingsScreen.test.tsx records: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here. Left on the mock's own zero insets
// by every test in this file except the bottom-clearance one, which supplies a real
// `SafeAreaProvider` on purpose: a zero-inset render cannot tell a page that asks the device from
// one that never does.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { AppState, Platform, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { db } from '../db/client';
import { setDivesBefore, setLanguage, setUnitSystem } from '../db/settings';
import { useDivesBefore } from '../db/useDivesBefore';
import { useLanguagePreference } from '../db/useLanguage';
import { useUnitSystem } from '../db/useUnitSystem';
import { UNIT_SYSTEMS } from '../format/units';
import { LANGUAGE_PREFERENCES, setActiveLanguage, type LanguagePreference } from '../i18n';
import {
  LOCATION_PERMISSION_STATES,
  locationPermission,
  requestLocationPermission,
  type LocationPermissionState,
} from '../platform/locationPermission';
import { themeFor } from '../theme/resolve';
import { makeStyles, screenBottomInset } from '../theme/styles';
import PreferencesScreen from './PreferencesScreen';

// The live reads, mocked per module exactly as SettingsScreen.test.tsx mocks them and for the same
// reason: they are database reads, and this page must be renderable in either unit system, in any
// language and against any stored count without one. `mockImplementation` on every stub, never
// `mockReturnValue`, for the file's old discipline: a stub that models "one frozen answer forever"
// is the wrong shape to reach for.
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn() }));
jest.mock('../db/useDivesBefore', () => ({ useDivesBefore: jest.fn() }));
jest.mock('../db/useLanguage', () => ({ useLanguagePreference: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));
// The writes. `jest.requireActual` keeps `parseDiveCount` REAL: it is the rule that decides what
// text is a dive count (db/settings.ts owns it), and stubbing it would leave this file asserting
// against its own idea of what "247" means rather than the app's.
jest.mock('../db/settings', () => ({
  ...jest.requireActual('../db/settings'),
  setUnitSystem: jest.fn(),
  setDivesBefore: jest.fn(),
  setLanguage: jest.fn(),
}));
// §3's location access (M2m). **Both halves are faked, and the requesting one is faked so that it
// can be witnessed NOT being called** — §3's rule is that reading the status must not request it.
// `jest.requireActual` keeps `LOCATION_PERMISSION_STATES` real: it is the vocabulary this page must
// cover, and a stubbed list would let the sweep below pass over the states the test happens to know.
jest.mock('../platform/locationPermission', () => ({
  ...jest.requireActual('../platform/locationPermission'),
  locationPermission: jest.fn(),
  requestLocationPermission: jest.fn(),
}));
// A browser's word that the switch in its address bar was moved (#209), delivered by hand.
let mockOnAccessChange: () => void;
jest.mock('../hooks/useLocationAccessChange', () => ({
  useLocationAccessChange: (changed: () => void) => {
    mockOnAccessChange = changed;
  },
}));
// The way out to the device's own Settings app. Faked because there is no Settings app here, and
// because "it was asked for" is the whole of what this page can promise about it.
jest.mock('expo-linking', () => ({ ...jest.requireActual('expo-linking'), openSettings: jest.fn() }));

const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockUseDivesBefore = useDivesBefore as jest.Mock;
const mockUseLanguagePreference = useLanguagePreference as jest.Mock;
const mockSetUnitSystem = setUnitSystem as jest.Mock;
const mockSetDivesBefore = setDivesBefore as jest.Mock;
const mockSetLanguage = setLanguage as jest.Mock;
const mockLocationPermission = locationPermission as jest.Mock;
const mockRequestLocationPermission = requestLocationPermission as jest.Mock;
const mockOpenSettings = Linking.openSettings as jest.Mock;

/** What the page reads, with only the fields a case cares about. */
function stubSettings({
  units = 'metric',
  divesBefore = 0,
  divesBeforeResolved = true,
  permission = 'granted',
  language = 'system',
}: {
  units?: string;
  divesBefore?: number | null;
  divesBeforeResolved?: boolean;
  permission?: LocationPermissionState;
  language?: LanguagePreference;
} = {}) {
  // A fresh promise per call, never one resolved object handed back for ever: this page reads the
  // permission again every time the app returns to the foreground, and a stub that could only
  // answer once would model a module that caches — which is precisely what
  // `platform/locationPermission.ts` refuses to be.
  mockLocationPermission.mockImplementation(() => Promise.resolve(permission));
  mockUseUnitSystem.mockImplementation(() => units);
  // Defaults to `'system'` — the state a diver who has never opened this row is in, and what
  // `readLanguage` degrades an absent row to (db/settings.ts).
  mockUseLanguagePreference.mockImplementation(() => language);
  // `resolved` defaults to TRUE — the read has answered — because that is what most tests are
  // about; spelled out so the stub keeps modelling a state the real hook can be in.
  mockUseDivesBefore.mockImplementation(() => ({ count: divesBefore, resolved: divesBeforeResolved }));
}

/**
 * Every `AppState` `change` handler this page registered while it was mounted.
 *
 * Spied rather than driven through the real `AppState`, for the reason `syncTriggers.test.tsx`
 * records: under Jest the native module behind it is a stub and nothing would ever deliver an
 * event. Whether a given event *counts* as a return to the foreground is
 * `hooks/useForegroundReturn.ts`'s rule and is tested there; what is delivered below is a return,
 * and what is asserted here is what this page does with one.
 */
let appStateHandlers: ((state: AppStateStatus) => void)[];

/** Sends the app away and brings it back, which is what a diver does when they leave for the
 * system Settings app, change the permission and return. */
async function returnToForeground() {
  await act(async () => {
    for (const handler of appStateHandlers) handler('background');
  });
  await act(async () => {
    for (const handler of appStateHandlers) handler('active');
  });
}

beforeEach(() => {
  mockSetUnitSystem.mockImplementation(() => Promise.resolve());
  mockSetDivesBefore.mockImplementation(() => Promise.resolve());
  mockSetLanguage.mockImplementation(() => Promise.resolve());
  mockOpenSettings.mockImplementation(() => Promise.resolve());
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((event, handler) => {
    if (event === 'change') appStateHandlers.push(handler as (state: AppStateStatus) => void);
    return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  mockUseUnitSystem.mockReset();
  mockUseDivesBefore.mockReset();
  mockUseLanguagePreference.mockReset();
  mockSetUnitSystem.mockReset();
  mockSetDivesBefore.mockReset();
  mockSetLanguage.mockReset();
  mockLocationPermission.mockReset();
  mockRequestLocationPermission.mockReset();
  mockOpenSettings.mockReset();
  // Spies only — `jest.spyOn`'s `AppState` stub above. The module mocks are not spies and are
  // reset by name, as this file has always done.
  jest.restoreAllMocks();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function findChip(t: RenderResult, label: string) {
  return chipIn(t, 'Units', label);
}

/** §3's language row's own chips (M3g). A separate finder rather than a widened `findChip`,
 * because `OptionChips` announces a chip as `<row label>: <value>` and the two rows are two
 * rows — a finder that matched on the value alone would find whichever came first. */
function findLanguageChip(t: RenderResult, label: string) {
  return chipIn(t, 'Language', label);
}

function chipIn(t: RenderResult, row: string, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === `${row}: ${label}`) : [];
  if (!node) throw new Error(`PreferencesScreen did not render a "${row}: ${label}" chip`);
  return node;
}

function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}

function findCountField(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === 'Dives before Ponor')
    : [];
  if (!node) throw new Error('PreferencesScreen did not render the dives-before field');
  return node;
}

type Queryable = { queryAll: (p: (n: any) => boolean) => any[] };

function marksIn(node: Queryable, testID: string) {
  return node.queryAll((n) => n.props?.testID === testID);
}

// ---------------------------------------------------------------------------------------
// Units (DESIGN.md §3)
// ---------------------------------------------------------------------------------------

// §4.1's "derive, or tie at compile time": `format/units.ts` owns the unit system, so the
// chips are `UNIT_SYSTEMS` itself. Asserted by LENGTH against that list rather than by
// naming two chips — a hand-written second list of the same two words would pass a
// "renders Metric and Imperial" test forever and silently miss a third system added there,
// which is the exact failure §4.1 records ("Adding a member to a hand-maintained option
// list used to produce a save-blocking rejection and a missing chip, silently").
it('offers exactly the unit systems format/units.ts declares, not a second list of them', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const chips = t.root ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Units: ')) : [];
  expect(chips).toHaveLength(UNIT_SYSTEMS.length);
  expect(textIn(t)).toEqual(expect.arrayContaining(['Metric', 'Imperial']));
});

// The stored preference is what the screen shows, not the last thing it wrote — both
// directions, so a screen that hard-coded "metric is selected" would fail the second.
it.each(['metric', 'imperial'] as const)('marks the stored system (%s) as the chosen chip', async (system) => {
  stubSettings({ units: system });
  const t = await render(<PreferencesScreen />);
  const chosen = system === 'metric' ? 'Metric' : 'Imperial';
  const other = system === 'metric' ? 'Imperial' : 'Metric';
  expect(findChip(t, chosen).props.accessibilityState).toEqual({ selected: true });
  expect(findChip(t, other).props.accessibilityState).toEqual({ selected: false });
});

// §0.6: "`surface` behind an unselected chip, `action` ink behind the selected one — the
// same invert the save control uses". Read off makeStyles rather than retyped, so this
// cannot be satisfied by a colour that merely looks right.
it('inverts the chosen chip rather than marking it some other way', async () => {
  stubSettings({ units: 'imperial' });
  const t = await render(<PreferencesScreen />);
  const styleOf = (label: string) =>
    [findChip(t, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(styleOf('Imperial')).toContain(makeStyles('light').formChipSelected);
  expect(styleOf('Metric')).not.toContain(makeStyles('light').formChipSelected);
  expect(styleOf('Imperial').some((s) => s.backgroundColor === themeFor('light').action)).toBe(true);
});

// **The task's own instruction, and DESIGN.md's**: the preference is written through
// `setUnitSystem`, never by touching the `settings` row. That module owns the key, and
// `readUnitSystem`'s "an unrecognised value degrades to the default" reasoning only holds
// while this is the one writer — a screen writing the row itself would be the second writer
// that reasoning assumes does not exist. Asserted on the exact function and the exact
// argument, including that it is handed the app's own `db`.
it('writes the chosen system through setUnitSystem', async () => {
  stubSettings({ units: 'metric' });
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findChip(t, 'Imperial'));
  expect(mockSetUnitSystem).toHaveBeenCalledTimes(1);
  expect(mockSetUnitSystem).toHaveBeenCalledWith(db, 'imperial');
});

// `OptionChips` reports `''` when the diver presses the chip that is already selected — its
// way of offering to clear the field. A unit system has no cleared state, so that press must
// write nothing at all rather than writing an empty string into the row `readUnitSystem`
// reads. Without this the screen would store a value nothing can interpret.
it('writes nothing when the diver presses the system that is already chosen', async () => {
  stubSettings({ units: 'metric' });
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findChip(t, 'Metric'));
  expect(mockSetUnitSystem).not.toHaveBeenCalled();
});

// §1's "never block a save" cuts both ways: a diver who changes a setting and is not told it
// failed sees the old value the next time they open the app with no idea why. The chip
// itself does not move, because it renders from the live read, which is correct — but a
// control that silently did nothing is exactly what this codebase has shipped before.
it('says so when a unit write fails, rather than leaving the chip to explain itself', async () => {
  stubSettings({ units: 'metric' });
  mockSetUnitSystem.mockImplementation(() => Promise.reject(new Error('disk full')));
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findChip(t, 'Imperial'));
  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't save that"));
});

// ---------------------------------------------------------------------------------------
// dives_before (DESIGN.md §2.5: "asked once at onboarding, editable in settings any time")
// ---------------------------------------------------------------------------------------

// `useDivesBefore()` answers asynchronously — so a field seeded once on mount would leave a
// diver with 247 prior dives looking at a 0 that is not what is stored. Proven by rendering,
// then changing what the hook returns and re-rendering, which is exactly the sequence the real
// hook produces.
//
// The first render is stubbed the way the hook actually behaves there — no answer yet (M1f) —
// which is also the half this test used to model wrongly, as an answered read of a diver with
// no stored count. Those are two different facts now: `0` is a real answer, and the field shows
// it (the test below).
it('shows nothing until the stored count arrives, then shows it', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('247');
});

// The other half, and it is the common case: a diver who never answered the onboarding question
// has a genuine stored 0 (`useDivesBefore`'s own "an absent row is a diver who has never
// answered, whose honest answer is 0"), and the field must show it rather than sit empty.
it('shows a stored zero as a zero, once the read has answered', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: true });
  const t = await render(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('0');
});

/**
 * M1f, and the sixth site of the same rule — the one that does not merely say something false
 * but **destroys a diver's input**.
 *
 * Two halves, one guard. The field showed `0` before anything had been read, which is a number
 * nobody entered standing in a field the diver is about to act on — and §2.5 makes this one the
 * offset every dive number in the logbook is computed from, so it is not a display detail. And
 * the reseed then fired unconditionally when the real value landed, replacing whatever had been
 * typed over that fake zero. Silently, with no error and nothing on screen to say so, which is
 * the hazard `withoutUndefinedFields` (db/dives.ts) exists for one layer down.
 *
 * `useUnitSystem`'s degradation to metric is NOT the same thing and this file used to imply it
 * was: metric is a convention standing in for an absent preference and nobody typed it, where
 * `0` stands in for a number the diver entered.
 */
it('does not show a count of zero before anything has been read', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<PreferencesScreen />);
  // Empty, so §0.6's placeholder says what belongs in the row without asserting a value.
  expect(findCountField(t).props.value).toBe('');
});

/**
 * The transition the two guards have to survive TOGETHER, and the one a naive fix breaks: an
 * unanswered read reports `count: 0`, and so does the genuine answer for a diver who never
 * answered the onboarding question — which is the common case, not an edge one.
 *
 * A gate that only emptied the TEXT while unresolved, without also refusing to record what it
 * seeded from, would set `seededFrom = 0` on the first render; the real answer of 0 would then
 * compare equal, no reseed would fire, and the field would sit empty for ever over a stored
 * count of 0. This test is what fails for that, and nothing above it does — every other case
 * here either starts resolved or crosses from 0 to a different number.
 */
it('fills in a stored zero when the read answers with the same zero it showed nothing for', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 0, divesBeforeResolved: true });
  await t.rerender(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('0');
});

it('does not replace a count the diver is typing when the stored one lands', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), '2');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<PreferencesScreen />);

  // The diver's draft wins over a later answer — `SeedState.typed` (DiveFormScreen.tsx) and
  // state the same rule for the same reason: "the
  // alternative is a diver's half-typed edit being overwritten mid-keystroke".
  expect(findCountField(t).props.value).toBe('2');
});

// §2.5's whole point: this offsets every dive number in the logbook, so it has to reach the
// database — through `setDivesBefore`, which owns the key and the "non-negative integer
// only" rule, and as a NUMBER rather than the string the field holds (that module's own
// docblock records what handing `assignDiveNumbers` a raw string costs: dive #1 instead of
// #248, silently).
it('writes a typed count through setDivesBefore, as a number', async () => {
  stubSettings({ divesBefore: 0 });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), '247');
  expect(mockSetDivesBefore).toHaveBeenCalledWith(db, 247);
});

// A diver retyping a count passes through an empty field and through half-typed values.
// Neither is a count, and writing either would renumber the whole logbook mid-keystroke —
// clearing the field would momentarily set the offset to 0. The field still shows what was
// typed, which is the other half: a field that snapped back to the stored value on every
// keystroke could not be edited at all.
it.each(['', '2.5', 'abc'])('writes nothing for text that is not a count (%p), while still showing it', async (text) => {
  stubSettings({ divesBefore: 12 });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), text);
  expect(mockSetDivesBefore).not.toHaveBeenCalled();
  expect(findCountField(t).props.value).toBe(text);
});

// Leaving the field is where an unusable value is resolved, so the row can never sit showing
// a number the logbook is not numbered from. Both halves matter: the text goes back to what
// is stored, AND the diver is told nothing was saved — restoring silently would look like
// the app had accepted and then forgotten their number.
it('restores the stored count when the diver leaves an unusable value, and says nothing was saved', async () => {
  stubSettings({ divesBefore: 12 });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), '2.5');
  await fireEvent(findCountField(t), 'blur');
  expect(findCountField(t).props.value).toBe('12');
  expect(textIn(t).join(' ')).toContain('Whole dives only');
});

/**
 * The hole that "the diver's draft wins" opens if it is left unqualified, and the reason
 * settling clears it.
 *
 * A draft is what `countTyped` protects. `settleCount` is the act of DISCARDING a draft — the
 * text was not a count and nothing was saved — so after it there is no draft left to protect,
 * and going on protecting one would leave this field permanently unfillable: a diver who typed
 * something unusable before the read answered would get an empty row that the real value could
 * never afterwards reach, for the life of the screen.
 *
 * Only the discard path clears it. A blur over a valid count returns early (the test above),
 * because that value is the diver's, is already written, and must keep winning.
 */
it('fills in the stored count after an unusable entry made before the read answered', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), 'abc');
  await fireEvent(findCountField(t), 'blur');
  // Nothing was read, so there is nothing to restore to — an empty row, not a `0`.
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('247');
});

// An emptied field is what retyping looks like, so it restores without accusing the diver of
// anything — the one case deliberately excluded from the note above.
it('restores a simply-emptied field without a complaint', async () => {
  stubSettings({ divesBefore: 12 });
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), '');
  await fireEvent(findCountField(t), 'blur');
  expect(findCountField(t).props.value).toBe('12');
  expect(textIn(t).join(' ')).not.toContain('Whole dives only');
});

// `useDivesBefore` returns `null` for the one case it will not degrade: a stored value that
// is present and is not a count. Reporting it here is the whole reason that `null` exists —
// showing 0 instead would misnumber the logbook by the diver's entire history with nothing
// on screen to say so — and this page is the one screen where it is fixable.
it('says when the stored count could not be read, instead of showing a plausible zero', async () => {
  stubSettings({ divesBefore: null });
  const t = await render(<PreferencesScreen />);
  expect(findCountField(t).props.value).toBe('');
  expect(textIn(t).join(' ')).toContain("couldn't be read");
});

it('says so when a count write fails', async () => {
  stubSettings({ divesBefore: 0 });
  mockSetDivesBefore.mockImplementation(() => Promise.reject(new Error('disk full')));
  const t = await render(<PreferencesScreen />);
  await fireEvent.changeText(findCountField(t), '247');
  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't save that"));
});


// What the page holds: the four rows §3 lists as settings of the app, and nothing else — a stray
// control added here would show up as a fifth labelled field. (It was Settings' own assertion
// until #163; the rows moved here, so the assertion did.) **The list grows by §3's entries
// arriving, one deliberate edit at a time, and never by being loosened.** *Location access* is a
// labelled row because it reports a value, even though the value belongs to the operating system
// and this page cannot write it.
it('carries §3’s four labelled settings and no more', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const labels = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFieldLabel)) : [];
  expect(labels.flatMap((n) => n.children)).toEqual([
    'Units',
    'Language',
    'Dives before Ponor',
    'Location access',
  ]);
});

// The page's own title is its heading (#163), and the rows beneath it are not under a second one:
// *Location* heading used to stand over *Location access* when this was a section of Settings,
// and a heading that repeats what the row says is not drawn.
it('is titled Preferences and has no Location heading over Location access', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const lines = textIn(t);
  expect(lines[1]).toBe('Preferences');
  expect(lines).toContain('Location access');
  expect(lines).not.toContain('Location');
});

// The way out is the page's first control, as on every page of Settings (#163): `FormPage`'s `top`.
it('leads with the way back', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  expect(buttonLabels(t)[0]).toBe('Go back');
});

// §0.6, and the reason the page borrows the form's components rather than restating them: every
// setting here is the form's own `formField` row — a page that drew its own boxes would look right
// in a screenshot and be a third vocabulary in the code. Four rows: Units, §3's language, Dives
// before Ponor and §3's location access.
it('uses the form’s own row grammar rather than inventing a third one', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const rows = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formField)) : [];
  expect(rows).toHaveLength(4);
});

// §0.6: "Figures in mono, names in sans." A dive count is a figure, and the keypad it asks
// for has no separator key — the same pairing `FormField`'s own docblock records for a
// cylinder count, and the same reason `parseDiveCount` accepts decimal digits only.
it('sets the count in mono, on a keypad with no decimal separator', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const field = findCountField(t);
  expect([field.props.style].flat(5)).toContain(makeStyles('light').formFieldInputMono);
  expect(field.props.keyboardType).toBe('number-pad');
});

// The owner's report, from the running app: "the `Units` label sits roughly 11 pt below the
// hairline above it, where `Dives before Ponor` gets roughly 24 pt. It reads as touching the
// rule."
//
// Both rows already drew their own top hairline (`formField`) — the first group was not
// exempted from anything. What differed is what each row holds. A field whose value TRAILS
// gets its label's position for free: the input's own 48 dp floor sets the line's height and
// `formField`'s `justifyContent: 'center'` centres the label in it. *Units* is a chip field,
// so its value is stacked underneath and the field's content is past 48 before the label is
// measured — the centring is a no-op and the line was as tall as the label text alone.
// `formFieldRow` carries the floor now (theme/styles.ts, and styles.test.ts ties it to the
// input's own), so the label sits in the same place in either kind of field.
//
// Asserted through the screen rather than off the sheet: what makes the difference here is
// that the chip field's label line is the SHARED row, and a component that drew its label in
// a wrapper of its own would satisfy every assertion in styles.test.ts while leaving *Units*
// exactly where the owner found it.
it('gives the first group’s label the same room off the rule as the second’s', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const styles = makeStyles('light');

  const rowOf = (label: string) => {
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(label)) : [];
    if (!text) throw new Error(`PreferencesScreen rendered no ${label} label`);
    const row = text.parent;
    if (!row) throw new Error(`the ${label} label sits in no row at all`);
    return row;
  };

  for (const label of ['Units', 'Dives before Ponor']) {
    expect([rowOf(label).props.style].flat(5)).toContain(styles.formFieldRow);
  }
  expect(styles.formFieldRow.minHeight).toBe(48);
});

// **A page's scroll runs to the bottom of the display, and it was carrying the form's number**
// (M1h). `settingsContent` and `formScrollContent` were one definition with `paddingBottom: 40`
// — right for the form, whose scroll stops at a `formFooter` that spends `insets.bottom + 24`
// itself, and short here, where the ScrollView is its root's only child and runs to the bottom
// of the display (this page is pushed over the tab bar, so what it clears is the device's home
// indicator). On the Dives list that same mistake put the last row under the Liquid Glass with
// its site name cut mid-word; here it would stay invisible until a page had rows enough to
// reach the bottom. That is not a reason to leave it — it is precisely how the list's copy
// survived until a logbook grew long enough to scroll.
//
// Two devices, and the clearance required to follow both, exactly as the Dives list's own test
// does it: a constant — including a corrected constant — satisfies neither pair.
it('spends the device bottom inset on its scroll, so the last row clears the tab bar', async () => {
  const clearanceOn = async (bottom: number) => {
    stubSettings();
    const t = await render(
      <SafeAreaProvider
        initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}
      >
        <PreferencesScreen />
      </SafeAreaProvider>,
    );
    // Found by the prop itself rather than by `onScroll`: this is a plain ScrollView, and RN
    // attaches no scroll handler to one that was given none.
    const [scroll] = t.root ? t.root.queryAll((n) => n.props?.contentContainerStyle !== undefined) : [];
    if (!scroll) throw new Error('PreferencesScreen did not render a scrollable node');
    const style = [scroll.props.contentContainerStyle].flat(5).filter(Boolean) as Record<string, unknown>[];
    // LAST wins, the order RN resolves a style array in.
    const paddingBottom = style.reduce<unknown>((acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc), undefined);
    // None at all is its own defect — the last row flush against the bottom of the display.
    if (typeof paddingBottom !== 'number') throw new Error('PreferencesScreen composed no clearance');
    return paddingBottom;
  };

  const underTabBar = await clearanceOn(83);
  const underNothing = await clearanceOn(0);

  // The rule: at least everything the device reports as obscured. The inherited 40 fails it.
  expect(underTabBar).toBeGreaterThanOrEqual(83);
  // The floor still holds where the device reports nothing.
  expect(underNothing).toBeGreaterThanOrEqual(screenBottomInset(0));
  // ...and it tracks the device, which is the half no constant can do.
  expect(underTabBar).toBeGreaterThan(underNothing);
});


// ---------------------------------------------------------------------------------------
// Location access (DESIGN.md §3, M2m)
// ---------------------------------------------------------------------------------------

/** What the row announces, read off the label rather than off the value node — the same
 * `label: value` shape the form's own read-back rows announce, so this asserts the sentence a
 * screen reader hears and not merely a string that happens to be on screen somewhere. */
function locationStatus(t: RenderResult): string {
  const [node] = t.root
    ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access: '))
    : [];
  if (!node) throw new Error('PreferencesScreen rendered no location row');
  return String(node.props.accessibilityLabel).slice('Location access: '.length);
}

function findLocationRow(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access: '))
    : [];
  if (!node) throw new Error('PreferencesScreen rendered no location row');
  return node;
}

/**
 * **The five states, and the five different things they say.**
 *
 * §3's row exists because iOS asks once ever, and `platform/locationPermission.ts` answers in
 * five states because each one sends the diver somewhere different. **A row that collapsed
 * them into on/off is the defect that module's vocabulary exists to prevent**, so the words
 * are written out here rather than read back from the screen's own table: an assertion built
 * from `LOCATION_ROW_TEXT` would be satisfied by two states sharing one sentence, which is
 * exactly the failure worth catching. Distinct literals cannot be.
 */
const LOCATION_LINES: [LocationPermissionState, string, string][] = [
  [
    'granted',
    'Allowed',
    'Ponor can pin a new place where you are, and find places near you. Open the device’s Settings to change that.',
  ],
  [
    'denied',
    'Not allowed',
    'Ponor may not use your location. iOS asks once and never again, so Settings is the only place this can change.',
  ],
  [
    'undetermined',
    'Not asked yet',
    'Nobody has been asked yet — Ponor asks the first time you pin a new place, or tap Places near you or Choose on the map.',
  ],
  [
    'servicesOff',
    'Location Services off',
    'Location Services are off for the whole device, so nothing on it can be located. That switch is the device’s, not Ponor’s.',
  ],
  ['unknown', 'Unknown', 'Ponor couldn’t check where this stands. Settings will show it.'],
];

// The completeness half, borrowed from `locationPermission.test.ts`'s own last case: a sixth
// state added to that module is a compile error inside the screen (its table is a `Record`
// over the union) and would be a silent gap here, since a sweep can only sweep what it lists.
it('covers every permission state the module declares, not the ones this file remembers', () => {
  expect(LOCATION_LINES.map(([state]) => state).sort()).toEqual([...LOCATION_PERMISSION_STATES].sort());
});

it.each(LOCATION_LINES)('reports a %s permission as “%s”, and says what that means', async (permission, status, note) => {
  stubSettings({ permission });
  const t = await render(<PreferencesScreen />);

  await waitFor(() => expect(locationStatus(t)).toBe(status));
  expect(textIn(t)).toContain(note);
});

/**
 * **§3's own rule: "Reading the status must not request it."**
 *
 * iOS spends its one permission sheet on whoever asks first, so a Settings row that "checked"
 * by requesting would raise a system sheet on a screen the diver merely opened — and burn the
 * prompt §2.3's *use my location* is waiting to spend. `platform/locationPermission.ts` is
 * split into a read and an ask for exactly this, and the ask is the half this screen must not
 * touch at all.
 *
 * Every gesture the row has is made below, so this is a claim about the screen rather than
 * about one render: opening it, pressing the row, and coming back from Settings.
 */
it('never asks for the permission it is only reporting', async () => {
  stubSettings({ permission: 'undetermined' });
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not asked yet'));

  await fireEvent.press(findLocationRow(t));
  await returnToForeground();

  expect(mockRequestLocationPermission).not.toHaveBeenCalled();
  // ...and the reading half really was used, so this is not a screen that asked nothing at all.
  expect(mockLocationPermission).toHaveBeenCalled();
});

/**
 * **The whole point of the row, and the thing a single render cannot show.**
 *
 * The diver presses it, changes the switch in the system Settings app, and comes back. Nothing
 * in this app observes that change — it happened in another one — so a row that read the
 * permission on mount and never again would sit reporting the old answer for as long as the
 * screen lived, which is the same dead-control shape §0.6 has recorded three times.
 *
 * **The middle assertion is what makes this falsifiable.** A test that changed the stub and
 * then asserted the new value would pass against a screen that re-read on every render, on a
 * timer, or by accident; asserting that the row does NOT move until the app comes back pins
 * the re-read to the return. Delete `useForegroundReturn` from the screen and the last
 * assertion fails; delete the mount read and the first one does.
 */
it('re-reads the permission when the diver comes back from Settings', async () => {
  stubSettings({ permission: 'denied' });
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));

  // The diver allows it in the device's Settings. Nothing has told this screen yet.
  stubSettings({ permission: 'granted' });
  expect(locationStatus(t)).toBe('Not allowed');

  await returnToForeground();

  expect(locationStatus(t)).toBe('Allowed');
  expect(textIn(t)).toContain(
    'Ponor can pin a new place where you are, and find places near you. Open the device’s Settings to change that.',
  );
  // Twice: once on arrival, once on the return. Whether a given `AppState` event counts as a
  // return is `hooks/useForegroundReturn.ts`'s rule and is tested there rather than restated
  // here.
  expect(mockLocationPermission).toHaveBeenCalledTimes(2);
});

// In a browser the switch is in the address bar and the page stays in view (#209), so no return comes.
it('re-reads the permission when it is changed in the browser’s address bar', async () => {
  stubSettings({ permission: 'granted' });
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Allowed'));
  stubSettings({ permission: 'denied' });
  await act(async () => mockOnAccessChange());
  expect(locationStatus(t)).toBe('Not allowed');
  expect(mockRequestLocationPermission).not.toHaveBeenCalled();
});

/**
 * M1f's rule, on the one row where breaking it is quietest: **a screen with no answer must not
 * state one.** "Not read yet" and "denied" are both "not granted", so a row that defaulted to
 * either would tell a diver where they stand before anyone had looked — and this row's entire
 * job is where they stand.
 */
it('says nothing about the permission until the read answers', async () => {
  stubSettings();
  // A read that has not come back — the state every render before the first answer is in.
  mockLocationPermission.mockImplementation(() => new Promise<never>(() => {}));
  const t = await render(<PreferencesScreen />);

  expect(locationStatus(t)).toBe('Checking…');
  for (const [, , note] of LOCATION_LINES) expect(textIn(t).join(' ')).not.toContain(note);
});

// §3: the row "takes them to the system Settings app", which is the only place the answer can
// change. Asserted on the call rather than on anything visible, because leaving the app is the
// one thing this screen does that leaves no mark on it.
it('opens the device’s own Settings when the row is pressed', async () => {
  stubSettings({ permission: 'denied' });
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));

  await fireEvent.press(findLocationRow(t));

  expect(mockOpenSettings).toHaveBeenCalledTimes(1);
});

/**
 * §1, in the direction this row can actually fail: **nothing here may leave a diver pressing a
 * control that does nothing.** `openSettings` can reject, and a press that silently swallowed that
 * is the dead control the row was built to fix, reappearing inside the fix. (A browser, where it
 * always rejects, has nothing to press: the test after the next.)
 */
it('says so when Settings could not be opened, rather than doing nothing', async () => {
  stubSettings({ permission: 'denied' });
  mockOpenSettings.mockImplementation(() => Promise.reject(new Error('no settings app')));
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));

  await fireEvent.press(findLocationRow(t));

  await waitFor(() => expect(textIn(t).join(' ')).toContain('Couldn’t open Settings from here'));
  // The status is untouched: the permission has not changed, only the way out of the app
  // failed, and a row that also blanked what it knew would be reporting the wrong failure.
  expect(locationStatus(t)).toBe('Not allowed');
});

// The other half of that sentence's life: it stands for exactly as long as it is still true.
// Cleared at the START of the next attempt, the same rule the form's own refusal note follows
// — never on a timer and never by a dismiss control, neither of which this row has.
it('drops that complaint when the next press works', async () => {
  stubSettings({ permission: 'denied' });
  mockOpenSettings.mockImplementation(() => Promise.reject(new Error('no settings app')));
  const t = await render(<PreferencesScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));
  await fireEvent.press(findLocationRow(t));
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Couldn’t open Settings from here'));

  mockOpenSettings.mockImplementation(() => Promise.resolve());
  await fireEvent.press(findLocationRow(t));

  await waitFor(() => expect(textIn(t).join(' ')).not.toContain('Couldn’t open Settings from here'));
});

/**
 * **In a browser the row only reports** (#140, the owner's call): a page cannot open the browser's
 * settings, so there is no press to offer and no ↗ to promise one (§0.6: ↗ leaves Ponor). The note
 * says where the answer is changed, in every state, so nothing is lost with the press.
 */
it('is no button and wears no ↗ in a browser, and still says where things stand', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    stubSettings({ permission: 'denied' });
    const t = await render(<PreferencesScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Not allowed'));

    expect(textIn(t)).toContain('Location access');
    expect(textIn(t)).toContain('Ponor may not use your location. Allow it for this page in the browser’s settings.');
    expect(marksIn(t.root!, 'row-mark-out')).toHaveLength(0);
    expect(t.root!.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access'))).toEqual([]);

    await fireEvent.press(t.getByText('Not allowed'));
    expect(mockOpenSettings).not.toHaveBeenCalled();
  } finally {
    os.restore();
  }
});

/**
 * **It is a setting that reports, and the ink is what says so** (§0.6's "ink versus muted ink
 * is the only lever"). The label is muted like *Units*' own, because this row holds a value;
 * the value is the value column's full ink, like the account screen's address. Contrasted with
 * the two rows either side of it, since the assertion that matters is the difference: a label
 * in `settingsAccountLabel` would read as a destination that had lost its value, and a value
 * left in the muted placeholder ink would read as a row still loading.
 */
it('reads as a setting with a value rather than as a destination', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const styles = makeStyles('light');
  await waitFor(() => expect(locationStatus(t)).toBe('Allowed'));

  const styleOf = (label: string) => {
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(label)) : [];
    if (!text) throw new Error(`PreferencesScreen rendered no ${label} text`);
    return text.props.style;
  };

  expect(styleOf('Location access')).toBe(styles.formFieldLabel);
  expect([styleOf('Allowed')].flat()).toEqual([styles.settingsLocationStatus, styles.settingsValueText]);
  expect(styles.settingsLocationStatus).not.toBe(styles.settingsLocationStatusUnread);
});

// And the placeholder wears the other one, which is what keeps "not read yet" from looking
// like an answer at a glance rather than only to a reader of the word.
it('draws the unread placeholder in the muted ink an answer never takes', async () => {
  stubSettings();
  mockLocationPermission.mockImplementation(() => new Promise<never>(() => {}));
  const t = await render(<PreferencesScreen />);

  const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('Checking…')) : [];
  if (!text) throw new Error('PreferencesScreen rendered no unread placeholder');
  expect([text.props.style].flat()).toEqual([makeStyles('light').settingsLocationStatusUnread, makeStyles('light').settingsValueText]);
});

// ---------------------------------------------------------------------------------------
// §3's language row (M3g)
// ---------------------------------------------------------------------------------------
//
// The row is `OptionChips` over `LANGUAGE_PREFERENCES`, exactly as *Units* is over
// `UNIT_SYSTEMS` — same component, same grammar, same one-writer rule. What it does NOT do is
// apply the choice: `LanguageSync` (src/i18n) reads the same row back through the same live
// query and puts the app into it, so this screen writes a setting and nothing else.

it('offers the device and both languages, and names each language in itself', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  expect(textIn(t)).toContain('Language');
  // The two real languages are NOT translated, which is the row's one rule: a diver who has
  // landed in a language they cannot read has to be able to find the way out of it.
  expect(textIn(t)).toContain('English');
  expect(textIn(t)).toContain('Čeština');
  expect(textIn(t)).toContain('Device');
  // Derived from the source list rather than re-typed, so a third language added to
  // `src/i18n` appears here on its own — the same tie the units row keeps to `UNIT_SYSTEMS`.
  expect(LANGUAGE_PREFERENCES).toHaveLength(3);
});

it('shows the stored preference as the chosen chip, including the device', async () => {
  stubSettings({ language: 'cs' });
  const t = await render(<PreferencesScreen />);
  const styleOf = (label: string) =>
    [findLanguageChip(t, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(styleOf('Čeština')).toContain(makeStyles('light').formChipSelected);
  expect(styleOf('Device')).not.toContain(makeStyles('light').formChipSelected);

  // And `'system'` is a real answer rather than the absence of one — the whole reason this row
  // has three chips instead of two.
  await cleanup();
  stubSettings({ language: 'system' });
  const device = await render(<PreferencesScreen />);
  const deviceStyleOf = (label: string) =>
    [findLanguageChip(device, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(deviceStyleOf('Device')).toContain(makeStyles('light').formChipSelected);
  expect(deviceStyleOf('Čeština')).not.toContain(makeStyles('light').formChipSelected);
});

it('writes the chosen language through setLanguage', async () => {
  stubSettings({ language: 'system' });
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findLanguageChip(t, 'Čeština'));
  expect(mockSetLanguage).toHaveBeenCalledTimes(1);
  expect(mockSetLanguage).toHaveBeenCalledWith(db, 'cs');
});

// `OptionChips` reports `''` when the diver presses the chip already selected. A language has
// no cleared state — `readLanguage` degrades an absent row to `'system'`, which is itself one
// of the three chips — so that press must write nothing rather than putting an empty string
// into a row `readLanguage` would then have to interpret.
it('writes nothing when the diver presses the language that is already chosen', async () => {
  stubSettings({ language: 'cs' });
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findLanguageChip(t, 'Čeština'));
  expect(mockSetLanguage).not.toHaveBeenCalled();
});

// §1's "never block a save", the other way round — the same rule the units row keeps. The chip
// does not move, because it renders from the live read; a control that silently did nothing is
// what this codebase has shipped before.
it('says so when a language write fails, rather than leaving the chip to explain itself', async () => {
  stubSettings({ language: 'system' });
  mockSetLanguage.mockImplementation(() => Promise.reject(new Error('disk full')));
  const t = await render(<PreferencesScreen />);
  await fireEvent.press(findLanguageChip(t, 'Čeština'));
  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't save that"));
});


it('ends Location access in ↗', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const node = t.root!.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access'))[0]!;
  expect(marksIn(node, 'row-mark-out')).toHaveLength(1);
  expect(marksIn(node, 'row-mark-page')).toHaveLength(0);
});

// At a large text size *Not allowed* wrapped beside the label and pushed ↗ off the screen (#163's
// large-text pass): the row wraps, so the state and ↗ move under the label together instead.
it('moves Location access\'s state and ↗ under the label when they do not fit beside it', async () => {
  stubSettings();
  const t = await render(<PreferencesScreen />);
  const styles = makeStyles('light');
  const node = t.root!.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access'))[0]!;
  const [mark] = marksIn(node, 'row-mark-out') as unknown as { parent: { props: { style: unknown }; parent: { props: { style: unknown } } } }[];
  expect([mark!.parent.props.style].flat()).toEqual(expect.arrayContaining([styles.settingsValueEnd, styles.settingsValueEndWrap]));
  expect([mark!.parent.parent.props.style].flat()).toEqual(expect.arrayContaining([styles.formFieldRow, styles.settingsValueRow]));
});

// ---------------------------------------------------------------------------------------
// The page in Czech
// ---------------------------------------------------------------------------------------

describe('in Czech', () => {
  beforeEach(() => {
    setActiveLanguage('cs');
  });
  afterEach(async () => {
    // Unmounted before the language goes back, and awaited: RNTL's `cleanup` is async, and
    // `useT` subscribes every mounted component to i18next's `languageChanged` (src/i18n).
    await cleanup();
    setActiveLanguage('en');
  });

  it('moves every label, caption and status on the page', async () => {
    stubSettings({ divesBefore: 247 });
    const t = await render(<PreferencesScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Povoleno'));
    const text = textIn(t).join(' ');
    expect(text).toContain('Předvolby');
    expect(text).toContain('Jednotky');
    expect(text).toContain('Jazyk');
    expect(text).toContain('Dřívější ponory');
    expect(text).toContain('Přístup k poloze');
    // And nothing is left behind in English.
    expect(text).not.toContain('Preferences');
    expect(text).not.toContain('Units');
  });

  /**
   * **This page's own subscription** (`useT`, src/i18n), and the only thing that proves it is
   * there: no `rerender` is called, so the repaint can only come from the page hearing
   * i18next's `languageChanged`. It matters most here of anywhere — this is the page the diver is
   * standing on when they press the language chip, so without it the one act that changes the
   * language would visibly do nothing.
   */
  it('repaints itself the moment the language changes, with nothing else re-rendering', async () => {
    await cleanup();
    setActiveLanguage('en');
    stubSettings();
    const t = await render(<PreferencesScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Allowed'));
    expect(textIn(t)).toContain('Preferences');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Předvolby');
    expect(textIn(t)).toContain('Povoleno');
    expect(textIn(t)).not.toContain('Preferences');
  });

  it('names the unit chips in Czech while leaving the unit symbols alone', async () => {
    stubSettings({ units: 'imperial' });
    const t = await render(<PreferencesScreen />);
    expect(textIn(t)).toContain('Metrické');
    expect(textIn(t)).toContain('Imperiální');
  });
});

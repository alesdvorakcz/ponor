// The package's own official Jest mock — this screen now calls useSafeAreaInsets() for its
// root's top clearance (`screenTopInset`, theme/styles.ts), gets a real SafeAreaProvider for
// free from expo-router's root layout in the app, and has none when rendered bare here.
// Imported first, and named `mock...`, for the babel-plugin-jest-hoist reason
// DiveFormScreen.test.tsx records: a jest.mock() factory may only close over out-of-scope
// identifiers starting with `mock`/`require`, and every jest.mock() call is hoisted above
// every import regardless. Left on the mock's own zero insets by every test in this file
// except the last, which supplies a real `SafeAreaProvider` on purpose: this screen's scroll
// runs to the bottom of the display and now spends the device's bottom inset there (M1h), and
// a zero-inset render cannot tell a screen that asks the device from one that never does.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  accountDeletedDeviceKept,
  deleteAccount,
  startOver,
  startOverUnpushed,
  type DeleteAccountOutcome,
  type StartOverOutcome,
} from '../cloud/auth';
import { currentUserId } from '../cloud/currentUser';
import { localLogbook } from '../cloud/localLogbook';
import { offersAccount } from '../cloud/accountOffer';
import { isAdmin } from '../cloud/admin';
import { useAuthSession } from '../cloud/useAuthSession';
import { db } from '../db/client';
import { readExportSource } from '../db/exportSource';
import { importFiles, type ImportOutcome } from '../db/importDives';
import { setDivesBefore, setLanguage, setUnitSystem } from '../db/settings';
import { useCertifications } from '../db/useCertifications';
import { useGearItems, useGearUse } from '../db/useGearItems';
import { useDivesBefore } from '../db/useDivesBefore';
import { useLanguagePreference } from '../db/useLanguage';
import { useUnitSystem } from '../db/useUnitSystem';
import { type ExportSource } from '../domain/dataExport';
import { todayCalendarDate } from '../domain/datetime';
import { dive } from '../domain/diveFixture';
import { importerLabels } from '../domain/import/registry';
import { type Certification, type GearItem } from '../domain/types';
import { type GearUse } from '../domain/gear';
import { UNIT_SYSTEMS } from '../format/units';
import { LANGUAGE_PREFERENCES, setActiveLanguage, t as t0, type LanguagePreference } from '../i18n';
import {
  LOCATION_PERMISSION_STATES,
  locationPermission,
  requestLocationPermission,
  type LocationPermissionState,
} from '../platform/locationPermission';
import { openContactUrl } from '../platform/openContact';
import { pickImportFiles } from '../platform/pickImportFiles';
import { shareTextFile } from '../platform/shareFile';
import { paint, paintOf } from '../testing/svgPaint';
import { themeFor } from '../theme/resolve';
import { makeStyles, screenBottomInset } from '../theme/styles';
import SettingsScreen, {
  deleteAccountBody,
  deleteAccountTitle,
  startOverBody,
  startOverTitle,
} from './SettingsScreen';

// The two live reads, mocked per module exactly as DivesScreen.test.tsx mocks `useDives` and
// `useUnitSystem`, and for the same reason: they are database reads, and this screen must be
// renderable in either unit system, and against any stored count, without one.
//
// `mockImplementation` on every stub below, never `mockReturnValue` — the fiction of a
// referentially stable hook result is what let this repo ship a screen that looped
// infinitely on mount behind 537 green tests (stubDives, DiveFormScreen.test.tsx). These two
// return primitives, which cannot have that problem, but the discipline is the file's rather
// than the value's: a stub that models "one frozen answer forever" is the wrong shape to
// reach for at all, and this screen genuinely does adjust state when its reads change.
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn() }));
jest.mock('../db/useDivesBefore', () => ({ useDivesBefore: jest.fn() }));
// The fifth live read (M3g): §3's language preference, mocked per module for the reason the
// four others are — it is a database read, and this screen must render against any of the
// three preferences without one.
jest.mock('../db/useLanguage', () => ({ useLanguagePreference: jest.fn() }));
// The fourth live read (M3b): §3's certification wallet, mocked per module for the same reason
// the three above are — it is a database read, and this screen must render against any wallet,
// and against a read that failed, without one.
jest.mock('../db/useCertifications', () => ({ useCertifications: jest.fn() }));
// The gear list and its counts (#58): two live reads, stubbed per case by `stubSettings`.
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn(), useGearUse: jest.fn() }));
// **What day it is, faked so a wallet row can be judged against a known one** (M3b). §4.1 gives
// that question to `domain/datetime.ts`, and this screen asks it once per render and hands the
// answer down — so faking the OWNER is what proves the screen asks it, where a fixed date in a
// fixture would only prove `formatCertificationSummary` can be handed one. `requireActual`
// keeps every other date rule real: this file's own `parseDiveCount` mock records why a rule
// left stubbed leaves the test asserting against its own idea of the app.
jest.mock('../domain/datetime', () => ({
  ...jest.requireActual('../domain/datetime'),
  todayCalendarDate: jest.fn(() => '2026-09-04'),
}));
// A certification row pushes `/certification/<id>`; nothing else here navigates.
// Issue #24's offer is `offersAccount`'s to decide; a switch here, off unless a test turns it on,
// so every older test sees the Settings it always did.
jest.mock('../cloud/accountOffer', () => ({ offersAccount: jest.fn(() => false) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));
// The writes. `jest.requireActual` keeps `parseDiveCount` REAL: it is the rule that decides
// what text is a dive count (db/settings.ts owns it, shared with `getDivesBefore` and
// `readDivesBefore`), and stubbing it would leave this file asserting against its own idea
// of what "247" means rather than the app's.
jest.mock('../db/settings', () => ({
  ...jest.requireActual('../db/settings'),
  setUnitSystem: jest.fn(),
  setDivesBefore: jest.fn(),
  setLanguage: jest.fn(),
}));
// §3's location access (M2m). **Both halves are faked, and the requesting one is faked so
// that it can be witnessed NOT being called** — §3's rule is that reading the status must not
// request it, and a module left real would answer from whatever the test machine happens to
// have. `jest.requireActual` keeps `LOCATION_PERMISSION_STATES` real: it is the vocabulary
// this screen must cover, and a stubbed list would let the sweep below pass over a list of
// the states the test happens to know about.
jest.mock('../platform/locationPermission', () => ({
  ...jest.requireActual('../platform/locationPermission'),
  locationPermission: jest.fn(),
  requestLocationPermission: jest.fn(),
}));
// The way out to the device's own Settings app. Faked because there is no Settings app here,
// and because "it was asked for" is the whole of what this screen can promise about it.
jest.mock('expo-linking', () => ({ ...jest.requireActual('expo-linking'), openSettings: jest.fn() }));
// §8's data export (M3i). Three seams, and each is faked because each is something this screen
// hands work to rather than does: the read across every repository, the one-shot session read
// that decides which community rows are this diver's, and the file write plus share sheet.
//
// `jest.requireActual` keeps `domain/dataExport.ts` REAL — this file asserts that the screen
// hands the share sheet the file that module builds, and a stubbed builder would leave it
// asserting against its own idea of what an export is. What the two native modules underneath
// do is `platform/shareFile.test.ts`'s question, and what the files contain is
// `domain/dataExport.test.ts`'s.
jest.mock('../db/exportSource', () => ({ readExportSource: jest.fn() }));
jest.mock('../cloud/currentUser', () => ({ currentUserId: jest.fn() }));
jest.mock('../platform/shareFile', () => ({ shareTextFile: jest.fn() }));
/**
 * §9's import (M3o — Task 7). Two seams faked for `shareTextFile`'s own reason above: the
 * native picker cannot run under Jest, and the write is a database call this screen hands off
 * rather than performs. `domain/import/registry.ts` is left REAL and unmocked on purpose — the
 * "names every format it can read" test below asserts the caption against the actual registry,
 * which is the whole point of generating it rather than typing a list.
 */
jest.mock('../platform/pickImportFiles', () => ({ pickImportFiles: jest.fn() }));
// Settings' Help row (#57) hands the mail app its address; `mailtoUrl` stays real, so the test
// asserts the address the row builds rather than a string retyped here.
jest.mock('../platform/openContact', () => ({
  ...jest.requireActual('../platform/openContact'),
  openContactUrl: jest.fn(async () => {}),
}));
jest.mock('../db/importDives', () => ({ importFiles: jest.fn() }));
/**
 * §7.4's other two destructive acts (M3j).
 *
 * **The two sequences are faked and every sentence is real** — `jest.requireActual` keeps the
 * module, so what is asserted below are the strings a diver reads rather than substrings
 * somebody retyped, and only the two functions that would reach a network (and, in one case,
 * really delete an account) are replaced. `AccountScreen.test.tsx` states the rule; here it is
 * load-bearing rather than tidy, because the real `deleteAccount` erases a database.
 *
 * **No account has ever been deleted from this repository.** There are no credentials for the
 * owner's project in this tree and none were sought; what the real sequences do is
 * `cloud/auth.test.ts`'s and `cloud/localLogbook.test.ts`'s question, against a fake server.
 */
jest.mock('../cloud/auth', () => ({
  ...jest.requireActual('../cloud/auth'),
  startOver: jest.fn(),
  deleteAccount: jest.fn(),
}));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
// #56: the admin's section. `ADMIN_AREA` is a platform constant (true on the web only), read here
// through a getter so a test can say which platform this is; `isAdmin` is the server's answer.
let mockAdminArea = false;
jest.mock('../platform/adminArea', () => ({
  get ADMIN_AREA() {
    return mockAdminArea;
  },
}));
jest.mock('../cloud/admin', () => ({ ...jest.requireActual('../cloud/admin'), isAdmin: jest.fn() }));

const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockUseDivesBefore = useDivesBefore as jest.Mock;
const mockUseLanguagePreference = useLanguagePreference as jest.Mock;
const mockUseCertifications = useCertifications as jest.Mock;
const mockUseGearItems = useGearItems as jest.Mock;
const mockUseGearUse = useGearUse as jest.Mock;
const mockSetUnitSystem = setUnitSystem as jest.Mock;
const mockSetDivesBefore = setDivesBefore as jest.Mock;
const mockSetLanguage = setLanguage as jest.Mock;
const mockPush = router.push as jest.Mock;
const mockLocationPermission = locationPermission as jest.Mock;
const mockRequestLocationPermission = requestLocationPermission as jest.Mock;
const mockOpenSettings = Linking.openSettings as jest.Mock;
const mockReadExportSource = readExportSource as jest.Mock;
const mockCurrentUserId = currentUserId as jest.Mock;
const mockShareTextFile = shareTextFile as jest.Mock;
const mockPick = pickImportFiles as jest.Mock;
const mockImportFiles = importFiles as jest.Mock;
const mockStartOver = startOver as unknown as jest.Mock;
const mockDeleteAccount = deleteAccount as unknown as jest.Mock;
const mockUseAuthSession = useAuthSession as unknown as jest.Mock;
const mockOffersAccount = offersAccount as unknown as jest.Mock;

/**
 * `../cloud/supabase` behind a getter, so each test decides what this build's one `cloud` looks
 * like — `AccountScreen.test.tsx`'s own shape, and for its stated reason: a plain object in the
 * factory is read once at import and pins every test to one branch.
 */
let mockCloud: unknown = { configured: true, client: { itIsTheFakeClient: true } };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const CLIENT = { itIsTheFakeClient: true };
const SESSION = { access_token: 'fake', user: { id: 'u1', email: 'ales@example.com' } };

/**
 * The platform's own destructive dialog, spied rather than mocked away — the same check
 * `AccountScreen.test.tsx` and `DiveDetailScreen.test.tsx` make, and what keeps
 * `platform/confirmDestructive.ts` in the path instead of being replaced by a stub that would
 * agree with the screen by construction.
 *
 * **Re-installed per test rather than once at module scope**, because this file's `afterEach`
 * calls `jest.restoreAllMocks()` — a module-scope spy would be restored after the first case
 * and every later one would read an empty call list off a spy that was no longer installed,
 * which is a green assertion about nothing.
 */
let alertSpy: jest.SpyInstance;

/** The one live session read this screen makes. `mockImplementation`, never
 * `mockReturnValue` — this file's own discipline, and the session genuinely arrives late. */
function stubSession({
  session = SESSION as unknown,
  resolved = true,
}: { session?: unknown; resolved?: boolean } = {}) {
  mockUseAuthSession.mockImplementation(() => ({ session, resolved }));
}

/** The buttons the platform Alert was actually asked to show — read off the spy, exactly as
 * `AccountScreen.test.tsx` reads its own. */
function alertButtons(): { text?: string; style?: string; onPress?: () => void }[] {
  return (alertSpy.mock.calls[0]?.[2] ?? []) as { text?: string; style?: string; onPress?: () => void }[];
}

/** Answers the dialog the way a diver does. */
async function confirmTheDialog() {
  const destructive = alertButtons().find((button) => button.style === 'destructive');
  await act(async () => {
    destructive?.onPress?.();
  });
}

let cardSeq = 0;
/** A `Certification` with only the fields a case cares about — ids come
 * from a counter for the reason `diveFixture`'s own do: two cards built with identical arguments must still be
 * distinct, since this list keys its rows by id and the editor is opened by one. */
const certification = (over: Partial<Certification> = {}): Certification => ({
  id: `cert-${String(cardSeq++).padStart(4, '0')}`,
  agency: 'PADI',
  course: 'Rescue Diver',
  cardNumber: null,
  issuedOn: null,
  expiresOn: null,
  neverExpires: false,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  // Never written by the repository, so never flagged (§7.1) — `diveFixture`'s reasoning.
  dirty: false,
  deletedAt: null,
  ...over,
});

/** All the reads at once, so no test can forget one and render against `undefined`.
 *
 * The certifications stub spreads into a fresh array per call for the reason `stubDives`
 * (DiveFormScreen.test.tsx) records at length: the real hook builds its list with
 * `rows.map(...).sort(...)`, so a stub handing back one referentially-stable array forever
 * would model a contract it does not have. */
function stubSettings({
  units = 'metric',
  divesBefore = 0,
  certifications = [],
  certificationsError,
  certificationsResolved = true,
  divesBeforeResolved = true,
  permission = 'granted',
  language = 'system',
  gear = [],
  gearUse = {},
  gearError,
  gearResolved = true,
  gearUseError,
}: {
  units?: string;
  divesBefore?: number | null;
  certifications?: Certification[];
  certificationsError?: Error;
  certificationsResolved?: boolean;
  divesBeforeResolved?: boolean;
  permission?: LocationPermissionState;
  language?: LanguagePreference;
  gear?: GearItem[];
  gearUse?: Record<string, GearUse>;
  gearError?: Error;
  gearResolved?: boolean;
  gearUseError?: Error;
} = {}) {
  // A fresh promise per call, never one resolved object handed back for ever: this screen
  // reads the permission again every time the app returns to the foreground, and a stub that
  // could only answer once would model a module that caches — which is precisely what
  // `platform/locationPermission.ts` refuses to be.
  mockLocationPermission.mockImplementation(() => Promise.resolve(permission));
  mockUseUnitSystem.mockImplementation(() => units);
  // Defaults to `'system'` — the state a diver who has never opened this row is in, and what
  // `readLanguage` degrades an absent row to (db/settings.ts).
  mockUseLanguagePreference.mockImplementation(() => language);
  // Both `*Resolved` flags default to TRUE — the read has answered — because that is what every
  // test in this file is about. Spelled out rather than left `undefined` so this stub keeps
  // modelling a state the real hooks can actually be in, and so the two describe-less cases
  // that set them `false` cannot be re-hidden by the default.
  mockUseDivesBefore.mockImplementation(() => ({ count: divesBefore, resolved: divesBeforeResolved }));
  // A fresh array per call, for the reason `stubDives` (DiveFormScreen.test.tsx) records: the real hook builds its
  // list with `rows.map(...).sort(...)`, so a stub handing back one referentially-stable array
  // for ever would model a contract it does not have.
  mockUseCertifications.mockImplementation(() => ({
    certifications: [...certifications],
    error: certificationsError,
    resolved: certificationsResolved,
  }));
  mockUseGearItems.mockImplementation(() => ({ items: [...gear], error: gearError, resolved: gearResolved }));
  mockUseGearUse.mockImplementation(() => ({
    use: new Map(Object.entries(gearUse)),
    error: gearUseError,
    resolved: true,
  }));
}

/**
 * Every `AppState` `change` handler this screen registered while it was mounted.
 *
 * Spied rather than driven through the real `AppState`, for the reason `syncTriggers.test.tsx`
 * records: under Jest the native module behind it is a stub and nothing would ever deliver an
 * event. Whether a given event *counts* as a return to the foreground is
 * `hooks/useForegroundReturn.ts`'s rule and is tested there; what is delivered below is a
 * return, and what is asserted here is what this screen does with one.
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
  mockCurrentUserId.mockImplementation(() => Promise.resolve(null));
  mockReadExportSource.mockImplementation(() => Promise.resolve(exportSource()));
  mockShareTextFile.mockImplementation(() => Promise.resolve('shared'));
  // Defaults to backing out of the picker and to an import that did nothing — the state most
  // tests in this file are in, exactly as `mockShareTextFile`'s own default answers a question
  // most of them never ask.
  mockPick.mockImplementation(() => Promise.resolve('cancelled'));
  mockImportFiles.mockImplementation(() =>
    Promise.resolve({ imported: 0, alreadyThere: 0, failed: [] } satisfies ImportOutcome),
  );
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockCloud = { configured: true, client: CLIENT };
  // Signed out by default, which is the state most of this file is about — the destructive
  // section is the only thing on this screen that depends on there being an account.
  stubSession({ session: null });
  mockStartOver.mockImplementation(async (): Promise<StartOverOutcome> => ({ ok: true }));
  mockDeleteAccount.mockImplementation(
    async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 0, centresKept: 0 }),
  );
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
  mockUseCertifications.mockReset();
  mockUseGearItems.mockReset();
  mockUseGearUse.mockReset();
  mockSetUnitSystem.mockReset();
  mockSetDivesBefore.mockReset();
  mockSetLanguage.mockReset();
  mockPush.mockReset();
  mockLocationPermission.mockReset();
  mockRequestLocationPermission.mockReset();
  mockOpenSettings.mockReset();
  mockCurrentUserId.mockReset();
  mockReadExportSource.mockReset();
  mockShareTextFile.mockReset();
  mockPick.mockReset();
  mockImportFiles.mockReset();
  mockStartOver.mockReset();
  mockDeleteAccount.mockReset();
  mockUseAuthSession.mockReset();
  // Spies only — `jest.spyOn`'s `AppState` stub above. The module mocks are not spies and are
  // reset by name, as this file has always done.
  jest.restoreAllMocks();
});

/**
 * What `readExportSource` hands back, with only the fields a case cares about. The rows
 * themselves are the real domain types, because the builder this screen calls is real
 * (`domain/dataExport.ts`) and it is what turns them into a file.
 */
function exportSource(over: Partial<ExportSource> = {}): ExportSource {
  return {
    dives: [],
    diveSamples: [],
    certifications: [],
    gearItems: [],
    diveSites: [],
    diveCenters: [],
    placeVersions: [],
    divesBefore: 0,
    exportedAt: '2026-09-06T08:30:00.000Z',
    exportedOn: '2026-09-06',
    ...over,
  };
}

function findExportRow(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
  if (!node) throw new Error(`SettingsScreen rendered no "${label}" row`);
  return node;
}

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
  if (!node) throw new Error(`SettingsScreen did not render a "${row}: ${label}" chip`);
  return node;
}

function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}

function findCertificationRow(t: RenderResult, name: string) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.props?.accessibilityLabel === `Edit certification ${name}`)
    : [];
  if (!node) throw new Error(`SettingsScreen rendered no row for the certification "${name}"`);
  return node;
}

function findAddCertificationRow(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Add a certification')
    : [];
  if (!node) throw new Error('SettingsScreen did not render the add-a-certification row');
  return node;
}

function findCountField(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === 'Dives before Ponor')
    : [];
  if (!node) throw new Error('SettingsScreen did not render the dives-before field');
  return node;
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
  const t = await render(<SettingsScreen />);
  const chips = t.root ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Units: ')) : [];
  expect(chips).toHaveLength(UNIT_SYSTEMS.length);
  expect(textIn(t)).toEqual(expect.arrayContaining(['Metric', 'Imperial']));
});

// The stored preference is what the screen shows, not the last thing it wrote — both
// directions, so a screen that hard-coded "metric is selected" would fail the second.
it.each(['metric', 'imperial'] as const)('marks the stored system (%s) as the chosen chip', async (system) => {
  stubSettings({ units: system });
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('247');
});

// The other half, and it is the common case: a diver who never answered the onboarding question
// has a genuine stored 0 (`useDivesBefore`'s own "an absent row is a diver who has never
// answered, whose honest answer is 0"), and the field must show it rather than sit empty.
it('shows a stored zero as a zero, once the read has answered', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: true });
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 0, divesBeforeResolved: true });
  await t.rerender(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('0');
});

it('does not replace a count the diver is typing when the stored one lands', async () => {
  stubSettings({ divesBefore: 0, divesBeforeResolved: false });
  const t = await render(<SettingsScreen />);
  await fireEvent.changeText(findCountField(t), '2');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<SettingsScreen />);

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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  await fireEvent.changeText(findCountField(t), 'abc');
  await fireEvent(findCountField(t), 'blur');
  // Nothing was read, so there is nothing to restore to — an empty row, not a `0`.
  expect(findCountField(t).props.value).toBe('');

  stubSettings({ divesBefore: 247, divesBeforeResolved: true });
  await t.rerender(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('247');
});

// An emptied field is what retyping looks like, so it restores without accusing the diver of
// anything — the one case deliberately excluded from the note above.
it('restores a simply-emptied field without a complaint', async () => {
  stubSettings({ divesBefore: 12 });
  const t = await render(<SettingsScreen />);
  await fireEvent.changeText(findCountField(t), '');
  await fireEvent(findCountField(t), 'blur');
  expect(findCountField(t).props.value).toBe('12');
  expect(textIn(t).join(' ')).not.toContain('Whole dives only');
});

// `useDivesBefore` returns `null` for the one case it will not degrade: a stored value that
// is present and is not a count. Reporting it here is the whole reason that `null` exists —
// showing 0 instead would misnumber the logbook by the diver's entire history with nothing
// on screen to say so — and Settings is the one screen where it is fixable.
it('says when the stored count could not be read, instead of showing a plausible zero', async () => {
  stubSettings({ divesBefore: null });
  const t = await render(<SettingsScreen />);
  expect(findCountField(t).props.value).toBe('');
  expect(textIn(t).join(' ')).toContain("couldn't be read");
});

it('says so when a count write fails', async () => {
  stubSettings({ divesBefore: 0 });
  mockSetDivesBefore.mockImplementation(() => Promise.reject(new Error('disk full')));
  const t = await render(<SettingsScreen />);
  await fireEvent.changeText(findCountField(t), '247');
  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't save that"));
});

// Deleting lives at the END of an editor, exactly as *Delete dive* sits at the end of the dive
// detail rather than on a row of the dive list. That is what keeps the list a list. Asserted as
// "one control per row, and it is the row" — a delete added beside a name would be a second
// button inside it.
//
// The account row (§3, M2e), the location row (§3, M2m) and the wallet's two (§3, M3b) are
// listed with it and are the reason this is an exhaustive list rather than a filter: it is the
// whole inventory of what this screen can be pressed on, so a control added anywhere on it — a
// delete on a certification row included — lands here.
//
// **The list grows by §3's entries arriving and never by being loosened**, which is the same
// discipline the labelled-settings assertion below keeps. M3b added two: a card's own row, and
// the *Add a certification* row (a card has nowhere else to come from). Task 7 added the last
// one below, *Import dives* — an action with nothing to delete, on the same reasoning as the
// export rows beside it.
it('carries no delete of its own, so the list stays a list', async () => {
  stubSettings({
    certifications: [certification({ agency: 'PADI', course: 'Rescue Diver' })],
  });
  const t = await render(<SettingsScreen />);
  // Waited for, because one of them announces a permission this screen has to read before it
  // can say anything about it — and an inventory taken before that read answers would be an
  // inventory of a screen mid-load.
  await waitFor(() => {
    // Both chip rows are filtered out, not just Units': a chip announces itself as
    // `<label>: <value>` and this assertion is about the screen's ROWS.
    const labels = buttonLabels(t).filter(
      (label) => !label.startsWith('Units: ') && !label.startsWith('Language: '),
    );
    expect(labels).toEqual([
      'Location access: Allowed',
      'Edit certification PADI Rescue Diver',
      'Add a certification',
      'Add an item',
      'Open account & sync',
      'Export as CSV',
      'Export as JSON',
      'Import dives',
      'Contact us, support@ponor.app',
    ]);
  });
});

// ---------------------------------------------------------------------------------------
// §3's certification wallet (M3b)
// ---------------------------------------------------------------------------------------

/** Every certification row's name, in the order the screen drew them — read off the announced
 * labels, which is also what proves each row says what pressing it DOES rather than merely
 * repeating the name it shows. Whole-label matching, never a substring:
 * a loose match is what once let a save control hide behind another control. */
function certificationRowNames(t: RenderResult): string[] {
  return buttonLabels(t)
    .filter((label) => label.startsWith('Edit certification '))
    .map((label) => label.slice('Edit certification '.length));
}

// The order is the hook's (`compareCertifications`, domain/certifications.ts), never this
// screen's — the same rule every list here keeps. A screen that sorted would be a second
// comparator, free to disagree with the one the editor and the repository both read through.
it('lists every card in the order the hook hands them, never its own', async () => {
  stubSettings({
    certifications: [
      certification({ agency: 'SSI', course: 'Rescue Diver' }),
      certification({ agency: 'PADI', course: 'Open Water' }),
      certification({ agency: 'CMAS', course: 'Two Star' }),
    ],
  });
  const t = await render(<SettingsScreen />);

  expect(certificationRowNames(t)).toEqual([
    'SSI Rescue Diver',
    'PADI Open Water',
    'CMAS Two Star',
  ]);
});

// The row's name is `certificationLabel`'s (format/display.ts, §4.1), so a card holding only
// half of it still has a heading and a card holding neither is not a blank line.
it('names a card by whichever of its agency and course it has', async () => {
  stubSettings({
    certifications: [
      certification({ agency: 'SSI', course: null }),
      certification({ agency: null, course: 'Open Water' }),
      certification({ agency: null, course: null }),
    ],
  });
  const t = await render(<SettingsScreen />);

  expect(certificationRowNames(t)).toEqual(['SSI', 'Open Water', 'Certification']);
});

// The second line, from `formatCertificationSummary` — the card number and what its dates say.
it('shows a card’s number and dates under its name', async () => {
  stubSettings({
    certifications: [certification({ cardNumber: '1234567', issuedOn: '2018-07-14' })],
  });
  const t = await render(<SettingsScreen />);

  expect(textIn(t).join(' ')).toContain('#1234567 · issued 14 Jul 2018');
});

/**
 * **An expired card says so, and nothing else happens.** The fact is the whole of it: no
 * colour (§0.1 spends hue on depth alone), no icon, no banner. §3 gives *currency* and its
 * refresher sentence to the Stats screen, which is where a sentence telling a diver to go and
 * do something belongs.
 *
 * **The day comes from the mocked owner, and the two cards sit one day either side of it.**
 * That is what makes this an assertion about the SCREEN rather than about
 * `formatCertificationSummary`: a screen that read the clock itself — `new
 * Date().toISOString().slice(0, 10)`, the UTC day — would judge these rows against a different
 * day from the one the diver is having, which is the defect
 * `certifications.utc-plus-14.test.ts` demonstrates in full.
 */
it('says a card has expired, and says a live one expires, judged against the device’s day', async () => {
  (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-04');
  stubSettings({
    certifications: [
      certification({ course: 'Oxygen Provider', expiresOn: '2026-09-03' }),
      certification({ course: 'First Aid', expiresOn: '2026-09-04' }),
    ],
  });
  const t = await render(<SettingsScreen />);
  const said = textIn(t).join(' ');

  expect(said).toContain('expired 3 Sep 2026');
  // The same day the device reports is still current: a certification is valid through its
  // printed date (`certificationExpiry`, domain/certifications.ts).
  expect(said).toContain('expires 4 Sep 2026');
});

/** #144: a card that does not expire says so on its row, and a card with no date says nothing. */
it('says doesn’t expire on the row of a card that does not expire, and nothing for one with no date', async () => {
  (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-04');
  stubSettings({
    certifications: [
      certification({ course: 'Advanced Open Water', issuedOn: '2021-06-12', neverExpires: true }),
      certification({ course: 'Rescue Diver', issuedOn: '2023-09-02' }),
    ],
  });
  const t = await render(<SettingsScreen />);
  const said = textIn(t);

  expect(said).toContain('issued 12 Jun 2021 · doesn’t expire');
  expect(said).toContain('issued 2 Sep 2023');
});

/** And moving the device's day moves the verdict, which is the half that proves the screen is
 * reading it at all rather than having been handed a lucky fixture. */
it('follows the device’s day when it moves', async () => {
  (todayCalendarDate as jest.Mock).mockReturnValue('2026-09-05');
  stubSettings({ certifications: [certification({ expiresOn: '2026-09-04' })] });
  const t = await render(<SettingsScreen />);

  expect(textIn(t).join(' ')).toContain('expired 4 Sep 2026');
});

// A card holding nothing beyond its name draws no second line at all, because an empty second
// line under a name reads as a value that failed to load.
it('draws no second line for a card with nothing to put in it', async () => {
  stubSettings({ certifications: [certification({ agency: 'PADI', course: 'Rescue Diver' })] });
  const t = await render(<SettingsScreen />);

  expect(textIn(t)).toContain('PADI Rescue Diver');
  expect(textIn(t).join(' ')).not.toContain('issued');
  expect(textIn(t).join(' ')).not.toContain('#');
});

it('opens the editor for the card whose row was tapped', async () => {
  const wanted = certification({ agency: 'SSI', course: 'Rescue Diver' });
  stubSettings({ certifications: [certification({ agency: 'PADI', course: 'Open Water' }), wanted] });
  const t = await render(<SettingsScreen />);

  fireEvent.press(findCertificationRow(t, 'SSI Rescue Diver'));

  expect(mockPush).toHaveBeenCalledWith(`/certification/${wanted.id}`);
});

/**
 * **The wallet has a way in.** A certification is copied off a plastic card with no dive
 * attached to it, so without this row the section would have no way to fill itself.
 */
it('offers a way to add a card, whether or not the wallet holds any', async () => {
  for (const cards of [[], [certification()]]) {
    stubSettings({ certifications: cards });
    const t = await render(<SettingsScreen />);
    expect(`${String(cards.length)}: ${String(buttonLabels(t).includes('Add a certification'))}`).toBe(
      `${String(cards.length)}: true`,
    );
  }
});

it('opens the editor in create mode from that row', async () => {
  stubSettings();
  const t = await render(<SettingsScreen />);

  fireEvent.press(findAddCertificationRow(t));

  expect(mockPush).toHaveBeenCalledWith('/certification/new');
});

/**
 * **A failed read is said, and it is not the same sentence as an empty wallet** —
 * `useCertifications`' `error` field exists for that distinction, and the sentence is the
 * editor's own (`certificationsUnreadable`) rather than a second literal here.
 */
it('says the read failed rather than leaving an empty section', async () => {
  stubSettings({ certifications: [], certificationsError: new Error('no database') });
  const t = await render(<SettingsScreen />);

  expect(textIn(t).join(' ')).toContain("Couldn't load your certifications");
});

/**
 * **And nothing is said before there is an answer to say it about** (M1f) — the reason
 * `resolved` exists at all. A screen
 * with no answer must not state one.
 *
 * The other half of the guard is the empty case: an unread wallet and an empty one must both
 * be silent, because the *Add* row already says what to do.
 */
it('says nothing about the wallet before the read has answered, nor when it is simply empty', async () => {
  stubSettings({ certifications: [], certificationsResolved: false, certificationsError: new Error('x') });
  const unread = await render(<SettingsScreen />);
  expect(textIn(unread).join(' ')).not.toContain("Couldn't load your certifications");
  // The section still names itself, so nothing above the line moves when the line arrives.
  expect(textIn(unread).join(' ')).toContain('Certifications');

  stubSettings({ certifications: [], certificationsResolved: true });
  const empty = await render(<SettingsScreen />);
  expect(textIn(empty).join(' ')).not.toContain("Couldn't load your certifications");
  expect(textIn(empty).join(' ')).toContain('Certifications');
});

// ---------------------------------------------------------------------------------------
// My gear (#58)
// ---------------------------------------------------------------------------------------

let gearSeq = 0;
const gearItem = (over: Partial<GearItem> = {}): GearItem => ({
  id: `gear-${String(gearSeq++).padStart(4, '0')}`,
  name: 'Big torch',
  type: 'torch',
  retiredAt: null,
  createdAt: '2026-08-16T00:00:00.000Z',
  updatedAt: '2026-08-16T00:00:00.000Z',
  dirty: false,
  deletedAt: null,
  ...over,
});

function gearButton(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
  if (!node) throw new Error(`SettingsScreen rendered no control labelled "${label}"`);
  return node;
}

it('lists the diver\'s gear in the item order, each with its type and how many dives it has been on', async () => {
  const torch = gearItem({ name: 'Big torch', type: 'torch' });
  const mask = gearItem({ name: 'My mask', type: 'mask' });
  const reg = gearItem({ name: null, type: 'regulator' });
  stubSettings({ gear: [reg, mask, torch], gearUse: { [torch.id]: { dives: 27 }, [mask.id]: { dives: 1 } } });
  const t = await render(<SettingsScreen />);
  const lines = textIn(t);

  expect(lines).toContain('My gear');
  expect(lines).toContain('Torch · 27 dives');
  expect(lines).toContain('Mask · 1 dive');
  expect(lines).toContain('Regulator · 0 dives');
  const [section = -1, regulator = -1, maskLine = -1, torchLine = -1] = ['My gear', 'Regulator · 0 dives', 'Mask · 1 dive', 'Torch · 27 dives'].map((n) => lines.indexOf(n));
  expect(regulator).toBeGreaterThan(section);
  expect(maskLine).toBeGreaterThan(regulator);
  expect(torchLine).toBeGreaterThan(maskLine);
});

it('says no count rather than a made-up zero when the dives could not be counted', async () => {
  stubSettings({ gear: [gearItem()], gearUseError: new Error('no db') });
  const t = await render(<SettingsScreen />);
  expect(textIn(t)).toContain('Torch');
  expect(textIn(t).join(' ')).not.toContain('Torch ·');
});

it('opens the item page from a row, and a new one from Add an item', async () => {
  const torch = gearItem();
  stubSettings({ gear: [torch] });
  const t = await render(<SettingsScreen />);

  await act(async () => {
    fireEvent.press(gearButton(t, 'Edit Big torch'));
  });
  expect(mockPush).toHaveBeenCalledWith(`/gear/${torch.id}`);

  await act(async () => {
    fireEvent.press(gearButton(t, 'Add an item'));
  });
  expect(mockPush).toHaveBeenCalledWith('/gear/new');
});

it('lists retired items behind Retired · N, and only when there are some', async () => {
  const old = gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' });
  const older = gearItem({ name: 'Older fins', type: 'fins', retiredAt: '2025-01-01T00:00:00.000Z' });
  stubSettings({ gear: [gearItem(), old, older] });
  const t = await render(<SettingsScreen />);

  expect(textIn(t)).toContain('Retired · 2');
  expect(textIn(t)).not.toContain('Old mask');

  await act(async () => {
    fireEvent.press(gearButton(t, 'Retired · 2'));
  });
  expect(textIn(t)).toContain('Old mask');
  expect(textIn(t)).toContain('Older fins');
  await act(async () => {
    fireEvent.press(gearButton(t, 'Edit Old mask'));
  });
  expect(mockPush).toHaveBeenCalledWith(`/gear/${old.id}`);

  stubSettings({ gear: [gearItem()] });
  expect(textIn(await render(<SettingsScreen />)).join(' ')).not.toContain('Retired ·');
});

// The spec's Settings bullet: "*Retired · n* with a chevron. It folds on tap … Open, it lists the
// retired items in muted ink." The fold discloses rows in place, which is what §0.6 spends the
// drawn chevron on (FormGroup's mark, down when closed and up when open); its label is muted so it
// does not read as *Add an item*'s full-ink action one row up.
it('marks the Retired fold with the disclosure chevron, which turns when it opens, under a muted label', async () => {
  stubSettings({ gear: [gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' })] });
  const t = await render(<SettingsScreen />);
  const styles = makeStyles('light');
  const fold = () => gearButton(t, 'Retired · 1');
  const chevronsIn = () => fold().queryAll((n) => [n.props?.style].flat(5).includes(styles.disclosureChevron));

  expect(chevronsIn()).toHaveLength(1);
  expect(chevronsIn()[0]?.type).toBe('View');
  expect([chevronsIn()[0]?.props?.style].flat(5)).not.toContain(styles.disclosureChevronExpanded);
  const [label] = fold().queryAll((n) => n.type === 'Text' && n.children.includes('Retired · 1'));
  expect(label?.props.style).toBe(styles.settingsGearRetiredLabel);
  expect(styles.settingsGearRetiredLabel.color).toBe(themeFor('light').fgMuted);

  await act(async () => {
    fireEvent.press(fold());
  });
  expect(fold().props.accessibilityState).toEqual({ expanded: true });
  expect([chevronsIn()[0]?.props?.style].flat(5)).toContain(styles.disclosureChevronExpanded);

  await act(async () => {
    fireEvent.press(fold());
  });
  expect(fold().props.accessibilityState).toEqual({ expanded: false });
  expect([chevronsIn()[0]?.props?.style].flat(5)).not.toContain(styles.disclosureChevronExpanded);
});

// "Open, it lists the retired items in muted ink": the name drops to the muted ink the drawing
// and the second line already wear, where a live item's name is in full ink. Asserted against a
// live row on the same screen, because the difference is the claim.
it('draws a retired item’s name and drawing in muted ink, and a live item’s name in full ink', async () => {
  stubSettings({
    gear: [
      gearItem({ name: 'New fins', type: 'fins' }),
      gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' }),
    ],
  });
  const t = await render(<SettingsScreen />);
  const styles = makeStyles('light');
  const theme = themeFor('light');
  await act(async () => {
    fireEvent.press(gearButton(t, 'Retired · 1'));
  });

  const nameOf = (label: string) => {
    const [text] = gearButton(t, `Edit ${label}`).queryAll((n) => n.type === 'Text' && n.children.includes(label));
    if (!text) throw new Error(`no name text in the ${label} row`);
    return text.props.style;
  };
  const strokesOf = (label: string) =>
    gearButton(t, `Edit ${label}`)
      .queryAll((n) => n.type === 'RNSVGPath' && paintOf(n, 'stroke') !== undefined)
      .map((n) => paintOf(n, 'stroke'));

  expect(nameOf('Old mask')).toBe(styles.settingsGearNameRetired);
  expect(styles.settingsGearNameRetired.color).toBe(theme.fgMuted);
  expect(nameOf('New fins')).toBe(styles.settingsGearName);
  expect(styles.settingsGearName.color).toBe(theme.fg);

  expect(strokesOf('Old mask').length).toBeGreaterThan(0);
  for (const stroke of strokesOf('Old mask')) expect(stroke).toEqual(paint(theme.fgMuted));
  // A live item's drawing is in the name's own ink, not the muted one.
  expect(strokesOf('New fins').length).toBeGreaterThan(0);
  for (const stroke of strokesOf('New fins')) expect(stroke).toEqual(paint(theme.fg));
  // The meta line is unchanged: the same muted mono on both rows.
  const metaOf = (label: string, meta: string) =>
    gearButton(t, `Edit ${label}`).queryAll((n) => n.type === 'Text' && n.children.includes(meta))[0]?.props.style;
  expect(metaOf('Old mask', 'Mask · 0 dives')).toBe(styles.settingsGearMeta);
  expect(metaOf('New fins', 'Fins · 0 dives')).toBe(styles.settingsGearMeta);
});

it('says the gear could not be read, and nothing before there is an answer', async () => {
  stubSettings({ gearError: new Error('no database') });
  expect(textIn(await render(<SettingsScreen />))).toContain("Couldn't load your gear. Try again.");

  stubSettings({ gearError: new Error('x'), gearResolved: false });
  expect(textIn(await render(<SettingsScreen />))).not.toContain("Couldn't load your gear. Try again.");
});

it('offers no Add an item while the gear list could not be read, and the wallet is untouched', async () => {
  stubSettings({ gearError: new Error('no database') });
  const unread = await render(<SettingsScreen />);
  expect(unread.queryByLabelText('Add an item')).toBeNull();
  expect(unread.queryByLabelText('Add a certification')).not.toBeNull();
});

it('offers Add an item once the gear list has been read', async () => {
  stubSettings();
  expect((await render(<SettingsScreen />)).queryByLabelText('Add an item')).not.toBeNull();
});

it('names gear in the three sentences that list what the logbook holds', () => {
  expect(t0('settings.exportContents')).toBe('Your dives, certifications, gear, and the sites and centres you added.');
  expect(t0('settings.startOverBody')).toContain('Every dive, certification and item of gear is deleted');
  expect(t0('settings.deleteAccountBody')).toContain('dives, certifications, gear');
});

// Review Focus 5: the four Czech forms, through the real catalogue.
it('counts dives in Czech with the right form', () => {
  setActiveLanguage('cs');
  try {
    const word = (count: number) => t0('settings.gearDives', { type: 'Svítilna', count }).replace('Svítilna · ', '');
    expect([0, 1, 2, 5].map(word)).toEqual(['0 ponorů', '1 ponor', '2 ponory', '5 ponorů']);
  } finally {
    setActiveLanguage('en');
  }
});

// ---------------------------------------------------------------------------------------
// Scope and grammar
// ---------------------------------------------------------------------------------------

// §3 lists more under Settings — data export, delete account — and both belong to a later part
// of M3. This is a scope assertion, and it can fail: a stray control added here would show up
// as a fifth labelled field.
//
// **Language is the fourth and arrived in M3g**, in the place §3 lists it: beside units, as a
// setting about the app rather than as a list of the diver's own things.
//
// **The list grows by §3's entries arriving, one deliberate edit at a time, and never by being
// loosened.** §3's location access is the third and arrived in M2m — a row whose label is a
// setting's label because it reports a value, even though the value belongs to the operating
// system and this screen cannot write it. **§3's certification wallet arrived in M3b and is NOT here**
// because it is a LIST rather than a setting and carries a section heading instead of a field
// label, which is the point of this assertion rather than an exception to it — an entry landing on
// this screen has to be classified as a setting or as a list, and the wallet is a list. Account
// & sync likewise, as a destination in full ink. "Fields I use" was on this list until M1i
// dropped it from v1 (§2.2, §9) — it is not a later milestone, it is not coming, and this test
// should not start expecting it.
it('carries §3’s four labelled settings and no more', async () => {
  stubSettings({
    certifications: [certification()],
  });
  const t = await render(<SettingsScreen />);
  const labels = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFieldLabel)) : [];
  expect(labels.flatMap((n) => n.children)).toEqual([
    'Units',
    'Language',
    'Dives before Ponor',
    'Location access',
  ]);
  // And the wallet really is on screen while that list stays at three, so this cannot pass
  // because the section failed to render at all.
  expect(textIn(t)).toContain('Certifications');
});

// §0.6, and the reason the screen borrows the form's components rather than restating them:
// "The form is the dive detail you can type into", and Settings is that same grammar asking
// about the app. Both rows must be the form's own `formField` row — a screen that drew its
// own boxes would look right in a screenshot and be a third vocabulary in the code.
// Seven rows with one card: Units, §3's language, Dives before Ponor, §3's location access, the card's own,
// §3's account & sync and #57's *Contact us* — every one of them the same `formField` row, so a card, a
// report and a destination are rows of this screen rather than new kinds of object drawn beside them.
// The acts (add, export, import, delete) stopped being rows in #5: they are pills.
it('uses the form’s own row grammar rather than inventing a third one', async () => {
  stubSettings({
    certifications: [certification()],
  });
  const t = await render(<SettingsScreen />);
  const rows = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formField)) : [];
  expect(rows).toHaveLength(7);
});

// §0.6: "Figures in mono, names in sans." A dive count is a figure, and the keypad it asks
// for has no separator key — the same pairing `FormField`'s own docblock records for a
// cylinder count, and the same reason `parseDiveCount` accepts decimal digits only.
it('sets the count in mono, on a keypad with no decimal separator', async () => {
  stubSettings();
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  const styles = makeStyles('light');

  const rowOf = (label: string) => {
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(label)) : [];
    if (!text) throw new Error(`SettingsScreen rendered no ${label} label`);
    const row = text.parent;
    if (!row) throw new Error(`the ${label} label sits in no row at all`);
    return row;
  };

  for (const label of ['Units', 'Dives before Ponor']) {
    expect([rowOf(label).props.style].flat(5)).toContain(styles.formFieldRow);
  }
  expect(styles.formFieldRow.minHeight).toBe(48);
});

// **Settings is the other screen under the tab bar, and it was carrying the form's number**
// (M1h). `settingsContent` and `formScrollContent` were one definition with `paddingBottom: 40`
// — right for the form, whose scroll stops at a `formFooter` that spends `insets.bottom + 24`
// itself, and 43 pt short here, where the ScrollView is its root's only child and runs to the
// bottom of the display. On the Dives list that same mistake put the last row under the Liquid
// Glass with its site name cut mid-word; here it is invisible today only because two settings
// and little else do not reach the bottom of the screen. That is not a reason to leave it —
// it is precisely how the list's copy survived until a logbook grew long enough to scroll.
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
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    // Found by the prop itself rather than by `onScroll`: this is a plain ScrollView, and RN
    // attaches no scroll handler to one that was given none.
    const [scroll] = t.root ? t.root.queryAll((n) => n.props?.contentContainerStyle !== undefined) : [];
    if (!scroll) throw new Error('SettingsScreen did not render a scrollable node');
    const style = [scroll.props.contentContainerStyle].flat(5).filter(Boolean) as Record<string, unknown>[];
    // LAST wins, the order RN resolves a style array in.
    const paddingBottom = style.reduce<unknown>((acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc), undefined);
    // None at all is its own defect — the last row flush against the bottom of the display.
    if (typeof paddingBottom !== 'number') throw new Error('SettingsScreen composed no clearance');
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
// Account & sync (DESIGN.md §3, M2e)
// ---------------------------------------------------------------------------------------

// **The way into the account screen for anyone who is not a guest** — signed in, before the
// session read has answered, or on a build with no backend. A guest has the offer card instead
// (issue #24, below). A screen nothing opens is the same defect as a control that does nothing,
// and it is the harder one to see: every test of `AccountScreen` would stay green.
it('opens the account screen from the Account row', async () => {
  stubSettings();
  const t = await render(<SettingsScreen />);
  const [row] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Open account & sync') : [];
  if (!row) throw new Error('SettingsScreen rendered no account row');

  await fireEvent.press(row);

  // The absolute path, which is what expo-router's typed routes check against the routes that
  // actually exist on disk.
  expect(mockPush).toHaveBeenCalledWith('/account');
});

// #56: the admin area's way in. Drawn for the admin, on the web, and for nobody else.
describe('the admin section', () => {
  const mockIsAdmin = isAdmin as jest.Mock;
  const adminRow = (t: RenderResult) =>
    t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Open the admin area') : [];

  beforeEach(() => {
    mockAdminArea = true;
    stubSession({ session: SESSION });
    mockIsAdmin.mockResolvedValue(true);
  });
  afterEach(() => {
    mockAdminArea = false;
    mockIsAdmin.mockReset();
  });

  it('shows the section and a page-mark row that opens /admin, for the admin on the web', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(adminRow(t).length).toBeGreaterThan(0));
    expect(textIn(t)).toContain('Admin');
    const [row] = adminRow(t);
    await fireEvent.press(row!);
    expect(mockPush).toHaveBeenCalledWith('/admin');
  });

  it('shows nothing on a build with no admin area', async () => {
    mockAdminArea = false;
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Account'));
    expect(adminRow(t)).toHaveLength(0);
    expect(mockIsAdmin).not.toHaveBeenCalled();
  });

  it('shows nothing to someone who is not the admin, or when the server cannot say', async () => {
    stubSettings();
    mockIsAdmin.mockResolvedValue(false);
    const first = await render(<SettingsScreen />);
    await waitFor(() => expect(mockIsAdmin).toHaveBeenCalledTimes(1));
    expect(adminRow(first)).toHaveLength(0);
    await cleanup();

    mockIsAdmin.mockRejectedValue(new Error('unreachable'));
    const second = await render(<SettingsScreen />);
    await waitFor(() => expect(mockIsAdmin).toHaveBeenCalledTimes(2));
    expect(adminRow(second)).toHaveLength(0);
  });

  it('is in Czech too', async () => {
    setActiveLanguage('cs');
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() =>
      expect(t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Otevřít správu').length).toBeGreaterThan(0),
    );
    await cleanup();
    setActiveLanguage('en');
  });
});

// §3's own words. A row labelled anything else would still navigate, and a diver looking for
// where an account lives would not find it.
it('names the row the way §3 names it', async () => {
  stubSettings();
  const t = await render(<SettingsScreen />);

  expect(textIn(t)).toContain('Account & sync');
});

// **It is a destination, not a setting, and the ink is what says so** (§0.6: "ink versus muted
// ink is the only lever" — §0.1 rules out a hue, and the chevron "is never spent on
// navigation"). Asserted by identity against the sheet and CONTRASTED with a real setting's
// label, because the assertion that matters is the difference: a row that took `formFieldLabel`
// would be indistinguishable from `Units` with its value missing.
it('reads as a destination rather than as a setting with no value', async () => {
  stubSettings();
  const t = await render(<SettingsScreen />);
  const styles = makeStyles('light');

  const labelStyleOf = (label: string) => {
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(label)) : [];
    if (!text) throw new Error(`SettingsScreen rendered no ${label} label`);
    return text.props.style;
  };

  expect(labelStyleOf('Account & sync')).toBe(styles.settingsAccountLabel);
  expect(labelStyleOf('Account & sync')).not.toBe(labelStyleOf('Units'));
});

// ---------------------------------------------------------------------------------------
// The account offer (issue #24) — a guest's Settings opens with the card
// ---------------------------------------------------------------------------------------

describe('the account offer', () => {
  afterEach(() => mockOffersAccount.mockReturnValue(false));

  // Where a phone puts its own account: above every setting, so a guest meets it on opening the
  // screen rather than at the bottom of a long scroll.
  it('heads the screen with the account card for a guest, above Units', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);
    expect(lines.indexOf('Better with an account')).toBeGreaterThan(lines.indexOf('Settings'));
    expect(lines.indexOf('Better with an account')).toBeLessThan(lines.indexOf('Units'));
  });

  // One way in at a time: the card IS the way in for a guest, and a second entry further down
  // would be the same destination offered twice on one screen.
  it('draws no Account row while the card is the way in', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).not.toContain('Account & sync');
    expect(t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === 'Open account & sync') : []).toHaveLength(0);
  });

  it('opens the account screen from the card', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    const [button] = t.root
      ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === 'Sign in or create an account')
      : [];
    if (!button) throw new Error('SettingsScreen drew no offer button');
    await fireEvent.press(button);
    expect(mockPush).toHaveBeenCalledWith('/account');
  });

  // One session read per screen (review of PR #52): two subscriptions could disagree for a
  // moment, and this screen would draw both the card and the row, or neither.
  it('asks the offer rule of the one session read it already makes', async () => {
    const read = { session: null, resolved: true };
    mockUseAuthSession.mockReturnValue(read);
    stubSettings();
    await render(<SettingsScreen />);
    // The same object, not an equal one: a copy would be a read of its own in disguise.
    expect(mockOffersAccount.mock.calls.at(-1)?.[0]).toBe(read);
  });

  it('draws no card for anyone the rule does not call a guest, and keeps the Account row', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).not.toContain('Better with an account');
    expect(textIn(t)).toContain('Account & sync');
  });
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
  if (!node) throw new Error('SettingsScreen rendered no location row');
  return String(node.props.accessibilityLabel).slice('Location access: '.length);
}

function findLocationRow(t: RenderResult) {
  const [node] = t.root
    ? t.root.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access: '))
    : [];
  if (!node) throw new Error('SettingsScreen rendered no location row');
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
    'Nobody has been asked yet — Ponor asks the first time you pin a new place, or tap Near me or Map.',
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
  const t = await render(<SettingsScreen />);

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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);

  expect(locationStatus(t)).toBe('Checking…');
  for (const [, , note] of LOCATION_LINES) expect(textIn(t).join(' ')).not.toContain(note);
});

// §3: the row "takes them to the system Settings app", which is the only place the answer can
// change. Asserted on the call rather than on anything visible, because leaving the app is the
// one thing this screen does that leaves no mark on it.
it('opens the device’s own Settings when the row is pressed', async () => {
  stubSettings({ permission: 'denied' });
  const t = await render(<SettingsScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));

  await fireEvent.press(findLocationRow(t));

  expect(mockOpenSettings).toHaveBeenCalledTimes(1);
});

/**
 * §1, in the direction this row can actually fail: **nothing here may leave a diver pressing a
 * control that does nothing.** `openSettings` rejects where the platform has no such page — a
 * browser has none at all (§9's testing target) — and a press that silently swallowed that is
 * the dead control the row was built to fix, reappearing inside the fix.
 */
it('says so when Settings could not be opened, rather than doing nothing', async () => {
  stubSettings({ permission: 'denied' });
  mockOpenSettings.mockImplementation(() => Promise.reject(new Error('no settings app')));
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  await waitFor(() => expect(locationStatus(t)).toBe('Not allowed'));
  await fireEvent.press(findLocationRow(t));
  await waitFor(() => expect(textIn(t).join(' ')).toContain('Couldn’t open Settings from here'));

  mockOpenSettings.mockImplementation(() => Promise.resolve());
  await fireEvent.press(findLocationRow(t));

  await waitFor(() => expect(textIn(t).join(' ')).not.toContain('Couldn’t open Settings from here'));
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
  const t = await render(<SettingsScreen />);
  const styles = makeStyles('light');
  await waitFor(() => expect(locationStatus(t)).toBe('Allowed'));

  const styleOf = (label: string) => {
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(label)) : [];
    if (!text) throw new Error(`SettingsScreen rendered no ${label} text`);
    return text.props.style;
  };

  expect(styleOf('Location access')).toBe(styles.formFieldLabel);
  expect(styleOf('Allowed')).toBe(styles.settingsLocationStatus);
  expect(styles.settingsLocationStatus).not.toBe(styles.settingsLocationStatusUnread);
});

// And the placeholder wears the other one, which is what keeps "not read yet" from looking
// like an answer at a glance rather than only to a reader of the word.
it('draws the unread placeholder in the muted ink an answer never takes', async () => {
  stubSettings();
  mockLocationPermission.mockImplementation(() => new Promise<never>(() => {}));
  const t = await render(<SettingsScreen />);

  const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('Checking…')) : [];
  if (!text) throw new Error('SettingsScreen rendered no unread placeholder');
  expect(text.props.style).toBe(makeStyles('light').settingsLocationStatusUnread);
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
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  const styleOf = (label: string) =>
    [findLanguageChip(t, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(styleOf('Čeština')).toContain(makeStyles('light').formChipSelected);
  expect(styleOf('Device')).not.toContain(makeStyles('light').formChipSelected);

  // And `'system'` is a real answer rather than the absence of one — the whole reason this row
  // has three chips instead of two.
  await cleanup();
  stubSettings({ language: 'system' });
  const device = await render(<SettingsScreen />);
  const deviceStyleOf = (label: string) =>
    [findLanguageChip(device, label).props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
  expect(deviceStyleOf('Device')).toContain(makeStyles('light').formChipSelected);
  expect(deviceStyleOf('Čeština')).not.toContain(makeStyles('light').formChipSelected);
});

it('writes the chosen language through setLanguage', async () => {
  stubSettings({ language: 'system' });
  const t = await render(<SettingsScreen />);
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
  const t = await render(<SettingsScreen />);
  await fireEvent.press(findLanguageChip(t, 'Čeština'));
  expect(mockSetLanguage).not.toHaveBeenCalled();
});

// §1's "never block a save", the other way round — the same rule the units row keeps. The chip
// does not move, because it renders from the live read; a control that silently did nothing is
// what this codebase has shipped before.
it('says so when a language write fails, rather than leaving the chip to explain itself', async () => {
  stubSettings({ language: 'system' });
  mockSetLanguage.mockImplementation(() => Promise.reject(new Error('disk full')));
  const t = await render(<SettingsScreen />);
  await fireEvent.press(findLanguageChip(t, 'Čeština'));
  await waitFor(() => expect(textIn(t).join(' ')).toContain("Couldn't save that"));
});

// ---------------------------------------------------------------------------------------
// The screen in Czech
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

  it('moves every label, caption and status on the screen', async () => {
    stubSettings({
      certifications: [certification({ cardNumber: '1234567', expiresOn: '2027-07-14' })],
      divesBefore: 247,
    });
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Povoleno'));
    const text = textIn(t).join(' ');
    expect(text).toContain('Nastavení');
    expect(text).toContain('Jednotky');
    expect(text).toContain('Jazyk');
    expect(text).toContain('Dřívější ponory');
    expect(text).toContain('Poloha');
    expect(text).toContain('Přístup k poloze');
    expect(text).toContain('Certifikace');
    expect(text).toContain('Účet');
    expect(text).toContain('Účet a synchronizace');
    // A card's dates likewise — and its date is written the Czech way.
    expect(text).toContain('platí do 14. 7. 2027');
    // And nothing is left behind in English.
    expect(text).not.toContain('Settings');
    expect(text).not.toContain('Certifications');
  });

  /**
   * **This screen's own subscription** (`useT`, src/i18n), and the only thing that proves it is
   * there: no `rerender` is called, so the repaint can only come from the screen hearing
   * i18next's `languageChanged`. It matters most here of anywhere — this is the screen the
   * diver is standing on when they press the chip, so without it the one act that changes the
   * language would visibly do nothing.
   */
  it('repaints itself the moment the language changes, with nothing else re-rendering', async () => {
    await cleanup();
    setActiveLanguage('en');
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(textIn(t)).toContain('Allowed'));
    expect(textIn(t)).toContain('Settings');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Nastavení');
    expect(textIn(t)).toContain('Povoleno');
    expect(textIn(t)).not.toContain('Settings');
  });

  it('names the unit chips in Czech while leaving the unit symbols alone', async () => {
    stubSettings({ units: 'imperial' });
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('Metrické');
    expect(textIn(t)).toContain('Imperiální');
  });
});

// ---------------------------------------------------------------------------------------
// Data export (DESIGN.md §3's Settings list, §8's compliance line — M3i)
// ---------------------------------------------------------------------------------------

/**
 * §8 lists this under **compliance** rather than features: "full data export any time — CSV
 * for spreadsheets, JSON for portability (GDPR Art. 20)". It lands before account deletion
 * deliberately, so what these cases are really about is that the control cannot lie: it either
 * hands over a whole file or says it did not.
 *
 * `domain/dataExport.ts` is real here (see this file's mock block), so what `shareTextFile`
 * receives below is the file the app would actually write.
 */
describe('data export', () => {
  it('offers both files, and says what is in them', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('Data export');
    expect(buttonLabels(t)).toEqual(expect.arrayContaining(['Export as CSV', 'Export as JSON']));
    const text = textIn(t).join(' ');
    // What is in it, and which of the two a diver wants — the two questions the section
    // answers, and the reason the caption is one block under the pair rather than one under
    // each row.
    expect(text).toContain('sites and centres you added');
    expect(text).toContain('one row per dive for a spreadsheet, in your units');
    expect(text).toContain('JSON is everything, exactly as stored');
  });

  it('hands the share sheet the CSV the export module built', async () => {
    stubSettings();
    mockReadExportSource.mockImplementation(() =>
      Promise.resolve(exportSource({ dives: [dive({ date: '2026-08-16', maxDepthM: 24.6 })] })),
    );
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(mockShareTextFile).toHaveBeenCalledTimes(1);
    const [name, body] = mockShareTextFile.mock.calls[0] as [string, string];
    expect(name).toBe('ponor-dives-2026-09-06.csv');
    // Literal, and the row as well as the header — a control that shared a header row with no
    // dives under it would pass any check that only looked at the file name.
    expect(String(body).slice(1).split('\r\n')[0]?.startsWith('computed_dive_number,status,date,')).toBe(true);
    expect(String(body).slice(1).split('\r\n')[1]).toBe(
      '1,logged,2026-08-16,,,,,,,,24.6,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,',
    );
  });

  it('hands the share sheet the JSON file for the other row', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as JSON'));
    });

    const [name, body] = mockShareTextFile.mock.calls[0] as [string, string];
    expect(name).toBe('ponor-logbook-2026-09-06.json');
    expect(String(body)).toContain('"format": "ponor-logbook-export"');
  });

  it('writes the sheet in the diver’s own units', async () => {
    // The screen decides which unit system and hands it over; §4.1 keeps the formatter from
    // looking one up. Without that argument the file would be metric for every diver.
    stubSettings({ units: 'imperial' });
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    const [, body] = mockShareTextFile.mock.calls[0] as [string, string];
    expect(String(body)).toContain('max_depth_ft');
    expect(String(body)).not.toContain('max_depth_m,');
  });

  it('tells the read who is signed in, so the diver’s own sites travel with it', async () => {
    stubSettings();
    mockCurrentUserId.mockImplementation(() => Promise.resolve('u1'));
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(mockReadExportSource).toHaveBeenCalledWith(db, 'u1');
  });

  it('says so where the platform cannot share a file, rather than doing nothing visible', async () => {
    // §9 keeps the browser a testing target and `expo-sharing` there is `navigator.share`,
    // which most desktop browsers do not have. A row that silently did nothing is the
    // dead-control shape §0.6 has recorded three times over.
    stubSettings();
    mockShareTextFile.mockImplementation(() => Promise.resolve('unavailable'));
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nowhere to send it');
  });

  it('says nothing was written when the read fails, and shares nothing', async () => {
    // **A partial export that looks complete is the worst outcome available here.** The read
    // fails as a whole (db/exportSource.ts), and this is the screen end of that: no file, and
    // a sentence rather than a silence.
    stubSettings();
    mockReadExportSource.mockImplementation(() => Promise.reject(new Error('disk')));
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nothing was written');
    expect(mockShareTextFile).not.toHaveBeenCalled();
  });

  it('says nothing was written when the file could not be written', async () => {
    stubSettings();
    mockShareTextFile.mockImplementation(() => Promise.reject(new Error('disk full')));
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nothing was written');
  });

  it('clears the last refusal when the next attempt starts', async () => {
    // The location row's own rule: a sentence stands for as long as it is still true and no
    // longer.
    stubSettings();
    mockShareTextFile.mockImplementation(() => Promise.resolve('unavailable'));
    const t = await render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });
    expect(textIn(t).join(' ')).toContain('nowhere to send it');

    mockShareTextFile.mockImplementation(() => Promise.resolve('shared'));
    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).not.toContain('nowhere to send it');
  });

  it('says which file it is preparing, and ignores a second press until it is done', async () => {
    stubSettings();
    let release: (() => void) | null = null;
    mockShareTextFile.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('shared');
        }),
    );
    const t = await render(<SettingsScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });
    expect(ringsIn(findExportRow(t, 'Export as CSV'))).toBe(1);

    // A second press — on either row — while one is in flight. Two exports at once is not a
    // state this screen has: they read the same tables and would race each other's file.
    // The pills are disabled while it runs (#5), and `runExport`'s own guard still refuses a press
    // that gets through. Awaited one at a time, since two `fireEvent.press`
    // inside one `act()` make React print "overlapping act() calls" (#61).
    await fireEvent.press(findExportRow(t, 'Export as JSON'));
    await fireEvent.press(findExportRow(t, 'Export as CSV'));
    expect(mockShareTextFile).toHaveBeenCalledTimes(1);

    await act(async () => {
      release?.();
    });
    expect(ringsIn(findExportRow(t, 'Export as CSV'))).toBe(0);
  });
});


// ---------------------------------------------------------------------------------------
// §7.4's other two destructive acts (M3j)
// ---------------------------------------------------------------------------------------

/** Every control on the screen, in the order it draws them — which is what the placement
 * claims below are about, and the only part of a layout that lives in a Jest tree. */
function controlLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}

function findRow(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
  return node;
}

async function pressRow(t: RenderResult, label: string) {
  const node = findRow(t, label);
  if (!node) throw new Error(`SettingsScreen rendered no "${label}" row (has: ${controlLabels(t).join(', ')})`);
  await act(async () => {
    fireEvent.press(node);
  });
}

describe('start over and delete account', () => {
  describe('who sees them', () => {
    /**
     * **§5 of the brief, decided: a guest gets nothing.**
     *
     * Neither act exists without an account — there is none to start over on and none to
     * delete. The one thing a guest *could* have been offered is a bulk erase of the local
     * logbook, and §7.4 has already ruled the same control out for a diver who has an account
     * ("a no-op with extra steps"); for a guest it is the opposite extreme, the one act in this
     * app with no undo of any kind, because the logbook exists nowhere else. §7.4's gate is
     * built never to destroy rows the server has not got, and for a guest *every* row is one,
     * so the rule applied honestly refuses always — a control that can only ever refuse is the
     * dead affordance §10 has an entry about.
     */
    it('offers a guest neither of them', async () => {
      stubSettings();
      stubSession({ session: null });

      const t = await render(<SettingsScreen />);

      expect(controlLabels(t)).not.toContain('Start over');
      expect(controlLabels(t)).not.toContain('Delete account');
      // …and the section itself is absent, not an empty heading.
      expect(textIn(t)).not.toContain('Delete');
    });

    /** M1f's rule, which `AccountScreen` and `DiveDetailScreen` both keep: a screen must not
     * answer before anything has looked. */
    it('draws nothing before the session read has answered', async () => {
      stubSettings();
      stubSession({ session: null, resolved: false });

      const t = await render(<SettingsScreen />);

      expect(controlLabels(t)).not.toContain('Delete account');
    });

    it('offers both to a diver who has an account', async () => {
      stubSettings();
      stubSession();

      const t = await render(<SettingsScreen />);

      expect(controlLabels(t)).toContain('Start over');
      expect(controlLabels(t)).toContain('Delete account');
    });

    /**
     * **The export rows come first, and that is §8 rather than layout** — "full data export any
     * time (GDPR Art. 20)" and "in-app account deletion" are one sentence in that section, and
     * this app must never be able to destroy a diver's logbook on a screen that cannot also
     * hand them a copy of it. §3 lists them in this order for the same reason.
     *
     * Asserted on the order of the controls, because that order IS the claim.
     */
    it('draws them after the two export rows, never before', async () => {
      stubSettings();
      stubSession();

      const t = await render(<SettingsScreen />);
      const labels = controlLabels(t);

      expect(labels.indexOf('Start over')).toBeGreaterThan(labels.indexOf('Export as JSON'));
      expect(labels.indexOf('Delete account')).toBeGreaterThan(labels.indexOf('Export as JSON'));
      expect(labels.indexOf('Delete account')).toBeGreaterThan(labels.indexOf('Start over'));
      // Floored: an extractor that found nothing would satisfy every comparison above with -1.
      expect(labels.indexOf('Export as JSON')).toBeGreaterThan(-1);
      // And the sentence that makes the adjacency usable rather than incidental.
      expect(textIn(t).join(' ')).toContain('Export your logbook first');
    });

    /** §10: "a destructive confirmation is OS chrome; the app's own control stays muted." §0.1
     * reserves colour for depth, so both pills wear the muted words *Delete dive* does (#5 pick 5 B),
     * and neither is the screen's primary treatment. */
    it('keeps both pills muted controls rather than anything louder', async () => {
      stubSettings();
      stubSession();

      const t = await render(<SettingsScreen />);

      const styles = makeStyles('light');
      for (const label of ['Start over', 'Delete account']) {
        const [text] = findRow(t, label)?.queryAll((n) => n.type === 'Text') ?? [];
        expect(`${label}: ${String(text?.props?.style === styles.outlinePillLabelQuiet)}`).toBe(
          `${label}: true`,
        );
      }
    });
  });

  describe('starting over', () => {
    /** §10's rule, and §7.4's requirement that the app say what it is about to do. */
    it('asks through the platform’s own dialog, and says what goes, what stays and that there is no way back', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Start over');

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy.mock.calls[0]?.[0]).toBe(startOverTitle());
      expect(alertSpy.mock.calls[0]?.[1]).toBe(startOverBody());
      // The three claims separately, because a rewording that kept the words and dropped one of
      // them is exactly the drift this is for.
      expect(startOverBody()).toContain('in your account');
      expect(startOverBody()).toContain('Your account stays');
      expect(startOverBody()).toContain('dive sites and centres you added');
      expect(startOverBody()).toContain('can’t be undone');
      expect(alertButtons().map((button) => button.style)).toEqual(['cancel', 'destructive']);
    });

    it('does nothing at all until the diver answers the dialog', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Start over');

      expect(mockStartOver).not.toHaveBeenCalled();
    });

    /** By identity on the seam, for the reason `AccountScreen.test.tsx` records at length: a
     * structural comparison is satisfied by a copy of the seam, and a copy is precisely the
     * defect `cloud/localLogbook.ts` exists to name. */
    it('runs the act through the app’s own seam once confirmed', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(mockStartOver).toHaveBeenCalledTimes(1);
      expect(mockStartOver.mock.calls[0]?.[0]).toBe(localLogbook);
      expect(mockDeleteAccount).not.toHaveBeenCalled();
    });

    it('says so afterwards', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(textIn(t)).toContain('Your logbook is empty, here and in your account.');
    });

    /**
     * §1's "never block" has an offline case here, and **refusing is correct while silence is
     * not** (M2e's sign-out refusal is the precedent). The sentence is the module's own, so
     * this cannot drift into asserting the screen's idea of it.
     */
    it('says why when the tombstones could not be delivered', async () => {
      stubSettings();
      stubSession();
      mockStartOver.mockImplementation(
        async (): Promise<StartOverOutcome> => ({ ok: false, message: startOverUnpushed() }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(textIn(t)).toContain(startOverUnpushed());
    });

    /**
     * §10's in-flight guard, in the half that enforces anything. Written as two calls to the
     * dialog's own callback rather than as two presses, because a press cannot reach it — the
     * dialog is gone and the row is disabled by then, which makes this the only way the ref on
     * this path is defended at all (`AccountScreen.test.tsx` records the same shape).
     */
    it('starts over once even if the confirmation fires twice', async () => {
      stubSettings();
      stubSession();
      let settle: ((outcome: StartOverOutcome) => void) | undefined;
      mockStartOver.mockImplementation(
        () =>
          new Promise<StartOverOutcome>((resolve) => {
            settle = resolve;
          }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Start over');
      const destructive = alertButtons().find((button) => button.style === 'destructive');

      await act(async () => {
        destructive?.onPress?.();
        destructive?.onPress?.();
      });

      expect(mockStartOver).toHaveBeenCalledTimes(1);
      expect(ringsIn(actRow(t, 'Start over'))).toBe(1);
      await act(async () => {
        settle?.({ ok: true });
      });
      expect(ringsIn(actRow(t, 'Start over'))).toBe(0);
    });
  });

  describe('deleting the account', () => {
    /**
     * **What goes and what stays, stated before rather than after** (#54, pick B): the places the
     * diver kept to themselves or that were not added go with the account; the ones they shared
     * stay, those still in review too. It cannot be undone by anybody, and afterwards there is no
     * account left to be told it in.
     */
    it('says what is destroyed and what survives it, places in review included', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Delete account');

      expect(alertSpy.mock.calls[0]?.[0]).toBe(deleteAccountTitle());
      expect(alertSpy.mock.calls[0]?.[1]).toBe(deleteAccountBody());
      expect(deleteAccountBody()).toContain('deleted for good');
      expect(deleteAccountBody()).toContain('stay in the community catalogue');
      expect(deleteAccountBody()).toContain('the places you kept to yourself');
      expect(deleteAccountBody()).toContain('those still in review too');
      expect(alertButtons().map((button) => button.style)).toEqual(['cancel', 'destructive']);
    });

    it('does nothing at all until the diver answers the dialog', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Delete account');

      expect(mockDeleteAccount).not.toHaveBeenCalled();
    });

    it('deletes through the app’s own client and seam once confirmed', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
      const [client, seam] = mockDeleteAccount.mock.calls[0] as unknown[];
      expect(client).toBe(CLIENT);
      expect(seam).toBe(localLogbook);
      expect(mockStartOver).not.toHaveBeenCalled();
    });

    /**
     * **The farewell has to survive the session ending, which is what deleting an account
     * does.** The controls unmount in the same frame that produces this sentence, so a notice
     * rendered beside them would be gone before it was drawn — the mirror of the bug
     * `AccountScreen` records about §7.4's adoption count.
     */
    it('states what happened, and goes on saying it after the account is gone', async () => {
      stubSettings();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 3, centresKept: 1 }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      // The session goes, exactly as it does in the app.
      stubSession({ session: null });
      await act(async () => {
        await t.rerender(<SettingsScreen />);
      });

      expect(controlLabels(t)).not.toContain('Delete account');
      expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
      expect(textIn(t)).toContain('3 dive sites you added stay in the community catalogue.');
      expect(textIn(t)).toContain('1 dive centre you added stays in the community catalogue.');
    });

    /** A count of nought is a true sentence about nothing — §7.4's own rule for the adoption
     * sentence, applied to the two counts the server hands back. */
    it('says nothing about a catalogue it left nothing in', async () => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
      expect(textIn(t).join(' ')).not.toContain('stay in the community catalogue');
    });

    /** The one state that cannot be retried into success gets its own sentence, and the diver
     * reads it rather than a dialog (§0.6). */
    it('says so when the account went and this device could not be cleared', async () => {
      stubSettings();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({
          kind: 'failed',
          message: accountDeletedDeviceKept(),
        }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      expect(textIn(t)).toContain(accountDeletedDeviceKept());
    });

    /** Somebody else can sign in under the question: a mail's link below a phone's dialog, another tab in
     * a browser. What the diver answers is about the account that was there when they were asked. */
    it.each([
      ['Delete account', () => mockDeleteAccount.mock.calls[0]?.[2]],
      ['Start over', () => mockStartOver.mock.calls[0]?.[1]?.id],
    ])('%s is for the account that was signed in when it was pressed', async (label, accountOf) => {
      stubSettings();
      stubSession();
      const t = await render(<SettingsScreen />);
      await pressRow(t, label);

      stubSession({ session: { access_token: 'fake', user: { id: 'u2', email: 'petr@example.com' } } });
      await act(async () => {
        await t.rerender(<SettingsScreen />);
      });
      await confirmTheDialog();

      expect(accountOf()).toBe('u1');
    });

    it('deletes once even if the confirmation fires twice', async () => {
      stubSettings();
      stubSession();
      let settle: ((outcome: DeleteAccountOutcome) => void) | undefined;
      mockDeleteAccount.mockImplementation(
        () =>
          new Promise<DeleteAccountOutcome>((resolve) => {
            settle = resolve;
          }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Delete account');
      const destructive = alertButtons().find((button) => button.style === 'destructive');

      await act(async () => {
        destructive?.onPress?.();
        destructive?.onPress?.();
      });

      expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
      await act(async () => {
        settle?.({ kind: 'deleted', sitesKept: 0, centresKept: 0 });
      });
    });

    /** Two of these at once is not a state this screen has — they touch the same rows, and the
     * second would run against a database the first is in the middle of emptying. */
    it('turns away the other act while one is running', async () => {
      stubSettings();
      stubSession();
      mockStartOver.mockImplementation(() => new Promise<StartOverOutcome>(() => {}));
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Start over');
      await confirmTheDialog();

      await pressRow(t, 'Delete account');

      expect(mockDeleteAccount).not.toHaveBeenCalled();
      // The second row is announced as unavailable too, not merely inert to a thumb.
      expect(findRow(t, 'Delete account')?.props.accessibilityState).toEqual({ disabled: true, busy: false });
    });
  });

  describe('in Czech', () => {
    beforeEach(() => {
      setActiveLanguage('cs');
    });
    afterEach(async () => {
      await cleanup();
      setActiveLanguage('en');
    });

    /**
     * **The farewell reaches Czech's third plural form**, which English's own two-form rule
     * would hide: a test at 1 and 2 is satisfied by `_one`/`_other`, and it takes a count of 5
     * to tell the rules apart. Both nouns, because they decline differently — *lokalita* is
     * feminine and *centrum* is neuter, which is why they are two sentences and not one.
     */
    it('declines both counts, and the verb with them', async () => {
      stubSettings();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 5, centresKept: 2 }),
      );
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Smazat účet');

      await confirmTheDialog();

      const said = textIn(t).join(' ');
      expect(said).toContain('Váš účet je smazaný');
      expect(said).toContain('zůstává 5 lokalit');
      expect(said).toContain('zůstávají 2 centra');
    });
  });
});

// ---------------------------------------------------------------------------------------
// Data import (DESIGN.md §9 — Task 7)
// ---------------------------------------------------------------------------------------

/**
 * **The mirror of `describe('data export', ...)` above**, and the same reason it lands before
 * the two destructive acts in the source file: a diver takes a copy out before this app ever
 * brings dives in.
 *
 * `domain/import/registry.ts` is real here (see this file's mock block), so the formats test
 * below asserts the caption against the actual registry rather than against this file's own
 * idea of what it contains — the whole point of `importerLabels()` existing.
 *
 * **Three failure reasons, asserted as three distinct sentences, is this suite's own reason
 * for being** — `db/importDives.ts`'s `ImportOutcome` gives a failed file one of three, and a
 * screen that collapsed them into one "failed" would turn a diver's own fixable mistake
 * (`unrecognised`) into something as final-looking as a damaged file (`unreadable`) or a save
 * this device failed to make (`unwritable`). `runImport`'s own docblock (`SettingsScreen.tsx`)
 * is the implementation this holds to that.
 */
describe('data import', () => {
  it('names every format it can read, from the registry rather than a typed list', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const said = textIn(t).join(' ');
    for (const label of importerLabels()) {
      expect(said).toContain(label);
    }
  });

  it('says nothing at all when the diver backs out of the picker', async () => {
    stubSettings();
    mockPick.mockResolvedValue('cancelled');
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    expect(mockImportFiles).not.toHaveBeenCalled();
    expect(textIn(t).join(' ')).not.toContain('imported');
  });

  it('says the picker is not available, rather than doing nothing visible', async () => {
    // `platform/pickImportFiles.ts`'s own reasoning for the sentinel: a row that silently did
    // nothing is the dead-control shape §0.6 has recorded three times over, the same argument
    // `exportUnavailable`'s own test makes one section up.
    stubSettings();
    mockPick.mockResolvedValue('unavailable');
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    expect(textIn(t).join(' ')).toContain('No file picker is available on this device.');
    expect(mockImportFiles).not.toHaveBeenCalled();
  });

  it('says the import could not complete, rather than waiting forever', async () => {
    // `platform/pickImportFiles.ts` deliberately REJECTS rather than resolving `'unavailable'`
    // when a chosen file's bytes fail to read (an iCloud download stalling, a permissions
    // problem) — its own docblock argues for that at length, and its own test file
    // ("still rejects when a chosen file cannot be read...") locks it in. Before this test,
    // `runImport` had no `catch`: `importing` still came back down through its `finally`, so
    // the row looked pressable again, and nothing said that nothing had been written.
    stubSettings();
    mockPick.mockRejectedValue(new Error('disk full'));
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(ringsIn(actRow(t, 'Import dives'))).toBe(0);
    expect(said).toContain('Couldn’t complete the import, so nothing was written. Try again.');
    expect(mockImportFiles).not.toHaveBeenCalled();
  });

  it('hands the write everything the picker returned, unchanged', async () => {
    stubSettings();
    const picked = [{ name: 'a.json', bytes: new Uint8Array([1, 2, 3]) }];
    mockPick.mockResolvedValue(picked);
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    expect(mockImportFiles).toHaveBeenCalledWith(db, picked);
  });

  it('reports all three counts, since a diver needs to know which happened', async () => {
    stubSettings();
    mockPick.mockResolvedValue([{ name: 'a.json', bytes: new Uint8Array() }]);
    mockImportFiles.mockResolvedValue({
      imported: 12,
      alreadyThere: 2,
      failed: [{ name: 'junk.json', reason: 'unrecognised' }],
    } satisfies ImportOutcome);
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(said).toContain('12');
    expect(said).toContain('2');
    expect(said).toContain('junk.json');
  });

  it('tells a fixable mistake apart from a damaged file and a failed save', async () => {
    stubSettings();
    mockPick.mockResolvedValue([{ name: 'a', bytes: new Uint8Array() }]);
    mockImportFiles.mockResolvedValue({
      imported: 0,
      alreadyThere: 0,
      failed: [
        { name: 'wrong-format.gpx', reason: 'unrecognised' },
        { name: 'corrupt.json', reason: 'unreadable' },
        { name: 'no-space.json', reason: 'unwritable' },
      ],
    } satisfies ImportOutcome);
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(said).toContain("Couldn't recognise: wrong-format.gpx");
    expect(said).toContain("Couldn't read: corrupt.json");
    expect(said).toContain("Couldn't save: no-space.json");
  });

  it('clears the last message as soon as the next attempt starts', async () => {
    // The location row's own rule: a sentence stands for as long as it is still true and no
    // longer.
    stubSettings();
    mockPick.mockResolvedValue('unavailable');
    const t = await render(<SettingsScreen />);
    await pressRow(t, 'Import dives');
    expect(textIn(t).join(' ')).toContain('No file picker is available on this device.');

    let release: ((value: 'cancelled') => void) | null = null;
    mockPick.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    await pressRow(t, 'Import dives');

    expect(textIn(t).join(' ')).not.toContain('No file picker is available on this device.');

    await act(async () => {
      release?.('cancelled');
    });
  });

  /**
   * **Documents the intended, visible behaviour — and does not prove `runImport`'s own
   * `if (importing) return;` guard.** `pressRow` awaits each press through its own `act()`, so
   * a render lands between the two: by the second one, `disabled={importing}` on the row has
   * *already* refused the press before `runImport` is ever called, which is why `mockPick`
   * below stays at one even with the guard deleted. Proving the guard itself needs the shape
   * `AccountScreen.test.tsx`'s "sends one request for a double tap" spells out and uses
   * (`doubleTap`): both presses with no render between them, so the second reaches a control
   * still reporting itself enabled — and even then, a `useState` guard (unlike that test's
   * `busyRef`) would not turn it away, because `importing` inside `runImport` is read from the
   * closure the last render captured, the same closure both presses would share, not a mutable
   * cell one press's own call could update before the other reads it. This screen's guard is
   * `runExport`'s own kind: defensive consistency with every other busy flag here, not a
   * load-bearing lock — and this test is about the row a diver actually sees, not about which
   * mechanism kept `mockPick` at one.
   */
  it('says it is importing, and ignores a second press until it is done', async () => {
    stubSettings();
    let release: ((value: 'cancelled') => void) | null = null;
    mockPick.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    const t = await render(<SettingsScreen />);

    await pressRow(t, 'Import dives');
    expect(ringsIn(actRow(t, 'Import dives'))).toBe(1);

    // A second press while one is in flight, separately awaited so a render lands between the
    // two — the shape a diver's own double-tap takes once the row has repainted as disabled.
    await pressRow(t, 'Import dives');
    expect(mockPick).toHaveBeenCalledTimes(1);

    await act(async () => {
      release?.('cancelled');
    });
    expect(ringsIn(actRow(t, 'Import dives'))).toBe(0);
  });

  describe('in Czech', () => {
    beforeEach(() => {
      setActiveLanguage('cs');
    });
    afterEach(async () => {
      await cleanup();
      setActiveLanguage('en');
    });

    it('names the section, the row and every format in Czech, without writing Ponor next to ponory', async () => {
      stubSettings();
      const t = await render(<SettingsScreen />);
      const text = textIn(t).join(' ');
      expect(text).toContain('Import dat');
      expect(text).toContain('Importovat ponory');
      expect(text).toContain('Aplikace umí přečíst');
      // M3n's rule, checked rather than assumed — `locationGrantedNote`'s own collision, one
      // word narrower: this section's row already says "ponory", so the caption must not say
      // "Ponor umí přečíst" beside it.
      expect(text).not.toContain('Ponor umí přečíst');
    });

    it('tells the three failure reasons apart in Czech too', async () => {
      stubSettings();
      mockPick.mockResolvedValue([{ name: 'a', bytes: new Uint8Array() }]);
      mockImportFiles.mockResolvedValue({
        imported: 0,
        alreadyThere: 0,
        failed: [
          { name: 'wrong-format.gpx', reason: 'unrecognised' },
          { name: 'corrupt.json', reason: 'unreadable' },
          { name: 'no-space.json', reason: 'unwritable' },
        ],
      } satisfies ImportOutcome);
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Importovat ponory');

      const said = textIn(t).join(' ');
      expect(said).toContain('Nepodařilo se rozpoznat: wrong-format.gpx');
      expect(said).toContain('Nepodařilo se přečíst: corrupt.json');
      expect(said).toContain('Nepodařilo se uložit: no-space.json');
    });

    it('says how many were already logged without a verb that would need to agree with the count', async () => {
      // §0.5: "bylo" agrees only with a count of 0 or 5+ — for 1 it would need "byl", for 2–4
      // "byly". A partial re-import (a few dives already logged) is the mainline case this
      // feature exists to handle gracefully, so 1 is the count most likely to be seen and the
      // one the old finite verb got wrong. The fix drops the verb rather than picking one that
      // depends on the count.
      stubSettings();
      mockPick.mockResolvedValue([{ name: 'a.json', bytes: new Uint8Array() }]);
      mockImportFiles.mockResolvedValue({
        imported: 4,
        alreadyThere: 1,
        failed: [],
      } satisfies ImportOutcome);
      const t = await render(<SettingsScreen />);

      await pressRow(t, 'Importovat ponory');

      expect(textIn(t).join(' ')).toContain('Naimportováno 4, 1 už ve vašem deníku.');
    });
  });
});

/**
 * **M3n — two rows that were reading as part of the section above them.**
 *
 * The treatments here are right and §0.6 owns them: `clusterLabel` at 11.5 muted is the one
 * group-header treatment everywhere in the app, and the chip rows correctly reuse the form's
 * field row. What was wrong is structural. *Location access* rendered after the section
 * above it with no header of its own, so the location row read as something to do with that
 * section. *Account & sync* sat under `CERTIFICATIONS` the same way.
 *
 * Asserted by ORDER rather than by presence: a header that exists but renders after the row it
 * heads is the same defect with an extra line, and only the sequence can tell those apart.
 */
describe('the sections a row belongs to', () => {
  /** Where each line sits in the rendered order. `indexOf` returns -1 for a line the screen
   * never drew, which fails the comparisons below rather than passing them vacuously — so a
   * heading that is missing entirely reads as the same failure as one in the wrong place. */
  const orderOf = (lines: string[], ...needles: string[]): number[] => needles.map((n) => lines.indexOf(n));

  it('heads the location row with its own section rather than leaving it under the settings', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);

    const [divesBefore = -1, location = -1, locationRow = -1] = orderOf(lines, 'Dives before Ponor', 'Location', 'Location access');
    expect(location).toBeGreaterThan(divesBefore);
    expect(locationRow).toBeGreaterThan(location);
  });

  it('heads the account row with its own section rather than leaving it under the certifications', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);

    const [certifications = -1, account = -1, accountRow = -1] = orderOf(lines, 'Certifications', 'Account', 'Account & sync');
    expect(account).toBeGreaterThan(certifications);
    expect(accountRow).toBeGreaterThan(account);
  });

  // Task 7's import row (M3o) follows this pattern from the day it shipped rather than being
  // fixed into it afterwards, the way the two rows above were — the assertion is the same one:
  // a section only reads as its own if the row it heads renders after it, not under the one
  // before.
  it('heads the import row with its own section rather than leaving it under data export', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);

    const [dataExport = -1, dataImport = -1, importRow = -1] = orderOf(
      lines,
      'Data export',
      'Data import',
      'Import dives',
    );
    expect(dataImport).toBeGreaterThan(dataExport);
    expect(importRow).toBeGreaterThan(dataImport);
  });
});

// Settings' Help (#57, §6.7): one row, the support address, after Data import and before Delete.
describe('help', () => {
  it('sits after Data import and before Delete', async () => {
    stubSettings();
    stubSession();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);
    const [dataImport = -1, help = -1, contact = -1, del = -1] = [
      'Data import',
      'Help',
      'Contact us',
      'Delete',
    ].map((n) => lines.indexOf(n));
    expect(help).toBeGreaterThan(dataImport);
    expect(contact).toBeGreaterThan(help);
    expect(del).toBeGreaterThan(contact);
    expect(lines).toContain('Questions, problems, or something in the catalogue that shouldn’t be there.');
  });

  it('is the last section for a guest', async () => {
    stubSettings();
    stubSession({ session: null });
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);
    expect(lines.indexOf('Help')).toBeGreaterThan(lines.indexOf('Data import'));
    expect(lines).not.toContain('Delete');
    expect(lines.indexOf('Contact us')).toBeGreaterThan(lines.indexOf('Help'));
  });

  it('shows the address and opens a mail to it', async () => {
    stubSettings();
    stubSession({ session: null });
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('support@ponor.app');
    await pressRow(t, 'Contact us, support@ponor.app');
    expect(openContactUrl).toHaveBeenCalledWith('mailto:support@ponor.app');
  });
});

// ---------------------------------------------------------------------------------------
// #5: what a press does (marks) and acts as pills
// ---------------------------------------------------------------------------------------

type Queryable = { queryAll: (p: (n: any) => boolean) => any[] };

function marksIn(node: Queryable, testID: string) {
  return node.queryAll((n) => n.props?.testID === testID);
}

/** The turning rings inside a control (#153): an act on its way shows on the control that was pressed. */
const ringsIn = (node: Queryable): number => marksIn(node, 'busy-ring').length;

function flat(style: unknown): Record<string, any> {
  return Object.assign({}, ...[style].flat(5).filter(Boolean));
}

const ACT_LABELS = [
  'Add a certification',
  'Add an item',
  'Export as CSV',
  'Export as JSON',
  'Import dives',
  'Start over',
  'Delete account',
];

function actRow(t: RenderResult, label: string) {
  const node = findRow(t, label);
  if (!node) throw new Error(`no "${label}" control`);
  return node;
}

describe('what a press does, and the acts as pills (#5)', () => {
  it('ends Location access in ↗', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const node = t.root!.queryAll((n) => String(n.props?.accessibilityLabel ?? '').startsWith('Location access'))[0]!;
    expect(marksIn(node, 'row-mark-out')).toHaveLength(1);
    expect(marksIn(node, 'row-mark-page')).toHaveLength(0);
  });

  // #57's Help row opens the mail app: it leaves Ponor, so it ends in ↗ as Location access does,
  // the address and the mark one trailing group so the mark stands after the value.
  it('ends Contact us in ↗, after the address', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    const node = t.root!.queryAll((n) => n.props?.accessibilityLabel === 'Contact us, support@ponor.app')[0]!;
    const [mark] = marksIn(node, 'row-mark-out');
    expect(marksIn(node, 'row-mark-out')).toHaveLength(1);
    expect(marksIn(node, 'row-mark-page')).toHaveLength(0);
    const group = mark.parent;
    expect(group.props.style).toBe(makeStyles('light').settingsValueEnd);
    expect(group.children[group.children.length - 1]).toBe(mark);
    expect(group.queryAll((n: any) => n.type === 'Text').map((n: any) => n.props.children)).toEqual(['support@ponor.app']);
  });

  it('ends each certification, each gear item (live and retired) and Account & sync in ›', async () => {
    const live = gearItem({ name: 'My mask', type: 'mask' });
    const old = gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' });
    stubSettings({ certifications: [certification()], gear: [live, old] });
    const t = await render(<SettingsScreen />);
    await act(async () => {
      fireEvent.press(gearButton(t, 'Retired · 1'));
    });
    for (const label of ['Edit certification PADI Rescue Diver', 'Edit My mask', 'Edit Old mask', 'Open account & sync']) {
      expect(`${label}: ${String(marksIn(gearButton(t, label), 'row-mark-page').length)}`).toBe(`${label}: 1`);
    }
  });

  it('centres the › on the row, as its last child', async () => {
    const live = gearItem({ name: 'My mask', type: 'mask' });
    stubSettings({ certifications: [certification()], gear: [live] });
    const t = await render(<SettingsScreen />);
    const styles = makeStyles('light');
    for (const label of ['Edit certification PADI Rescue Diver', 'Edit My mask']) {
      const [mark] = marksIn(gearButton(t, label), 'row-mark-page');
      // A row whose own gap spaces its children (the gear row) holds the mark in the wrapper that
      // takes that gap back, so it stands 10 after the words (#5); the wrapper is the last child.
      const last = [mark.parent.props.style].flat(5).includes(styles.rowMarkAfterGap) ? mark.parent : mark;
      const row = last.parent;
      expect(`${label}: ${String(flat(row.props.style).alignItems)}`).toBe(`${label}: center`);
      expect(`${label}: ${String(flat(row.props.style).flexDirection)}`).toBe(`${label}: row`);
      expect(`${label}: ${String(row.children[row.children.length - 1] === last)}`).toBe(`${label}: true`);
      // Not the detail row's box, which assumes that row's 12 pt padding.
      expect([mark.props.style].flat(5)).not.toContain(styles.detailRowMark);
    }
  });

  it('draws the acts as pills', async () => {
    stubSettings({ certifications: [certification()] });
    stubSession();
    const t = await render(<SettingsScreen />);
    const styles = makeStyles('light');
    for (const label of ACT_LABELS) {
      // `actRow` throws, naming the label, when there is no such control.
      const button = actRow(t, label);
      const shape = button.queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape));
      expect(`${label}: ${String(shape.length)}`).toBe(`${label}: 1`);
      expect(flat(shape[0]!.props.style).borderWidth).toBe(1);
      expect(flat(button.props.style).minHeight).toBe(48);
      const marks = marksIn(button, 'row-mark-page').length + marksIn(button, 'row-mark-out').length;
      expect(`${label}: ${String(marks)}`).toBe(`${label}: 0`);
    }
  });

  it('announces the add pills without the plus', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(t.getByRole('button', { name: 'Add a certification' })).toBeTruthy();
    expect(t.getByRole('button', { name: 'Add an item' })).toBeTruthy();
    expect(textIn(t)).toContain('+ Add a certification');
    expect(textIn(t)).toContain('+ Add an item');
  });

  it('mutes the words of the two that destroy', async () => {
    stubSettings();
    stubSession();
    const t = await render(<SettingsScreen />);
    const styles = makeStyles('light');
    const labelOf = (label: string) => actRow(t, label).queryAll((n: any) => n.type === 'Text')[0]!.props.style;
    expect(labelOf('Start over')).toBe(styles.outlinePillLabelQuiet);
    expect(labelOf('Delete account')).toBe(styles.outlinePillLabelQuiet);
    expect(labelOf('Export as CSV')).toBe(styles.outlinePillLabelBoxed);
    expect(styles.outlinePillLabelQuiet.color).toBe(themeFor('light').fgMuted);
    expect(styles.outlinePillLabelBoxed.color).toBe(themeFor('light').fg);
  });

  // #153: an act on its way shows on the pill that was pressed. It keeps its word at full ink and
  // gains the ring; every other act's pill dims and takes no press. Until then a word stood after the
  // pill, which in Czech pushed the second export pill onto a line of its own and back.
  describe('an act on its way', () => {
    const never = () => new Promise<never>(() => undefined);
    const ACTS: { label: string; hold(): void; press(t: RenderResult): Promise<void> }[] = [
      { label: 'Export as CSV', hold: () => mockShareTextFile.mockImplementation(never), press: (t) => pressRow(t, 'Export as CSV') },
      { label: 'Export as JSON', hold: () => mockShareTextFile.mockImplementation(never), press: (t) => pressRow(t, 'Export as JSON') },
      { label: 'Import dives', hold: () => mockPick.mockImplementation(never), press: (t) => pressRow(t, 'Import dives') },
      {
        label: 'Start over',
        hold: () => mockStartOver.mockImplementation(never),
        press: async (t) => {
          await pressRow(t, 'Start over');
          await confirmTheDialog();
        },
      },
      {
        label: 'Delete account',
        hold: () => mockDeleteAccount.mockImplementation(never),
        press: async (t) => {
          await pressRow(t, 'Delete account');
          await confirmTheDialog();
        },
      },
    ];

    it.each(ACTS)('$label: the ring in its pill alone, the other acts dimmed', async ({ label, hold, press }) => {
      stubSettings();
      stubSession();
      hold();
      const t = await render(<SettingsScreen />);
      const said = textIn(t);
      expect(ringsIn(t.root! as unknown as Queryable)).toBe(0);
      await press(t);

      const styles = makeStyles('light');
      const pillOf = (act: string) => actRow(t, act).queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape))[0]!;
      for (const act of ACT_LABELS) {
        const own = act === label;
        expect([act, ringsIn(actRow(t, act)), actRow(t, act).props.accessibilityState]).toEqual([act, own ? 1 : 0, { disabled: true, busy: own }]);
        // The whole pill dims, whatever its words are; the one whose act it is does not.
        expect([act, [pillOf(act).props.style].flat(5).includes(styles.outlinePillDisabled)]).toEqual([act, !own]);
      }
      expect(ringsIn(t.root! as unknown as Queryable)).toBe(1);
      // Its row gives the ring the room it kept for it; the rows whose pills are still keep theirs, so
      // nothing under any of them moves.
      const keeps = (act: string) => [actRow(t, act).parent!.props.style].flat(5).includes(styles.pillRowRingRoom);
      const rowOf = (act: string) => (act.startsWith('Export') ? 'export' : act === 'Import dives' ? 'import' : 'destroy');
      for (const act of ACTS) expect([act.label, keeps(act.label)]).toEqual([act.label, rowOf(act.label) !== rowOf(label)]);
      // No word comes or goes: the pills' own are what the screen says.
      expect(textIn(t)).toEqual(said);
    });

    it('takes the ring away when an act fails, and says why', async () => {
      stubSettings();
      stubSession();
      mockReadExportSource.mockRejectedValue(new Error('unreadable'));
      mockStartOver.mockResolvedValue({ ok: false, message: 'Couldn’t start over.' } as StartOverOutcome);
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Export as CSV');
      expect(textIn(t)).toContain('Couldn’t prepare that export, so nothing was written. Try again.');
      await pressRow(t, 'Start over');
      await confirmTheDialog();
      expect(textIn(t)).toContain('Couldn’t start over.');
      expect(ringsIn(t.root! as unknown as Queryable)).toBe(0);
      for (const act of ACT_LABELS) expect([act, actRow(t, act).props.accessibilityState.disabled]).toEqual([act, false]);
    });

    // The last import's outcome is about the last import: gone while the next one runs, and a picker
    // the diver backed out of leaves nothing said.
    it('clears what the last import said when the next one starts', async () => {
      stubSettings();
      mockPick.mockRejectedValueOnce(new Error('disk full'));
      const t = await render(<SettingsScreen />);
      await pressRow(t, 'Import dives');
      const failed = 'Couldn’t complete the import, so nothing was written. Try again.';
      expect(textIn(t)).toContain(failed);

      let release: ((value: 'cancelled') => void) | null = null;
      mockPick.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
      await pressRow(t, 'Import dives');
      expect(textIn(t)).not.toContain(failed);
      expect(ringsIn(actRow(t, 'Import dives'))).toBe(1);
      await act(async () => release?.('cancelled'));
      expect(ringsIn(actRow(t, 'Import dives'))).toBe(0);
      expect(textIn(t)).not.toContain(failed);
    });
  });

  it('says buttons in the delete caption', () => {
    expect(t0('settings.destructiveNote')).toContain('the two buttons above hand you a copy');
    setActiveLanguage('cs');
    try {
      expect(t0('settings.destructiveNote')).toContain('dvě tlačítka nad tímto');
    } finally {
      setActiveLanguage('en');
    }
  });

  it('wraps the Czech export pills rather than clipping them', async () => {
    setActiveLanguage('cs');
    try {
      stubSettings();
      const t = await render(<SettingsScreen />);
      const styles = makeStyles('light');
      const csv = t.root!.queryAll((n) => n.props?.accessibilityLabel === t0('settings.exportCsv'))[0]!;
      const json = t.root!.queryAll((n) => n.props?.accessibilityLabel === t0('settings.exportJson'))[0]!;
      expect(csv.parent).toBe(json.parent);
      expect([csv.parent!.props.style].flat()).toContain(styles.pillRow);
      expect(styles.pillRow.flexWrap).toBe('wrap');
    } finally {
      cleanup();
      setActiveLanguage('en');
    }
  });
});

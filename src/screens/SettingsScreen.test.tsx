// The package's own official Jest mock — this screen calls useSafeAreaInsets() for its
// root's top clearance (`screenTopInset`, theme/styles.ts), gets a real SafeAreaProvider for
// free from expo-router's root layout in the app, and has none when rendered bare here.
// Imported first, and named `mock...`, for the babel-plugin-jest-hoist reason
// DiveFormScreen.test.tsx records: a jest.mock() factory may only close over out-of-scope
// identifiers starting with `mock`/`require`, and every jest.mock() call is hoisted above
// every import regardless. Left on the mock's own zero insets by every test in this file
// except the bottom-inset one, which supplies a real `SafeAreaProvider` on purpose: this screen's
// scroll runs to the bottom of the display and spends the device's bottom inset there (M1h), and
// a zero-inset render cannot tell a screen that asks the device from one that never does.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { offersAccount } from '../cloud/accountOffer';
import { isAdmin } from '../cloud/admin';
import { useAuthSession } from '../cloud/useAuthSession';
import { useCertifications } from '../db/useCertifications';
import { useGearItems } from '../db/useGearItems';
import { useLanguagePreferenceRead } from '../db/useLanguage';
import { useUnitSystemRead } from '../db/useUnitSystem';
import { type Certification, type GearItem } from '../domain/types';
import { setActiveLanguage, type LanguagePreference } from '../i18n';
import { makeStyles, screenBottomInset } from '../theme/styles';
import SettingsScreen from './SettingsScreen';

// The live reads, mocked per module exactly as DivesScreen.test.tsx mocks `useDives` and
// `useUnitSystem`, and for the same reason: they are database reads, and this screen must be
// renderable in either unit system, and against any stored count, without one.
//
// `mockImplementation` on every stub below, never `mockReturnValue` — the fiction of a
// referentially stable hook result is what let this repo ship a screen that looped
// infinitely on mount behind 537 green tests (stubDives, DiveFormScreen.test.tsx). The units and
// the language return primitives, which cannot have that problem, but the discipline is the
// file's rather than the value's: a stub that models "one frozen answer forever" is the wrong
// shape to reach for at all, and this screen genuinely repaints when its reads change.
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../db/useUnitSystem', () => ({ useUnitSystemRead: jest.fn() }));
// §3's language preference (M3g), mocked per module for the reason the others are — it is a
// database read, and this screen must render against any of the three preferences without one.
jest.mock('../db/useLanguage', () => ({ useLanguagePreferenceRead: jest.fn() }));
// §3's certification wallet (M3b), whose count the hub says: mocked per module for the same
// reason — it is a database read, and this screen must render against any wallet, and against a
// read that failed, without one.
jest.mock('../db/useCertifications', () => ({ useCertifications: jest.fn() }));
// The gear list (#58), whose count of items in use the hub says: stubbed per case by `stubSettings`.
jest.mock('../db/useGearItems', () => ({ useGearItems: jest.fn() }));
jest.mock('../db/useProfileNames', () => ({ useProfileNames: jest.fn(() => ({ username: null, name: null, namePending: false })) }));
// Issue #24's offer is `offersAccount`'s to decide; a switch here, off unless a test turns it on,
// so a test sees the signed-in hub unless it asks for the guest's.
jest.mock('../cloud/accountOffer', () => ({ offersAccount: jest.fn(() => false) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
}));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
// #56: the admin's row. `ADMIN_AREA` is a platform constant (true on the web only), read here
// through a getter so a test can say which platform this is; `isAdmin` is the server's answer.
let mockAdminArea = false;
jest.mock('../platform/adminArea', () => ({
  get ADMIN_AREA() {
    return mockAdminArea;
  },
}));
jest.mock('../cloud/admin', () => ({ ...jest.requireActual('../cloud/admin'), isAdmin: jest.fn() }));

const mockUseUnitSystem = useUnitSystemRead as jest.Mock;
const mockUseLanguagePreference = useLanguagePreferenceRead as jest.Mock;
const mockUseCertifications = useCertifications as jest.Mock;
const mockUseGearItems = useGearItems as jest.Mock;
const mockPush = router.push as jest.Mock;
const mockUseAuthSession = useAuthSession as unknown as jest.Mock;
const mockOffersAccount = offersAccount as unknown as jest.Mock;

/**
 * `../cloud/supabase` behind a getter, so each test decides what this build's one `cloud` looks
 * like — `AccountScreen.test.tsx`'s own shape. The admin row's `isAdmin` reads it, and a build
 * with no backend has no admin to ask (`cloud/admin.ts`).
 */
let mockCloud: unknown = { configured: true, client: { itIsTheFakeClient: true } };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const CLIENT = { itIsTheFakeClient: true };
const SESSION = { access_token: 'fake', user: { id: 'u1', email: 'ales@example.com' } };

/** The one live session read this screen makes. `mockImplementation`, never
 * `mockReturnValue` — this file's own discipline, and the session genuinely arrives late. */
function stubSession({
  session = SESSION as unknown,
  resolved = true,
}: { session?: unknown; resolved?: boolean } = {}) {
  mockUseAuthSession.mockImplementation(() => ({ session, resolved }));
}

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
  certifications = [],
  certificationsError,
  certificationsResolved = true,
  language = 'system',
  gear = [],
  gearError,
  gearResolved = true,
  unitsResolved = true,
  languageResolved = true,
}: {
  units?: string;
  certifications?: Certification[];
  certificationsError?: Error;
  certificationsResolved?: boolean;
  language?: LanguagePreference;
  gear?: GearItem[];
  gearError?: Error;
  gearResolved?: boolean;
  unitsResolved?: boolean;
  languageResolved?: boolean;
} = {}) {
  // The two preference reads default to *answered*, as the other reads here do (#163: the row says
  // them only once both have).
  mockUseUnitSystem.mockImplementation(() => ({ units, resolved: unitsResolved }));
  // Defaults to `'system'` — the state a diver who has never opened this row is in, and what
  // `readLanguage` degrades an absent row to (db/settings.ts).
  mockUseLanguagePreference.mockImplementation(() => ({ language, resolved: languageResolved }));
  // The certification and gear reads default to *answered* — the state most cases are about.
  // A fresh array per call, for the reason `stubDives` (DiveFormScreen.test.tsx) records: the real hook builds its
  // list with `rows.map(...).sort(...)`, so a stub handing back one referentially-stable array
  // for ever would model a contract it does not have.
  mockUseCertifications.mockImplementation(() => ({
    certifications: [...certifications],
    error: certificationsError,
    resolved: certificationsResolved,
  }));
  mockUseGearItems.mockImplementation(() => ({ items: [...gear], error: gearError, resolved: gearResolved }));
}

beforeEach(() => {
  mockCloud = { configured: true, client: CLIENT };
  // Signed out by default, which is the state most of this file is about.
  stubSession({ session: null });
});

afterEach(() => {
  mockUseUnitSystem.mockReset();
  mockUseLanguagePreference.mockReset();
  mockUseCertifications.mockReset();
  mockUseGearItems.mockReset();
  mockPush.mockReset();
  mockUseAuthSession.mockReset();
  // Spies only — `jest.spyOn`'s `AppState` stub above. The module mocks are not spies and are
  // reset by name, as this file has always done.
  jest.restoreAllMocks();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}


function controlLabels(t: RenderResult): string[] {
  return buttonLabels(t);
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

// ---------------------------------------------------------------------------------------
// The hub (#163): its rows, their order and their groups
// ---------------------------------------------------------------------------------------

/** The hub's rows in the order they draw, and the group (the `View` a row stands in) each belongs to. */
function rowsAndGroups(t: RenderResult) {
  const rows = (t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formField)) : []).map(
    (n) => ({ label: String(n.props?.accessibilityLabel ?? ''), group: n.parent }),
  );
  // One entry per distinct group, in order; the rows each holds.
  const groups: { node: unknown; labels: string[] }[] = [];
  for (const { label, group } of rows) {
    const last = groups[groups.length - 1];
    if (last && last.node === group) last.labels.push(label);
    else groups.push({ node: group, labels: [label] });
  }
  return groups.map((g) => g.labels);
}

// §0.6, and the reason the hub borrows the form's components rather than restating them: every row
// is the form's own `formField` row, and the groups are separated by this scroll's own gap, so no
// heading is drawn (a heading over a group of two would be the labels written twice). The list is
// the whole inventory of what the hub can be pressed on, and it grows by a page arriving, never by
// being loosened — a delete or an act added here would land in it. The acts (add, export, import,
// delete) are the pages'.
describe('the hub', () => {
  it('lists its rows in four groups, in this order, with no heading', async () => {
    stubSettings({ certifications: [certification()], gear: [gearItem()] });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(rowsAndGroups(t)).toEqual([
      ['Open account & data, ales@example.com'],
      ['Open certifications, 1', 'Open my gear, 1'],
      ['Open preferences, Metric · English'],
      ['Open about'],
    ]);
    // The whole text of the screen: its title and the rows' words, and not one heading over a group.
    expect(textIn(t)).toEqual([
      'Settings',
      'Account & data',
      'ales@example.com',
      'Certifications',
      '1',
      'My gear',
      '1',
      'Preferences',
      'Metric · English',
      'About',
    ]);
    // And nothing to press but the rows.
    expect(buttonLabels(t)).toEqual([
      'Open account & data, ales@example.com',
      'Open certifications, 1',
      'Open my gear, 1',
      'Open preferences, Metric · English',
      'Open about',
    ]);
  });

  it('keeps the same order for a guest, under the account card', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(rowsAndGroups(t)).toEqual([
      ['Open account & data, Not signed in'],
      ['Open certifications', 'Open my gear'],
      ['Open preferences, Metric · English'],
      ['Open about'],
    ]);
    expect(textIn(t).filter((line) => ['Account', 'Account & sync', 'Location', 'Help'].includes(line))).toEqual([]);
  });

  // Every row is one `formField`, the same grammar as the form (§0.6).
  it('uses the form’s own row grammar rather than inventing a third one', async () => {
    stubSettings({ certifications: [certification()] });
    const t = await render(<SettingsScreen />);
    const rows = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formField)) : [];
    expect(rows).toHaveLength(5);
  });

  // Settings draws no field label of its own, only rows that open pages, so a setting added here
  // without being classified (a setting belongs on Preferences) shows up as a label.
  it('draws no labelled setting of its own, only rows that open pages', async () => {
    stubSettings({ certifications: [certification()] });
    const t = await render(<SettingsScreen />);
    const labels = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFieldLabel)) : [];
    expect(labels).toEqual([]);
  });

  // §0.6's mark table (#5): a row that opens a page ends in ›, once each.
  it('ends every row in ›', async () => {
    stubSettings({ certifications: [certification()], gear: [gearItem()] });
    const t = await render(<SettingsScreen />);
    const marks = t.root ? t.root.queryAll((n) => n.props?.testID === 'row-mark-page') : [];
    expect(marks).toHaveLength(5);
  });
});

// Where a phone puts its own account: above every row, so a guest meets it on opening the screen
// rather than at the bottom of a long scroll (issue #24). One way in at a time — the card IS the
// way in for a guest.
describe('the account card', () => {
  afterEach(() => mockOffersAccount.mockReturnValue(false));

  it('opens with the account card for a guest, and not signed in', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    const lines = textIn(t);
    expect(lines.indexOf('Better with an account')).toBeGreaterThan(lines.indexOf('Settings'));
    expect(lines.indexOf('Better with an account')).toBeLessThan(lines.indexOf('Account & data'));
    expect(lines).toContain('Not signed in');
    // Pressed, it opens the account screen.
    const [button] = t.root
      ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button' && n.props?.accessibilityLabel === 'Sign in or create an account')
      : [];
    if (!button) throw new Error('SettingsScreen drew no offer button');
    await fireEvent.press(button);
    expect(mockPush).toHaveBeenCalledWith('/account');
  });

  // One session read per screen (review of PR #52): two subscriptions could disagree for a
  // moment, and this screen would draw the card for one and the address for the other.
  it('asks the offer rule of the one session read it already makes', async () => {
    const read = { session: null, resolved: true };
    mockUseAuthSession.mockReturnValue(read);
    stubSettings();
    await render(<SettingsScreen />);
    // The same object, not an equal one: a copy would be a read of its own in disguise.
    expect(mockOffersAccount.mock.calls.at(-1)?.[0]).toBe(read);
  });

  it('draws no card for anyone the rule does not call a guest', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).not.toContain('Better with an account');
  });
});

// A count that could not be read is never drawn as 0 — nor as the stale list it holds. Both lists
// carry an item, so dropping the error clause is what fails.
it('leaves a count out when the list could not be read', async () => {
  stubSettings({
    certifications: [certification()],
    certificationsError: new Error('no database'),
    gear: [gearItem()],
    gearError: new Error('no database'),
  });
  const t = await render(<SettingsScreen />);
  expect(findRow(t, 'Open certifications')).toBeDefined();
  expect(findRow(t, 'Open my gear')).toBeDefined();
  expect(textIn(t)).not.toContain('0');
  expect(textIn(t)).not.toContain('1');
});

// #56: the admin area's way in. Drawn for the admin, on the web, and for nobody else — and last.
describe('the Admin row', () => {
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

  it('shows Admin last, to the admin alone', async () => {
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(adminRow(t).length).toBeGreaterThan(0));
    expect(buttonLabels(t).at(-1)).toBe('Open the admin area');
    expect(rowsAndGroups(t).at(-1)).toEqual(['Open the admin area']);
    // No value: the row has only its ›.
    expect(textIn(t).slice(-1)).toEqual(['Admin']);
    await pressRow(t, 'Open the admin area');
    expect(mockPush).toHaveBeenCalledWith('/admin');
  });

  it('shows nothing on a build with no admin area', async () => {
    mockAdminArea = false;
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() => expect(textIn(t)).toContain('About'));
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
});

// **The hub's scroll runs to the bottom of the display** and its content scrolls under the tab bar,
// so its last row clears what the device reports as obscured (M1h — `screenBottomInset`). Two
// devices, and the clearance required to follow both, exactly as the Dives list's own test does it:
// a constant — including a corrected constant — satisfies neither pair.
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

  // The rule: at least everything the device reports as obscured.
  expect(underTabBar).toBeGreaterThanOrEqual(83);
  // The floor still holds where the device reports nothing.
  expect(underNothing).toBeGreaterThanOrEqual(screenBottomInset(0));
  // ...and it tracks the device, which is the half no constant can do.
  expect(underTabBar).toBeGreaterThan(underNothing);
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

  it('says it all in Czech', async () => {
    stubSettings({ certifications: [certification()], gear: [gearItem()], language: 'cs' });
    stubSession({ session: null });
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toEqual([
      'Nastavení',
      'Účet a data',
      'Nepřihlášeno',
      'Certifikace',
      '1',
      'Moje výbava',
      '1',
      'Předvolby',
      'Metrické · Čeština',
      'O aplikaci',
    ]);
    expect(buttonLabels(t)).toEqual([
      'Otevřít účet a data, Nepřihlášeno',
      'Otevřít certifikace, 1',
      'Otevřít moji výbavu, 1',
      'Otevřít předvolby, Metrické · Čeština',
      'Otevřít informace o aplikaci',
    ]);
  });

  it('says Admin in Czech too', async () => {
    mockAdminArea = true;
    stubSession({ session: SESSION });
    (isAdmin as jest.Mock).mockResolvedValue(true);
    stubSettings();
    const t = await render(<SettingsScreen />);
    await waitFor(() =>
      expect(t.root?.queryAll((n) => n.props?.accessibilityLabel === 'Otevřít správu').length).toBeGreaterThan(0),
    );
    expect(textIn(t)).toContain('Správa');
    mockAdminArea = false;
    (isAdmin as jest.Mock).mockReset();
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
    expect(textIn(t)).toContain('Settings');
    expect(textIn(t)).toContain('Preferences');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Nastavení');
    expect(textIn(t)).toContain('Předvolby');
    expect(textIn(t)).not.toContain('Settings');
    expect(textIn(t)).not.toContain('Preferences');
  });
});

// The hub's *Preferences* row (#163): the four settings live on `PreferencesScreen`, and Settings says
// only which units and which language are in force.
describe('preferences', () => {
  it('opens Preferences from its row, which says the units and the language in force', async () => {
    stubSettings({ units: 'metric', language: 'system' });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('Metric · English');
    mockPush.mockClear();
    await pressRow(t, 'Open preferences, Metric · English');
    expect(mockPush).toHaveBeenCalledWith('/preferences');
  });

  it.each([
    ['metric', 'cs', 'Metric · Čeština'],
    ['imperial', 'en', 'Imperial · English'],
  ] as const)('says %s and %s as “%s”', async (units, language, value) => {
    stubSettings({ units, language });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain(value);
  });

  /**
   * **Nothing after the name until both reads have answered** (review of PR #201): before they had, the
   * row said *Metric* and the device's language — the stand-ins the reads degrade to — about a diver who
   * may have chosen otherwise. M1f's rule, as the *Account & data* row waits for the session read.
   */
  it.each([
    ['the units', { unitsResolved: false }],
    ['the language', { languageResolved: false }],
  ])('says nothing after its name while the read of %s has not answered', async (_label, unread) => {
    stubSettings({ units: 'imperial', language: 'cs', ...unread });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t).join(' ')).not.toContain('·');
    mockPush.mockClear();
    await pressRow(t, 'Open preferences');
    expect(mockPush).toHaveBeenCalledWith('/preferences');
  });

  // The value is words, not a figure: sans, where the counts beside it are mono.
  it('sets the words in sans, where a count is in mono', async () => {
    stubSettings({ certifications: [certification()] });
    stubSession();
    const t = await render(<SettingsScreen />);
    const styleOf = (text: string) => {
      const [node] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(text)) : [];
      if (!node) throw new Error(`SettingsScreen rendered no ${text} text`);
      return [node.props.style].flat(5);
    };
    expect(styleOf('Metric · English')).toContain(makeStyles('light').settingsLocationStatus);
    expect(styleOf('1')).toContain(makeStyles('light').settingsHelpAddress);
  });
});

// The hub's *Certifications* row (#163): the wallet's cards live on `CertificationsScreen`, and
// Settings says only how many there are.
describe('certifications', () => {
  it('opens Certifications from its row, which says how many cards there are', async () => {
    stubSettings({ certifications: [certification(), certification({ agency: 'SSI' })] });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('2');
    mockPush.mockClear();
    await pressRow(t, 'Open certifications, 2');
    expect(mockPush).toHaveBeenCalledWith('/certifications');
  });

  // A count that could not be read is never drawn as 0, and an empty wallet has no number to say.
  it.each([
    ['holds no card', { certifications: [] }],
    ['could not be read', { certifications: [certification()], certificationsError: new Error('no database') }],
    ['has not answered', { certifications: [certification()], certificationsResolved: false }],
  ])('shows no number while the wallet %s', async (_name, stub) => {
    stubSettings(stub);
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(findRow(t, 'Open certifications')).toBeDefined();
    expect(textIn(t)).not.toContain('0');
    expect(textIn(t)).not.toContain('1');
  });
});

// The hub's *My gear* row (#163): the rows, the fold and *+ Add an item* live on `GearScreen`, and
// Settings says only how many items are in use.
describe('my gear', () => {
  it('opens My gear from its row, which counts the items in use but not the retired', async () => {
    stubSettings({
      gear: [
        gearItem(),
        gearItem({ name: 'My mask', type: 'mask' }),
        gearItem({ name: 'Fins', type: 'fins' }),
        gearItem({ name: 'Old mask', type: 'mask', retiredAt: '2026-01-01T00:00:00.000Z' }),
      ],
    });
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('3');
    mockPush.mockClear();
    await pressRow(t, 'Open my gear, 3');
    expect(mockPush).toHaveBeenCalledWith('/gear');
  });

  // A count that could not be read is never drawn as 0, and no item in use has no number to say. The
  // error case holds a non-empty list, so that dropping the error clause is what fails it.
  it.each([
    ['holds nothing', { gear: [] }],
    ['holds only retired items', { gear: [gearItem({ retiredAt: '2026-01-01T00:00:00.000Z' })] }],
    ['could not be read', { gear: [gearItem()], gearError: new Error('no database') }],
    ['has not answered', { gear: [gearItem()], gearResolved: false }],
  ])('shows no number while the gear %s', async (_name, stub) => {
    stubSettings(stub);
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(findRow(t, 'Open my gear')).toBeDefined();
    expect(textIn(t)).not.toContain('0');
    expect(textIn(t)).not.toContain('1');
  });
});

// The hub's *Account & data* row (#163): export, import and the two acts that delete live on
// `AccountDataScreen`, and Settings says only who is signed in.
describe('account & data', () => {
  it('opens Account & data from its row, which says the address signed in, or Not signed in', async () => {
    stubSettings();
    stubSession({ session: null });
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('Not signed in');
    mockPush.mockClear();
    await pressRow(t, 'Open account & data, Not signed in');
    expect(mockPush).toHaveBeenCalledWith('/account-data');
    await cleanup();

    stubSession();
    const signedIn = await render(<SettingsScreen />);
    expect(textIn(signedIn)).toContain('ales@example.com');
    expect(textIn(signedIn)).not.toContain('Not signed in');
    mockPush.mockClear();
    await pressRow(signedIn, 'Open account & data, ales@example.com');
    expect(mockPush).toHaveBeenCalledWith('/account-data');
  });

  // The address is a figure and wears mono, as the counts beside it do; *Not signed in* is words.
  it('sets the address in mono and Not signed in in sans', async () => {
    stubSettings();
    stubSession();
    const t = await render(<SettingsScreen />);
    const styleOf = (text: string) => {
      const [node] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(text)) : [];
      if (!node) throw new Error(`SettingsScreen rendered no ${text} text`);
      return [node.props.style].flat(5);
    };
    expect(styleOf('ales@example.com')).toContain(makeStyles('light').settingsHelpAddress);
    await cleanup();
    stubSession({ session: null });
    const guest = await render(<SettingsScreen />);
    const [words] = guest.root ? guest.root.queryAll((n) => n.type === 'Text' && n.children.includes('Not signed in')) : [];
    expect([words?.props.style].flat(5)).toContain(makeStyles('light').settingsLocationStatus);
  });

  // #147: the row says the diver's name once they have given one, in sans; until then the address.
  it("says the diver's name once there is one, in sans", async () => {
    const names = jest.requireMock('../db/useProfileNames').useProfileNames as jest.Mock;
    names.mockImplementation(() => ({ username: 'jana.d', name: 'Jana Nováková', namePending: false }));
    stubSettings();
    stubSession();
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).toContain('Jana Nováková');
    expect(textIn(t)).not.toContain('ales@example.com');
    const [node] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('Jana Nováková')) : [];
    expect([node?.props.style].flat(5)).not.toContain(makeStyles('light').settingsHelpAddress);
    mockPush.mockClear();
    await pressRow(t, 'Open account & data, Jana Nováková');
    expect(mockPush).toHaveBeenCalledWith('/account-data');
    names.mockImplementation(() => ({ username: 'jana.d', name: null, namePending: false }));
  });

  // A screen must not say "not signed in" before anything has looked (M1f).
  it('says nothing while the session read has not answered', async () => {
    stubSettings();
    stubSession({ session: null, resolved: false });
    const t = await render(<SettingsScreen />);
    expect(textIn(t)).not.toContain('Not signed in');
    expect(findRow(t, 'Open account & data')).toBeDefined();
  });
});

// The hub's *About* row (#163): the page Help (#57) moved to is `AboutScreen`'s own suite.
describe('about', () => {
  it('opens About from its row', async () => {
    stubSettings();
    stubSession();
    const t = await render(<SettingsScreen />);
    mockPush.mockClear();
    await pressRow(t, 'Open about');
    expect(mockPush).toHaveBeenCalledWith('/about');
  });
});

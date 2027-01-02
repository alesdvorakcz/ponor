// The package's own official Jest mock, imported first and named `mock...` for the
// babel-plugin-jest-hoist reason the Settings tests record: this page asks the device for its
// insets, and has no SafeAreaProvider when rendered bare here.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { router, useIsFocused } from 'expo-router';
import { Alert, View } from 'react-native';

import {
  accountChanged,
  accountDeletedDeviceKept,
  deleteAccount,
  deleteAccountFailed,
  endSession,
  setNewPassword,
  signOutFailed,
  signOutUnavailable,
  startOver,
  unpushedChanges,
  type DeleteAccountOutcome,
  type SignOutOutcome,
  type StartOverOutcome,
} from '../cloud/auth';
import { authLinkState, setAuthLinkState } from '../cloud/authLinkState';
import { localLogbook } from '../cloud/localLogbook';
import { offersAccount } from '../cloud/accountOffer';
import { adoptionSentence, replacedSentence } from '../cloud/signInNotice';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession, type AuthSessionState } from '../cloud/useAuthSession';
import { readWholeLogbook } from '../cloud/wholeLogbook';
import { db } from '../db/client';
import { dismissExportNotice, exportReport, sayExport } from '../db/exportNotice';
import { PartOfLogbook, readExportSource } from '../db/exportSource';
import { importFiles, type ImportOutcome } from '../db/importDives';
import {
  dismissImportNotice,
  importNotice,
  importSaid,
  leaveImportNotice,
  logbookChanged,
} from '../db/importNotice';
import { forgetLogbookAct } from '../db/logbookAct';
import { useUnitSystem } from '../db/useUnitSystem';
import { type ExportSource } from '../domain/dataExport';
import { dive } from '../domain/diveFixture';
import { importerLabels } from '../domain/import/registry';
import { setActiveLanguage, t as t0 } from '../i18n';
import { pickImportFiles } from '../platform/pickImportFiles';
import { shareTextFile } from '../platform/shareFile';
import { themeFor } from '../theme/resolve';
import { makeStyles } from '../theme/styles';
import AccountDataScreen, {
  AccountDataPage,
  deleteAccountBody,
  deleteAccountTitle,
  signOutBody,
  signOutTitle,
  startOverBody,
  startOverTitle,
} from './AccountDataScreen';

// Account & data (#163): the page Settings' export, import and the two acts that delete moved to.
// Its tests moved with it from the Settings screen's suite, under their old names; the mocks are
// that suite's own, less what only Settings reads (the wallet, the gear, the language, the admin).
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
// The export is written in the diver's units: a database read, mocked per module as everywhere.
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn() }));
// Issue #24's offer is `offersAccount`'s to decide; a switch here, off unless a test turns it on.
jest.mock('../cloud/accountOffer', () => ({ offersAccount: jest.fn(() => false) }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn(), push: jest.fn() },
  // Whether another page covers this one (#216): not, unless a test says so.
  useIsFocused: jest.fn(() => true),
}));
// §8's data export (M3i). Two seams, and each is faked because each is something this screen
// hands work to rather than does: the read of the whole logbook, and handing the file over.
//
// `jest.requireActual` keeps `domain/dataExport.ts` REAL — this file asserts that the screen
// hands the share sheet the file that module builds, and a stubbed builder would leave it
// asserting against its own idea of what an export is. What the two native modules underneath
// do is `platform/shareFile.test.ts`'s question, and what the files contain is
// `domain/dataExport.test.ts`'s.
jest.mock('../cloud/wholeLogbook', () => ({ readWholeLogbook: jest.fn() }));
jest.mock('../db/exportSource', () => ({ ...jest.requireActual('../db/exportSource'), readExportSource: jest.fn() }));
jest.mock('../platform/shareFile', () => ({ shareTextFile: jest.fn(), SHARING_COVERS_THE_SCREEN: true }));
/**
 * §9's import (M3o — Task 7). Two seams faked for `shareTextFile`'s own reason above: the
 * native picker cannot run under Jest, and the write is a database call this screen hands off
 * rather than performs. `domain/import/registry.ts` is left REAL and unmocked on purpose — the
 * "names every format it can read" test below asserts the caption against the actual registry,
 * which is the whole point of generating it rather than typing a list.
 */
jest.mock('../platform/pickImportFiles', () => ({ pickImportFiles: jest.fn() }));
jest.mock('../db/importDives', () => ({ importFiles: jest.fn() }));
jest.mock('../hooks/useReviews', () => ({ useBlocks: jest.fn(() => ({ kind: 'loading', again: jest.fn() })) }));
jest.mock('../db/useProfileNames', () => ({ useProfileNames: jest.fn(() => ({ username: null, name: null, namePending: false })) }));
/**
 * §7.4's three destructive acts: the two Settings had (M3j), and since #163 sign-out, which came
 * from the account screen.
 *
 * **The three sequences are faked and every sentence is real** — `jest.requireActual` keeps the
 * module, so what is asserted below are the strings a diver reads rather than substrings
 * somebody retyped, and only the three functions that would reach a network (and, in one case,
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
  endSession: jest.fn(),
  setNewPassword: jest.fn(),
}));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));

const mockUseUnitSystem = useUnitSystem as jest.Mock;
const mockPush = router.push as jest.Mock;
const mockReadWholeLogbook = readWholeLogbook as jest.Mock;
const mockShareTextFile = shareTextFile as jest.Mock;
const mockReadPart = readExportSource as jest.Mock;
const mockIsFocused = useIsFocused as unknown as jest.Mock;
const mockPick = pickImportFiles as jest.Mock;
const mockImportFiles = importFiles as jest.Mock;
const mockStartOver = startOver as unknown as jest.Mock;
const mockDeleteAccount = deleteAccount as unknown as jest.Mock;
const mockEndSession = endSession as unknown as jest.Mock;
const mockSetNewPassword = setNewPassword as unknown as jest.Mock;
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

/** The one read the page makes besides the session: the units the export is written in. */
function stubUnits({ units = 'metric' }: { units?: string } = {}) {
  mockUseUnitSystem.mockImplementation(() => units);
}

beforeEach(() => {
  mockReadWholeLogbook.mockImplementation(() => Promise.resolve(exportSource()));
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
  // section is the only thing on this page that depends on there being an account.
  stubSession({ session: null });
  mockStartOver.mockImplementation(async (): Promise<StartOverOutcome> => ({ ok: true }));
  mockDeleteAccount.mockImplementation(
    async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 0, centresKept: 0 }),
  );
  mockEndSession.mockImplementation(async (): Promise<SignOutOutcome> => ({ ok: true }));
  mockSetNewPassword.mockImplementation(async () => ({ ok: true }));
  // What the last mail link did is module state (`cloud/authLinkState.ts`): nothing, unless a test
  // says otherwise.
  setAuthLinkState({ kind: 'idle' });
});

afterEach(() => {
  mockUseUnitSystem.mockReset();
  mockPush.mockReset();
  mockOffersAccount.mockReset();
  mockOffersAccount.mockImplementation(() => false);
  mockReadWholeLogbook.mockReset();
  mockShareTextFile.mockReset();
  mockPick.mockReset();
  mockImportFiles.mockReset();
  mockStartOver.mockReset();
  mockDeleteAccount.mockReset();
  mockEndSession.mockReset();
  mockSetNewPassword.mockReset();
  mockUseAuthSession.mockReset();
  // What an import left for the Dives list is module state (`db/importNotice.ts`), and so is the act
  // running (`db/logbookAct.ts`), which a test may hold on a promise that never settles.
  dismissImportNotice();
  dismissExportNotice();
  forgetLogbookAct();
  mockReadPart.mockReset();
  mockIsFocused.mockImplementation(() => true);
  jest.restoreAllMocks();
});

/**
 * What `readWholeLogbook` hands back, with only the fields a case cares about. The rows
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
  if (!node) throw new Error(`AccountDataScreen rendered no "${label}" row`);
  return node;
}

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

it('names gear in the three sentences that list what the logbook holds', () => {
  expect(t0('settings.exportContents')).toBe('Your dives, certifications, gear, and the sites and centres you added.');
  expect(t0('settings.startOverBody')).toContain('Every dive, certification and item of gear is deleted');
  expect(t0('settings.deleteAccountBody')).toContain('dives, certifications, gear');
});

// ---------------------------------------------------------------------------------------
// The page itself (#163): who it opens with
// ---------------------------------------------------------------------------------------

describe('the page', () => {
  it('is titled Account & data, and draws no heading of the same words', async () => {
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    expect(textIn(t).filter((line) => line === 'Account & data')).toHaveLength(1);
  });

  // A guest: the card where an account's own block will stand, then the two acts that need none.
  it('opens with the account card for a guest, then export and import, and no Delete', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubUnits();
    stubSession({ session: null });
    const t = await render(<AccountDataScreen />);
    const lines = textIn(t);
    expect(lines).toContain('Better with an account');
    expect(lines.indexOf('Better with an account')).toBeGreaterThan(lines.indexOf('Account & data'));
    expect(lines.indexOf('Better with an account')).toBeLessThan(lines.indexOf('Data export'));
    expect(lines.indexOf('Data export')).toBeLessThan(lines.indexOf('Data import'));
    expect(controlLabels(t)).toEqual(
      expect.arrayContaining(['Sign in or create an account', 'Export as CSV', 'Export as JSON', 'Import dives']),
    );
    expect(controlLabels(t)).not.toContain('Start over');
    expect(controlLabels(t)).not.toContain('Delete account');
    expect(lines).not.toContain('Delete');
  });

  it('opens the account screen from the card', async () => {
    mockOffersAccount.mockReturnValue(true);
    stubUnits();
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign in or create an account');
    expect(mockPush).toHaveBeenCalledWith('/account');
  });

  it('draws no card for a diver who has an account, and gives them the Delete section', async () => {
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    expect(textIn(t)).not.toContain('Better with an account');
    expect(textIn(t)).toContain('Delete');
    expect(controlLabels(t)).toEqual(
      expect.arrayContaining(['Export as CSV', 'Export as JSON', 'Import dives', 'Start over', 'Delete account']),
    );
  });

  // A successful deletion ends the session, which turns the page into a guest's: the farewell has
  // to outlive the controls that said it, and the card is what takes their place.
  it('keeps the notice of a deletion that ended the session on the page', async () => {
    mockDeleteAccount.mockImplementation(
      async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 2, centresKept: 0 }),
    );
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Delete account');
    await confirmTheDialog();
    expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');

    // The session goes, exactly as it does in the app, and the offer rule calls the diver a guest.
    mockOffersAccount.mockReturnValue(true);
    stubSession({ session: null });
    await act(async () => {
      await t.rerender(<AccountDataScreen />);
    });

    expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
    expect(textIn(t)).toContain('2 dive sites you added stay in the community catalogue.');
    expect(textIn(t)).toContain('Better with an account');
    expect(controlLabels(t)).not.toContain('Delete account');
  });

  /**
   * M1f's rule, as the account screen's own `!resolved` branch applies it: a page must not say who
   * is signed in, or offer an account, before anything has looked. And it waits **as a whole**
   * (#163): drawn ahead of the read, export and import were pushed down a frame later by the card
   * or the account's section arriving above them. So the title and the way back, then everything.
   */
  it('draws only its title and the way back until the session read has answered', async () => {
    // The offer rule as it is: a guest once the read has answered, and nobody before.
    mockOffersAccount.mockImplementation(({ session, resolved }) => resolved && session === null);
    stubUnits();

    for (const [who, session, appears] of [
      ['a guest', null, 'Better with an account'],
      ['a diver with an account', SESSION, 'Account'],
    ] as const) {
      stubSession({ session, resolved: false });
      const t = await render(<AccountDataScreen />);
      expect([who, textIn(t)]).toEqual([who, ['‹ Back', 'Account & data']]);
      expect([who, controlLabels(t)]).toEqual([who, ['Go back']]);

      stubSession({ session });
      await act(async () => {
        await t.rerender(<AccountDataScreen />);
      });
      expect([who, textIn(t)]).toEqual([who, expect.arrayContaining([appears, 'Data export', 'Data import'])]);
      expect([who, controlLabels(t)]).toEqual([who, expect.arrayContaining(['Export as CSV', 'Import dives'])]);
      await t.unmount();
    }
  });

  it('asks the offer rule of the one session read it already makes', async () => {
    const read = { session: null, resolved: true };
    mockUseAuthSession.mockReturnValue(read);
    stubUnits();
    await render(<AccountDataScreen />);
    // The same object, not an equal one: a copy would be a read of its own in disguise.
    expect(mockOffersAccount.mock.calls.at(-1)?.[0]).toBe(read);
  });

  it('is in Czech too', async () => {
    setActiveLanguage('cs');
    try {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      expect(textIn(t)).toContain('Účet a data');
      expect(textIn(t)).not.toContain('Account & data');
    } finally {
      await cleanup();
      setActiveLanguage('en');
    }
  });
});

// ---------------------------------------------------------------------------------------
// The account (#163): who is signed in, and the way out of it. These came from the account
// screen's suite with the code, under their old names; `AccountScreen.test.tsx` keeps what is
// still that screen's — the form, the link states, and `/account` landing here once signed in.
// ---------------------------------------------------------------------------------------

describe('signed in', () => {
  it('says who, and offers no form', async () => {
    stubUnits();
    stubSession();

    const t = await render(<AccountDataScreen />);

    expect(textIn(t).join(' ')).toContain('Signed in as');
    expect(textIn(t)).toContain('ales@example.com');
    expect(controlLabels(t)).toContain('Sign out');
    expect(t.root!.queryAll((n) => n.type === 'TextInput')).toHaveLength(0);
    // The account stands where a guest's card does: above the logbook's own acts.
    const labels = controlLabels(t);
    expect(labels.indexOf('Sign out')).toBeGreaterThan(-1);
    expect(labels.indexOf('Sign out')).toBeLessThan(labels.indexOf('Export as CSV'));
  });

  it('says what the account does for a diver who is signed in', async () => {
    stubUnits();
    stubSession();

    const t = await render(<AccountDataScreen />);

    expect(textIn(t)).toContain('Your dives back up to this account and sync to your other devices.');
  });

  // The page's grammar (#163): a heading kept sits inside the same `View` as its rows, so the
  // scroll's gap falls between sections and never between a heading and what it heads.
  it('heads the account with its own section, holding the row, the line and Sign out', async () => {
    stubUnits();
    stubSession();

    const t = await render(<AccountDataScreen />);

    const [heading] = t.root!.queryAll((n) => n.type === 'Text' && n.children.includes('Account'));
    expect(heading).toBeDefined();
    const section = heading!.parent!;
    const said = section.queryAll((n) => n.type === 'Text').flatMap((n) => n.children);
    expect(said).toEqual(expect.arrayContaining(['Signed in as', 'ales@example.com', t0('account.signedInSub')]));
    expect(section.queryAll((n) => n.props?.accessibilityLabel === 'Sign out')).not.toHaveLength(0);
  });

  /**
   * **A read row in the form's own geometry**, the hub row's address on its page: the address in
   * mono, as the hub sets it (`settingsHelpAddress`), on one line, beside the label while both fit
   * and on a line of its own under it when they do not, as a hub row's value (#163's large-text pass).
   */
  it('sets the address in mono on one line, under the label when it does not fit beside it', async () => {
    stubUnits();
    stubSession({ session: { ...SESSION, user: { id: 'u1', email: 'a.very.long.address.indeed@example.com' } } });

    const t = await render(<AccountDataScreen />);

    const styles = makeStyles('light');
    const [address] = t.root!.queryAll((n) => n.type === 'Text' && n.children.includes('a.very.long.address.indeed@example.com'));
    expect(address?.props.numberOfLines).toBe(1);
    expect([address?.props.style].flat()).toContain(styles.settingsHelpAddress);
    const [label] = t.root!.queryAll((n) => n.type === 'Text' && n.children.includes('Signed in as'));
    expect([label?.props.style].flat()).toContain(styles.formFieldLabel);
    // The row is the form's: a hairline row at the content inset, wrapping as a hub row does, so an
    // address that does not fit beside the label moves under it, at the trailing edge.
    expect([address?.parent?.props.style].flat()).toContain(styles.formFieldRow);
    expect(flat(address?.parent?.props.style).flexWrap).toBe('wrap');
    expect(flat(address?.props.style).marginLeft).toBe('auto');
    expect([address?.parent?.parent?.props.style].flat()).toContain(styles.formField);
  });

  /**
   * **A build with no backend says why there is no account here** (review of PR #201). The hub's row
   * says *Not signed in*, and the page it opens drew no card (`offersAccount` asks for a backend) and no
   * word about it, while the account screen that said why could no longer be reached from Settings. The
   * account's section says it, in the account screen's own words (`noBackendMessage`), and the logbook's
   * own acts stay under it.
   */
  it.each([
    [
      'missing',
      { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'] },
      'This build has no backend, so there is nothing to sign in to. Missing: EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
    ],
    [
      'refused',
      { configured: false, missing: [], cause: new Error('Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.') },
      'This build’s Supabase settings were refused: Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.',
    ],
  ])('says why there is no account in a build whose backend is %s', async (_label, cloud, said) => {
    mockCloud = cloud;
    stubUnits();
    stubSession({ session: null });
    const t = await render(<AccountDataScreen />);
    const lines = textIn(t);
    expect(lines).toContain('Account');
    expect(lines).toContain(said);
    expect(lines.indexOf(said)).toBeLessThan(lines.indexOf('Data export'));
    expect(controlLabels(t)).toEqual(expect.arrayContaining(['Export as CSV', 'Import dives']));
    expect(controlLabels(t)).not.toContain('Sign out');
  });

  it('says nothing about a backend in a build that has one', async () => {
    stubUnits();
    stubSession({ session: null });
    const t = await render(<AccountDataScreen />);
    expect(textIn(t).join(' ')).not.toContain('backend');
  });

  it('says nothing about an account to a guest, nor before the session read has answered', async () => {
    stubUnits();
    stubSession({ session: null });
    const guest = await render(<AccountDataScreen />);
    expect(textIn(guest)).not.toContain('Signed in as');
    expect(controlLabels(guest)).not.toContain('Sign out');
    await guest.unmount();

    stubSession({ session: null, resolved: false });
    const unread = await render(<AccountDataScreen />);
    expect(textIn(unread)).not.toContain('Signed in as');
    expect(controlLabels(unread)).not.toContain('Sign out');
  });

  /**
   * What a mail link just did, said once on arrival, as the account screen said it: the address is
   * confirmed and §7.4's count, whose logbook went to make room (#115), or the new password saved.
   * Statements, with nothing to dismiss.
   */
  it('says what a mail link did, with this phone’s dives and with a kept logbook', async () => {
    const JANA = { id: 'u0', email: 'jana@example.com' };
    stubUnits();
    stubSession();
    setAuthLinkState({ kind: 'signedIn', adopted: 3, replaced: JANA });
    const signedIn = await render(<AccountDataScreen />);
    expect(textIn(signedIn)).toEqual(
      expect.arrayContaining([t0('account.emailConfirmed'), replacedSentence(JANA), adoptionSentence(3)]),
    );
    await signedIn.unmount();

    setAuthLinkState({ kind: 'passwordChanged', replaced: JANA });
    const changed = await render(<AccountDataScreen />);
    expect(textIn(changed)).toEqual(expect.arrayContaining([t0('account.passwordChanged'), replacedSentence(JANA)]));
    expect(textIn(changed)).not.toContain(t0('account.emailConfirmed'));
    await changed.unmount();

    setAuthLinkState({ kind: 'idle' });
    const quiet = await render(<AccountDataScreen />);
    expect(textIn(quiet)).not.toContain(t0('account.emailConfirmed'));
    expect(textIn(quiet)).not.toContain(t0('account.passwordChanged'));
  });

  /**
   * **A password still to be set is set here too** (review of PR #201). Before #163 the hub's account
   * row opened the account screen, which asks for it while a reset link's sign-in waits for one; the row
   * opens this page now. A diver who left the form — ‹ Back, or a reload in a browser, where the record
   * of it survives — and came back through Settings found *Sign out* and no way to set it.
   */
  describe('with a new password still to set', () => {
    const newPasswordField = (t: RenderResult) =>
      t.root?.queryAll((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === 'New password')[0];

    beforeEach(() => {
      stubUnits();
      stubSession();
      setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: null });
    });

    it('asks for it, as the account screen does, with the way back', async () => {
      const t = await render(<AccountDataScreen />);
      expect(newPasswordField(t)).toBeDefined();
      expect(controlLabels(t)).toEqual(expect.arrayContaining(['Save password', 'Go back']));
      expect(controlLabels(t)).not.toContain('Sign out');
    });

    it('saves it, then is the page, saying the password is changed', async () => {
      const t = await render(<AccountDataScreen />);
      await act(async () => {
        fireEvent.changeText(newPasswordField(t)!, 'correct horse');
      });
      await pressRow(t, 'Save password');

      expect(mockSetNewPassword).toHaveBeenCalledWith(CLIENT, 'correct horse');
      expect(authLinkState()).toEqual({ kind: 'passwordChanged' });
      expect(newPasswordField(t)).toBeUndefined();
      expect(textIn(t)).toContain(t0('account.passwordChanged'));
      expect(controlLabels(t)).toContain('Sign out');
    });
  });
});

/**
 * §7.4's sign-out — "the one destructive action in v1", which is why the ordering and the
 * confirmation are tested rather than assumed.
 */
describe('signing out', () => {
  beforeEach(() => {
    stubUnits();
    stubSession();
  });

  /**
   * §10: "a destructive confirmation is OS chrome." §0.1 reserves colour for depth, so the weight
   * has to go into a dialog this app does not draw — the control itself is a bordered pill like
   * every act since #5, never anything louder.
   */
  it('asks first, through the platform’s own dialog, in the words §7.4 requires', async () => {
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Sign out');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0]?.[0]).toBe(signOutTitle());
    expect(alertSpy.mock.calls[0]?.[1]).toBe(signOutBody());
    // Both halves in one body: what goes, and that it comes back. A body naming only the loss
    // would be true and would leave a diver believing their logbook was gone for good.
    expect(signOutBody()).toContain('removed from this device');
    expect(signOutBody()).toContain('signing back in brings it back');
    expect(alertButtons().map((b) => b.style)).toEqual(['cancel', 'destructive']);
  });

  it('does nothing at all until the diver answers the dialog', async () => {
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Sign out');

    expect(mockEndSession).not.toHaveBeenCalled();
  });

  it('signs out through the app’s own seam once confirmed', async () => {
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');

    await confirmTheDialog();

    // By identity on both, for the reason `AccountScreen.test.tsx`'s sign-in call records at
    // length: a structural comparison here is satisfied by a copy of the seam, which is the one
    // thing that must not exist.
    expect(mockEndSession).toHaveBeenCalledTimes(1);
    const [client, seam] = mockEndSession.mock.calls[0] as unknown[];
    expect(client).toBe(CLIENT);
    expect(seam).toBe(localLogbook);
  });

  /**
   * The same synchronous guard as the two acts' that delete, on an act that destroys something.
   * It is written here as two calls to the dialog's own callback rather than as two presses,
   * because a press cannot reach it — the dialog is gone by then and the control is disabled.
   * That makes this the only way the ref on this path is defended at all, and without it the
   * line would be an untested claim.
   */
  it('erases and signs out once even if the confirmation fires twice', async () => {
    let settle: ((outcome: SignOutOutcome) => void) | undefined;
    mockEndSession.mockImplementation(
      () =>
        new Promise<SignOutOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');
    const destructive = alertButtons().find((b) => b.style === 'destructive');

    await act(async () => {
      destructive?.onPress?.();
      destructive?.onPress?.();
    });

    expect(mockEndSession).toHaveBeenCalledTimes(1);
    await act(async () => {
      settle?.({ ok: true });
    });
  });

  /**
   * A sign-out that could not be carried out says so. Until M2g this was the state every build
   * shipped in, because the wipe was unwired; now it is the state of a device whose push left
   * rows still owed (§7.4), which is rarer and more important — it is the case where wiping
   * would destroy them. §10 — "a local save failure is shown to the diver" — and a silent
   * refusal here would be a screen that swallowed the one destructive action in the app.
   */
  it('says so when the sign-out could not be carried out', async () => {
    mockEndSession.mockImplementation(async (): Promise<SignOutOutcome> => ({
      ok: false,
      message: signOutUnavailable(),
    }));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');

    await confirmTheDialog();

    expect(textIn(t)).toContain(signOutUnavailable());
  });

  /**
   * **A sign-out at sea IS a sign-out** (review of #163): supabase-js drops the local session before
   * it asks the server, and `endSession` still answers `signOutFailed()`. On the account screen the
   * notice unmounted with the session; this page stays mounted as a guest's, and a sign-in from its
   * card comes back to the same page. The refusal was about the session that ended, so it goes with
   * it — dropped, not merely hidden until the account's section is drawn again.
   */
  it('drops the refusal with the session it was about, so the next sign-in does not read it', async () => {
    mockEndSession.mockImplementation(async (): Promise<SignOutOutcome> => ({ ok: false, message: signOutFailed() }));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');
    await confirmTheDialog();
    expect(textIn(t)).toContain(signOutFailed());

    stubSession({ session: null });
    await act(async () => {
      await t.rerender(<AccountDataScreen />);
    });
    stubSession();
    await act(async () => {
      await t.rerender(<AccountDataScreen />);
    });

    expect(controlLabels(t)).toContain('Sign out');
    expect(textIn(t)).not.toContain(signOutFailed());
  });

  // The same when another account's session takes the place of the one the refusal was about, with
  // no moment of nobody between them (#186: an account can change midway).
  it('drops the refusal when another account takes the session’s place', async () => {
    mockEndSession.mockImplementation(async (): Promise<SignOutOutcome> => ({ ok: false, message: unpushedChanges() }));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');
    await confirmTheDialog();
    expect(textIn(t)).toContain(unpushedChanges());

    stubSession({ session: { ...SESSION, user: { id: 'u2', email: 'jana@example.com' } } });
    await act(async () => {
      await t.rerender(<AccountDataScreen />);
    });

    expect(textIn(t)).toContain('jana@example.com');
    expect(textIn(t)).not.toContain(unpushedChanges());
  });

  it('turns the ring in *Sign out* while the sign-out is on its way', async () => {
    let settle: ((outcome: SignOutOutcome) => void) | undefined;
    mockEndSession.mockImplementation(
      () =>
        new Promise<SignOutOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');

    await confirmTheDialog();

    expect(ringsIn(actRow(t, 'Sign out'))).toBe(1);
    expect(textIn(t)).toContain('Sign out');

    await act(async () => {
      settle?.({ ok: true });
    });
  });

  // A link's news is about the sign-in it made, and must not outlive the account it was about.
  it('forgets what the last link said once the diver signs out', async () => {
    setAuthLinkState({ kind: 'signedIn', adopted: 0, replaced: null });
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Sign out');

    await confirmTheDialog();

    expect(authLinkState()).toEqual({ kind: 'idle' });
  });

  /**
   * Sign-out is a bordered pill like every act on the page (#5) and **not** `action`'s fill, and
   * there is no footer here to put it in: §0.5 reserves the bottom third for a primary action, and
   * putting a destructive act there would make it the easiest thing on the screen to hit; the
   * platform's own dialog carries the weight. Its words are in ink — the pick-5-B acts that destroy
   * with muted words are *Start over* and *Delete account*; sign-out's logbook is on the server.
   */
  it('keeps sign-out out of any footer, a bordered pill whose words are in ink', async () => {
    const t = await render(<AccountDataScreen />);

    const styles = makeStyles('light');
    const button = actRow(t, 'Sign out');
    const shape = button.queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape));
    expect(shape).toHaveLength(1);
    expect(flat(shape[0]!.props.style).borderWidth).toBe(1);
    expect(button.queryAll((n: any) => n.type === 'Text')[0]!.props.style).toBe(styles.outlinePillLabelBoxed);
    expect(t.root!.queryAll((n) => [n.props?.style].flat(5).includes(styles.formFooter))).toHaveLength(0);
    expect(t.root!.queryAll((n) => [n.props?.style].flat(5).includes(styles.action))).toHaveLength(0);
  });

  describe('in Czech', () => {
    beforeEach(() => {
      setActiveLanguage('cs');
    });
    afterEach(async () => {
      await cleanup();
      setActiveLanguage('en');
    });

    /** The one destructive dialog in v1 (§7.4), and the sentence a diver reads before it. */
    it('asks the sign-out question in Czech', () => {
      expect(signOutTitle()).toBe('Odhlásit se?');
      expect(signOutBody()).toBe(
        'Váš deník bude z tohoto zařízení odstraněn. Zůstane ve vašem účtu a po opětovném přihlášení se vrátí.',
      );
    });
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
    stubUnits();
    const t = await render(<AccountDataScreen />);
    expect(textIn(t)).toContain('Data export');
    expect(controlLabels(t)).toEqual(expect.arrayContaining(['Export as CSV', 'Export as JSON']));
    const text = textIn(t).join(' ');
    // What is in it, and which of the two a diver wants — the two questions the section
    // answers, and the reason the caption is one block under the pair rather than one under
    // each row.
    expect(text).toContain('sites and centres you added');
    expect(text).toContain('one row per dive for a spreadsheet, in your units');
    expect(text).toContain('JSON is everything, exactly as stored');
  });

  it('hands the share sheet the CSV the export module built', async () => {
    stubUnits();
    mockReadWholeLogbook.mockImplementation(() =>
      Promise.resolve(exportSource({ dives: [dive({ date: '2026-08-16', maxDepthM: 24.6 })] })),
    );
    const t = await render(<AccountDataScreen />);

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
    stubUnits();
    const t = await render(<AccountDataScreen />);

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
    stubUnits({ units: 'imperial' });
    const t = await render(<AccountDataScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    const [, body] = mockShareTextFile.mock.calls[0] as [string, string];
    expect(String(body)).toContain('max_depth_ft');
    expect(String(body)).not.toContain('max_depth_m,');
  });

  // The read brings down what is missing first, and has to know whether there is an account to ask (#141).
  it.each([
    ['nobody signed in', null, false],
    ['a diver signed in', SESSION, true],
  ])('reads the whole logbook through the app’s one sync engine, with %s', async (_who, session, signedIn) => {
    stubUnits();
    stubSession({ session });
    const t = await render(<AccountDataScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(mockReadWholeLogbook).toHaveBeenCalledWith(db, syncEngine, signedIn, expect.any(Function));
  });

  it('says so where the platform cannot share a file, rather than doing nothing visible', async () => {
    // A row that silently did nothing is the dead-control shape §0.6 has recorded three times
    // over.
    stubUnits();
    mockShareTextFile.mockImplementation(() => Promise.resolve('unavailable'));
    const t = await render(<AccountDataScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nowhere to send it');
  });

  it('says nothing was written when the read fails, and shares nothing', async () => {
    // **A partial export that looks complete is the worst outcome available here.** The read
    // fails as a whole (db/exportSource.ts), and this is the screen end of that: no file, and
    // a sentence rather than a silence.
    stubUnits();
    mockReadWholeLogbook.mockImplementation(() => Promise.reject(new Error('disk')));
    const t = await render(<AccountDataScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nothing was written');
    expect(mockShareTextFile).not.toHaveBeenCalled();
  });

  it('says nothing was written when the file could not be written', async () => {
    stubUnits();
    mockShareTextFile.mockImplementation(() => Promise.reject(new Error('disk full')));
    const t = await render(<AccountDataScreen />);

    await act(async () => {
      fireEvent.press(findExportRow(t, 'Export as CSV'));
    });

    expect(textIn(t).join(' ')).toContain('nothing was written');
  });

  it('clears the last refusal when the next attempt starts', async () => {
    // The location row's own rule: a sentence stands for as long as it is still true and no
    // longer.
    stubUnits();
    mockShareTextFile.mockImplementation(() => Promise.resolve('unavailable'));
    const t = await render(<AccountDataScreen />);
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
    stubUnits();
    let release: (() => void) | null = null;
    mockShareTextFile.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('shared');
        }),
    );
    const t = await render(<AccountDataScreen />);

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

/**
 * **An export that has to wait for the account's first download** (#216, the owner's picks on the board
 * b216). What is made of a wait and of a part is `cloud/logbookExport.test.ts`'s to show, on a real
 * database; here is what the page says and offers.
 */
describe('an export of a logbook that is not all here', () => {
  const WAITING =
    'Your logbook is still downloading from your account. The file is made once all of it is here. You can leave this page meanwhile.';
  const PART =
    'Only part of your logbook is on this phone: 128 dives. The rest couldn’t be downloaded from your account just now, so nothing was written. Try again.';

  /** A download the test ends. */
  function downloadOnHold() {
    let arrive: (source: ExportSource) => void = () => {};
    let refuse: (error: Error) => void = () => {};
    mockReadWholeLogbook.mockImplementation(async (_db, _engine, _signedIn, onWaiting: (waiting: boolean) => void) => {
      onWaiting(true);
      try {
        return await new Promise<ExportSource>((resolve, reject) => {
          arrive = resolve;
          refuse = reject;
        });
      } finally {
        onWaiting(false);
      }
    });
    return { arrive: () => arrive(exportSource()), refuse: () => refuse(new PartOfLogbook(128)) };
  }

  beforeEach(() => {
    stubUnits();
    stubSession();
  });

  it('says why the ring turns while it waits, and that the page can be left', async () => {
    const download = downloadOnHold();
    const t = await render(<AccountDataScreen />);
    expect(textIn(t)).not.toContain(WAITING);

    await pressRow(t, 'Export as CSV');
    expect(textIn(t)).toContain(WAITING);

    await act(async () => download.arrive());
    expect(textIn(t)).not.toContain(WAITING);
    expect(mockShareTextFile).toHaveBeenCalledTimes(1);
  });

  it('says how much is here, and offers it, once the rest will not come', async () => {
    const download = downloadOnHold();
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Export as JSON');
    expect(controlLabels(t)).not.toContain('Export just this part');

    await act(async () => download.refuse());
    expect(textIn(t)).toContain(PART);
    const labels = controlLabels(t);
    expect(labels.indexOf('Export just this part')).toBe(labels.indexOf('Export as JSON') + 1);
    expect(mockShareTextFile).not.toHaveBeenCalled();
  });

  it('hands over the part in the format that was pressed, and then has nothing left to say', async () => {
    mockReadWholeLogbook.mockRejectedValue(new PartOfLogbook(128));
    mockReadPart.mockResolvedValue(exportSource({ part: true }));
    let shared: (outcome: 'shared') => void = () => {};
    mockShareTextFile.mockImplementation(() => new Promise((resolve) => (shared = resolve)));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Export as JSON');

    await pressRow(t, 'Export just this part');
    // The ring turns in the button that was pressed, under the sentence it stands under.
    expect(ringsIn(findExportRow(t, 'Export just this part'))).toBe(1);
    expect(ringsIn(findExportRow(t, 'Export as JSON'))).toBe(0);
    expect(findExportRow(t, 'Export as JSON').props.accessibilityState.disabled).toBe(true);
    expect(textIn(t)).toContain(PART);

    await act(async () => shared('shared'));
    expect(mockShareTextFile.mock.calls.map(([name]) => name)).toEqual(['ponor-logbook-part-2026-09-06.json']);
    expect(textIn(t)).not.toContain(PART);
    expect(controlLabels(t)).not.toContain('Export just this part');
  });

  // The session can lapse while the sentence stands, and then another try brings nothing.
  it('says the rest comes with signing in, once nobody is signed in', async () => {
    mockReadWholeLogbook.mockRejectedValue(new PartOfLogbook(1));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Export as CSV');
    stubSession({ session: null });
    await t.rerender(<AccountDataScreen />);
    expect(textIn(t)).toContain(
      'Only part of your logbook is on this phone: 1 dive. The rest is in your account, so nothing was written. Sign in to download it.',
    );
  });

  it('puts the sentence and its button away when a whole export is tried again', async () => {
    mockReadWholeLogbook.mockRejectedValueOnce(new PartOfLogbook(128));
    const t = await render(<AccountDataScreen />);
    await pressRow(t, 'Export as CSV');
    expect(textIn(t)).toContain(PART);

    const download = downloadOnHold();
    await pressRow(t, 'Export as CSV');
    expect(textIn(t)).not.toContain(PART);
    expect(controlLabels(t)).not.toContain('Export just this part');
    await act(async () => download.arrive());
  });

  describe('with the page left before it answers', () => {
    it('leaves the file’s word for the Dives list, and shares nothing', async () => {
      const download = downloadOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Export as CSV');
      await t.unmount();
      await act(async () => download.arrive());

      expect(mockShareTextFile).not.toHaveBeenCalled();
      expect(exportReport()).toEqual({ report: { kind: 'ready', file: 'csv', part: false }, onList: true });
    });

    // In a wide window *New dive* opens over a page that stays where it is.
    it('does the same under a page that has opened over it', async () => {
      const download = downloadOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Export as CSV');
      mockIsFocused.mockImplementation(() => false);
      await t.rerender(<AccountDataScreen />);
      await act(async () => download.arrive());

      expect(mockShareTextFile).not.toHaveBeenCalled();
      expect(exportReport()?.onList).toBe(true);
    });

    // The part's button is on the page alone, so a diver who read the sentence on the list finds it here.
    it('offers the part on the page opened again, where the list only says it', async () => {
      const download = downloadOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Export as CSV');
      await t.unmount();
      await act(async () => download.refuse());
      expect(exportReport()?.onList).toBe(true);

      const again = await render(<AccountDataScreen />);
      expect(textIn(again)).toContain(PART);
      expect(controlLabels(again)).toContain('Export just this part');
    });

    it('takes what the page said with it', async () => {
      mockReadWholeLogbook.mockRejectedValue(new Error('disk'));
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Export as CSV');
      expect(exportReport()?.onList).toBe(false);
      await t.unmount();
      expect(exportReport()).toBeNull();
    });
  });

  // It waits on the list for a press; on the page it would be a sentence with nothing to press.
  it('says nothing of a file that waits on the Dives list', async () => {
    sayExport({ kind: 'ready', file: 'csv', part: false });
    const t = await render(<AccountDataScreen />);
    expect(textIn(t).join(' ')).not.toContain('is ready');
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
  if (!node) throw new Error(`AccountDataScreen rendered no "${label}" row (has: ${controlLabels(t).join(', ')})`);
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
      stubUnits();
      stubSession({ session: null });

      const t = await render(<AccountDataScreen />);

      expect(controlLabels(t)).not.toContain('Start over');
      expect(controlLabels(t)).not.toContain('Delete account');
      // …and the section itself is absent, not an empty heading.
      expect(textIn(t)).not.toContain('Delete');
    });

    /** M1f's rule, which `AccountScreen` and `DiveDetailScreen` both keep: a screen must not
     * answer before anything has looked. */
    it('draws nothing before the session read has answered', async () => {
      stubUnits();
      stubSession({ session: null, resolved: false });

      const t = await render(<AccountDataScreen />);

      expect(controlLabels(t)).not.toContain('Delete account');
    });

    it('offers both to a diver who has an account', async () => {
      stubUnits();
      stubSession();

      const t = await render(<AccountDataScreen />);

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
      stubUnits();
      stubSession();

      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      stubSession();

      const t = await render(<AccountDataScreen />);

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
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);

      await pressRow(t, 'Start over');

      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy.mock.calls[0]?.[0]).toBe(startOverTitle());
      expect(alertSpy.mock.calls[0]?.[1]).toBe(startOverBody());
      // The claims one by one, because a rewording that kept the words and dropped one of them is
      // exactly the drift this is for.
      expect(startOverBody()).toContain('what you changed on shared places just for you');
      expect(startOverBody()).toContain('in your account');
      expect(startOverBody()).toContain('Your account stays');
      expect(startOverBody()).toContain('dive sites and centres you added');
      expect(startOverBody()).toContain('can’t be undone');
      expect(alertButtons().map((button) => button.style)).toEqual(['cancel', 'destructive']);
    });

    it('does nothing at all until the diver answers the dialog', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);

      await pressRow(t, 'Start over');

      expect(mockStartOver).not.toHaveBeenCalled();
    });

    /** By identity on the seam, for the reason `AccountScreen.test.tsx` records at length: a
     * structural comparison is satisfied by a copy of the seam, and a copy is precisely the
     * defect `cloud/localLogbook.ts` exists to name. */
    it('runs the act through the app’s own seam once confirmed', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(mockStartOver).toHaveBeenCalledTimes(1);
      expect(mockStartOver.mock.calls[0]?.[0]).toBe(localLogbook);
      expect(mockDeleteAccount).not.toHaveBeenCalled();
    });

    it('says so afterwards', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(textIn(t)).toContain('Your logbook is empty, here and in your account.');
    });

    /** §1's "never block" has an offline case here: refusing is correct, silence is not. */
    it('says why when the account could not be reached', async () => {
      stubUnits();
      stubSession();
      mockStartOver.mockImplementation(
        async (): Promise<StartOverOutcome> => ({ ok: false, message: deleteAccountFailed() }),
      );
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Start over');

      await confirmTheDialog();

      expect(textIn(t)).toContain(deleteAccountFailed());
    });

    /**
     * §10's in-flight guard, in the half that enforces anything. Written as two calls to the
     * dialog's own callback rather than as two presses, because a press cannot reach it — the
     * dialog is gone and the row is disabled by then, which makes this the only way the ref on
     * this path is defended at all (`AccountScreen.test.tsx` records the same shape).
     */
    it('starts over once even if the confirmation fires twice', async () => {
      stubUnits();
      stubSession();
      let settle: ((outcome: StartOverOutcome) => void) | undefined;
      mockStartOver.mockImplementation(
        () =>
          new Promise<StartOverOutcome>((resolve) => {
            settle = resolve;
          }),
      );
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);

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
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);

      await pressRow(t, 'Delete account');

      expect(mockDeleteAccount).not.toHaveBeenCalled();
    });

    it('deletes through the app’s own client and seam once confirmed', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 3, centresKept: 1 }),
      );
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      // The session goes, exactly as it does in the app.
      stubSession({ session: null });
      await act(async () => {
        await t.rerender(<AccountDataScreen />);
      });

      expect(controlLabels(t)).not.toContain('Delete account');
      expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
      expect(textIn(t)).toContain('3 dive sites you added stay in the community catalogue.');
      expect(textIn(t)).toContain('1 dive centre you added stays in the community catalogue.');
    });

    /** A count of nought is a true sentence about nothing — §7.4's own rule for the adoption
     * sentence, applied to the two counts the server hands back. */
    it('says nothing about a catalogue it left nothing in', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Delete account');

      await confirmTheDialog();

      expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
      expect(textIn(t).join(' ')).not.toContain('stay in the community catalogue');
    });

    /** The one state that cannot be retried into success gets its own sentence, and the diver
     * reads it rather than a dialog (§0.6). */
    it('says so when the account went and this device could not be cleared', async () => {
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({
          kind: 'failed',
          message: accountDeletedDeviceKept(),
          accountGone: true,
        }),
      );
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, label);

      stubSession({ session: { access_token: 'fake', user: { id: 'u2', email: 'petr@example.com' } } });
      await act(async () => {
        await t.rerender(<AccountDataScreen />);
      });
      await confirmTheDialog();

      expect(accountOf()).toBe('u1');
    });

    it('deletes once even if the confirmation fires twice', async () => {
      stubUnits();
      stubSession();
      let settle: ((outcome: DeleteAccountOutcome) => void) | undefined;
      mockDeleteAccount.mockImplementation(
        () =>
          new Promise<DeleteAccountOutcome>((resolve) => {
            settle = resolve;
          }),
      );
      const t = await render(<AccountDataScreen />);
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

    /**
     * **What the account screen is told, which keeps the page drawn there** (`onDeleting`, #163). Once,
     * for the deletion that went through the guard — a second confirmation the guard turns away is not
     * a deletion — and taken back when the deletion did not take the account: that session signs out
     * like any other (the owner's call of 15 Dec).
     */
    describe('what the page drawn on /account tells it', () => {
      const SIGNED_IN = { session: SESSION, resolved: true } as unknown as AuthSessionState;

      it('tells it once, for the deletion the guard let through', async () => {
        stubUnits();
        const onDeleting = jest.fn();
        mockDeleteAccount.mockImplementation(() => new Promise<DeleteAccountOutcome>(() => {}));
        const t = await render(<AccountDataPage authSession={SIGNED_IN} onDeleting={onDeleting} />);
        await pressRow(t, 'Delete account');
        const destructive = alertButtons().find((button) => button.style === 'destructive');

        await act(async () => {
          destructive?.onPress?.();
          destructive?.onPress?.();
        });

        expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
        expect(onDeleting.mock.calls).toEqual([['u1']]);
      });

      it.each([
        ['refused', { kind: 'failed', message: deleteAccountFailed(), accountGone: false }, [['u1'], [null]]],
        ['done', { kind: 'deleted', sitesKept: 0, centresKept: 0 }, [['u1']]],
        ['done, with the phone’s copy kept', { kind: 'failed', message: accountDeletedDeviceKept(), accountGone: true }, [['u1']]],
      ] as const)('takes it back only when the account is still there: %s', async (_label, outcome, told) => {
        stubUnits();
        const onDeleting = jest.fn();
        mockDeleteAccount.mockImplementation(async (): Promise<DeleteAccountOutcome> => outcome);
        const t = await render(<AccountDataPage authSession={SIGNED_IN} onDeleting={onDeleting} />);
        await pressRow(t, 'Delete account');

        await confirmTheDialog();

        expect(onDeleting.mock.calls).toEqual(told);
      });
    });

    /** Two of these at once is not a state this screen has — they touch the same rows, and the
     * second would run against a database the first is in the middle of emptying. */
    it('turns away the other act while one is running', async () => {
      stubUnits();
      stubSession();
      mockStartOver.mockImplementation(() => new Promise<StartOverOutcome>(() => {}));
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Start over');
      await confirmTheDialog();

      await pressRow(t, 'Delete account');

      expect(mockDeleteAccount).not.toHaveBeenCalled();
      // The second row is announced as unavailable too, not merely inert to a thumb.
      expect(findRow(t, 'Delete account')?.props.accessibilityState).toEqual({ disabled: true, busy: false });
    });
  });

  /**
   * **What one of them said is about one account** (#163, the owner's call of 15 Dec). The page stays
   * mounted as a guest's after a deletion, and a sign-in from its card comes back to the same page: the
   * farewell must not stand above the next account's controls. It is kept while nobody is signed in,
   * which is what it is for; anything else said here goes with the session it was said under, as a
   * sign-out's refusal does.
   */
  describe('whose a notice is', () => {
    const FAREWELL = 'Your account is deleted, and its logbook with it.';
    const STARTED_OVER = 'Your logbook is empty, here and in your account.';
    const PETR = { access_token: 'fake', user: { id: 'u2', email: 'petr@example.com' } };

    async function sessionIs(t: RenderResult, session: unknown) {
      stubSession({ session });
      await act(async () => {
        await t.rerender(<AccountDataScreen />);
      });
    }

    it('drops the farewell when another account signs in', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Delete account');
      await confirmTheDialog();
      await sessionIs(t, null);
      expect(textIn(t)).toContain(FAREWELL);

      await sessionIs(t, PETR);

      expect(textIn(t)).not.toContain(FAREWELL);
      expect(textIn(t)).toContain('petr@example.com');
      expect(controlLabels(t)).toContain('Delete account');
    });

    it('drops what was said about an account that went with its copy kept, when another signs in', async () => {
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'failed', message: accountDeletedDeviceKept(), accountGone: true }),
      );
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Delete account');
      await confirmTheDialog();
      await sessionIs(t, null);
      expect(textIn(t)).toContain(accountDeletedDeviceKept());

      await sessionIs(t, PETR);

      expect(textIn(t)).not.toContain(accountDeletedDeviceKept());
    });

    // *Start over* keeps the account, and what it said stands while that account is signed in.
    it('keeps a start over’s sentence while its account is signed in, and drops it for another', async () => {
      stubUnits();
      stubSession();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Start over');
      await confirmTheDialog();
      // A renewed session is a new object for the same account.
      await sessionIs(t, { ...SESSION });
      expect(textIn(t)).toContain(STARTED_OVER);

      await sessionIs(t, PETR);

      expect(textIn(t)).not.toContain(STARTED_OVER);
    });

    // A refusal is about an account that is still there: signed out, the page is a guest's, and the
    // refusal no longer has anything to be about.
    it.each([
      ['a start over’s sentence', 'Start over', STARTED_OVER],
      ['a refused deletion', 'Delete account', deleteAccountFailed()],
    ])('drops %s with the session it was said under', async (_label, act_, said) => {
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'failed', message: deleteAccountFailed(), accountGone: false }),
      );
      const t = await render(<AccountDataScreen />);
      await pressRow(t, act_);
      await confirmTheDialog();
      expect(textIn(t)).toContain(said);

      await sessionIs(t, null);

      expect(textIn(t)).not.toContain(said);
    });

    // Somebody else signed in under the question (#189): what is said is about the account there now.
    it('keeps saying the account changed under the question, to the account that is there now', async () => {
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'failed', message: accountChanged(), accountGone: false }),
      );
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Delete account');
      await sessionIs(t, PETR);

      await confirmTheDialog();

      expect(textIn(t)).toContain(accountChanged());
      expect(textIn(t)).toContain('petr@example.com');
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
      stubUnits();
      stubSession();
      mockDeleteAccount.mockImplementation(
        async (): Promise<DeleteAccountOutcome> => ({ kind: 'deleted', sitesKept: 5, centresKept: 2 }),
      );
      const t = await render(<AccountDataScreen />);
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
 * this device failed to make (`unwritable`). `runImport`'s own docblock (`AccountDataScreen.tsx`)
 * is the implementation this holds to that.
 */
describe('data import', () => {
  it('names every format it can read, from the registry rather than a typed list', async () => {
    stubUnits();
    const t = await render(<AccountDataScreen />);
    const said = textIn(t).join(' ');
    for (const label of importerLabels()) {
      expect(said).toContain(label);
    }
  });

  it('says nothing at all when the diver backs out of the picker', async () => {
    stubUnits();
    mockPick.mockResolvedValue('cancelled');
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Import dives');

    expect(mockImportFiles).not.toHaveBeenCalled();
    expect(textIn(t).join(' ')).not.toContain('imported');
  });

  it('says the picker is not available, rather than doing nothing visible', async () => {
    // `platform/pickImportFiles.ts`'s own reasoning for the sentinel: a row that silently did
    // nothing is the dead-control shape §0.6 has recorded three times over, the same argument
    // `exportUnavailable`'s own test makes one section up.
    stubUnits();
    mockPick.mockResolvedValue('unavailable');
    const t = await render(<AccountDataScreen />);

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
    stubUnits();
    mockPick.mockRejectedValue(new Error('disk full'));
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(ringsIn(actRow(t, 'Import dives'))).toBe(0);
    expect(said).toContain('Couldn’t complete the import, so nothing was written. Try again.');
    expect(mockImportFiles).not.toHaveBeenCalled();
  });

  it('hands the write everything the picker returned, unchanged', async () => {
    stubUnits();
    const picked = [{ name: 'a.json', bytes: new Uint8Array([1, 2, 3]) }];
    mockPick.mockResolvedValue(picked);
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Import dives');

    expect(mockImportFiles).toHaveBeenCalledWith(db, picked);
  });

  it('reports all three counts, since a diver needs to know which happened', async () => {
    stubUnits();
    mockPick.mockResolvedValue([{ name: 'a.json', bytes: new Uint8Array() }]);
    mockImportFiles.mockResolvedValue({
      imported: 12,
      alreadyThere: 2,
      failed: [{ name: 'junk.json', reason: 'unrecognised' }],
    } satisfies ImportOutcome);
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(said).toContain('12');
    expect(said).toContain('2');
    expect(said).toContain('junk.json');
  });

  it('tells a fixable mistake apart from a damaged file and a failed save', async () => {
    stubUnits();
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
    const t = await render(<AccountDataScreen />);

    await pressRow(t, 'Import dives');

    const said = textIn(t).join(' ');
    expect(said).toContain("Couldn't recognise: wrong-format.gpx");
    expect(said).toContain("Couldn't read: corrupt.json");
    expect(said).toContain("Couldn't save: no-space.json");
  });

  it('clears the last message as soon as the next attempt starts', async () => {
    // The location row's own rule: a sentence stands for as long as it is still true and no
    // longer.
    stubUnits();
    mockPick.mockResolvedValue('unavailable');
    const t = await render(<AccountDataScreen />);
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
   * **Documents the intended, visible behaviour.** `pressRow` awaits each press through its own
   * `act()`, so a render lands between the two: by the second one the row is already drawn disabled.
   * The guard itself — synchronous, and held for the app rather than this mount (`db/logbookAct.ts`,
   * review 2 of PR #201) — is proven where a press cannot reach it: `logbookAct.test.ts` for two starts
   * in one frame, and *whichever page started it* below for two pages.
   */
  it('says it is importing, and ignores a second press until it is done', async () => {
    stubUnits();
    let release: ((value: 'cancelled') => void) | null = null;
    mockPick.mockImplementation(() => new Promise((resolve) => {
      release = resolve;
    }));
    const t = await render(<AccountDataScreen />);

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
      stubUnits();
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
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
      const t = await render(<AccountDataScreen />);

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
      stubUnits();
      mockPick.mockResolvedValue([{ name: 'a.json', bytes: new Uint8Array() }]);
      mockImportFiles.mockResolvedValue({
        imported: 4,
        alreadyThere: 1,
        failed: [],
      } satisfies ImportOutcome);
      const t = await render(<AccountDataScreen />);

      await pressRow(t, 'Importovat ponory');

      expect(textIn(t).join(' ')).toContain('Naimportováno 4, 1 už ve vašem deníku.');
    });
  });

  /**
   * **An import that answers after the page was left says what it did on the Dives list** (#163, the
   * owner's call of 15 Dec). The dives are written either way; the sentences about them were lost with
   * the page. Still on screen, the page says them itself, and nothing waits on the list.
   */
  describe('when the page has gone before it answers', () => {
    const PICKED = [{ name: 'a.json', bytes: new Uint8Array() }];
    const OUTCOME = {
      imported: 3,
      alreadyThere: 1,
      failed: [{ name: 'junk.json', reason: 'unreadable' }],
    } satisfies ImportOutcome;
    const SAID = "3 imported, 1 already in your logbook. Couldn't read: junk.json.";

    /** An import whose write answers when the test says so. */
    function importOnHold() {
      let answer: (outcome: ImportOutcome) => void = () => {};
      let refuse: (error: Error) => void = () => {};
      mockPick.mockResolvedValue(PICKED);
      mockImportFiles.mockImplementation(
        () =>
          new Promise<ImportOutcome>((resolve, reject) => {
            answer = resolve;
            refuse = reject;
          }),
      );
      return { answer: (outcome: ImportOutcome) => answer(outcome), refuse: (error: Error) => refuse(error) };
    }

    afterEach(() => {
      dismissImportNotice();
    });

    it('leaves what it said for the Dives list', async () => {
      stubUnits();
      const hold = importOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Import dives');

      await t.unmount();
      await act(async () => hold.answer(OUTCOME));

      expect(importNotice()).toEqual({ kind: 'done', outcome: OUTCOME });
      expect(importSaid(importNotice()!)).toBe(SAID);
    });

    it('leaves an import that could not complete there too', async () => {
      stubUnits();
      const hold = importOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Import dives');

      await t.unmount();
      await act(async () => hold.refuse(new Error('disk full')));

      expect(importNotice()).toEqual({ kind: 'unexpected' });
    });

    /**
     * **Not when this phone's logbook changed while it ran** (review of PR #201): signed out, another
     * account in its place, a logbook erased to make room, or a start over. The answer is about a logbook
     * that is gone or someone else's, and would be pinned for whoever is there now. Which acts change it
     * is `AuthLinks.test.tsx`'s and `cloud/claim.test.ts`'s (the erase) to show.
     */
    it('leaves nothing when the logbook changed while it ran', async () => {
      stubUnits();
      const hold = importOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Import dives');
      await t.unmount();

      logbookChanged();
      await act(async () => hold.answer(OUTCOME));

      expect(importNotice()).toBeNull();
    });

    it('says it on the page alone while the page is still there', async () => {
      stubUnits();
      const hold = importOnHold();
      const t = await render(<AccountDataScreen />);
      await pressRow(t, 'Import dives');

      await act(async () => hold.answer(OUTCOME));

      expect(textIn(t)).toContain(SAID);
      expect(importNotice()).toBeNull();
    });

    // What the last import said is about the last import, on the list as on the page.
    it('puts the last import’s notice away when the next import starts', async () => {
      stubUnits();
      leaveImportNotice({ kind: 'done', outcome: OUTCOME });
      importOnHold();
      const t = await render(<AccountDataScreen />);

      await pressRow(t, 'Import dives');

      expect(importNotice()).toBeNull();
    });
  });
});

describe('the sections a row belongs to', () => {
  const orderOf = (lines: string[], ...needles: string[]): number[] => needles.map((n) => lines.indexOf(n));

  // Task 7's import row (M3o) follows this pattern from the day it shipped rather than being
  // fixed into it afterwards, the way the two rows above were — the assertion is the same one:
  // a section only reads as its own if the row it heads renders after it, not under the one
  // before.
  it('heads the import row with its own section rather than leaving it under data export', async () => {
    stubUnits();
    const t = await render(<AccountDataScreen />);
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
  'Sign out',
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

describe('the acts as pills (#5)', () => {
  it('draws the acts as pills', async () => {
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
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

  it('mutes the words of the two that destroy', async () => {
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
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
      {
        label: 'Sign out',
        hold: () => mockEndSession.mockImplementation(never),
        press: async (t) => {
          await pressRow(t, 'Sign out');
          await confirmTheDialog();
        },
      },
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
      stubUnits();
      stubSession();
      hold();
      const t = await render(<AccountDataScreen />);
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
      const rowOf = (act: string) =>
        act === 'Sign out' ? 'account' : act.startsWith('Export') ? 'export' : act === 'Import dives' ? 'import' : 'destroy';
      for (const act of ACTS) expect([act.label, keeps(act.label)]).toEqual([act.label, rowOf(act.label) !== rowOf(label)]);
      // No word comes or goes: the pills' own are what the screen says.
      expect(textIn(t)).toEqual(said);
    });

    /**
     * **One act at a time across pages, not only on one** (review 2 of PR #201). Since #163 the page is on
     * a stack: ‹ Back unmounts it while its act runs on, and a mail's link can open `/account`, which
     * draws this page too, over a mounted `/account-data`. An act held by one mount let the next start a
     * second import of the same folder beside the first — and `importFiles` reads, then writes, so the
     * two can each miss the other's dive and write it twice.
     */
    describe('whichever page started it', () => {
      const SIGNED_IN = { session: SESSION, resolved: true } as unknown as AuthSessionState;

      it.each(ACTS)('$label: a page opened again while it runs shows it, and dims the rest', async ({ label, hold, press }) => {
        stubUnits();
        stubSession();
        hold();
        const left = await render(<AccountDataScreen />);
        await press(left);
        await left.unmount();

        const again = await render(<AccountDataScreen />);

        for (const act of ACT_LABELS) {
          const own = act === label;
          expect([act, ringsIn(actRow(again, act)), actRow(again, act).props.accessibilityState]).toEqual([
            act,
            own ? 1 : 0,
            { disabled: true, busy: own },
          ]);
        }
      });

      it('gives the pills back to a page opened again once the import ends', async () => {
        stubUnits();
        let answer: (outcome: ImportOutcome) => void = () => {};
        mockPick.mockResolvedValue([{ name: 'a.json', bytes: new Uint8Array() }]);
        mockImportFiles.mockImplementation(() => new Promise<ImportOutcome>((resolve) => (answer = resolve)));
        const left = await render(<AccountDataScreen />);
        await pressRow(left, 'Import dives');
        await left.unmount();
        const again = await render(<AccountDataScreen />);
        expect(actRow(again, 'Import dives').props.accessibilityState).toEqual({ disabled: true, busy: true });

        await act(async () => answer({ imported: 1, alreadyThere: 0, failed: [] }));

        expect(actRow(again, 'Import dives').props.accessibilityState).toEqual({ disabled: false, busy: false });
        expect(ringsIn(actRow(again, 'Import dives'))).toBe(0);
      });

      /** `/account` draws this page over a mounted `/account-data` when a mail's link lands: both are on
       * screen at once. One tree, as the app's stack holds them: a second `render` would leave the first
       * unreachable. */
      async function twoPages() {
        stubUnits();
        stubSession();
        const t = await render(
          <View>
            <View testID="account-data">
              <AccountDataScreen />
            </View>
            <View testID="account">
              <AccountDataPage authSession={SIGNED_IN} />
            </View>
          </View>,
        );
        const pillOn = (page: string, label: string) => {
          const [root] = t.root!.queryAll((n) => n.props?.testID === page);
          const [pill] = root!.queryAll((n) => n.props?.accessibilityLabel === label && n.props?.accessibilityRole === 'button');
          if (!pill) throw new Error(`no "${label}" on ${page}`);
          return pill;
        };
        const press = async (page: string, label: string) => {
          await act(async () => {
            fireEvent.press(pillOn(page, label));
          });
        };
        return { pillOn, press };
      }

      it.each([
        ['the same act', 'Import dives', 'Import dives'],
        ['two acts', 'Export as CSV', 'Import dives'],
      ])('lets two pages on screen at once start one act between them: %s', async (_label, first, second) => {
        const never = () => new Promise<never>(() => undefined);
        mockPick.mockImplementation(never);
        mockShareTextFile.mockImplementation(never);
        const { pillOn, press } = await twoPages();

        await press('account-data', first);
        await press('account', second);

        // One start: an import asks the picker, an export reads the logbook.
        expect(mockPick.mock.calls.length + mockReadWholeLogbook.mock.calls.length).toBe(1);
        expect(ringsIn(pillOn('account', first))).toBe(1);
        expect(pillOn('account', second).props.accessibilityState.disabled).toBe(true);
      });

      // The handlers refuse too, not only the pills: both pages' dialogs stand open, asked before either
      // act began, and both are answered.
      it('starts one of two acts confirmed on two pages', async () => {
        mockStartOver.mockImplementation(() => new Promise<StartOverOutcome>(() => {}));
        const { press } = await twoPages();
        await press('account-data', 'Start over');
        await press('account', 'Delete account');
        const confirmations = alertSpy.mock.calls.map(
          (call) => ((call[2] ?? []) as { style?: string; onPress?: () => void }[]).find((button) => button.style === 'destructive')!,
        );
        expect(confirmations).toHaveLength(2);

        await act(async () => {
          for (const confirm of confirmations) confirm.onPress?.();
        });

        expect(mockStartOver).toHaveBeenCalledTimes(1);
        expect(mockDeleteAccount).not.toHaveBeenCalled();
      });
    });

    // #163: one `acting` for the page, *Sign out* in it — an export on its way dims the way out of
    // the account, and a sign-out on its way dims every act the logbook has.
    it('dims Sign out while an export runs, and the export while signing out', async () => {
      stubUnits();
      stubSession();
      const styles = makeStyles('light');
      const dimmed = (t: RenderResult, act: string) => {
        const pill = actRow(t, act).queryAll((n: any) => [n.props?.style].flat(5).includes(styles.outlinePillShape))[0]!;
        return [actRow(t, act).props.accessibilityState, [pill.props.style].flat(5).includes(styles.outlinePillDisabled)];
      };

      let shared: (outcome: 'shared') => void = () => {};
      mockShareTextFile.mockImplementation(() => new Promise((resolve) => (shared = resolve)));
      const exporting = await render(<AccountDataScreen />);
      await pressRow(exporting, 'Export as CSV');
      expect(dimmed(exporting, 'Sign out')).toEqual([{ disabled: true, busy: false }, true]);
      expect(ringsIn(actRow(exporting, 'Sign out'))).toBe(0);
      // Turned away, not merely drawn dim: no dialog opens.
      await pressRow(exporting, 'Sign out');
      expect(alertSpy).not.toHaveBeenCalled();
      // Ended before the next page, which would otherwise show it still running (review 2 of PR #201).
      await act(async () => shared('shared'));
      await exporting.unmount();
      // The held export above made its read; what follows is about this page's.
      mockReadWholeLogbook.mockClear();

      mockEndSession.mockImplementation(never);
      const signingOut = await render(<AccountDataScreen />);
      await pressRow(signingOut, 'Sign out');
      await confirmTheDialog();
      expect(dimmed(signingOut, 'Export as CSV')).toEqual([{ disabled: true, busy: false }, true]);
      expect(dimmed(signingOut, 'Sign out')).toEqual([{ disabled: true, busy: true }, false]);
      await pressRow(signingOut, 'Export as CSV');
      expect(mockReadWholeLogbook).not.toHaveBeenCalled();
    });

    it('takes the ring away when an act fails, and says why', async () => {
      stubUnits();
      stubSession();
      mockReadWholeLogbook.mockRejectedValue(new Error('unreadable'));
      mockStartOver.mockResolvedValue({ ok: false, message: 'Couldn’t start over.' } as StartOverOutcome);
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      mockPick.mockRejectedValueOnce(new Error('disk full'));
      const t = await render(<AccountDataScreen />);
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
      stubUnits();
      const t = await render(<AccountDataScreen />);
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


/** #43: whom the diver blocks, a row only while there is somebody. */
describe('blocked divers', () => {
  const mockBlocks = jest.requireMock('../hooks/useReviews').useBlocks as jest.Mock;
  afterEach(() => mockBlocks.mockImplementation(() => ({ kind: 'loading', again: jest.fn() })));

  it('has the row with how many, and opens the list', async () => {
    mockBlocks.mockImplementation(() => ({ kind: 'ready', data: [{ id: 'b1' }, { id: 'b2' }], again: jest.fn() }));
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    await act(async () => fireEvent.press(t.getByLabelText('Blocked divers, 2')));
    expect(mockPush).toHaveBeenCalledWith('/blocked');
  });

  it.each([
    ['nobody', { kind: 'ready', data: [] }],
    ['no answer', { kind: 'failed' }],
  ])('has none for %s', async (_what, answer) => {
    mockBlocks.mockImplementation(() => ({ ...answer, again: jest.fn() }));
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    expect(t.queryByLabelText(/^Blocked divers/u)).toBeNull();
  });
});

/** #147: who the diver is to others, two rows under the address. */
describe('the name and the username', () => {
  const mockNames = jest.requireMock('../db/useProfileNames').useProfileNames as jest.Mock;
  afterEach(() => mockNames.mockImplementation(() => ({ username: null, name: null, namePending: false })));

  it('draws the name, Not set, and no username before the first sync brings one', async () => {
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    expect(t.queryByLabelText('Name, Not set')).not.toBeNull();
    expect(t.queryByLabelText(/^Username, /)).toBeNull();
  });

  it('draws both, the username in mono with its @, and each opens its page', async () => {
    mockNames.mockImplementation(() => ({ username: 'jana.pod.vodou', name: 'Jana Nováková', namePending: false }));
    stubUnits();
    stubSession();
    const t = await render(<AccountDataScreen />);
    const [handle] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes('@jana.pod.vodou')) : [];
    expect([handle?.props.style].flat(5)).toContain(makeStyles('light').settingsHelpAddress);
    await act(async () => fireEvent.press(t.getByLabelText('Name, Jana Nováková')));
    expect(mockPush).toHaveBeenCalledWith('/name');
    await act(async () => fireEvent.press(t.getByLabelText('Username, @jana.pod.vodou')));
    expect(mockPush).toHaveBeenCalledWith('/username');
  });

  it('draws neither for a guest', async () => {
    mockNames.mockImplementation(() => ({ username: 'jana.pod.vodou', name: 'Jana', namePending: false }));
    stubUnits();
    stubSession({ session: null });
    const t = await render(<AccountDataScreen />);
    expect(t.queryByLabelText('Name, Jana')).toBeNull();
    expect(t.queryByLabelText(/^Username, /)).toBeNull();
  });
});

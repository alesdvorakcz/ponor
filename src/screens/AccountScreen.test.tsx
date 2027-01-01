// The package's own official Jest mock — this screen calls useSafeAreaInsets() for its root's
// top clearance and its footer's bottom one, gets a real SafeAreaProvider from expo-router's
// root layout in the app, and has none when rendered bare here. Imported first, and named
// `mock...`, for the babel-plugin-jest-hoist reason DiveFormScreen.test.tsx records: a
// jest.mock() factory may only close over out-of-scope identifiers starting with
// `mock`/`require`, and every jest.mock() call is hoisted above every import regardless.
import mockSafeAreaContext from 'react-native-safe-area-context/jest/mock';

import { act, cleanup, fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { useState } from 'react';
import { router } from 'expo-router';
import { Alert, BackHandler, StyleSheet, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  accountDeletedDeviceKept,
  authenticate,
  credentialRefusal,
  credentialsRejected,
  deleteAccount,
  deleteAccountFailed,
  emailMalformed,
  emailRequired,
  endSession,
  mailsUsedUp,
  requestPasswordReset,
  setNewPassword,
  type AuthOutcome,
  type Credentials,
  type DeleteAccountOutcome,
  type ResetOutcome,
  type SignOutOutcome,
} from '../cloud/auth';
import { authLinkState, setAuthLinkState } from '../cloud/authLinkState';
import { localLogbook } from '../cloud/localLogbook';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { useLogbookOwner } from '../cloud/useLogbookOwner';
import { usePendingChanges } from '../cloud/usePendingChanges';
import { beginLogbookAct, forgetLogbookAct } from '../db/logbookAct';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { useNewAccountsClosed } from '../hooks/useNewAccountsClosed';
import { setActiveLanguage, t as t0 } from '../i18n';
import { useLinkFailedSince } from '../platform/linkTab';
import { openWebsite } from '../platform/openWebsite';
import { openWebsitePage, pageOfWebsite } from '../platform/websitePage';
import { outsideLink } from '../platform/outsideLink';
import { outsideLink as webOutsideLink } from '../platform/outsideLink.web';
import { doubleTap } from '../testing/doubleTap';
import { unexpectedGraphics } from '../testing/unexpectedGraphics';
import { makeStyles } from '../theme/styles';
import { walkedFields } from '../testing/walkFields';
import { adoptionSentence, dismissSignInNotice, signInNotice, signInNoticeLines } from '../cloud/signInNotice';
import AccountScreen from './AccountScreen';

/**
 * **No real sign-in has ever been performed from this tree.** There are no credentials for the
 * owner's Supabase project here and none were sought — the repository is public and the only
 * key in it is the publishable one in a gitignored `.env`. Every test below drives a fake.
 *
 * What is deliberately **not** faked: the sentences. `../cloud/auth` keeps its real module
 * through `jest.requireActual`, so the strings asserted here are the strings the diver reads,
 * and only the two functions that would reach a network are replaced. A file that retyped
 * "That email and password don't match an account." would go on passing after the screen
 * started showing something else.
 */
jest.mock('react-native-safe-area-context', () => mockSafeAreaContext);
jest.mock('../cloud/auth', () => ({
  ...jest.requireActual('../cloud/auth'),
  authenticate: jest.fn(),
  // Signed in, this route draws *Account & data* (#163), whose *Delete account* this is.
  deleteAccount: jest.fn(),
  endSession: jest.fn(),
  requestPasswordReset: jest.fn(),
  setNewPassword: jest.fn(),
}));
jest.mock('../cloud/useAuthSession', () => ({ useAuthSession: jest.fn() }));
// #115: whose logbook the phone keeps and how much of it is unsent — live reads of the database,
// nobody's and none unless a test says otherwise. And the seam itself, whose `erase` is the way out.
jest.mock('../cloud/useLogbookOwner', () => ({ useLogbookOwner: jest.fn() }));
jest.mock('../cloud/usePendingChanges', () => ({ usePendingChanges: jest.fn() }));
jest.mock('../cloud/localLogbook', () => ({
  localLogbook: { wired: true, claim: jest.fn(), wipe: jest.fn(), startOver: jest.fn(), erase: jest.fn() },
}));
// The cycle the way out asks for once the logbook is gone — the catalogue went with it.
jest.mock('../cloud/syncEngine', () => ({ syncEngine: { request: jest.fn() } }));
// The keyboard, as a switch: down unless a test raises it, so every older test sees the screen
// at rest exactly as it did.
jest.mock('../platform/linkTab', () => ({ ...jest.requireActual('../platform/linkTab'), useLinkFailedSince: jest.fn(() => null) }));
// The phone's own, unless a test asks for the browser's twin (#15).
jest.mock('../platform/outsideLink', () => ({ outsideLink: jest.fn(jest.requireActual('../platform/outsideLink').outsideLink) }));
// The browser is outside Ponor: that it was asked for is all this screen can promise.
jest.mock('../platform/openWebsite', () => ({ ...jest.requireActual('../platform/openWebsite'), openWebsite: jest.fn(async () => {}) }));
jest.mock('../hooks/useKeyboardShown', () => ({ useKeyboardShown: jest.fn(() => false) }));
// Whether today's mails are used up (#14), as a switch too: they are not, unless a test says so. When
// it turns is the hook's own suite's.
jest.mock('../hooks/useNewAccountsClosed', () => ({ useNewAccountsClosed: jest.fn(() => false) }));
// Signed in, this route draws *Account & data* (#163), whose export is written in the diver's units —
// a database read, mocked per module as everywhere. What that page does is its own suite's
// (AccountDataScreen.test.tsx); here it is the page a signed-in diver lands on.
jest.mock('../db/useUnitSystem', () => ({ useUnitSystem: jest.fn(() => 'metric') }));
// #147: who the diver is to others, a live read *Account & data* makes; none known here.
jest.mock('../db/useProfileNames', () => ({ useProfileNames: jest.fn(() => ({ username: null, name: null, namePending: false })) }));
// #181: the page of the website the form was opened from; `websitePage.web.test.ts` owns which are taken.
jest.mock('../platform/websitePage', () => ({
  pageOfWebsite: jest.fn(() => null),
  openWebsitePage: jest.fn(),
}));
// The way out. Nothing else on this screen navigates.
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  // *Account & data*, drawn here once signed in, asks whether it is in front (#216).
  useIsFocused: jest.fn(() => true),
}));

/**
 * `../cloud/supabase` behind a getter, so each test decides what this build's one `cloud`
 * looks like. A plain object in the factory would be read once at import and pin every test to
 * one branch — and the branch that matters most here is the one where there is no backend at
 * all, which is the state `supabase.ts` says every screen must survive.
 */
let mockCloud: unknown = { configured: true, client: { itIsTheFakeClient: true } };
jest.mock('../cloud/supabase', () => ({
  get cloud() {
    return mockCloud;
  },
}));

const mockPage = pageOfWebsite as unknown as jest.Mock;
const mockAuthenticate = authenticate as unknown as jest.Mock;
const mockRequestReset = requestPasswordReset as unknown as jest.Mock;
const mockSetNewPassword = setNewPassword as unknown as jest.Mock;
const mockEndSession = endSession as unknown as jest.Mock;
const mockDeleteAccount = deleteAccount as unknown as jest.Mock;
const mockUseAuthSession = useAuthSession as unknown as jest.Mock;
const mockKeyboardShown = useKeyboardShown as unknown as jest.Mock;
const mockClosed = useNewAccountsClosed as unknown as jest.Mock;
const mockLogbookOwner = useLogbookOwner as unknown as jest.Mock;
const mockPendingChanges = usePendingChanges as unknown as jest.Mock;
const mockErase = (localLogbook as unknown as { erase: jest.Mock }).erase;
const mockSyncRequest = syncEngine.request as jest.Mock;

const CLIENT = { itIsTheFakeClient: true };
const SESSION = { access_token: 'fake', user: { id: 'u1', email: 'ales@example.com' } };

const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

/**
 * The one live read this screen makes, stubbed per render.
 *
 * `mockImplementation`, never `mockReturnValue` — the discipline DivesScreen.test.tsx and
 * SettingsScreen.test.tsx both keep: a stub modelling "one frozen answer forever" is the wrong
 * shape to reach for, and this screen genuinely re-renders as the session arrives.
 */
function stubSession({
  session = null,
  resolved = true,
}: { session?: unknown; resolved?: boolean } = {}) {
  mockUseAuthSession.mockImplementation(() => ({ session, resolved }));
}

beforeEach(() => {
  (useLinkFailedSince as jest.Mock).mockImplementation(() => null);
  mockCloud = { configured: true, client: CLIENT };
  stubSession();
  mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', adopted: 0, replaced: null }));
  mockEndSession.mockImplementation(async (): Promise<SignOutOutcome> => ({ ok: true }));
  mockRequestReset.mockImplementation(async (_c: unknown, email: string): Promise<ResetOutcome> => ({ kind: 'resetSent', email: email.trim() }));
  mockSetNewPassword.mockImplementation(async () => ({ ok: true }));
  mockLogbookOwner.mockImplementation(() => null);
  mockPendingChanges.mockImplementation(() => 0);
  mockErase.mockReset();
  mockErase.mockImplementation(async () => undefined);
  mockSyncRequest.mockClear();
  setAuthLinkState({ kind: 'idle' });
  dismissSignInNotice();
});

afterEach(() => {
  mockAuthenticate.mockReset();
  mockEndSession.mockReset();
  mockUseAuthSession.mockReset();
  alertSpy.mockClear();
  // The act running on *Account & data* is module state (`db/logbookAct.ts`).
  forgetLogbookAct();
  (router.back as jest.Mock).mockClear();
  (router.replace as jest.Mock).mockClear();
  (openWebsitePage as jest.Mock).mockClear();
});

function textIn(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.type === 'Text') : [])
    .flatMap((n) => n.children)
    .filter((c): c is string => typeof c === 'string');
}

/** The whole rendered text as one string, for asserting that something is absent — the
 * screen wraps a caption across several `Text` children, so a per-child search would miss a
 * sentence that is genuinely on screen. */
function screenText(t: RenderResult): string {
  return textIn(t).join(' ');
}

function buttonLabels(t: RenderResult): string[] {
  return (t.root ? t.root.queryAll((n) => n.props?.accessibilityRole === 'button') : []).map((n) =>
    String(n.props?.accessibilityLabel ?? ''),
  );
}

function findControl(t: RenderResult, label: string) {
  const [node] = t.root ? t.root.queryAll((n) => n.props?.accessibilityLabel === label) : [];
  return node;
}

async function pressControl(t: RenderResult, label: string) {
  const node = findControl(t, label);
  if (!node) throw new Error(`AccountScreen rendered no control labelled "${label}" (has: ${buttonLabels(t).join(', ')})`);
  await fireEvent.press(node);
}

function findField(t: RenderResult, label: string) {
  const [node] = t.root
    ? t.root.queryAll((n) => n.type === 'TextInput' && n.props?.accessibilityLabel === label)
    : [];
  if (!node) throw new Error(`AccountScreen did not render the "${label}" field`);
  return node;
}

/** Types a whole pair, which is what every attempt needs. */
async function typeCredentials(t: RenderResult, email: string, password: string) {
  await fireEvent.changeText(findField(t, 'Email'), email);
  await fireEvent.changeText(findField(t, 'Password'), password);
}

/** *Forgot password?*, then *Send link* on the page it opens (#152): what used to be one press. */
async function askForReset(t: RenderResult) {
  await pressControl(t, 'Forgot password?');
  await pressControl(t, 'Send link');
}

/** The buttons the platform Alert was actually asked to show — the third argument of the one
 * `Alert.alert` call, exactly as `confirmDestructive` passed it. Reading it off the real
 * `Alert` spy rather than mocking `platform/confirmDestructive` is what keeps the platform
 * module in the path, the same check `DiveDetailScreen.test.tsx` makes. */
function alertButtons(): { text?: string; style?: string; onPress?: () => void }[] {
  return (alertSpy.mock.calls[0]?.[2] ?? []) as { text?: string; style?: string; onPress?: () => void }[];
}

// ---------------------------------------------------------------------------------------
// The sentence §7.4 asks for
// ---------------------------------------------------------------------------------------

describe('the adoption sentence', () => {
  /** §7.4's own example wording. */
  it('says what happened, in the past tense, with the count', () => {
    expect(adoptionSentence(4)).toBe('4 dives from this phone were added to your logbook.');
  });

  /** The verb moves with the number, not just the noun: "1 dives ... were added" is the kind
   * of sentence that makes an app look unfinished. */
  it('reads correctly for a single dive', () => {
    expect(adoptionSentence(1)).toBe('1 dive from this phone was added to your logbook.');
  });

  /** A diver signing in on a fresh phone has no use for "0 dives ... were added", and it is
   * also what an adoption that could not run reports. */
  it('says nothing at all when nothing was adopted', () => {
    expect(adoptionSentence(0)).toBeNull();
    expect(adoptionSentence(-1)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// The five states
// ---------------------------------------------------------------------------------------

/**
 * `supabase.ts` deliberately says nothing about a missing or refused configuration — "this
 * module owns the fact and not the telling... The sign-in surface M2 builds is what reads
 * `cause` and says so, once, to someone who asked." This is the one place that promise is
 * kept, so if it broke, nothing anywhere would report a build with no backend.
 */
describe('with no backend in this build', () => {
  it('names the variables the build did not supply, and offers no form to fill in', async () => {
    mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'] };

    const t = await render(<AccountScreen />);

    expect(screenText(t)).toContain('EXPO_PUBLIC_SUPABASE_URL');
    expect(screenText(t)).toContain('EXPO_PUBLIC_SUPABASE_ANON_KEY');
    expect(buttonLabels(t)).not.toContain('Sign in');
  });

  /** The other half of the union: both values were supplied and `createClient` refused them,
   * which is a typo the owner cannot otherwise see. */
  it('quotes the refusal when the values were supplied and rejected', async () => {
    mockCloud = { configured: false, missing: [], cause: new Error('Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.') };

    const t = await render(<AccountScreen />);

    expect(screenText(t)).toContain('Invalid supabaseUrl');
  });

  /** Review of PR #52: the caption's own 4 pt (its offset inside the field card's column) had
   * replaced the body's 16, and the sentence ran 4 pt from the screen edge. */
  it('keeps the message on the content column', async () => {
    mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL'] };

    const t = await render(<AccountScreen />);
    const styles = makeStyles('light');
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && String(n.children.join('')).includes('EXPO_PUBLIC_SUPABASE_URL')) : [];
    const caption = text?.parent;
    expect(caption?.props.style).toBe(styles.accountCaption);
    expect(caption?.parent?.props.style).toBe(styles.accountBody);
  });

  /** A screen with nothing on it is exactly the one a diver most needs to leave. */
  it('still offers the way out', async () => {
    mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL'] };

    const t = await render(<AccountScreen />);
    await pressControl(t, 'Go back');

    expect(router.back).toHaveBeenCalledTimes(1);
  });
});

/**
 * M1f's rule, which `DiveDetailScreen` and `GearPresetScreen` both apply to their own
 * not-found branches: a screen must not claim "you are not signed in" before anything has
 * looked. `useAuthSession` exists to make that distinguishable at all.
 */
describe('before the session read has answered', () => {
  it('says nothing about being signed in or out, and still offers the way out', async () => {
    stubSession({ session: null, resolved: false });

    const t = await render(<AccountScreen />);

    expect(buttonLabels(t)).toEqual(['Go back']);
    expect(screenText(t)).not.toContain('Signed in as');
  });
});

describe('signed out', () => {
  it('offers an email, a password and one action', async () => {
    const t = await render(<AccountScreen />);

    expect(findField(t, 'Email')).toBeDefined();
    expect(findField(t, 'Password')).toBeDefined();
    // ...and, since 2026-11-14, the way back from a forgotten password, under the password row.
    expect(buttonLabels(t)).toEqual(['Go back', 'Forgot password?', 'Sign in', 'Create an account']);
  });

  // Issue #5's *Not set* is a logbook value's word; a credentials form reads like every other one,
  // blank until something is typed, and announces nothing in the value's place.
  it('keeps the sign-in fields blank', async () => {
    const t = await render(<AccountScreen />);

    expect(screenText(t)).not.toContain('Not set');
    for (const label of ['Email', 'Password']) {
      expect(findField(t, label).props.value).toBe('');
      expect(findField(t, label).props.accessibilityValue).toBeUndefined();
      expect(findField(t, label).props.placeholder).toBeUndefined();
    }
  });

  /**
   * §7.4, said before anything is typed: the dives already on this phone are kept, and join the
   * account. **That the account is optional is no longer said here** (the owner, 2026-11-16) —
   * the offer card that leads to this screen says it, and this screen is where a diver has
   * already chosen to look.
   */
  it('says the dives already on this phone come with it, before it asks for anything', async () => {
    const t = await render(<AccountScreen />);

    expect(textIn(t)).toContain('Dives already on this phone come with you.');
    expect(screenText(t)).not.toContain('optional');
  });

  /**
   * **All three of §1's reasons, because since M2o all three are true.** §2.3's *add this to the
   * catalogue* offer is absent for a guest by design (a row reading "sign in to add this" would be
   * a dead control on the app's most-used gesture), so the screen that answers "what would an
   * account get me" has to say all three — the offer card that leads here names them in a word
   * each (*Community* for the third), and this screen says each in full.
   *
   * Each clause separately, rather than the whole sentence in one `toContain`: a rewording that
   * kept the words and dropped a reason is exactly the drift this is for.
   */
  it('names all three things §1 says an account is for', async () => {
    const t = await render(<AccountScreen />);
    const said = textIn(t);

    // The offer card's three words, each said in full (`AccountPerks`, one list for both).
    expect(said).toContain('Your dives backed up as you log them');
    expect(said).toContain('Your logbook on your other devices');
    expect(said).toContain('Share new sites and centres with other divers');
  });

  /**
   * **One card holds both rows** (the design canvas's screen 19; the owner: "hard to distinguish
   * inputs from buttons"). A surface block that is plainly the form, with the row grammar kept
   * inside it — and both inputs in the SAME card, or the block would be two boxes again.
   */
  it('groups both rows in one card', async () => {
    const t = await render(<AccountScreen />);
    const styles = makeStyles('light');
    const cards = t.root ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(styles.accountFieldCard)) : [];
    expect(cards).toHaveLength(1);
    const card = cards[0];
    if (!card) throw new Error('no field card');
    const inside = card.queryAll((n) => n.type === 'TextInput').map((n) => n.props?.accessibilityLabel);
    expect(inside).toEqual(['Email', 'Password']);
  });

  /** It was a muted label hanging under the password row, and read as a third row. */
  it('draws Forgot password? as a pill, not as another row', async () => {
    const t = await render(<AccountScreen />);
    const forgot = findControl(t, 'Forgot password?');
    if (!forgot) throw new Error('no Forgot password? control');
    const styles = makeStyles('light');
    const pill = forgot.queryAll((n) => [n.props?.style].flat(5).includes(styles.accountForgotPill));
    expect(pill).toHaveLength(1);
    // §0.6's quiet control — the same definition the day strip's *Reorder* and a planned dive's
    // *Complete dive* wear, never a look-alike.
    expect(styles.accountForgotPill).toBe(styles.dayStripActionPill);
  });

  /**
   * **The one secret this app handles.** A password field rendering in the clear is the exact
   * failure §0.6 collects — "shipped once and only found by using the app" — because nothing
   * about it errors, and the other two props are what stop a device silently rewriting a
   * credential the diver cannot then reproduce.
   */
  it('masks the password, and lets the device correct neither row', async () => {
    const t = await render(<AccountScreen />);

    const password = findField(t, 'Password');
    expect(password.props.secureTextEntry).toBe(true);
    expect(password.props.autoCapitalize).toBe('none');
    expect(password.props.autoCorrect).toBe(false);

    const email = findField(t, 'Email');
    expect(email.props.secureTextEntry).toBeUndefined();
    expect(email.props.autoCapitalize).toBe('none');
    expect(email.props.autoCorrect).toBe(false);
    expect(email.props.keyboardType).toBe('email-address');
  });

  /** The mode is one value, and the action, the switch and the call are three views of it. */
  it('switches to creating an account, and the action says so', async () => {
    const t = await render(<AccountScreen />);

    await pressControl(t, 'Create an account');

    expect(buttonLabels(t)).toEqual(['Go back', 'Create account', 'I already have an account']);

    await pressControl(t, 'I already have an account');
    expect(buttonLabels(t)).toEqual(['Go back', 'Forgot password?', 'Sign in', 'Create an account']);
  });

  it('signs in with what was typed, in the mode on screen, through the app’s own seam', async () => {
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');

    await pressControl(t, 'Sign in');

    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
    const [client, mode, credentials, seam] = mockAuthenticate.mock.calls[0] as unknown[];
    expect(mode).toBe('signIn');
    expect(credentials).toEqual({ email: 'ales@example.com', password: 'hunter2' });
    /**
     * **The last two are `toBe`, and that is the whole point of them.** Written as
     * `toHaveBeenCalledWith(CLIENT, 'signIn', …, localLogbook)` this test passes with the
     * screen handing over an inline `{ wired: false }` — found by making exactly that edit and
     * watching the suite stay green, because `toHaveBeenCalledWith` compares structurally and
     * the app's seam and a fresh copy of it were the same shape while it was unwired. A copy is
     * precisely the defect `cloud/localLogbook.ts` exists to name: it went on working for as
     * long as the seam did nothing, and would have been the one call site left behind when M2g
     * wired it — which is exactly what has now happened to every other copy that existed.
     *
     * The client is pinned the same way, for the same reason: `cloud` holds exactly one, and a
     * screen constructing its own would build a second `GoTrueClient` against one storage key
     * (`supabase.ts`, "Why a module-scope constant").
     */
    expect(seam).toBe(localLogbook);
    expect(client).toBe(CLIENT);
  });

  it('creates an account when that is the mode', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({
      kind: 'confirmationSent',
      email: 'ales@example.com',
    }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Create an account');

    await pressControl(t, 'Create account');

    expect(mockAuthenticate.mock.calls[0]?.[1]).toBe('signUp');
  });

  /** §0.6: "A field error is text, not a field. Muted, trailing, under the row it belongs
   * to." Never a dialog, and never a control that silently does nothing. */
  it('shows what went wrong as text on the screen', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({
      kind: 'failed',
      message: credentialsRejected(),
    }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'wrong');

    await pressControl(t, 'Sign in');

    expect(textIn(t)).toContain(credentialsRejected());
    expect(alertSpy).not.toHaveBeenCalled();
  });

  /**
   * §0.6: "under the row it belongs to." **Found by looking at the screen** — with one note
   * slot, "Enter your email address." rendered under *Password*, a sentence pointing two rows
   * up, and every test in this file was green. Asserted positionally, on the order the screen
   * actually draws its text in, because that order IS the claim: a note in the right words in
   * the wrong place is the defect.
   */
  it('puts a refusal about the email under the email row', async () => {
    // The REAL rule decides which row (`credentialRefusal` survives the module mock through
    // `jest.requireActual`), so this cannot drift into asserting the screen's own idea of it.
    mockAuthenticate.mockImplementation(async (_c: unknown, _m: unknown, credentials: Credentials): Promise<AuthOutcome> => {
      const refusal = credentialRefusal(credentials);
      return refusal === null
        ? { kind: 'signedIn', adopted: 0, replaced: null }
        : { kind: 'failed', message: refusal.message, field: refusal.field };
    });
    const t = await render(<AccountScreen />);

    await pressControl(t, 'Sign in');

    const lines = textIn(t);
    expect(lines).toContain(emailRequired());
    expect(lines.indexOf(emailRequired())).toBeGreaterThan(lines.indexOf('Email'));
    expect(lines.indexOf(emailRequired())).toBeLessThan(lines.indexOf('Password'));
  });

  /**
   * The other half of the same rule, and the reason there are two slots rather than two
   * messages: the server answers a wrong password and an unknown address with one
   * `invalid_credentials`, on purpose, so pinning it to a row would be this app inventing the
   * answer the server withheld. It lands under the last row of the pair it is about.
   */
  /** Review of PR #52: inside the field card a refusal trails into its value's column — the
   * card's inner inset, not the screen's — or it stands 2 pt off the value it is about. */
  it('trails a refusal in the card on the column its row’s value ends on', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'failed', message: credentialsRejected() }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'wrong');
    await pressControl(t, 'Sign in');

    const styles = makeStyles('light');
    const [text] = t.root ? t.root.queryAll((n) => n.type === 'Text' && n.children.includes(credentialsRejected())) : [];
    const note = StyleSheet.flatten(text?.parent?.props.style);
    expect(note.paddingHorizontal).toBe(StyleSheet.flatten(styles.formFieldCardGrouped)!.paddingHorizontal);
    expect(StyleSheet.flatten(styles.accountReadRow)!.paddingHorizontal).toBe(note.paddingHorizontal);
    expect(StyleSheet.flatten(styles.accountFieldDivider)!.marginLeft).toBe(note.paddingHorizontal);
  });

  it('puts what the server said under the pair, not under one row of it', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({
      kind: 'failed',
      message: credentialsRejected(),
    }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'wrong');

    await pressControl(t, 'Sign in');

    const lines = textIn(t);
    expect(lines.indexOf(credentialsRejected())).toBeGreaterThan(lines.indexOf('Password'));
  });

  /** A sentence about credentials the diver has already changed is a stale complaint. */
  it('drops the message the moment either row is edited', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({
      kind: 'failed',
      message: credentialsRejected(),
    }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'wrong');
    await pressControl(t, 'Sign in');
    expect(textIn(t)).toContain(credentialsRejected());

    await fireEvent.changeText(findField(t, 'Password'), 'wrong-b');

    expect(textIn(t)).not.toContain(credentialsRejected());
  });

  /**
   * §10's in-flight guard, in the half that actually enforces anything.
   *
   * **The two presses land with no render between them, deliberately** (`doubleTap`). Written
   * as two awaited presses this test passes with the `busyRef` deleted — the first press
   * re-renders with `disabled={busy}` and `fireEvent.press` then refuses a disabled control, so
   * the assertion is satisfied by the render flag and never touches the ref. That is the
   * guard-that-cannot-fail shape this project keeps finding, and it was found here by deleting
   * the ref and watching the suite stay green. Back to back with no render in between, the
   * second press meets a control still announcing itself enabled, which is exactly the
   * double-tap a thumb produces and exactly what only the synchronous ref can turn away. (It
   * used to fire two `fireEvent.press` inside one `act()`, which made React print
   * "overlapping act() calls" — #61, and `doubleTap`'s docblock says why.)
   */
  it('sends one request for a double tap, before any re-render could disable the control', async () => {
    let settle: ((outcome: AuthOutcome) => void) | undefined;
    mockAuthenticate.mockImplementation(
      () =>
        new Promise<AuthOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    const action = findControl(t, 'Sign in');
    if (!action) throw new Error('AccountScreen rendered no action');
    // The premise: the control is enabled at the moment BOTH presses land.
    expect(action.props.accessibilityState).toEqual({ disabled: false, busy: false });

    await doubleTap(action);

    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
    // ...and the flag has since done its own, different job: saying so on screen.
    expect(findControl(t, 'Sign in')?.props.accessibilityState).toEqual({ disabled: true, busy: true });

    await act(async () => {
      settle?.({ kind: 'signedIn', adopted: 0, replaced: null });
    });
  });

  /** §1 binds the control itself: a diver with an empty form still gets a button that does
   * something, and the refusal is a sentence rather than a dead control. */
  it('never disables the action for what has been typed', async () => {
    const t = await render(<AccountScreen />);

    expect(findControl(t, 'Sign in')?.props.accessibilityState).toEqual({ disabled: false, busy: false });
  });
});

/**
 * The owner switched email confirmation **on** (M2e), so creating an account does not sign
 * anybody in. This state is what says so.
 */
describe('after a sign-up that sent a confirmation', () => {
  async function signUpSuccessfully(): Promise<RenderResult> {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({
      kind: 'confirmationSent',
      email: 'ales@example.com',
    }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, '  ales@example.com ', 'hunter2');
    await pressControl(t, 'Create an account');
    await pressControl(t, 'Create account');
    return t;
  }

  /**
   * **The address, shown back.** A typo at registration is the failure confirmation exists to
   * catch, and it is caught only if the diver can see what was sent to. It is the normalised
   * address `authenticate` reports, not the raw text still sitting in the field.
   */
  it('says to check the email, and shows which address it went to', async () => {
    const t = await signUpSuccessfully();

    expect(screenText(t)).toContain('Check your email');
    expect(textIn(t)).toContain('ales@example.com');
    expect(screenText(t)).toContain('Open the link in that email');
  });

  /**
   * Nothing was pushed, because nobody is signed in. §7.4's sentence here would be a claim
   * about a logbook that does not exist yet.
   */
  it('claims nothing about dives being added', async () => {
    const t = await signUpSuccessfully();

    expect(screenText(t)).not.toContain('added to your logbook');
  });

  it('offers Back to sign in as the footer’s one button', async () => {
    const t = await signUpSuccessfully();

    expect(controlsUnder(footerOf(t))).toEqual(['Back to sign in']);
  });

  it('offers a way back to the form, in sign-in mode', async () => {
    const t = await signUpSuccessfully();

    await pressControl(t, 'Back to sign in');

    expect(buttonLabels(t)).toEqual(['Go back', 'Forgot password?', 'Sign in', 'Create an account']);
  });
});

describe('signed in', () => {
  /**
   * **A sign-in that works closes the page** (#152, the owner's pick A on the board b152): back where
   * it was opened from. The form stays as the page goes, ring and all, so *Signed in as* never flashes
   * up on the way out.
   */
  it('closes the page once a sign-in works, the form going with it', async () => {
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(router.back).toHaveBeenCalledTimes(1);
    // The session arrives through `useAuthSession`, exactly as it does in the app.
    stubSession({ session: SESSION });
    await t.rerender(<AccountScreen />);
    expect(screenText(t)).not.toContain('Signed in as');
    expect(findControl(t, 'Sign in')?.queryAll((n) => n.props?.testID === 'busy-ring')).toHaveLength(1);
  });

  it('stays, and says why, when the sign-in did not work', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'failed', message: credentialsRejected() }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(router.back).not.toHaveBeenCalled();
    expect(textIn(t)).toContain(credentialsRejected());
  });

  /** §7.4's adoption message, which the page that closed can no longer say: the Dives list does. */
  it('leaves what the sign-in did with this phone’s dives for the Dives list, without blocking', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', adopted: 4, replaced: null }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(signInNotice()).toEqual({ adopted: 4, replaced: null });
    expect(signInNoticeLines(signInNotice()!)).toEqual(['4 dives from this phone were added to your logbook.']);
    // A statement, not a dialog (§7.4).
    expect(alertSpy).not.toHaveBeenCalled();
  });

  /** #181: the website's *Sign in* opens this form with the page somebody was on. */
  describe('opened from a page of the website', () => {
    const PAGE = '/site/ss-thistlegorm-42d4ef96207f';
    beforeEach(() => mockPage.mockImplementation(() => PAGE));
    afterEach(() => mockPage.mockImplementation(() => null));
    const nowhereInTheApp = () => {
      expect(router.back).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
    };

    it('goes back to it once a sign-in works, the form staying as it goes', async () => {
      const t = await render(<AccountScreen />);
      await typeCredentials(t, 'ales@example.com', 'hunter2');
      await pressControl(t, 'Sign in');
      stubSession({ session: SESSION });
      await t.rerender(<AccountScreen />);

      expect(openWebsitePage).toHaveBeenCalledTimes(1);
      expect(openWebsitePage).toHaveBeenCalledWith(PAGE);
      nowhereInTheApp();
      expect(screenText(t)).not.toContain('Signed in as');
    });

    it.each([
      ['brought this browser’s dives into the account', { adopted: 4, replaced: null }],
      ['removed somebody else’s logbook', { adopted: 0, replaced: { id: 'u0', email: 'eva@example.com' } }],
    ])('stays in the app when it %s: the Dives list says so, and nothing is sent yet', async (_what, did) => {
      mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', ...did }));
      const t = await render(<AccountScreen />);
      await typeCredentials(t, 'ales@example.com', 'hunter2');
      await pressControl(t, 'Sign in');
      stubSession({ session: SESSION });
      await t.rerender(<AccountScreen />);

      expect(openWebsitePage).not.toHaveBeenCalled();
      expect(router.replace).toHaveBeenCalledWith('/');
      expect(signInNotice()).toEqual(did);
    });

    /** The form says *1 change in it hasn’t been sent. Sign in as … to send it.*, and it is sent from here. */
    it('stays in the app while something is still to be sent', async () => {
      mockPendingChanges.mockImplementation(() => 1);
      const t = await render(<AccountScreen />);
      await typeCredentials(t, 'ales@example.com', 'hunter2');
      await pressControl(t, 'Sign in');
      expect(openWebsitePage).not.toHaveBeenCalled();
      expect(router.replace).toHaveBeenCalledWith('/');
      expect(signInNotice()).toBeNull();
    });

    it('goes back at once when somebody is signed in already', async () => {
      stubSession({ session: SESSION });
      const t = await render(<AccountScreen />);
      expect(openWebsitePage).toHaveBeenCalledWith(PAGE);
      expect(screenText(t)).not.toContain('Signed in as');
      nowhereInTheApp();
    });

    it('stays when the session comes by a mail’s link in another tab, since the logbook is sent from this one, and goes back by Back', async () => {
      const t = await render(<AccountScreen />);
      stubSession({ session: SESSION });
      await t.rerender(<AccountScreen />);
      expect(openWebsitePage).not.toHaveBeenCalled();
      expect(screenText(t)).toContain('Signed in as');
      await pressControl(t, 'Go back');
      expect(openWebsitePage).toHaveBeenCalledWith(PAGE);
      nowhereInTheApp();
    });

    /** An export that waits for the rest of the logbook says that one may go on using Ponor: the website would end it. */
    it('keeps Back in the app while an act on the logbook runs', async () => {
      const t = await render(<AccountScreen />);
      stubSession({ session: SESSION });
      await act(async () => void beginLogbookAct('exportJson'));
      await t.rerender(<AccountScreen />);
      await pressControl(t, 'Go back');
      expect(openWebsitePage).not.toHaveBeenCalled();
      expect(router.back).toHaveBeenCalledTimes(1);
    });

    it('waits for the answer whether anybody is', async () => {
      stubSession({ resolved: false });
      await render(<AccountScreen />);
      expect(openWebsitePage).not.toHaveBeenCalled();
    });

    it('asks for the new password first when one is owed', async () => {
      setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: null });
      stubSession({ session: SESSION });
      const t = await render(<AccountScreen />);
      expect(openWebsitePage).not.toHaveBeenCalled();
      await pressControl(t, 'Go back');
      expect(openWebsitePage).toHaveBeenCalledWith(PAGE);
    });

    it('goes back there by Back too', async () => {
      const t = await render(<AccountScreen />);
      await pressControl(t, 'Go back');
      expect(openWebsitePage).toHaveBeenCalledWith(PAGE);
      nowhereInTheApp();
    });

    it('stays when the sign-in did not work', async () => {
      mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'failed', message: credentialsRejected() }));
      const t = await render(<AccountScreen />);
      await typeCredentials(t, 'ales@example.com', 'hunter2');
      await pressControl(t, 'Sign in');
      expect(openWebsitePage).not.toHaveBeenCalled();
      expect(textIn(t)).toContain(credentialsRejected());
    });
  });

  it('leaves nothing when there was nothing to adopt', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', adopted: 0, replaced: null }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(router.back).toHaveBeenCalledTimes(1);
    expect(signInNotice()).toBeNull();
  });

  /**
   * **The secret does not outlive the call it was typed for.** The screen does not unmount on
   * success — the session arrives and re-renders this same component — so anything left in
   * that state variable would still be in memory behind the signed-in view.
   */
  it('keeps nothing of the password once the attempt succeeded', async () => {
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'correct-horse-battery-staple');

    await pressControl(t, 'Sign in');

    expect(findField(t, 'Password').props.value).toBe('');
  });
});

// ---------------------------------------------------------------------------------------
// Signed in, this route is *Account & data* (#163)
// ---------------------------------------------------------------------------------------

describe('signed in, the page it draws', () => {
  afterEach(() => {
    mockDeleteAccount.mockReset();
  });

  /**
   * **One session read, the screen's** (review of #163). The page this route draws signed in used
   * to make a read of its own, and a read starts unanswered (`useAuthSession`): for a frame the
   * page stood there titled and empty, under the *Account* this screen had just drawn. Each read
   * here answers the way the real hook does on its first render — this screen's has answered by
   * now, and any other has not, and never will in this test.
   */
  it('draws Account & data whole at once, from this screen’s own session read', async () => {
    let reads = 0;
    mockUseAuthSession.mockImplementation(() => {
      const [read] = useState(() => ++reads);
      return read === 1 ? { session: SESSION, resolved: true } : { session: null, resolved: false };
    });
    const t = await render(<AccountScreen />);
    expect(textIn(t)).toContain(t0('settings.accountData'));
    expect(textIn(t)).toContain('ales@example.com');
    expect(buttonLabels(t)).toEqual(expect.arrayContaining(['Sign out', 'Export as CSV', 'Import dives', 'Delete account']));
  });

  /**
   * **A deletion's farewell is said here too** (review of #163). Every mail link lands on this
   * route, so a signed-in diver can be on it when they delete their account. The deletion ends the
   * session, and this screen used to trade the page for the sign-in form in that moment — taking
   * the only sentence that says the account is gone with it. On `/account-data` the page stays,
   * a guest's, and says so (AccountDataScreen.test.tsx); it must here as well.
   *
   * Both orders, because the session ends **inside** the deletion (`endDeadSession`, cloud/auth.ts):
   * the screen can hear the session go before the deletion has answered.
   */
  it.each([
    ['once the deletion has answered', false],
    ['before the deletion has answered', true],
  ])('keeps a deletion’s farewell on screen when the session goes %s, not the sign-in form', async (_when, sessionGoesFirst) => {
    let answer: (outcome: DeleteAccountOutcome) => void = () => {};
    mockDeleteAccount.mockImplementation(
      () =>
        new Promise<DeleteAccountOutcome>((resolve) => {
          answer = resolve;
        }),
    );
    stubSession({ session: SESSION });
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Delete account');
    const destructive = alertButtons().find((button) => button.style === 'destructive');
    await act(async () => {
      destructive?.onPress?.();
    });

    // The session goes, exactly as it does in the app.
    const sessionGoes = async () => {
      stubSession();
      await act(async () => {
        await t.rerender(<AccountScreen />);
      });
    };
    if (sessionGoesFirst) await sessionGoes();
    await act(async () => {
      answer({ kind: 'deleted', sitesKept: 2, centresKept: 0 });
    });
    if (!sessionGoesFirst) await sessionGoes();

    expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');
    expect(textIn(t)).toContain('2 dive sites you added stay in the community catalogue.');
    expect(() => findField(t, 'Email')).toThrow();
    expect(buttonLabels(t)).not.toContain('Sign in');
    expect(buttonLabels(t)).not.toContain('Delete account');
  });

  /** Deletes through the page this route draws, and answers with `outcome`. */
  async function deleteFromHere(t: RenderResult, outcome: DeleteAccountOutcome) {
    mockDeleteAccount.mockImplementation(async () => outcome);
    await pressControl(t, 'Delete account');
    const destructive = alertButtons().find((button) => button.style === 'destructive');
    await act(async () => {
      destructive?.onPress?.();
    });
  }

  /** The session goes, as a sign-out ends it. */
  async function sessionEnds(t: RenderResult) {
    stubSession();
    await act(async () => {
      await t.rerender(<AccountScreen />);
    });
  }

  /**
   * **A refused deletion leaves this route as it was** (#163, the owner's call of 15 Dec). The page is
   * kept once a deletion is asked for, since a deletion that works ends the session before it answers.
   * One that was refused took nothing, and the session it left signs out like any other: to the form.
   */
  it('signs out to the form after a deletion that was refused, as it did before one was asked for', async () => {
    stubSession({ session: SESSION });
    const t = await render(<AccountScreen />);
    await deleteFromHere(t, { kind: 'failed', message: deleteAccountFailed(), accountGone: false });
    expect(textIn(t)).toContain(deleteAccountFailed());

    await sessionEnds(t);

    expect(findField(t, 'Email')).toBeDefined();
    expect(buttonLabels(t)).toContain('Sign in');
    expect(textIn(t)).not.toContain(deleteAccountFailed());
  });

  /**
   * **The farewell is about the account that went** (#163, the owner's call of 15 Dec). From the guest's
   * page drawn here, the card opens the sign-in form over it, and a sign-in that works comes back to this
   * same screen: the next account's controls stand there, without the last one's farewell above them.
   */
  it('drops a deletion’s farewell when another account signs in', async () => {
    stubSession({ session: SESSION });
    const t = await render(<AccountScreen />);
    await deleteFromHere(t, { kind: 'deleted', sitesKept: 0, centresKept: 0 });
    await sessionEnds(t);
    expect(textIn(t)).toContain('Your account is deleted, and its logbook with it.');

    stubSession({ session: { access_token: 'fake', user: { id: 'u2', email: 'petr@example.com' } } });
    await act(async () => {
      await t.rerender(<AccountScreen />);
    });

    expect(textIn(t)).not.toContain('Your account is deleted, and its logbook with it.');
    expect(textIn(t)).toContain('petr@example.com');
    expect(buttonLabels(t)).toContain('Delete account');
  });

  /**
   * **The page is kept for the farewell, and only while nobody is signed in** (#163). Once another
   * account has signed in after the deletion, this route is that account's like any other, and its
   * sign-out lands on the form.
   */
  it('signs out to the form once another account has signed in after a deletion', async () => {
    stubSession({ session: SESSION });
    const t = await render(<AccountScreen />);
    await deleteFromHere(t, { kind: 'deleted', sitesKept: 0, centresKept: 0 });
    await sessionEnds(t);
    stubSession({ session: { access_token: 'fake', user: { id: 'u2', email: 'petr@example.com' } } });
    await act(async () => {
      await t.rerender(<AccountScreen />);
    });
    expect(textIn(t)).toContain('petr@example.com');

    await sessionEnds(t);

    expect(findField(t, 'Email')).toBeDefined();
    expect(buttonLabels(t)).toContain('Sign in');
  });

  // The account went and only the phone's copy stayed: the page stays to say so, as after a deletion that worked.
  it('keeps the page, and what it says, when the account went and the phone could not be cleared', async () => {
    stubSession({ session: SESSION });
    const t = await render(<AccountScreen />);
    await deleteFromHere(t, { kind: 'failed', message: accountDeletedDeviceKept(), accountGone: true });

    await sessionEnds(t);

    expect(textIn(t)).toContain(accountDeletedDeviceKept());
    expect(() => findField(t, 'Email')).toThrow();
    expect(buttonLabels(t)).not.toContain('Delete account');
  });
});

// ---------------------------------------------------------------------------------------
// §0.1 and §0.6: this screen speaks the app's language and draws nothing
// ---------------------------------------------------------------------------------------

/**
 * §0.4/§0.1's guard (`src/testing/unexpectedGraphics.ts`): nothing on this screen is painted
 * with anything `makeStyles(scheme)` did not hand out. A sign-in screen is where a default
 * style language arrives by reflex — §0.6's own origin is "a screen that was built to spec and
 * then styled by default into a different language" — so this is the check that it did not.
 */
describe('the app’s own visual language', () => {
  it.each([
    ['signed out', null],
    ['signed in', SESSION],
  ])('draws no graphic and no colour of its own (%s)', async (_label, session) => {
    stubSession({ session });

    const t = await render(<AccountScreen />);

    // `useColorScheme()` reports light under Jest, so the guard has to be given the sheet that
    // actually rendered.
    expect(unexpectedGraphics(t, 'light')).toEqual([]);
  });

  /**
   * §0.6: "Leaving a screen has one treatment everywhere." Asserted by identity against the
   * sheet, so this cannot drift into a second treatment for the same object — which is what
   * `backControl` (theme/styles.ts) was written to have stopped.
   */
  it('leaves by the same control the dive form and the dive detail leave by', async () => {
    const t = await render(<AccountScreen />);

    const back = findControl(t, 'Go back');
    // Worn beside its held dim's slot since #5 (`pressedStyle`).
    expect([back?.props.style].flat()).toContain(makeStyles('light').formBack);
  });

  /**
   * **‹ Back, not ‹ Settings** (issue #24). M3k's rule: a way out names a destination only when
   * the screen has exactly one way in — and the first-run card is a second one. The pop goes
   * wherever the diver came from; only a cold deep link falls back to Settings.
   */
  it('names no destination on its way out, because two screens open it', async () => {
    const t = await render(<AccountScreen />);

    expect(textIn(t)).toContain('‹ Back');
    expect(textIn(t)).not.toContain('‹ Settings');
  });

  /** The primary action is the app's one button treatment (§0.1: inverted ink, monochrome),
   * not a shape invented for a login screen. */
  it('uses the app’s one button treatment for its primary action', async () => {
    const t = await render(<AccountScreen />);

    expect([findControl(t, 'Sign in')?.props.style].flat()).toContain(makeStyles('light').action);
  });
});

// ---------------------------------------------------------------------------------------
// Where the two controls of the bottom block are (M2f)
// ---------------------------------------------------------------------------------------

/** The fixed footer, found by the style it is drawn with rather than by its position in the
 * tree — DiveFormScreen.test.tsx locates its own the same way, and for the same reason: an
 * index would go on matching whatever ended up last. */
function footerOf(t: RenderResult) {
  const [footer] = t.root
    ? t.root.queryAll((n) => [n.props?.style].flat(5).includes(makeStyles('light').formFooter))
    : [];
  if (!footer) throw new Error('AccountScreen rendered no footer');
  return footer;
}

/** The scrolling content, by the one prop only a ScrollView has. */
function scrollOf(t: RenderResult) {
  const [scroll] = t.root ? t.root.queryAll((n) => n.props?.contentContainerStyle !== undefined) : [];
  if (!scroll) throw new Error('AccountScreen rendered no scroll');
  return scroll;
}

/** The controls **inside** one node, in the order it draws them. `queryAll` does not return
 * the node it is called on, so a footer that is itself pressable could not pad this. */
function controlsUnder(node: ReturnType<typeof footerOf>): string[] {
  return node
    .queryAll((n) => n.props?.accessibilityRole === 'button')
    .map((n) => String(n.props?.accessibilityLabel ?? ''));
}

/**
 * **The defect M2f fixed, and the only kind of assertion that could have caught it.**
 *
 * The mode toggle shipped at the end of the scrolling content, where — measured on an iPhone
 * 17 Pro — it floated ~150 pt below the password row with ~400 pt of empty screen under it,
 * centred while every other element on the screen is left-aligned on the content inset. It
 * belongs to the primary action, because what it says is "the button below is the wrong verb
 * for me", so it is drawn with that button in the one bottom block.
 *
 * **Every test in this file was green while it was wrong**, and the labels-and-order check in
 * `signed out` above was green too: which parent a control hangs off is a layout fact, and a
 * Jest tree has no layout. So these assert CONTAINMENT, which is the part of a layout that
 * does live in the tree — the footer holds both, the scroll holds neither.
 */
describe('the mode toggle and the action it belongs to', () => {
  it('draws both in the one bottom block, the action leading', async () => {
    const t = await render(<AccountScreen />);

    expect(controlsUnder(footerOf(t))).toEqual(['Sign in', 'Create an account']);
  });

  /** The toggle was a muted label the owner could not tell from text; it is a button now —
   * outlined, so the filled primary above it is still the one thing the screen is for. */
  it('switches mode with an outlined button under the primary', async () => {
    const t = await render(<AccountScreen />);

    expect([findControl(t, 'Create an account')?.props.style].flat()).toContain(makeStyles('light').secondaryAction);
  });

  /** The other half, and not a restatement of it: the first would still pass with the toggle
   * drawn twice, once in each place. **One control does live in the content since 2026-11-14**
   * — *Forgot password?* — and it is the exception that proves the rule rather than a breach
   * of it: it is about the password ROW, so it is drawn with the row, the way a field's own
   * clear control is; the toggle is about the BUTTON, so it stays with the button. */
  it('leaves only the password row’s own control in the scrolling content', async () => {
    const t = await render(<AccountScreen />);

    expect(controlsUnder(scrollOf(t))).toEqual(['Forgot password?']);
  });

  /** The pair is the arrangement, not the two strings that happen to be in it — the whole
   * point of the control is that both of its labels appear. */
  it('keeps the pairing after the mode is switched', async () => {
    const t = await render(<AccountScreen />);

    await pressControl(t, 'Create an account');

    expect(controlsUnder(footerOf(t))).toEqual(['Create account', 'I already have an account']);
    // A new account has no password to forget.
    expect(controlsUnder(scrollOf(t))).toEqual([]);
  });

  /**
   * §0.5's floor, **met by the box and not by `hitSlop`** — the combination
   * `CLEAR_HIT_SLOP`'s own note (FormField.tsx) was written about: an invisible target is
   * free to point somewhere the ink is not, and one did, 21 dp inward over the word
   * "carried", so tapping a label cleared the field. This control is a text link in a block
   * with a full-width button, which is exactly where a compact label stretched by slop gets
   * reached for.
   */
  it('reaches the 48 dp floor with a real box, carrying no slop', async () => {
    const t = await render(<AccountScreen />);

    expect(findControl(t, 'Create an account')?.props.hitSlop).toBeUndefined();
    const toggle = StyleSheet.flatten(makeStyles('light').secondaryAction)!;
    expect(toggle.minHeight).toBe(48);
  });

  /**
   * **The clearance under the block is still the device's**, and the block being measured is
   * the one both controls are in — the two halves are one test because either alone is an
   * arbitrary claim about a number. §10 records this project putting a bottom control under
   * the device's own chrome and fixing it twice, and M2f added an element BELOW the button
   * that had that clearance, which is precisely how it would be spent by accident.
   */
  it('spends the device’s own bottom inset on the block that holds them', async () => {
    const footerAt = async (bottom: number) => {
      const t = await render(
        <SafeAreaProvider
          initialMetrics={{ frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom } }}
        >
          <AccountScreen />
        </SafeAreaProvider>,
      );
      const footer = footerOf(t);
      const style = [footer.props.style].flat(5).filter(Boolean) as Record<string, unknown>[];
      // LAST wins, not first: RN resolves a style array in order, and `formFooter` carries a
      // base `paddingBottom` the call site's device value overrides. Reading the first would
      // report the sheet's own number and conclude the footer ignores the device.
      const padding = style.reduce<unknown>((acc, s) => (s.paddingBottom !== undefined ? s.paddingBottom : acc), undefined);
      if (typeof padding !== 'number') throw new Error('the footer composed no paddingBottom');
      return { padding, controls: controlsUnder(footer) };
    };

    const onAPhone = await footerAt(34);
    const onNothing = await footerAt(0);

    // It is the block with both controls in it that stands on the bottom edge — so the toggle
    // cannot have been moved below the padding that keeps it off the home indicator.
    expect(onAPhone.controls).toEqual(['Sign in', 'Create an account']);
    expect(onAPhone.padding).toBeGreaterThan(onNothing.padding);
    expect(onAPhone.padding).toBeGreaterThanOrEqual(34);
  });
});


// ---------------------------------------------------------------------------------------
// 2026-11-14: the form that works with a keyboard up, and the way back from a lost password
// ---------------------------------------------------------------------------------------

/** The one spy every input instance shares (the test double's `focus`), and which instance the
 * last call was made on. */
const inputFocus = () => (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
const lastFocused = () => (inputFocus().mock.contexts.at(-1) as { props?: { accessibilityLabel?: string } } | undefined)?.props?.accessibilityLabel;

describe('the sign-in form', () => {
  // The two modes looked identical apart from the button — "Account" over both.
  it('names the mode it is in, in its heading', async () => {
    const t = await render(<AccountScreen />);
    expect(textIn(t)).toContain('Sign in');
    expect(textIn(t)).not.toContain('Account');
    await pressControl(t, 'Create an account');
    expect(textIn(t)).toContain('New account');
  });

  // Signing up used to say nothing about the mail until after it had been sent.
  it('says before an account is created that a confirmation mail follows', async () => {
    const t = await render(<AccountScreen />);
    expect(screenText(t)).not.toContain('We’ll email you a link');
    await pressControl(t, 'Create an account');
    expect(screenText(t)).toContain('We’ll email you a link');
  });

  // What happens to the address and the logbook is said where they are handed over (#15, board b15, pick
  // 2 A), and asks for nothing: a line that leads to the page, with no box to tick.
  const privacyLine = (t: RenderResult) => t.root!.queryAll((n) => n.props?.accessibilityRole === 'link');

  it.each([
    ['en', 'Create an account', 'We’ll email you a link', 'Privacy: what we keep, and why', 'https://ponor.app/privacy'],
    ['cs', 'Vytvořit si účet', 'Pošleme vám e-mail', 'Soukromí: co uchováváme a proč', 'https://ponor.app/cs/privacy'],
  ] as const)('leads from a new account, and from nothing else, to what we keep and why (%s)', async (language, create, mail, words, address) => {
    (openWebsite as jest.Mock).mockClear();
    setActiveLanguage(language);
    try {
      const t = await render(<AccountScreen />);
      expect(privacyLine(t)).toHaveLength(0);
      await pressControl(t, create);
      const [line] = privacyLine(t);
      expect(line!.queryAll((n) => n.type === 'Text').map((n) => n.children)).toEqual([[words]]);
      expect(line!.queryAll((n) => n.props?.testID === 'row-mark-out')).toHaveLength(1);
      expect(textIn(t).indexOf(words)).toBeGreaterThan(textIn(t).findIndex((said) => said.startsWith(mail)));
      await act(async () => {
        fireEvent.press(line!);
      });
      expect((openWebsite as jest.Mock).mock.calls).toEqual([[address]]);
      // A finger's height, though it looks like the caption over it.
      expect(StyleSheet.flatten([line!.props.style].flat()).minHeight).toBe(48);
      await cleanup();
    } finally {
      setActiveLanguage('en');
    }
  });

  // On a small phone the line pushed *Create account* under the bar over the keys. It was read before
  // the typing began, as the mark and the three words were, so it folds away with them (#154).
  it('puts that line away while the keyboard is up', async () => {
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Create an account');
    expect(privacyLine(t)).toHaveLength(1);
    await cleanup();
    (useKeyboardShown as jest.Mock).mockReturnValue(true);
    try {
      const typing = await render(<AccountScreen />);
      await pressControl(typing, 'Create an account');
      expect(privacyLine(typing)).toHaveLength(0);
      expect(screenText(typing)).toContain('We’ll email you a link');
      await cleanup();
    } finally {
      (useKeyboardShown as jest.Mock).mockReturnValue(false);
    }
  });

  // The return key closed the keyboard; now it walks address → password → sign in.
  it('walks from the address to the password, and signs in from the password', async () => {
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');

    const email = findField(t, 'Email');
    expect(email.props.returnKeyType).toBe('next');
    await act(() => email.props.onSubmitEditing());
    expect(lastFocused()).toBe('Password');

    const password = findField(t, 'Password');
    expect(password.props.returnKeyType).toBe('go');
    await act(() => password.props.onSubmitEditing());
    expect(mockAuthenticate).toHaveBeenCalledWith(CLIENT, 'signIn', { email: 'ales@example.com', password: 'hunter2' }, localLogbook);
  });

  // AutoFill offers a saved address and password on sign-in, and a strong new password on
  // sign-up, only when each row says what it holds.
  it('tells the platform which row is the address and which the password, per mode', async () => {
    const t = await render(<AccountScreen />);
    expect(findField(t, 'Email').props).toMatchObject({ textContentType: 'username', autoComplete: 'email' });
    expect(findField(t, 'Password').props).toMatchObject({ textContentType: 'password', autoComplete: 'current-password' });
    await pressControl(t, 'Create an account');
    expect(findField(t, 'Password').props).toMatchObject({ textContentType: 'newPassword', autoComplete: 'new-password' });
  });

  // A right-aligned placeholder put the caret on top of "you@example.com"; the label already
  // says what belongs in the row.
  it('draws no placeholder for the caret to sit on', async () => {
    const t = await render(<AccountScreen />);
    expect(findField(t, 'Email').props.placeholder).toBeUndefined();
  });
});

/**
 * **With the keyboard up, the head folds to its title and its line** (review of #24). The grouped
 * head — mark, title, line and three perk sentences — is about 190 pt, and with the keyboard and
 * the two-button footer up it pushed the password row, and a refusal under it, below the footer
 * on an iPhone 17 Pro: a diver pressing *Sign in* with the keyboard still up saw nothing happen.
 * The perks and the mark are what was read before typing began; the title and the line still say
 * which form this is.
 */
describe('with the keyboard up', () => {
  afterEach(() => mockKeyboardShown.mockReturnValue(false));

  it('folds the head to its title and line, so the rows stay in reach', async () => {
    mockKeyboardShown.mockReturnValue(true);
    const t = await render(<AccountScreen />);

    expect(textIn(t)).toContain('Sign in');
    expect(textIn(t)).toContain('Dives already on this phone come with you.');
    expect(textIn(t)).not.toContain('Your dives backed up as you log them');
    expect(t.root ? t.root.queryAll((n) => n.type === 'Image') : []).toHaveLength(0);
  });

  // #154: both buttons come right after the password, with the bar's arrows between the two rows.
  it('ends the form with its two buttons, and walks its two rows', async () => {
    mockKeyboardShown.mockReturnValue(true);
    const t = await render(<AccountScreen />);

    expect(controlsUnder(scrollOf(t))).toEqual(expect.arrayContaining(['Sign in', 'Create an account']));
    expect(await walkedFields(t, 'Next field', 0)).toEqual(['Email', 'Password']);
    expect(await walkedFields(t, 'Previous field', 1)).toEqual(['Password', 'Email']);
  });

  it('opens it again once the keyboard is down', async () => {
    const t = await render(<AccountScreen />);

    expect(textIn(t)).toContain('Your dives backed up as you log them');
    expect(t.root ? t.root.queryAll((n) => n.type === 'Image') : []).toHaveLength(1);
  });
});

/**
 * **The reset mail has a page of its own** (#152, the owner's pick A on the board b152). *Forgot
 * password?* used to send at once, to whatever the row held, so a typo showed only as a mail that never
 * came.
 */
describe('a forgotten password', () => {
  it('opens *Reset password* with the form’s address in its row, and sends nothing yet', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await pressControl(t, 'Forgot password?');

    expect(mockRequestReset).not.toHaveBeenCalled();
    expect(textIn(t)).toContain('Reset password');
    expect(screenText(t)).toContain('We’ll email you a link to choose a new password. Open it on this phone.');
    expect(findField(t, 'Email').props.value).toBe('ales@example.com');
    expect(buttonLabels(t)).toEqual(['Go back', 'Send link']);
  });

  it('sends the reset mail to the address in its row on *Send link*, and says where it went', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), ' ales@example.com ');
    await askForReset(t);

    expect(mockRequestReset).toHaveBeenCalledWith(CLIENT, ' ales@example.com ');
    expect(screenText(t)).toContain('Check your email');
    expect(textIn(t)).toContain('ales@example.com');
    // Supabase answers an unknown address exactly as a known one, so the sentence promises
    // nothing it cannot know.
    expect(screenText(t)).toContain('If that address has an account');
  });

  it('lets the address be put right before the mail goes, and sends from the return key too', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@exmaple.com');
    await pressControl(t, 'Forgot password?');
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');

    const row = findField(t, 'Email');
    expect(row.props.returnKeyType).toBe('go');
    await act(() => row.props.onSubmitEditing());

    expect(mockRequestReset).toHaveBeenCalledWith(CLIENT, 'ales@example.com');
  });

  // The page has one row, so the two refusals no address would change (#14) stand under it as well.
  it.each([
    ['about the address', emailRequired(), 'email'],
    ['no address would change', mailsUsedUp('reset'), 'password'],
  ] as const)('says a refusal %s under its one row, and stays', async (_why, message, field) => {
    mockRequestReset.mockImplementation(async (): Promise<ResetOutcome> => ({ kind: 'failed', message, field }));
    const t = await render(<AccountScreen />);
    await askForReset(t);

    const said = screenText(t);
    expect(said.indexOf(message)).toBeGreaterThan(said.indexOf('Email'));
    expect(said).not.toContain('Check your email');
    expect(buttonLabels(t)).toEqual(['Go back', 'Send link']);
  });

  it('goes back to the form on *‹ Back*, with what was typed in it, and leaves nothing said', async () => {
    mockRequestReset.mockImplementation(async (): Promise<ResetOutcome> => ({ kind: 'failed', message: emailMalformed(), field: 'email' }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@', 'hunter2');
    await askForReset(t);
    expect(textIn(t)).toContain(emailMalformed());

    await pressControl(t, 'Go back');

    expect(router.back).not.toHaveBeenCalled();
    expect(findField(t, 'Email').props.value).toBe('ales@');
    expect(findField(t, 'Password').props.value).toBe('hunter2');
    expect(screenText(t)).not.toContain(emailMalformed());
    expect(buttonLabels(t)).toEqual(['Go back', 'Forgot password?', 'Sign in', 'Create an account']);
  });

  // The page is the screen's own state, which the router knows nothing of: Android's Back would have
  // left the account page from under it.
  it('goes back to the form on Android’s Back too, and only while the page is up', async () => {
    const held: (() => boolean)[] = [];
    const listen = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
      held.push(handler as () => boolean);
      return { remove: () => held.splice(held.indexOf(handler as () => boolean), 1) } as never;
    });
    try {
      const t = await render(<AccountScreen />);
      expect(held).toHaveLength(0);
      await pressControl(t, 'Forgot password?');
      expect(held).toHaveLength(1);

      await act(async () => {
        expect(held[0]?.()).toBe(true);
      });

      expect(buttonLabels(t)).toContain('Sign in');
      expect(held).toHaveLength(0);
    } finally {
      listen.mockRestore();
    }
  });

  // Review of PR #195: ‹ Back stays live while the mail is on its way, and the answer came after it.
  function holdReset(): (outcome: ResetOutcome) => void {
    let settle: ((outcome: ResetOutcome) => void) | undefined;
    mockRequestReset.mockImplementation(
      () =>
        new Promise<ResetOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    return (outcome) => settle?.(outcome);
  }

  it('leaves a refusal unsaid once ‹ Back has taken the diver to the form', async () => {
    const settle = holdReset();
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await askForReset(t);
    await pressControl(t, 'Go back');

    await act(async () => settle({ kind: 'failed', message: emailRequired(), field: 'email' }));

    expect(screenText(t)).not.toContain(emailRequired());
    expect(findField(t, 'Email').props.value).toBe('ales@example.com');
    expect(buttonLabels(t)).toEqual(['Go back', 'Forgot password?', 'Sign in', 'Create an account']);
  });

  // The owner, on PR #197: a mail that went is said all the same, or the diver asks again and meets *Too many
  // tries*, and in a browser nothing listens for its link failing in another tab (#176).
  it('still says a mail went, after ‹ Back', async () => {
    const settle = holdReset();
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await askForReset(t);
    await pressControl(t, 'Go back');
    expect(findField(t, 'Password')).toBeDefined();

    await act(async () => settle({ kind: 'resetSent', email: 'ales@example.com' }));

    expect(screenText(t)).toContain('Check your email');
    expect(textIn(t)).toContain('ales@example.com');
  });

  it('offers the way back to the form once the mail has gone', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await askForReset(t);
    await pressControl(t, 'Back to sign in');
    expect(findField(t, 'Password')).toBeDefined();
  });
});

/**
 * **A refusal is said once, and stays put** (#152, found by the owner on an iPhone: pressing with an
 * empty row made the screen flicker). The note was cleared before each request and set again after
 * it, and since it stands inside the field's card, the card shrank and grew on every press.
 */
describe('pressing again with the same refusal', () => {
  const emptyEmail = async (_c: unknown, _m: unknown, credentials: Credentials): Promise<AuthOutcome> => {
    const refusal = credentialRefusal(credentials);
    return refusal === null ? { kind: 'signedIn', adopted: 0, replaced: null } : { kind: 'failed', message: refusal.message, field: refusal.field };
  };

  it('refuses an empty row of the pair on the spot: no request, no ring, nothing dimmed', async () => {
    mockAuthenticate.mockImplementation(emptyEmail);
    const t = await render(<AccountScreen />);

    await pressControl(t, 'Sign in');
    await pressControl(t, 'Sign in');

    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(textIn(t).filter((line) => line === emailRequired())).toHaveLength(1);
    expect(findControl(t, 'Sign in')?.queryAll((n) => n.props?.testID === 'busy-ring')).toHaveLength(0);
    expect(findControl(t, 'Create an account')?.props.accessibilityState).toEqual({ disabled: false, busy: false });
  });

  it('asks for the password the same way once the address is there', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');

    await pressControl(t, 'Sign in');

    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(textIn(t)).toContain('Enter your password.');
  });

  it('keeps a reset’s refusal on screen while the next request is answered', async () => {
    let settle: ((outcome: ResetOutcome) => void) | undefined;
    mockRequestReset.mockImplementation(
      () =>
        new Promise<ResetOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    const t = await render(<AccountScreen />);
    await askForReset(t);
    await act(async () => settle?.({ kind: 'failed', message: emailRequired(), field: 'email' }));
    expect(textIn(t)).toContain(emailRequired());

    // Asked again: the day's mails are the server's to say (#14), so this one waits, and the sentence
    // stands while it does rather than leaving and coming back.
    await pressControl(t, 'Send link');
    expect(textIn(t)).toContain(emailRequired());
    await act(async () => settle?.({ kind: 'failed', message: emailRequired(), field: 'email' }));
    expect(textIn(t).filter((line) => line === emailRequired())).toHaveLength(1);
  });

  it('still clears the last refusal once the pair is worth sending', async () => {
    const settle = (() => {
      let done: ((outcome: AuthOutcome) => void) | undefined;
      mockAuthenticate.mockImplementation(() => new Promise<AuthOutcome>((resolve) => (done = resolve)));
      return (outcome: AuthOutcome) => done?.(outcome);
    })();
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Sign in');
    expect(textIn(t)).toContain(emailRequired());

    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
    expect(screenText(t)).not.toContain(emailRequired());
    await act(async () => settle({ kind: 'failed', message: credentialsRejected() }));
    expect(textIn(t)).toContain(credentialsRejected());
  });
});

/**
 * **On a day whose mails are used up, New account says so in place of its form** (#14, the owner's
 * pick B): nobody fills in a form that cannot work.
 */
describe('when no new account can be made today', () => {
  /** The hook's answer on a used-up day: it closes New account and leaves Sign in alone. */
  const usedUp = ({ mode }: { mode: string }) => mode === 'signUp';
  const fields = (t: RenderResult) => (t.root ? t.root.queryAll((n) => n.type === 'TextInput') : []);

  afterEach(async () => {
    mockClosed.mockImplementation(() => false);
    await act(async () => setActiveLanguage('en'));
  });

  it('says so in place of the form, with one button left', async () => {
    mockClosed.mockImplementation(usedUp);
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Create an account');

    expect(textIn(t)).toContain('No new accounts today');
    expect(textIn(t)).toContain(
      'A new account needs an email from us, and today’s are used up. Try again tomorrow. Until then, your logbook works on this phone as it does now.',
    );
    expect(fields(t)).toHaveLength(0);
    expect(buttonLabels(t)).toEqual(['Go back', 'I already have an account']);
    // The note about the mail that would follow goes with the form it was about.
    expect(screenText(t)).not.toContain('We’ll email you a link');
    // And so does what we would keep: nothing is handed over today (#15).
    expect(screenText(t)).not.toContain('Privacy');
  });

  it('keeps the rest of the screen, a kept logbook’s line included', async () => {
    mockClosed.mockImplementation(usedUp);
    mockLogbookOwner.mockImplementation(() => ({ id: 'u2', email: 'petr@example.com' }));
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Create an account');
    expect(textIn(t)).toContain('New account');
    expect(textIn(t)).toContain('Your dives backed up as you log them');
    expect(screenText(t)).toContain('This phone holds the logbook of petr@example.com');
  });

  it('keeps what was typed on Sign in for the way back', async () => {
    mockClosed.mockImplementation(usedUp);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Create an account');
    await pressControl(t, 'I already have an account');
    expect(textIn(t)).not.toContain('No new accounts today');
    expect(findField(t, 'Email').props.value).toBe('ales@example.com');
    expect(findField(t, 'Password').props.value).toBe('hunter2');
  });

  it('tells the hook what it goes by: the backend, a guest, the mode, and whether this form has been typed in', async () => {
    const t = await render(<AccountScreen />);
    const last = () => mockClosed.mock.calls[mockClosed.mock.calls.length - 1]?.[0];
    expect(last()).toEqual({ client: CLIENT, guest: true, mode: 'signIn', typedHere: false });
    // An address typed on Sign in waits in its row, and is nobody's work on a new account: a late
    // answer may still put the card there (found in the browser, 2026-12-13).
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await pressControl(t, 'Create an account');
    expect(last()).toEqual({ client: CLIENT, guest: true, mode: 'signUp', typedHere: false });
    await fireEvent.changeText(findField(t, 'Password'), 'h');
    expect(last()).toEqual({ client: CLIENT, guest: true, mode: 'signUp', typedHere: true });
    await pressControl(t, 'I already have an account');
    await pressControl(t, 'Create an account');
    expect(last()).toEqual({ client: CLIENT, guest: true, mode: 'signUp', typedHere: false });
  });

  it('makes a guest of nobody before the session has been read, or while somebody is signed in', async () => {
    stubSession({ resolved: false });
    await render(<AccountScreen />);
    expect(mockClosed).toHaveBeenLastCalledWith(expect.objectContaining({ guest: false }));
    stubSession({ session: SESSION });
    await render(<AccountScreen />);
    expect(mockClosed).toHaveBeenLastCalledWith(expect.objectContaining({ guest: false }));
    mockCloud = { configured: false, missing: ['EXPO_PUBLIC_SUPABASE_URL'] };
    stubSession();
    await render(<AccountScreen />);
    expect(mockClosed).toHaveBeenLastCalledWith(expect.objectContaining({ client: null }));
  });

  it('says it in Czech', async () => {
    setActiveLanguage('cs');
    mockClosed.mockImplementation(usedUp);
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Vytvořit si účet');
    expect(textIn(t)).toContain('Dnes už nový účet založit nejde');
    expect(textIn(t)).toContain(
      'K novému účtu posíláme e-mail a dnešní počet už je vyčerpaný. Zkuste to prosím zítra. Deník zatím funguje v telefonu dál.',
    );
    expect(buttonLabels(t)).toEqual(['Zpět', 'Účet už mám']);
  });
});

/**
 * #151, frame 6 of the canvas's strip 9: an act on its way is SHOWN on the control that started
 * it — its word stays and the turning ring (`BusyRing`) comes before it — and the screen's other
 * controls dim. Before, the buttons were disabled and looked exactly as they did at rest.
 */
describe('an act on its way (#151)', () => {
  const WAITING = makeStyles('light').controlWaiting;

  function ringsIn(node: ReturnType<typeof findControl>): number {
    if (!node) throw new Error('no such control');
    return node.queryAll((n) => n.props?.testID === 'busy-ring').length;
  }

  function dimmed(t: RenderResult, label: string): boolean {
    return [findControl(t, label)?.props.style].flat(Infinity).includes(WAITING);
  }

  /** A request that answers only when the test says so. */
  function holdAuthenticate(): (outcome: AuthOutcome) => void {
    let settle: ((outcome: AuthOutcome) => void) | undefined;
    mockAuthenticate.mockImplementation(
      () =>
        new Promise<AuthOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    return (outcome) => settle?.(outcome);
  }

  it('keeps the pressed button’s word, gives it the ring and dims the other controls while a sign-in is on its way', async () => {
    const settle = holdAuthenticate();
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    expect(ringsIn(findControl(t, 'Sign in'))).toBe(0);

    await pressControl(t, 'Sign in');

    expect(ringsIn(findControl(t, 'Sign in'))).toBe(1);
    expect(textIn(t)).toContain('Sign in');
    expect(dimmed(t, 'Sign in')).toBe(false);
    expect(dimmed(t, 'Create an account')).toBe(true);
    expect(dimmed(t, 'Forgot password?')).toBe(true);
    expect(findControl(t, 'Create an account')?.props.accessibilityState).toEqual({ disabled: true, busy: false });

    await act(async () => {
      settle({ kind: 'failed', message: credentialsRejected() });
    });

    // Released on the refusal as on success: nothing turns and nothing waits.
    expect(ringsIn(findControl(t, 'Sign in'))).toBe(0);
    expect(dimmed(t, 'Create an account')).toBe(false);
    expect(dimmed(t, 'Forgot password?')).toBe(false);
  });

  // The line to *Privacy* leads out of the app, and stands back with the rest while an account is made (#15).
  it('holds the line to Privacy back while a new account is on its way', async () => {
    (openWebsite as jest.Mock).mockClear();
    const settle = holdAuthenticate();
    const t = await render(<AccountScreen />);
    const line = () => t.root!.queryAll((n) => n.props?.accessibilityRole === 'link')[0]!;
    const waits = () => [line().props.style].flat(Infinity).includes(WAITING);
    await pressControl(t, 'Create an account');
    await typeCredentials(t, 'ales@example.com', 'hunter2hunter2');
    expect([waits(), line().props.accessibilityState]).toEqual([false, { disabled: false }]);

    await pressControl(t, 'Create account');

    expect([waits(), line().props.accessibilityState]).toEqual([true, { disabled: true }]);
    await act(async () => {
      fireEvent.press(line());
    });
    expect(openWebsite).not.toHaveBeenCalled();
    // In a browser the row is a real link, which no `disabled` holds back: it is given nowhere to go.
    expect((outsideLink as jest.Mock).mock.lastCall?.[0]).toBeNull();
    expect(webOutsideLink(null, openWebsite)).not.toHaveProperty('href');

    await act(async () => {
      settle({ kind: 'failed', message: credentialsRejected() });
    });
    expect(waits()).toBe(false);
  });

  // Since #152 *Forgot password?* sends nothing itself: the ring turns in *Send link*, a button that holds
  // it before its word, on the page that asks.
  it('turns the ring in *Send link* while the mail is on its way', async () => {
    let settle: ((outcome: ResetOutcome) => void) | undefined;
    mockRequestReset.mockImplementation(
      () =>
        new Promise<ResetOutcome>((resolve) => {
          settle = resolve;
        }),
    );
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'ales@example.com');
    await pressControl(t, 'Forgot password?');
    expect(ringsIn(findControl(t, 'Send link'))).toBe(0);

    await pressControl(t, 'Send link');

    expect(ringsIn(findControl(t, 'Send link'))).toBe(1);
    expect(textIn(t)).toContain('Send link');
    expect(dimmed(t, 'Send link')).toBe(false);
    expect(findControl(t, 'Send link')?.props.accessibilityState).toEqual({ disabled: true, busy: true });

    await act(async () => {
      settle?.({ kind: 'resetSent', email: 'ales@example.com' });
    });
    expect(screenText(t)).toContain('Check your email');
  });

  /** §0.1/§0.4's guard with the ring on screen: it is painted from the theme's tokens alone. */
  it('draws the ring in the theme’s own ink', async () => {
    const settle = holdAuthenticate();
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'ales@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(unexpectedGraphics(t, 'light')).toEqual([]);

    await act(async () => {
      settle({ kind: 'signedIn', adopted: 0, replaced: null });
    });
  });
});

describe('a link from one of the mails', () => {
  // Said the moment the link arrives, so the diver does not start typing into a sign-in form.
  it('says it is signing in while the link is being used', async () => {
    setAuthLinkState({ kind: 'working' });
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('Signing you in');
    expect(() => findField(t, 'Email')).toThrow();
  });

  it('signs in from a confirmation link and says the address is confirmed', async () => {
    stubSession({ session: SESSION });
    setAuthLinkState({ kind: 'signedIn', adopted: 2, replaced: null });
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('Your email is confirmed');
    expect(screenText(t)).toContain('2 dives from this phone were added to your logbook.');
  });

  /**
   * **`/account` signed in is *Account & data*** (#163): every mail link lands on this route, and a
   * diver it signs in reads what it did on the page they know from Settings, not on a second one.
   */
  it('shows Account & data, with the link’s news, when a mail link lands on /account signed in', async () => {
    stubSession({ session: SESSION });
    setAuthLinkState({ kind: 'signedIn', adopted: 12, replaced: null });
    const t = await render(<AccountScreen />);
    expect(textIn(t)).toContain(t0('settings.accountData'));
    expect(textIn(t)).toContain(t0('account.emailConfirmed'));
    expect(textIn(t)).toContain(adoptionSentence(12));
  });

  it('shows why a link could not be used, over the sign-in form', async () => {
    setAuthLinkState({ kind: 'failed', message: 'That link has expired. Ask for a new one.' });
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('That link has expired. Ask for a new one.');
    expect(findField(t, 'Email')).toBeDefined();
  });

  // In a browser the screen the mail was asked for on is still there, and went on saying *Check your
  // email* over whatever the link had to say (#176).
  it.each([
    ['Forgot password?', { kind: 'failed', message: 'That link has expired. Ask for a new one.' } as const],
    ['Create account', { kind: 'failed', message: 'Your email is confirmed, but the link came too late to sign you in. Sign in with your password.', confirmed: true } as const],
  ])('shows it in place of *Check your email*, after %s', async (act_, failed) => {
    mockAuthenticate.mockImplementation(async () => ({ kind: 'confirmationSent', email: 'jana@example.com' }));
    const t = await render(<AccountScreen />);
    if (act_ === 'Create account') await pressControl(t, 'Create an account');
    await fireEvent.changeText(findField(t, 'Email'), 'jana@example.com');
    if (act_ === 'Create account') await fireEvent.changeText(findField(t, 'Password'), 'correct horse');
    if (act_ === 'Forgot password?') await askForReset(t);
    else await pressControl(t, act_);
    expect(screenText(t)).toContain('Check your email');
    await act(async () => setAuthLinkState({ kind: 'working' }));
    await act(async () => setAuthLinkState(failed));
    expect(screenText(t)).not.toContain('Check your email');
    expect(screenText(t)).toContain(failed.message);
    expect(findField(t, 'Email').props.value).toBe('jana@example.com');
    // Signing in is what is left, also after a sign-up: the account is there now.
    expect(buttonLabels(t)).toContain('Sign in');
    expect(buttonLabels(t)).not.toContain('Create account');
  });

  // A browser: the link opened another tab, which is the one that learnt it (#173). This one went on
  // telling the diver to open a link that is used up.
  it.each([
    ['confirmedLate', 'Your email is confirmed, but the link came too late to sign you in. Sign in with your password.'],
    ['expired', 'That link has expired. Ask for a new one.'],
    ['notValid', 'That link no longer works. Try signing in with your password, or ask for a new one.'],
  ] as const)('is done waiting when the link failed in another tab: %s', async (why, sentence) => {
    const failedSince = useLinkFailedSince as jest.Mock;
    const before = Date.now();
    const t = await render(<AccountScreen />);
    expect(failedSince).toHaveBeenLastCalledWith(null);
    await fireEvent.changeText(findField(t, 'Email'), 'jana@example.com');
    await askForReset(t);
    expect(screenText(t)).toContain('Check your email');
    // Since before the mail was asked for: it can be read before the answer is.
    expect(failedSince.mock.lastCall[0]).toBeGreaterThanOrEqual(before);

    failedSince.mockImplementation((since: number | null) => (since === null ? null : why));
    await t.rerender(<AccountScreen />);
    expect(screenText(t)).not.toContain('Check your email');
    expect(screenText(t)).toContain(sentence);
    expect(findField(t, 'Email').props.value).toBe('jana@example.com');
    expect(failedSince).toHaveBeenLastCalledWith(null);
  });

  it('does not go back to *Check your email* when the diver the link signed in signs out', async () => {
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'jana@example.com');
    await askForReset(t);
    expect(screenText(t)).toContain('Check your email');
    stubSession({ session: SESSION });
    await act(async () => setAuthLinkState({ kind: 'signedIn', adopted: 0, replaced: null }));
    expect(buttonLabels(t)).toContain('Sign out');
    stubSession();
    await act(async () => setAuthLinkState({ kind: 'idle' }));
    expect(screenText(t)).not.toContain('Check your email');
    expect(findField(t, 'Email')).toBeDefined();
  });

  // Found on the simulator: the sentence stayed up after the diver had moved on to the other
  // mode, where it read as being about the account they were now creating.
  it('drops what a failed link said once the diver moves on, by switching mode or typing', async () => {
    setAuthLinkState({ kind: 'failed', message: 'That link has expired. Ask for a new one.' });
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Create an account');
    expect(screenText(t)).not.toContain('That link has expired');

    // The first screen leaves before the link state changes again. Still mounted, it would
    // re-render on that news outside any act() (#61), and the second half is about a fresh
    // screen, not that one.
    await t.unmount();
    setAuthLinkState({ kind: 'failed', message: 'That link has expired. Ask for a new one.' });
    const typed = await render(<AccountScreen />);
    await fireEvent.changeText(findField(typed, 'Email'), 'a');
    expect(screenText(typed)).not.toContain('That link has expired');
  });

  describe('after a reset link', () => {
    beforeEach(() => {
      stubSession({ session: SESSION });
      setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: null });
    });

    it('asks for a new password, and lets AutoFill suggest a strong one', async () => {
      const t = await render(<AccountScreen />);
      expect(textIn(t)).toContain('New password');
      expect(findField(t, 'New password').props).toMatchObject({
        secureTextEntry: true,
        textContentType: 'newPassword',
        autoComplete: 'new-password',
        returnKeyType: 'go',
      });
      // Blank like the sign-in rows (#5): a password is not a logbook value.
      expect(screenText(t)).not.toContain('Not set');
      expect(findField(t, 'New password').props.accessibilityValue).toBeUndefined();
      expect(buttonLabels(t)).toContain('Save password');
    });

    it('saves exactly what was typed, then says the password is changed', async () => {
      const t = await render(<AccountScreen />);
      await fireEvent.changeText(findField(t, 'New password'), ' new pass ');
      await pressControl(t, 'Save password');

      expect(mockSetNewPassword).toHaveBeenCalledWith(CLIENT, ' new pass ');
      expect(authLinkState()).toEqual({ kind: 'passwordChanged' });
      expect(screenText(t)).toContain('Your password is changed.');
      expect(() => findField(t, 'New password')).toThrow();
    });

    // #153: it asks the server, so it says so, and it can be pressed again once it was refused.
    it('turns the ring in Save password while the server is asked', async () => {
      let answer: (outcome: { ok: false; message: string }) => void = () => {};
      mockSetNewPassword.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
      const t = await render(<AccountScreen />);
      const button = () => findControl(t, 'Save password')!;
      const rings = () => button().queryAll((n) => n.props?.testID === 'busy-ring').length;
      await fireEvent.changeText(findField(t, 'New password'), 'abc');
      expect(rings()).toBe(0);

      await pressControl(t, 'Save password');
      expect(rings()).toBe(1);
      expect(textIn(t)).toContain('Save password');
      expect(button().props.accessibilityState).toEqual({ disabled: true, busy: true });

      await act(async () => answer({ ok: false, message: 'That password is too weak — try a longer one.' }));
      expect(rings()).toBe(0);
      expect(button().props.accessibilityState).toEqual({ disabled: false, busy: false });
    });

    it('puts a refusal under the field and keeps it', async () => {
      mockSetNewPassword.mockImplementation(async () => ({ ok: false, message: 'That password is too weak — try a longer one.' }));
      const t = await render(<AccountScreen />);
      await fireEvent.changeText(findField(t, 'New password'), 'a');
      await act(() => findField(t, 'New password').props.onSubmitEditing());

      expect(screenText(t)).toContain('That password is too weak');
      expect(findField(t, 'New password')).toBeDefined();
    });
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

  /**
   * **§7.4's adoption sentence, which reaches all four Czech forms** — the participle agrees
   * with the count as well as the noun (*byl přidán* · *byly přidány* · *bylo přidáno*), where
   * English moves only its verb. Three counts, because a test at 1 and 4 would be satisfied by
   * English's own two-form rule and would say nothing about the third branch at 5.
   */
  it('declines the adoption sentence, participle and all', () => {
    expect(adoptionSentence(1)).toBe('Z tohoto telefonu byl do vašeho deníku přidán 1 ponor.');
    expect(adoptionSentence(3)).toBe('Z tohoto telefonu byly do vašeho deníku přidány 3 ponory.');
    expect(adoptionSentence(9)).toBe('Z tohoto telefonu bylo do vašeho deníku přidáno 9 ponorů.');
    expect(adoptionSentence(3)).not.toBe(adoptionSentence(9));
    expect(adoptionSentence(0)).toBeNull();
  });

  it('says what an account is for, and offers both acts, in Czech', async () => {
    const t = await render(<AccountScreen />);
    expect(textIn(t)).toContain('Přihlásit se');
    expect(textIn(t)).toContain('Vytvořit si účet');
    expect(textIn(t)).toContain('Ponory, které už v telefonu máte, půjdou s vámi.');
    expect(textIn(t)).toContain('Ponory zálohované hned při zápisu');
    expect(textIn(t)).not.toContain('Dives already on this phone come with you.');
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
    const t = await render(<AccountScreen />);
    expect(textIn(t)).toContain('Sign in');

    await act(() => {
      setActiveLanguage('cs');
    });
    expect(textIn(t)).toContain('Přihlásit se');
    expect(textIn(t)).not.toContain('Sign in');
  });
});

// ---------------------------------------------------------------------------------------
// #115: a phone that keeps another account's logbook
// ---------------------------------------------------------------------------------------

describe('a phone that keeps an account’s logbook (#115)', () => {
  const JANA = { id: 'u0', email: 'jana@example.com' };
  const REFUSED: AuthOutcome = {
    kind: 'refused',
    previous: JANA,
    pending: 3,
    email: 'petr@example.com',
    message: 'Not signed in: 3 changes in the logbook of jana@example.com haven’t been sent. Sign in as jana@example.com first to send them.',
  };

  it('says whose logbook it is under the heading, and that another account replaces it here', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    const t = await render(<AccountScreen />);

    expect(screenText(t)).toContain(
      'This phone holds the logbook of jana@example.com. Signing in to another account replaces it here — it stays in that account.',
    );
    expect(screenText(t)).not.toContain('Dives already on this phone come with you.');
  });

  it('says how much of it waits, and whose sign-in sends it', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    mockPendingChanges.mockImplementation(() => 3);
    const t = await render(<AccountScreen />);

    expect(screenText(t)).toContain(
      'This phone holds the logbook of jana@example.com, and 3 changes in it haven’t been sent. Sign in as jana@example.com to send them.',
    );
  });

  it('says today’s line for a guest’s logbook, and for a kept one with no address', async () => {
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('Dives already on this phone come with you.');

    mockLogbookOwner.mockImplementation(() => ({ id: 'u0', email: null }));
    await t.rerender(<AccountScreen />);
    expect(screenText(t)).toContain('Dives already on this phone come with you.');
  });

  it('says the refusal under the card, keeps the form and what was typed, and offers the way out', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    mockPendingChanges.mockImplementation(() => 3);
    mockAuthenticate.mockImplementation(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');

    await pressControl(t, 'Sign in');

    expect(screenText(t)).toContain(REFUSED.kind === 'refused' ? REFUSED.message : '');
    expect(buttonLabels(t)).toContain('Remove it from this phone');
    expect(buttonLabels(t)).toContain('Sign in');
    expect(findField(t, 'Password').props.value).toBe('hunter2');
  });

  it('drops the way out with the sentence when the form switches to a new account (review of PR #128)', async () => {
    mockAuthenticate.mockImplementation(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    await pressControl(t, 'Create an account');

    expect(screenText(t)).not.toContain('Not signed in');
    expect(buttonLabels(t)).not.toContain('Remove it from this phone');
  });

  it('drops the way out the moment either row is edited', async () => {
    mockAuthenticate.mockImplementation(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    await fireEvent.changeText(findField(t, 'Email'), 'jana@example.com');

    expect(buttonLabels(t)).not.toContain('Remove it from this phone');
  });

  it('asks first, through the platform’s dialog, saying what is lost and where the rest is', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    mockAuthenticate.mockImplementation(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    await pressControl(t, 'Remove it from this phone');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, body] = alertSpy.mock.calls[0] as unknown[];
    expect(title).toBe('Remove this logbook?');
    expect(body).toBe('3 changes in it were never sent and will be lost. The rest stays in the account of jana@example.com.');
    expect(alertButtons().map((b) => b.text)).toEqual(['Cancel', 'Remove']);
    expect(mockErase).not.toHaveBeenCalled();
  });

  it('erases once confirmed, signs in with what is in the fields, and leaves whose logbook went for the Dives list', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    mockAuthenticate.mockImplementationOnce(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');
    await pressControl(t, 'Remove it from this phone');
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', adopted: 0, replaced: null }));

    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });

    expect(mockErase).toHaveBeenCalledTimes(1);
    expect(mockAuthenticate).toHaveBeenCalledTimes(2);
    expect(mockAuthenticate.mock.calls[1]?.[2]).toEqual({ email: 'petr@example.com', password: 'hunter2' });
    // The catalogue went with the logbook; a cycle brings it back whatever the sign-in did.
    expect(mockSyncRequest).toHaveBeenCalledTimes(1);
    // It lands like any other sign-in (#152).
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(signInNotice()).toEqual({ adopted: 0, replaced: JANA });
  });

  /**
   * Review of PR #128: a refused sign-up had made its account (the claim only ever sees a session),
   * so a second sign-up after the erase would be told the address is taken.
   */
  it('signs in through the way out, even from the new-account form', async () => {
    mockAuthenticate.mockImplementationOnce(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await pressControl(t, 'Create an account');
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Create account');
    expect(mockAuthenticate.mock.calls[0]?.[1]).toBe('signUp');
    await pressControl(t, 'Remove it from this phone');

    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });

    expect(mockAuthenticate.mock.calls[1]?.[1]).toBe('signIn');
  });

  it('asks for no cycle when the erase itself failed, and says so', async () => {
    mockAuthenticate.mockImplementation(async () => REFUSED);
    mockErase.mockImplementation(async () => {
      throw new Error('disk');
    });
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');
    await pressControl(t, 'Remove it from this phone');

    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });

    expect(screenText(t)).toContain('Couldn’t remove that logbook from this phone. Try again.');
    expect(mockSyncRequest).not.toHaveBeenCalled();
    expect(mockAuthenticate).toHaveBeenCalledTimes(1);
  });

  // Review of PR #128: a dive logged between the refusal and the press is lost too.
  it('counts what the erase would lose now, not what the refusal counted', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    mockPendingChanges.mockImplementation(() => 3);
    mockAuthenticate.mockImplementation(async () => REFUSED);
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');
    mockPendingChanges.mockImplementation(() => 4);
    await t.rerender(<AccountScreen />);

    await pressControl(t, 'Remove it from this phone');

    expect(alertSpy.mock.calls[0]?.[1]).toBe('4 changes in it were never sent and will be lost. The rest stays in the account of jana@example.com.');
  });

  it('leaves whose logbook was erased to make room for the Dives list, beside the adoption count', async () => {
    mockAuthenticate.mockImplementation(async (): Promise<AuthOutcome> => ({ kind: 'signedIn', adopted: 2, replaced: JANA }));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    expect(signInNoticeLines(signInNotice()!)).toEqual([
      'The logbook of jana@example.com was removed from this phone. It stays in that account.',
      '2 dives from this phone were added to your logbook.',
    ]);
  });

  /**
   * A session arrives before the claim answers, and a refused one leaves again a moment later: the
   * form stays on screen in between, so "Signed in as" never flashes up for an account the phone
   * turns away.
   */
  it('keeps the form on screen while the claim is still answering', async () => {
    let answer: ((outcome: AuthOutcome) => void) | undefined;
    mockAuthenticate.mockImplementation(() => new Promise<AuthOutcome>((resolve) => (answer = resolve)));
    const t = await render(<AccountScreen />);
    await typeCredentials(t, 'petr@example.com', 'hunter2');
    await pressControl(t, 'Sign in');

    stubSession({ session: SESSION });
    await t.rerender(<AccountScreen />);
    expect(screenText(t)).not.toContain('Signed in as');

    stubSession();
    await act(async () => answer?.(REFUSED));
    expect(screenText(t)).toContain('Not signed in');
  });

  it('gives a mail link’s refusal the same way out, over the form', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    setAuthLinkState({ kind: 'refused', previous: JANA, pending: 2, email: null, recovery: false });
    const t = await render(<AccountScreen />);

    expect(screenText(t)).toContain(
      'Not signed in: 2 changes in the logbook of jana@example.com haven’t been sent. Sign in as jana@example.com first to send them.',
    );
    await pressControl(t, 'Remove it from this phone');
    expect(alertSpy.mock.calls[0]?.[1]).toBe('2 changes in it were never sent and will be lost. The rest stays in the account of jana@example.com.');

    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });
    expect(mockErase).toHaveBeenCalledTimes(1);
    // Nothing typed, so nothing is tried: the form is there to sign in with.
    expect(mockAuthenticate).not.toHaveBeenCalled();
    expect(authLinkState()).toEqual({ kind: 'idle' });
    // No session changed hands, so nothing else would bring the catalogue back.
    expect(mockSyncRequest).toHaveBeenCalledTimes(1);
  });

  // A browser (#173): the sign-in was made by the tab a mail's link opened, and this tab's cycle
  // erased the other account's logbook to make room.
  it('says whose logbook a sync erased for a sign-in made in another tab', async () => {
    stubSession({ session: SESSION });
    setAuthLinkState({ kind: 'replaced', previous: JANA });
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('The logbook of jana@example.com was removed from this phone. It stays in that account.');
    expect(screenText(t)).not.toContain('Your email is confirmed');
  });

  it('says it after a reset too, once the new password is saved', async () => {
    stubSession({ session: SESSION });
    setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: JANA });
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'New password'), 'correct horse');
    await pressControl(t, 'Save password');
    expect(screenText(t)).toContain('Your password is changed.');
    expect(screenText(t)).toContain('The logbook of jana@example.com was removed from this phone.');
  });

  it('says it also when a sync erased it while the password was being saved', async () => {
    stubSession({ session: SESSION });
    setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: null });
    mockSetNewPassword.mockImplementationOnce(async () => {
      setAuthLinkState({ kind: 'recovery', adopted: 0, replaced: JANA });
      return { ok: true };
    });
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'New password'), 'correct horse');
    await pressControl(t, 'Save password');
    expect(screenText(t)).toContain('The logbook of jana@example.com was removed from this phone.');
  });

  // Seen in a browser (#173): the reset was asked for here, its link signed another tab in, and this
  // tab's cycle turned the account away. The screen went on saying *Check your email*, and the way out
  // the other tab sends the diver here for was nowhere.
  it('says a refusal in place of *Check your email*, which the link has already answered', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    const t = await render(<AccountScreen />);
    await fireEvent.changeText(findField(t, 'Email'), 'petr@example.com');
    await askForReset(t);
    expect(screenText(t)).toContain('Check your email');

    await act(async () => setAuthLinkState({ kind: 'refused', previous: JANA, pending: 1, email: 'petr@example.com', recovery: false }));
    expect(screenText(t)).not.toContain('Check your email');
    expect(screenText(t)).toContain('Not signed in: 1 change in the logbook of jana@example.com hasn’t been sent.');
    expect(buttonLabels(t)).toContain('Remove it from this phone');
    // And not again once the refusal is dropped, which typing in the form does.
    await fireEvent.changeText(findField(t, 'Email'), 'jana@example.com');
    expect(screenText(t)).not.toContain('Check your email');
  });

  /**
   * A sync cycle that refuses a session tells this screen the way a link does (`onRefused`,
   * cloud/syncEngine.ts) — a sign-in whose own claim never answered, a sign-in the app was closed
   * in the middle of (review of PR #128). After the way out, the address of the account turned
   * away is in its row.
   */
  it('says a sync’s refusal over the form, and leaves the address in its row after the way out', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    setAuthLinkState({ kind: 'refused', previous: JANA, pending: 1, email: 'petr@example.com', recovery: false });
    const t = await render(<AccountScreen />);
    expect(screenText(t)).toContain('Not signed in: 1 change in the logbook of jana@example.com hasn’t been sent.');

    await pressControl(t, 'Remove it from this phone');
    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });

    expect(findField(t, 'Email').props.value).toBe('petr@example.com');
    expect(screenText(t)).not.toContain('Not signed in');
    expect(screenText(t)).not.toContain('That link has expired');
  });

  /**
   * Review of PR #128: the refusal used the reset link up, and its diver has no password to type.
   * So the form says the link no longer works — the words for any link that does not — with the
   * address in its row, above *Forgot password?*.
   */
  it('after a reset link’s refusal, says the link is used up and leaves the address for a new one', async () => {
    mockLogbookOwner.mockImplementation(() => JANA);
    setAuthLinkState({ kind: 'refused', previous: JANA, pending: 2, email: 'petr@example.com', recovery: true });
    const t = await render(<AccountScreen />);

    await pressControl(t, 'Remove it from this phone');
    await act(async () => {
      alertButtons().find((b) => b.style === 'destructive')?.onPress?.();
    });

    expect(findField(t, 'Email').props.value).toBe('petr@example.com');
    expect(screenText(t)).toContain('That link has expired. Ask for a new one.');
    expect(buttonLabels(t)).toContain('Forgot password?');
    expect(mockAuthenticate).not.toHaveBeenCalled();
  });
});

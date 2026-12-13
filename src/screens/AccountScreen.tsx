import { useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useColorScheme,
  type ImageSourcePropType,
  type StyleProp,
  type TextInputInstance,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

import { AccountPerks } from '../components/AccountPerks';
import { BusyRing } from '../components/BusyRing';
import { FieldNote } from '../components/FieldNote';
import { FormField } from '../components/FormField';
import { NoNewAccounts } from '../components/NoNewAccounts';
import {
  authenticate,
  endSession,
  keptLogbookRefused,
  linkExpired,
  requestPasswordReset,
  setNewPassword,
  type AuthMode,
  type CredentialField,
} from '../cloud/auth';
import { setAuthLinkState, useAuthLinkState } from '../cloud/authLinkState';
import { localLogbook } from '../cloud/localLogbook';
import { cloud } from '../cloud/supabase';
import { syncEngine } from '../cloud/syncEngine';
import { useAuthSession } from '../cloud/useAuthSession';
import { useLogbookOwner } from '../cloud/useLogbookOwner';
import { usePendingChanges } from '../cloud/usePendingChanges';
import type { LogbookOwner } from '../db/syncState';
import { t, useT, type TranslationKey } from '../i18n';
import { backToSettings } from '../navigation/leaveScreen';
import { confirmDestructive } from '../platform/confirmDestructive';
import { resolveScheme } from '../theme/resolve';
import { type ColorScheme } from '../theme/tokens';
import { useKeyboardShown } from '../hooks/useKeyboardShown';
import { useNewAccountsClosed } from '../hooks/useNewAccountsClosed';
import { pressedStyle } from '../theme/pressed';
import { liftedBottomInset, makeStyles, screenTopInset, type Styles } from '../theme/styles';

/**
 * The mark, monochrome and on a transparent ground — the first-run screen's (`EmptyState`), from
 * the same `assets/mark.svg` the app icons come from. The account screen opens the way the
 * first-run screen does, because the first-run card is now one of the two ways here (issue #24).
 */
const MARK: ImageSourcePropType = require('../../assets/images/mark-mono.png');

/** The screen's acts that go to the network or the database, each shown on its own control while
 * it is on its way (#151): the primary button's (sign in, create the account, save the password),
 * *Forgot password?*, *Remove it from this phone* and *Sign out*. */
type AccountAct = 'action' | 'forgot' | 'removeKept' | 'signOut';

/**
 * **What the form is doing, as its heading** (2026-11-14). Both modes used to sit under
 * "Account" and differ only in the button's verb, so a diver had to read the button to know
 * which screen they were on — and a diver who had come to sign in read "Create account" as the
 * screen's purpose often enough to say so.
 */
const HEADING: Record<AuthMode, TranslationKey> = {
  signIn: 'account.signInHeading',
  signUp: 'account.signUpHeading',
};

/**
 * What each row holds, for the platform's AutoFill (2026-11-14). The address is the account's
 * `username` — the content type iOS pairs with a password to offer a saved login — and the
 * password is the CURRENT one when signing in and a NEW one when signing up, which is what lets
 * the platform suggest a strong password there and save it afterwards instead of offering an
 * old one.
 */
const PASSWORD_KIND: Record<AuthMode, { textContentType: 'password' | 'newPassword'; autoComplete: 'current-password' | 'new-password' }> = {
  signIn: { textContentType: 'password', autoComplete: 'current-password' },
  signUp: { textContentType: 'newPassword', autoComplete: 'new-password' },
};

/** The two things a diver does here, as the action's own label. The mode is one value and
 * these are two views of it (`SWITCH_TO`, below, is the third). */
const ACTION_LABEL: Record<AuthMode, TranslationKey> = {
  signIn: 'account.signIn',
  signUp: 'account.createAccount',
};

/**
 * The way to the other mode — **named for where it goes, not for where it is**.
 *
 * **The outlined button** (`secondaryAction`, theme/styles.ts — issue #24). It was a muted
 * label, and the owner could not tell it from text: a control has to look like one. Outlined
 * rather than filled, so the inverted primary above it is still the one thing this screen is for.
 *
 * **It is paired with that action rather than left at the end of the content** (M2f). What
 * this control says is *"the button below is the wrong verb for me"*, so it belongs to the
 * primary action and not to the form — and at the end of the scroll it was attached to
 * nothing: on an iPhone 17 Pro it sat ~150 pt under the password row with ~400 pt of empty
 * screen beneath it, and it **centred while every other element on this screen is
 * left-aligned on the content inset**, which is a second idiom for one control. In the
 * footer the centring is the button's own — that button is full width and centres its
 * label — so the two read as one decision instead of two arrangements.
 *
 * Found by looking at the running screen, and nothing in this file's tests could have found
 * it: which sibling a control is rendered under is a layout fact, and a Jest tree has no
 * layout. The pinning that closed it is therefore about *containment* — the footer holds
 * both controls and the scroll holds neither (AccountScreen.test.tsx).
 *
 * A button rather than a chip row, though §0.6 has chips and this looks like a choice.
 * Two reasons. A chip row is a *field* — "a field is a row, label leading" — and this is not a
 * field of anything; giving it a label would have meant inventing a noun for "which of the two
 * things this screen is doing", and the heading and the button already say that. And it keeps
 * §5's one screen to one action, which is what stops a diver having to read a control before
 * they can read the button.
 */
const SWITCH_TO: Record<AuthMode, TranslationKey> = {
  signIn: 'account.switchToSignUp',
  signUp: 'account.switchToSignIn',
};

/** The other mode. One function so the control, the label and the state cannot disagree. */
function otherMode(mode: AuthMode): AuthMode {
  return mode === 'signIn' ? 'signUp' : 'signIn';
}

/**
 * §7.4's adoption sentence, or `null` when there is nothing to say.
 *
 * "The app **states what it did** afterwards rather than asking first: a prompt at sign-in is
 * a wall in front of the one flow §1 promises is optional, and the answer it collects is one
 * the diver can give better by looking at the list." So this is a statement, in the past
 * tense, with no control attached and nothing to dismiss — §7.4's own example wording, which
 * is where the shape of the sentence comes from.
 *
 * **Zero returns `null` rather than a sentence.** "0 dives from this phone were added to your
 * logbook" is a true sentence about nothing, and a diver signing in on a fresh phone has no
 * use for it. It is also what an adoption that could not run reports (`AuthOutcome.adopted`),
 * so silence is the honest answer in both cases.
 *
 * Exported so its own test reads the string the diver reads. The plural is spelled out rather
 * than bolted on with an `s`, because the verb moves too and "1 dives ... were added" is the
 * kind of sentence that makes an app look unfinished.
 */
export function adoptionSentence(count: number): string | null {
  if (count <= 0) return null;
  // i18next picks the form, so nothing here compares a count with 1: English moves its verb
  // (*was* / *were*) and Czech moves the participle with the noun as well (*byl přidán* ·
  // *byly přidány* · *bylo přidáno*), which is four branches rather than two.
  return t('account.adopted', { count });
}

/**
 * What the diver reads before the one destructive action in v1 (§7.4), and it is written to be
 * read rather than dismissed.
 *
 * §7.4: "Signing out wipes the local logbook. The data is on the server, signing back in
 * re-syncs it... So sign-out is a real erase, and the app must say so before it happens."
 * Three things are load-bearing in three sentences. The **title asks**, so the buttons answer
 * a question rather than confirming a statement. The body **names what goes and where it
 * goes** — a body saying only "this can't be undone" would be true and would leave a diver
 * believing their logbook was gone. And the reassurance is the *second* half, after the loss,
 * because a diver who reads only the first sentence must not be reassured out of noticing it.
 *
 * Held as functions rather than inline for `deleteTitle`/`deleteBody`'s own reason
 * (CertificationScreen.tsx): a test asserts on the same strings the diver reads.
 */
/**
 * **The line under the heading on sign in and new account** (#115). Today's — the dives on this
 * phone come with you — unless the phone keeps an account's logbook and nobody is signed in: then
 * it says whose, and either that another account replaces it here or that changes in it are
 * waiting and whose sign-in sends them. Before anything is typed, so the replacing a sign-in may do
 * is never a surprise. A kept owner with no address says today's line; the refusal explains.
 */
export function keptLogbookLine(owner: LogbookOwner | null, pending: number): string {
  if (owner === null || owner.email === null) return t('account.divesComeWithYou');
  return pending > 0
    ? t('account.keptLogbookUnsent', { count: pending, account: owner.email })
    : t('account.keptLogbook', { account: owner.email });
}

/** Said once signed in, where the adoption count stands, when another account's logbook was
 * erased to make room (#115) — what was done, in the past tense, with nothing to dismiss. */
export function replacedSentence(previous: LogbookOwner | null): string | null {
  if (previous === null) return null;
  return previous.email === null
    ? t('account.replacedLogbookUnnamed')
    : t('account.replacedLogbook', { account: previous.email });
}

/** The way out's dialog (#115): what would be lost, then where the rest is. */
export function removeKeptBody(pending: number, owner: LogbookOwner | null): string {
  const rest =
    owner?.email != null ? t('account.removeKeptRest', { account: owner.email }) : t('account.removeKeptRestUnnamed');
  return `${t('account.removeKeptBody', { count: pending })} ${rest}`;
}

export function signOutTitle(): string {
  return t('account.signOutTitle');
}
export function signOutBody(): string {
  return t('account.signOutBody');
}

/**
 * What stands where the form would be when this build has no backend at all.
 *
 * **This screen is the reader `cloud.ts` was waiting for.** That module deliberately says
 * nothing about a missing or refused configuration — "this module owns the fact and not the
 * telling (§4.1) — it has no screen, no locale and no idea whether anyone is looking, and a
 * `console.warn` here fires on every launch of every build forever... The sign-in surface M2
 * builds is what reads `cause` and says so, once, to someone who asked." This is that, and
 * asking is opening this screen.
 *
 * It names the variables and quotes the library's own refusal, which is the one place in this
 * app where developer-facing text is the right register: the two ways to reach this branch are
 * a checkout with no `.env` and a `.env` with a typo in it, and the only person who can act on
 * either is the one who wrote it. A diver never sees it — a store build has both values
 * inlined at build time (`supabase.ts`, "Why the two reads are spelled out literally").
 */
function noBackendMessage(): string {
  if (cloud.configured) return '';
  if (cloud.cause !== undefined) {
    return t('account.noBackendRefused', { cause: cloud.cause.message });
  }
  return t('account.noBackendMissing', { missing: cloud.missing.join(' and ') });
}

/**
 * The account screen (DESIGN.md §5's auth bullet and §7.4) — signing in, creating an account,
 * and signing out. Route `/account` via a thin re-export in `src/app/account.tsx`; this file
 * lives outside expo-router's swept `src/app/` tree so its colocated test is not bundled into
 * the app, the same shape every other screen here has.
 *
 * **It is a stacked screen, not a tab and not a gate.** §1 is the constraint that shapes the
 * whole thing: "an account is only needed to back up, sync a second device, and contribute named
 * sites", and M1 shipped a complete logbook with no backend in existence. So there is no launch
 * screen and nothing to dismiss. Two ways in since issue #24: the offer card a guest meets on the
 * empty logbook and at the top of Settings, and Settings' *Account & sync* row for everyone else.
 * The way out is `‹ Back`, present in every state including the ones that have nothing else on
 * them.
 *
 * **Nothing here is a login-screen idiom.** §0.6 exists because a screen was once "built to
 * spec and then styled by default into a different language", and the sign-in screen is where
 * that happens by reflex — every app has one and they all look alike. This one is the dive
 * form's grammar with different words in it: fields are rows (`FormField`), what went wrong is
 * text under the row it belongs to (`FieldNote`), the primary action is filled inverted ink in
 * a fixed footer, and leaving has the one treatment it has everywhere. **Since issue #24 it
 * wears the design canvas's grouped layout** (the owner's pick): a head that opens like the
 * first-run screen (`AccountHead`), both rows in one surface card, and every second control a
 * button shape — the quiet pill, the outlined button — because as muted labels the owner could
 * not tell them from text.
 *
 * **Five states, and each is drawn for a reason the next one is not.**
 *
 * 1. *No backend* — `noBackendMessage` above.
 * 2. *Not answered yet* — the session read has not come back. Heading and way out, nothing
 *    else, which is M1f's rule as `DiveDetailScreen` and `CertificationScreen` both apply it: a
 *    screen must not claim "you are not signed in" before anything has looked.
 * 3. *Signed out* — the form.
 * 4. *Signed up, not confirmed* — the owner switched email confirmation on (M2e), so creating
 *    an account does not sign anybody in. This state is what says so, and shows the address
 *    back.
 * 5. *Signed in* — who, §7.4's adoption sentence if there is one, and the way out of the
 *    account.
 *
 * **And four more since 2026-11-14**, for the reset and the mail links (cloud/AuthLinks.tsx,
 * cloud/authLinkState.ts): *reset sent* — the reset's own "check your email", the confirmation
 * state's twin; *signing you in* — a mail link is being exchanged, said with nothing to type
 * into; *new password* — a reset link has signed the diver in and what they came for is a new
 * password; and a link that failed, which is said over the sign-in form because the form is
 * the way on from it. A link that signs in lands on state 5 with a sentence saying what it did.
 *
 * **What is deliberately not here.** No sync trigger and no pending indicator: §7.5's triggers
 * are subscriptions with the app's lifetime (`cloud/syncTriggers.tsx`, mounted at the root) and
 * the indicator belongs on the screen a diver is actually looking at (`DivesScreen.tsx`) — this
 * screen's part is to leave a session where the engine can find it, which `useAuthSession` is.
 * No Apple or Google (§5 has both before release; Apple is
 * mandatory once Google is offered). Password reset arrived on 2026-11-14 with the `ponor://`
 * link handling it was waiting for — see `forgotPassword` below and DESIGN.md §5.
 *
 * **And no *start over* and no *delete account*, which is a placement rather than a gap**
 * (M3j). §7.4 groups all three destructive acts in one table and this screen holds only the
 * first of them, because §3 puts the other two on Settings — "account & sync, data export
 * (CSV + JSON), delete account", in that order, and that adjacency is §8 pairing Art. 20 with
 * Art. 17. A screen that can erase a diver's logbook should be the screen that can hand them a
 * copy of it, and the export rows are M3i's, on Settings. Sign-out stays here because it is
 * the session's own control and it destroys nothing that is not on the server.
 */
export default function AccountScreen() {
  // The subscription that repaints this screen when the diver changes the language (src/i18n) —
  // a screen root, so nothing above it re-renders on its own.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  // The device's own top clearance, from the app's one owner of that rule (`screenTopInset`,
  // theme/styles.ts) — never a constant, which is inside the safe area on an island phone.
  const insets = useSafeAreaInsets();
  // The one live read of who is signed in (`cloud/useAuthSession.ts`). `resolved` alongside
  // the session for the reason that module's own docblock gives: a `null` session cannot say
  // whether it means "nobody" or "the keychain has not answered".
  const { session, resolved } = useAuthSession();
  // Whose logbook the phone keeps, and how much of it is unsent (#115): the line under the heading
  // and the way out read them. Before every early return below, because hooks cannot follow one.
  const owner = useLogbookOwner();
  const pending = usePendingChanges();

  const [mode, setMode] = useState<AuthMode>('signIn');
  const [email, setEmail] = useState('');
  /**
   * **The one secret this app handles, and this is the only place it is stored.**
   *
   * It has to live here to be typed at all, and it lives nowhere else: it is not written to
   * the database, not put in a URL, not carried in navigation state, and never placed in a
   * message (`cloud/auth.ts` returns sentences from a fixed set precisely so a server's own
   * error text cannot echo it back onto the screen). It is cleared the moment an attempt
   * succeeds — see `submit` — so a signed-in screen left open is not holding one.
   */
  const [password, setPassword] = useState('');
  /**
   * What went wrong, and **which row it is about** (§0.6: "a field error is text, not a field.
   * Muted, trailing, under the row it belongs to").
   *
   * Two slots, and the reason there are exactly two is the reason there are not two *messages*.
   * A refusal this app made itself names its row — "Enter your email address." belongs under
   * *Email*, and shipped under *Password*, which is a sentence pointing two rows up; found by
   * putting the screen on a phone and reading it. Anything that came back from the **server**
   * carries no row, deliberately: Supabase answers a wrong password and an unknown address
   * with one `invalid_credentials` so that nobody can test whether an address has an account
   * (`credentialsRejected`, cloud/auth.ts), and pinning that to one field would be this app
   * inventing the answer the server withheld. Those land under the password row, which is the
   * last row of the pair they are about.
   */
  const [note, setNote] = useState<{ message: string; field?: CredentialField } | null>(null);
  const noteFor = (row: CredentialField) =>
    note !== null && (note.field ?? 'password') === row ? note.message : undefined;
  // The address a confirmation mail went to, and the whole of state 4. Non-null only between a
  // successful sign-up and the diver leaving or going back to the form.
  const [confirmationSentTo, setConfirmationSentTo] = useState<string | null>(null);
  // §7.4's count, kept so the sentence survives the re-render that the arriving session causes:
  // the sign-in that produced the number is what switches this screen to state 5, so a number
  // held anywhere less durable than state would be gone before it was drawn.
  const [adopted, setAdopted] = useState(0);
  // Whose logbook was erased to make room for this sign-in (#115), for the sentence beside the
  // count — kept in state for the count's own reason.
  const [replaced, setReplaced] = useState<LogbookOwner | null>(null);
  // Non-null while the last attempt was refused over another account's unsent rows (#115): the
  // way out stands under the card until the diver types, tries again, or takes it.
  const [refusedPending, setRefusedPending] = useState<number | null>(null);
  // True from the press of *Sign in* until the claim has answered (#115). A session arrives before
  // the claim does, and a refused one leaves again a moment later: the form stays on screen in
  // between, rather than "Signed in as" flashing up for an account the phone then turns away.
  const [signingIn, setSigningIn] = useState(false);
  // Non-null only while a sign-out attempt has failed and not yet been retried — cleared at the
  // START of the next attempt, never on a timer, so it reads as "still true" for exactly as
  // long as it still is (`CertificationScreen`'s own rule for its notices).
  const [signOutError, setSignOutError] = useState<string | null>(null);

  // §10's in-flight guard, in the two halves that must not be confused (CertificationScreen.tsx):
  // the ref is written and read synchronously, so the second tap of a double-tap is turned away
  // before it reaches the network; `busy` is only how that is SHOWN, a render flag that by
  // definition lags a render behind and could never have enforced anything. Without the ref a
  // double-tap sends two sign-up requests, and the second one is rate-limited.
  const busyRef = useRef(false);
  // Which act is on its way, for how it is shown (#151, frame 6 of the canvas's strip 9): its
  // control keeps its word and gains the ring, and the screen's other controls dim.
  const [running, setRunning] = useState<AccountAct | null>(null);
  const busy = running !== null;

  // 2026-11-14. What the last link from a mail did (cloud/authLinkState.ts) — signing in,
  // signed in, a reset to finish, a failure to say. Read before every early return below,
  // because hooks cannot follow one.
  const link = useAuthLinkState();
  // Whether the footer is riding on the keyboard, for the clearance under it (`liftedBottomInset`).
  const keyboardShown = useKeyboardShown();
  // The password row, so the address row's return key can hand the keyboard to it.
  const passwordRef = useRef<TextInputInstance | null>(null);
  // The address a reset mail went to — the reset's own "check your email" state, the
  // confirmation's twin.
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  // The new password, after a reset link, and the refusal under it. Held apart from `password`
  // because it is a different row on a different screen, and cleared the moment it is saved for
  // `password`'s own reason.
  const [freshPassword, setFreshPassword] = useState('');
  const [freshNote, setFreshNote] = useState<string | null>(null);
  // True while New account has a card in place of its form (#14): today's mails are used up, so no
  // account could be confirmed. When it turns, and why a form in use is never taken, is the hook's;
  // what it needs told is whether this form has been typed in since the switch to its mode.
  const [typedHere, setTypedHere] = useState(false);
  const closed = useNewAccountsClosed({
    client: cloud.configured ? cloud.client : null,
    guest: resolved && session === null,
    mode,
    typedHere,
  });

  if (!cloud.configured) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} />
        <View style={styles.settingsContent}>
          <AccountHead styles={styles} scheme={scheme} title={t('account.heading')} />
          {/* The caption's own 4 pt is its offset inside the body's column, never instead of it. */}
          <View style={styles.accountBody}>
            <View style={styles.accountCaption}>
              <Text style={styles.accountCaptionText}>{noBackendMessage()}</Text>
            </View>
          </View>
        </View>
      </View>
    );
  }

  // Captured after the narrowing above rather than read again inside each handler: `cloud` is a
  // module constant and the discriminated union is what makes `client` reachable at all
  // (supabase.ts), so taking it once here is what lets the closures below use it without each
  // re-asking a question this render has already answered.
  const client = cloud.client;

  // A link's failure was about that link; a new attempt is the diver moving on from it. So is a
  // link's refusal (#115).
  const forgetFailedLink = () => {
    if (link.kind === 'failed' || link.kind === 'refused') setAuthLinkState({ kind: 'idle' });
  };

  /**
   * One attempt with what is in the fields. `removed` is whose logbook the way out has just erased
   * (#115), said once signed in as `replaced` is. `as` is the mode the attempt is made in — the
   * form's, except for the way out, which always signs in: a refused sign-up made the account.
   */
  const attempt = async (removed: LogbookOwner | null, as: AuthMode = mode) => {
    const outcome = await authenticate(client, as, { email, password }, localLogbook);
    if (outcome.kind === 'failed') {
      setNote({ message: outcome.message, field: outcome.field });
      return;
    }
    if (outcome.kind === 'refused') {
      // Under the password row, where the server's refusals land: it is about the pair. The
      // fields are kept, so the way out can sign in with them once it has erased the logbook.
      setNote({ message: outcome.message });
      setRefusedPending(outcome.pending);
      return;
    }
    // Both successes end the diver's typing, so the secret goes. It is cleared here rather
    // than on unmount because this screen does not unmount on success — the session arrives
    // through `useAuthSession` and re-renders this same component into state 5, with whatever
    // is in this variable still in it.
    setPassword('');
    if (outcome.kind === 'confirmationSent') {
      setConfirmationSentTo(outcome.email);
      return;
    }
    setAdopted(outcome.adopted);
    setReplaced(outcome.replaced ?? removed);
  };

  const submit = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRunning('action');
    setSigningIn(true);
    setNote(null);
    setRefusedPending(null);
    forgetFailedLink();
    try {
      await attempt(null);
    } finally {
      // Released on both paths, so a failed attempt leaves a control the diver can press again
      // rather than one that silently stopped working.
      busyRef.current = false;
      setRunning(null);
      setSigningIn(false);
    }
  };

  /**
   * **The way out of a refused sign-in** (#115): erases the kept logbook — sign-out's erase without
   * its gate, which is the point, since the rows the gate protects are the ones its account may
   * never come back for — and signs in with what is in the fields. Always as a sign-in: a sign-up
   * that was refused had made its account (review of PR #128).
   *
   * A mail link's refusal, or a sync's, leaves the fields empty. Then the address of the account
   * turned away goes into its row, and the form is there to sign in with — except after a reset
   * link, which the refusal used up and whose diver has no password to type: that is said over the
   * form, in the words for a link that no longer works, above *Forgot password?* with the address
   * already in place.
   *
   * **Then a cycle is asked for**, whatever followed: the erase took the catalogue with the logbook,
   * and no session changed hands for `syncTriggers.tsx` to answer when nothing was signed in — the
   * map and the place pickers would stay empty until the next foreground.
   */
  const removeKept = async () => {
    if (busyRef.current) return;
    if (!localLogbook.wired) return;
    busyRef.current = true;
    setRunning('removeKept');
    setSigningIn(true);
    const previous = owner;
    // Read before `forgetFailedLink` clears it below.
    const refusedLink = link.kind === 'refused' ? link : null;
    try {
      try {
        await localLogbook.erase();
      } catch {
        setNote({ message: t('account.removeKeptFailed') });
        return;
      }
      setNote(null);
      setRefusedPending(null);
      forgetFailedLink();
      setMode('signIn');
      if (email.trim() !== '' && password !== '') {
        await attempt(previous, 'signIn');
      } else if (refusedLink !== null) {
        if (refusedLink.email !== null) setEmail(refusedLink.email);
        if (refusedLink.recovery) setAuthLinkState({ kind: 'failed', message: linkExpired() });
      }
      void syncEngine.request();
    } finally {
      busyRef.current = false;
      setRunning(null);
      setSigningIn(false);
    }
  };

  // The platform's own dialog, as for sign-out: what would be lost, and where the rest is. The count
  // is the live one — a dive logged since the refusal is lost too — and never less than the
  // refusal's, which stands in while the live read has not answered.
  const confirmRemoveKept = (refused: number) => {
    const count = Math.max(pending, refused);
    confirmDestructive({
      title: t('account.removeKeptTitle'),
      body: removeKeptBody(count, owner),
      confirmLabel: t('account.removeKeptConfirm'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => void removeKept(),
    });
  };

  /**
   * **The way back from a forgotten password** (2026-11-14). Sends the reset mail to whatever is
   * in the address row — the diver has usually just typed it and been told the password is
   * wrong — and switches to the reset's own "check your email" state. A refusal is about the
   * address, so it lands under the address row — except the two no address would change, the day's
   * mails used up and a mail the server could not send (#14), which name the pair themselves and
   * stand under it.
   */
  const forgotPassword = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRunning('forgot');
    setNote(null);
    forgetFailedLink();
    try {
      const outcome = await requestPasswordReset(client, email);
      if (outcome.kind === 'failed') {
        setNote({ message: outcome.message, field: outcome.field ?? 'email' });
        return;
      }
      setPassword('');
      setResetSentTo(outcome.email);
    } finally {
      busyRef.current = false;
      setRunning(null);
    }
  };

  /** The last step of a reset: the link has signed the diver in, and this saves the password. */
  const saveFreshPassword = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRunning('action');
    setFreshNote(null);
    try {
      const outcome = await setNewPassword(client, freshPassword);
      if (!outcome.ok) {
        setFreshNote(outcome.message);
        return;
      }
      setFreshPassword('');
      setAuthLinkState({ kind: 'passwordChanged' });
    } finally {
      busyRef.current = false;
      setRunning(null);
    }
  };

  const runSignOut = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setRunning('signOut');
    setSignOutError(null);
    // What the last link said was about the sign-in it made; it must not greet the next one.
    setAuthLinkState({ kind: 'idle' });
    try {
      // `endSession` wipes first and ends the session only if the wipe succeeded — see its own
      // docblock for why that order is a safety property rather than a preference. M2g wired the
      // seam, so the refusal below is no longer the ordinary case: it now means the push left
      // rows still owed, which is the one state in which wiping would lose them (§7.4).
      const outcome = await endSession(client, localLogbook);
      if (!outcome.ok) setSignOutError(outcome.message);
    } finally {
      busyRef.current = false;
      setRunning(null);
    }
  };

  // A confirmation drawn by the platform, not by this app (§10: "a destructive confirmation is
  // OS chrome"). §0.1 reserves colour for depth, so there is nothing here to make a destructive
  // control look destructive — the control is the plain outlined button since issue #24, never
  // the filled primary, and the weight goes into a dialog this app does not draw;
  // `platform/confirmDestructive.ts` owns which one.
  const confirmSignOut = () => {
    confirmDestructive({
      title: signOutTitle(),
      body: signOutBody(),
      confirmLabel: t('account.signOut'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => void runSignOut(),
    });
  };

  if (!resolved) {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} />
        {/* Heading and way out and nothing else: M1f's rule, which `DiveDetailScreen` and
            `CertificationScreen` both apply to their own not-found branches — a screen must not
            say "you are not signed in" before anything has looked. The heading stays put
            through all of it, so this is a screen filling in rather than one appearing. */}
        <View style={styles.settingsContent}>
          <AccountHead styles={styles} scheme={scheme} title={t('account.heading')} />
        </View>
      </View>
    );
  }

  // A mail link has arrived and its code is being exchanged (cloud/AuthLinks.tsx). Said at once,
  // and with nothing to type into, so a diver who landed here from their mail app does not start
  // filling in a sign-in form that is about to be replaced.
  if (link.kind === 'working') {
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} />
        <View style={styles.settingsContent}>
          <AccountHead styles={styles} scheme={scheme} title={t('account.heading')} sub={t('account.signingIn')} />
        </View>
      </View>
    );
  }

  if (session !== null && link.kind === 'recovery') {
    // The reset link has signed the diver in, and what they came for is a new password. One row,
    // marked as a NEW password so the platform can suggest a strong one and save it, with the
    // footer's own action — the sign-in form's arrangement, keyboard and all.
    return (
      <KeyboardAvoidingView
        style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <BackControl styles={styles} />
        <ScrollView style={styles.settingsScroll} contentContainerStyle={styles.settingsContent} keyboardShouldPersistTaps="handled">
          <AccountHead styles={styles} scheme={scheme} title={t('account.newPasswordHeading')} />
          <View style={styles.accountBody}>
            <View style={styles.accountFieldCard}>
              {session.user.email !== undefined && (
                <>
                  <ReadRow styles={styles} label={t('account.signedInAs')} value={session.user.email} />
                  <View style={styles.accountFieldDivider} />
                </>
              )}
              <FormField
                grouped
                label={t('account.newPassword')}
                // Blank, not *Not set* (#5): a credential is not a logbook value.
                emptyWord={null}
                value={freshPassword}
                onChange={(text) => {
                  setFreshNote(null);
                  setFreshPassword(text);
                }}
                scheme={scheme}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="newPassword"
                autoComplete="new-password"
                returnKeyType="go"
                onSubmitEditing={() => void saveFreshPassword()}
              />
              <FieldNote grouped message={freshNote ?? undefined} scheme={scheme} />
            </View>
          </View>
        </ScrollView>
        <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, keyboardShown) }]}>
          <Pressable
            style={pressedStyle(styles, 'dim', styles.action)}
            onPress={() => void saveFreshPassword()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t('account.savePassword')}
            accessibilityState={{ disabled: busy, busy: running === 'action' }}
          >
            <ActLabel
              styles={styles}
              running={running === 'action'}
              onAction
              labelStyle={styles.actionLabel}
              label={t('account.savePassword')}
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

  if (session !== null && !signingIn) {
    // Every session this app can produce carries an address, because §5's one method is email
    // and password. The branch exists because `Session`'s own type leaves `email` optional, and
    // a row reading "Signed in as" with nothing after it would be a blank claim — §0.6 omits
    // rather than drawing a dash for a figure with nothing behind it. The way out of the
    // account stands either way, which is the half that matters.
    const address = session.user.email ?? null;
    // A sign-in made by a mail link reports its own count (cloud/authLinkState.ts); one made by
    // the form reports `adopted`. Never both: a link that signs in replaces whatever the form did.
    const adoption = adoptionSentence(link.kind === 'signedIn' ? link.adopted : adopted);
    const replacement = replacedSentence(link.kind === 'signedIn' ? link.replaced : replaced);
    // What a mail link just did, said once on arrival: the address is confirmed, or the new
    // password is saved. Statements, like §7.4's — nothing to dismiss.
    const linkNews =
      link.kind === 'signedIn' ? t('account.emailConfirmed') : link.kind === 'passwordChanged' ? t('account.passwordChanged') : null;
    return (
      <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
        <BackControl styles={styles} />
        <ScrollView
          style={styles.settingsScroll}
          contentContainerStyle={styles.settingsContent}
          keyboardShouldPersistTaps="handled"
        >
          <AccountHead styles={styles} scheme={scheme} title={t('account.heading')} sub={t('account.signedInSub')} />

          <View style={styles.accountBody}>
            {address !== null && (
              <View style={styles.accountFieldCard}>
                <ReadRow styles={styles} label={t('account.signedInAs')} value={address} />
              </View>
            )}

            {/* What a mail link just did, and §7.4's adoption message: statements about what
                already happened, in the app's own register, with nothing to dismiss and nothing
                blocked behind them. */}
            {(linkNews !== null || replacement !== null || adoption !== null) && (
              <View style={styles.accountCaption}>
                {linkNews !== null && <Text style={styles.accountCaptionText}>{linkNews}</Text>}
                {replacement !== null && <Text style={styles.accountCaptionText}>{replacement}</Text>}
                {adoption !== null && <Text style={styles.accountCaptionText}>{adoption}</Text>}
              </View>
            )}
          </View>

          {/* Kept in this branch on purpose. `signOut` removes the local session before
              returning its error whenever the server refused or could not be reached, so a
              diver signing out at sea IS signed out — and this screen has already switched to
              the form. A notice rendered outside the branch would outlive the state it is
              about and report a failure that did not happen. */}
          {signOutError !== null && (
            <View style={styles.accountNotice}>
              <Text style={styles.accountNoticeText}>{signOutError}</Text>
            </View>
          )}

          {/* At the END of the content — the position *Delete dive* and *Delete certification*
              occupy, for the reason those record: the one act that removes something should
              take a deliberate reach. There is no footer on this branch, because signing out
              is not this screen's primary action and putting it in the slot §0.5 reserves for
              one would make the destructive control the easiest thing to hit. Outlined since
              issue #24, like every second button on this screen; the platform's own dialog is
              still where the weight goes. */}
          <View style={styles.accountBody}>
            <Pressable
              style={pressedStyle(styles, 'pill', styles.accountSignOut)}
              onPress={confirmSignOut}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t('account.signOut')}
              accessibilityState={{ disabled: busy, busy: running === 'signOut' }}
            >
              <ActLabel
                styles={styles}
                running={running === 'signOut'}
                labelStyle={styles.secondaryActionLabel}
                label={t('account.signOut')}
              />
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (confirmationSentTo !== null) {
    return (
      <MailSent
        styles={styles}
        scheme={scheme}
        insets={insets}
        keyboardShown={keyboardShown}
        sub={t('account.openTheLink')}
        // **The address, shown back.** A typo at registration is the failure confirmation exists
        // to catch, and it is caught only if the diver can see what was typed. It is the
        // normalised address the mail actually went to, not the raw text in the field — those
        // differ by the trim `authenticate` performs.
        address={confirmationSentTo}
        // The two ways no mail arrives, said without asserting either. The app cannot tell them
        // apart: with confirmation on, Supabase answers a sign-up against an address that already
        // has an account exactly as it answers a new one, on purpose, so that nobody can test
        // whether a given address is registered.
        note={t('account.nothingArrives')}
        onBack={() => {
          setConfirmationSentTo(null);
          setMode('signIn');
          setNote(null);
        }}
      />
    );
  }

  if (resetSentTo !== null) {
    // The reset's own "check your email" — the confirmation state's twin, with the address shown
    // back for the same reason. Supabase answers an address with no account exactly as it
    // answers one with an account, so the sentence promises only what the app knows.
    return (
      <MailSent
        styles={styles}
        scheme={scheme}
        insets={insets}
        keyboardShown={keyboardShown}
        sub={t('account.resetSent')}
        address={resetSentTo}
        onBack={() => {
          setResetSentTo(null);
          setMode('signIn');
          setNote(null);
        }}
      />
    );
  }

  return (
    // **A `KeyboardAvoidingView`, for the dive form's own reason** (2026-11-14, found on a
    // phone): with the keyboard up, the footer's action and the mode toggle were both behind it,
    // so a diver who had typed their password had to find a way to put the keyboard away before
    // they could sign in. `padding` on iOS and `height` on Android is the pairing the dive form
    // and the search screen pass.
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <BackControl styles={styles} />
      {/* `keyboardShouldPersistTaps="handled"`, the same as the dive form's and Settings'
          own ScrollViews: RN's default spends the first tap dismissing the keyboard, so with
          the password field open a tap on the *Email* row above it would do nothing visible
          and need a second tap. It used to be the mode toggle that made the case, which is
          no longer in here to make it — the rows are, and a diver correcting the address
          they typed is exactly the gesture that costs two taps without this. */}
      <ScrollView
        style={styles.settingsScroll}
        contentContainerStyle={styles.settingsContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* The heading names the mode; under it, §7.4 said before anything is typed — the dives
            on this phone come with you — and what an account adds, in the first-run card's
            three, said in full. That it is optional is the card's to say: it led here. */}
        <AccountHead
          styles={styles}
          scheme={scheme}
          title={t(HEADING[mode])}
          // #115: whose logbook the phone keeps, while it keeps one and nobody is signed in.
          sub={session === null ? keptLogbookLine(owner, pending) : t('account.divesComeWithYou')}
          perks
          // **Folded while the keyboard is up** (the review of #24): the full head is ~190 pt,
          // and with the keyboard and the two-button footer up it pushed the password row — and a
          // refusal under it — below the footer. The mark and the perks were read before typing
          // began; the title and the line still say which form this is.
          folded={keyboardShown}
        />

        {/* What the last mail link could not do (cloud/authLinkState.ts) — over the form,
            because the form is the way on from it. */}
        {(link.kind === 'failed' || link.kind === 'refused') && (
          <View style={styles.accountNotice}>
            <Text style={styles.accountNoticeText}>
              {link.kind === 'failed' ? link.message : keptLogbookRefused(link.previous, link.pending)}
            </Text>
            {/* #115: a link's sign-in refused over another account's unsent rows has the way out
                the form's refusal has. */}
            {link.kind === 'refused' && (
              <RemoveKept styles={styles} running={running} onPress={() => confirmRemoveKept(link.pending)} onSurface />
            )}
          </View>
        )}

        <View style={styles.accountBody}>
          {/* **Both rows in one card** (issue #24): a block that is plainly the form. Each
              refusal still stands under the row it is about — inside the card now. */}
          {closed ? (
            <NoNewAccounts styles={styles} />
          ) : (
            <View style={styles.accountFieldCard}>
              <FormField
                grouped
                label={t('account.email')}
                // Blank, not *Not set* (#5): a credentials form reads like every other one.
                emptyWord={null}
                value={email}
                onChange={(text) => {
                  // Typing clears the note: it described the pair that was in the boxes, and a
                  // sentence about credentials the diver has already changed is a stale complaint.
                  // The same for a failed link's sentence — the diver has moved on from it.
                  setNote(null);
                  setRefusedPending(null);
                  forgetFailedLink();
                  setTypedHere(true);
                  setEmail(text);
                }}
                scheme={scheme}
                keyboardType="email-address"
                // Both explicit, and both `'none'`/`false` for the same reason: an address the
                // device capitalised or corrected is a different address, and the diver does not
                // see it happen. §0.6 keeps names in sans, and an address is a name.
                autoCapitalize="none"
                autoCorrect={false}
                // No placeholder (2026-11-14): a right-aligned hint put the caret on top of
                // "you@example.com", and the label already says what belongs in the row.
                textContentType="username"
                autoComplete="email"
                // The return key hands the keyboard to the password row rather than closing it.
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              {/* Only ever the refusal this app made about THIS row — see `note` above. */}
              <FieldNote grouped message={noteFor('email')} scheme={scheme} />
              <View style={styles.accountFieldDivider} />
              <FormField
                grouped
                ref={passwordRef}
                label={t('account.password')}
                emptyWord={null}
                value={password}
                onChange={(text) => {
                  setNote(null);
                  setRefusedPending(null);
                  forgetFailedLink();
                  setTypedHere(true);
                  setPassword(text);
                }}
                scheme={scheme}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                {...PASSWORD_KIND[mode]}
                // The last row's return key does what the button below does.
                returnKeyType="go"
                onSubmitEditing={() => void submit()}
              />
              {/* This row's own refusal, and everything the server said — which is about the pair
                  and lands under the last row of it. */}
              <FieldNote grouped message={noteFor('password')} scheme={scheme} />
            </View>
          )}
          {/* #115: the way out of a refusal, under the card the refusal stands in. */}
          {refusedPending !== null && (
            <RemoveKept styles={styles} running={running} onPress={() => confirmRemoveKept(refusedPending)} />
          )}
          {/* **The way back from a forgotten password** (2026-11-14), under the card it is
              about — the toggle in the footer is about the BUTTON and stays there; this is
              about the password, so it sits under the rows. Sign-in only: a new account has no
              password to forget. **§0.6's quiet pill since issue #24**: as a muted label it
              read as a third row, and a control has to look like one. Left-aligned on the
              content column, §0.6's rule for a control inside a left-aligned block. */}
          {mode === 'signIn' && (
            <Pressable
              style={waitingIf(styles, styles.accountForgot, busy && running !== 'forgot')}
              onPress={() => void forgotPassword()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t('account.forgotPassword')}
              accessibilityState={{ disabled: busy, busy: running === 'forgot' }}
            >
              {(state) => (
                // The pill is too small to hold the ring, so it turns beside it (#151).
                <View style={styles.accountForgotRow}>
                  <View style={pressedStyle(styles, 'pill', styles.accountForgotPill)(state)}>
                    <Text style={styles.accountForgotLabel}>{t('account.forgotPassword')}</Text>
                  </View>
                  {running === 'forgot' && <BusyRing size={18} />}
                </View>
              )}
            </Pressable>
          )}
          {/* Said before the account is made rather than only after (2026-11-14): there is a
              mail to come, and opening it on this phone is what finishes the job. Not on a day
              when none will come (#14). */}
          {mode === 'signUp' && !closed && (
            <View style={styles.accountCaption}>
              <Text style={styles.accountCaptionText}>{t('account.signUpNote')}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* §0.5: the primary action sits in the bottom third — a fixed footer outside the
          scroll, the dive form's and the certification editor's own arrangement. `insets.bottom` is
          the one value here that cannot live in a scheme-only stylesheet, and it stays
          composed onto the footer rather than onto the toggle now standing below the button:
          the clearance belongs to whatever this block's bottom edge turns out to be, and it
          is the one number on this screen §10 records the project breaking twice.

          **The first footer in the app with two children in it**, and the second is the
          mode toggle — see `SWITCH_TO` above for why it is here rather than at the end of
          the content. Since issue #24 it is the outlined button, a real 48 dp box (§0.5's floor
          met by geometry, never `hitSlop` — FormField.tsx keeps the account of what an invisible
          target cost when it was not), and `accountFooter`'s 10 pt gap is what keeps two boxes,
          one filled and one drawn, from reading as one.

          With the card in the form's place (#14) there is nothing to create, so the action goes and
          the way to *Sign in*, which needs no mail, is what is left. */}
      <View
        style={[styles.formFooter, styles.accountFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, keyboardShown) }]}
      >
        {!closed && (
          <Pressable
            style={pressedStyle(styles, 'dim', waitingIf(styles, styles.action, busy && running !== 'action'))}
            onPress={() => void submit()}
            // Disabled only while a request is in flight, never for validity: §1's "never block"
            // binds the control itself, and a refusal here is a sentence next to the rows it is
            // about rather than a control that does nothing.
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={t(ACTION_LABEL[mode])}
            accessibilityState={{ disabled: busy, busy: running === 'action' }}
          >
            <ActLabel
              styles={styles}
              running={running === 'action'}
              onAction
              labelStyle={styles.actionLabel}
              label={t(ACTION_LABEL[mode])}
            />
          </Pressable>
        )}

        <Pressable
          style={pressedStyle(styles, 'pill', waitingIf(styles, styles.secondaryAction, busy))}
          onPress={() => {
            setMode(otherMode(mode));
            setTypedHere(false);
            forgetFailedLink();
            // The note described an attempt in the other mode — "that email already has an
            // account" is advice to switch, and it must not still be on screen after the
            // switch it was advising. The way out goes with it (#115): it stands under the
            // sentence that explains it, never alone.
            setNote(null);
            setRefusedPending(null);
          }}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={t(SWITCH_TO[mode])}
          accessibilityState={{ disabled: busy, busy: false }}
        >
          <Text style={styles.secondaryActionLabel}>{t(SWITCH_TO[mode])}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

/**
 * The way out (§0.6: "Leaving a screen has one treatment everywhere") — `formBack`, the
 * definition the dive form's `‹ Cancel` and the dive detail's `‹ Back` already share, so this
 * cannot invent a second treatment for the same kind of object. Rendered in **every** state,
 * including the two that have nothing else on them: a screen with no backend, and one waiting
 * on a session read, are exactly the ones a diver most needs to leave.
 *
 * **It says `‹ Back`, and no longer `‹ Settings`** (issue #24). M3k's rule is that a way out names
 * a destination only when the screen has exactly one way in, and the first-run card is a second
 * one: a diver who came from the empty logbook and read *‹ Settings* would be told the wrong
 * place. The pop goes wherever they came from.
 *
 * It writes NOTHING. `backToSettings` (navigation/leaveScreen.ts) pops the stack — to the Dives
 * list or to Settings, whichever opened it — or, for a cold deep link with no history, replaces
 * to Settings, where the account row lives.
 */
function BackControl({ styles }: { styles: Styles }) {
  return (
    <Pressable
      style={pressedStyle(styles, 'dim', styles.formBack)}
      onPress={backToSettings}
      accessibilityRole="button"
      // Says what leaving does, and deliberately free of the words that name this screen's own
      // controls, so it can never be mistaken — by a screen reader or by a test query — for
      // *Sign in* or *Sign out*.
      accessibilityLabel={t('back.anyLabel')}
    >
      <Text style={styles.formBackLabel}>{t('back.any')}</Text>
    </Pressable>
  );
}

/**
 * **The head every state opens with** (issue #24, the canvas's screens 19–20): the mark at half
 * strength, a large title, a line under it, and — on sign in and new account — what an account
 * adds, in the first-run card's three said in full (`AccountPerks`, one list for both). The title
 * is the one screen title larger than 20, and on purpose (theme/styles.ts, `accountTitle`).
 */
function AccountHead({
  styles,
  scheme,
  title,
  sub,
  perks = false,
  folded = false,
}: {
  styles: Styles;
  scheme: ColorScheme;
  title: string;
  sub?: string;
  perks?: boolean;
  /** The title and the line only — the sign-in form's head while the keyboard is up, so the
   * rows and a refusal under them stay above the footer. */
  folded?: boolean;
}) {
  return (
    <View style={styles.accountHead}>
      {/* Decorative: the title beside it says everything the mark does. */}
      {!folded && <Image source={MARK} style={styles.accountMark} accessible={false} />}
      <View style={styles.accountTitleBlock}>
        <Text style={styles.accountTitle}>{title}</Text>
        {sub !== undefined && <Text style={styles.accountSub}>{sub}</Text>}
      </View>
      {perks && !folded && <AccountPerks scheme={scheme} variant="sentences" />}
    </View>
  );
}

/** A row that is read, never typed — *Signed in as*, *Sent to* — at the grouped field's own
 * geometry, inside the field card. A `Text`, not a `FormField`: nothing here can be edited, and a
 * field that cannot be typed into must not look like one. */
/** *Remove it from this phone* (#115) — outlined, as *Sign out* is; the dialog behind it is the
 * platform's (`confirmRemoveKept`). Held, it fills by what it stands on (#5): `surface` under the
 * form's card, `border` inside the link's notice, which is `surface` already (`onSurface`). */
function RemoveKept({
  styles,
  running,
  onPress,
  onSurface = false,
}: {
  styles: Styles;
  running: AccountAct | null;
  onPress: () => void;
  onSurface?: boolean;
}) {
  const busy = running !== null;
  const own = running === 'removeKept';
  return (
    <Pressable
      style={pressedStyle(styles, onSurface ? 'card' : 'pill', waitingIf(styles, styles.accountRemoveKept, busy && !own))}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={t('account.removeKept')}
      accessibilityState={{ disabled: busy, busy: own }}
    >
      <ActLabel styles={styles} running={own} labelStyle={styles.secondaryActionLabel} label={t('account.removeKept')} />
    </Pressable>
  );
}

/** A control's own style, dimmed while another of the screen's acts is on its way (#151). At rest
 * it is the style alone, exactly as before the ring. */
function waitingIf(styles: Styles, base: ViewStyle, waiting: boolean): StyleProp<ViewStyle> {
  return waiting ? [base, styles.controlWaiting] : base;
}

/**
 * **A button's word, with the ring before it while its own act is on its way** (#151, frame 6 of
 * the canvas's strip 9), as the admin area's buttons show it (`AdminButton`): the word stays, so
 * the button still says what it is doing. `onAction` on the inverted primary, whose ring takes the
 * label's colour.
 */
function ActLabel({
  styles,
  running,
  onAction = false,
  labelStyle,
  label,
}: {
  styles: Styles;
  running: boolean;
  onAction?: boolean;
  labelStyle: TextStyle;
  label: string;
}) {
  return (
    <View style={styles.busyLabelRow}>
      {running && <BusyRing size={18} onAction={onAction} />}
      <Text style={labelStyle}>{label}</Text>
    </View>
  );
}

function ReadRow({ styles, label, value }: { styles: Styles; label: string; value: string }) {
  return (
    <View style={styles.accountReadRow}>
      <Text style={styles.accountReadLabel}>{label}</Text>
      <Text style={styles.accountEmail}>{value}</Text>
    </View>
  );
}

/**
 * **"Check your email"** — after a sign-up that sent a confirmation, and after a reset mail. The
 * heading becomes the one thing left to do, the line under it says how, and the address is shown
 * back in the card. *Back to sign in* is the footer's one button, outlined: there is no primary
 * action left here, so nothing on this screen is filled.
 */
function MailSent({
  styles,
  scheme,
  insets,
  keyboardShown,
  sub,
  address,
  note,
  onBack,
}: {
  styles: Styles;
  scheme: ColorScheme;
  insets: EdgeInsets;
  keyboardShown: boolean;
  sub: string;
  address: string;
  note?: string;
  onBack: () => void;
}) {
  return (
    <View style={[styles.screen, { paddingTop: screenTopInset(insets.top) }]}>
      <BackControl styles={styles} />
      <ScrollView
        style={styles.settingsScroll}
        contentContainerStyle={styles.settingsContent}
        keyboardShouldPersistTaps="handled"
      >
        <AccountHead styles={styles} scheme={scheme} title={t('account.checkEmail')} sub={sub} />
        <View style={styles.accountBody}>
          <View style={styles.accountFieldCard}>
            <ReadRow styles={styles} label={t('account.sentTo')} value={address} />
          </View>
          {note !== undefined && (
            <View style={styles.accountCaption}>
              <Text style={styles.accountCaptionText}>{note}</Text>
            </View>
          )}
        </View>
      </ScrollView>
      <View style={[styles.formFooter, { paddingBottom: liftedBottomInset(insets.bottom, 24, keyboardShown) }]}>
        <Pressable
          style={pressedStyle(styles, 'pill', styles.secondaryAction)}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('account.backToSignIn')}
        >
          <Text style={styles.secondaryActionLabel}>{t('account.backToSignIn')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

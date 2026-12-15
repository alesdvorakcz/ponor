import { isAuthRetryableFetchError, type Session, type SupabaseClient } from '@supabase/supabase-js';

import type { LogbookOwner } from '../db/syncState';
import { t } from '../i18n';
import { forgetTurnedAway, markLinkUsed, tellLinkFailed, type LinkFailure } from '../platform/linkTab';
import { forgetNewPassword, oweNewPassword } from '../platform/newPasswordOwed';
import { accountClient } from './accountClient';
import { confirmationRedirect } from './authRedirect';
import { sessionAccount, type SessionAccount } from './claim';
import { type LocalLogbook, type WipeOutcome } from './localLogbook';
import { askedByOldReset, keepVerifier } from './linkVerifier';
import { mailLimitReached, type LimitedMail } from './mailLimit';
import { askedWithinTheMinute, forgetReset, keepReset, noteAsked, rememberReset, resetAskedFor } from './resetAsked';

/**
 * **Every act on an account, and every sentence a diver reads about one.**
 *
 * DESIGN.md §5 fixes the method: "email and password first", chosen by the owner in M2 after a
 * one-time code and a magic link were each ruled out by the free tier. §7.4 fixes what
 * signing in and signing out do to the device. This module is those rules as functions, with
 * no React in it, so both halves can be tested without a screen.
 *
 * **M3j added the other two of §7.4's three destructive acts** — `startOver` and
 * `deleteAccount`. They are here rather than on a screen for this module's whole reason: each
 * is a sequence whose *order* is the safety argument, and a sequence a screen composes is a
 * sequence a second screen can compose differently. `cloud/localLogbook.ts` owns what each step
 * does to the device; this owns which steps, in which order, and what is said when one refuses.
 *
 * ## The password is the one secret this app handles
 *
 * It reaches exactly two places: the field the diver types it into, and the argument of the
 * Supabase call below. Nothing here logs, stores, wraps or re-throws it, and — the rule with
 * teeth — **no message this module returns is ever built from a server's own error text**.
 * Every sentence is one of the constants below, chosen by error *code*.
 *
 * That is not squeamishness about wording, though the wording matters too (§0.6: a field
 * error is text, and "Invalid login credentials" is not a sentence a diver should read). It is
 * what stops a secret travelling. A validation error can echo the input that produced it, and
 * `messageFor` returning `error.message` would put that echo on screen, into whatever a
 * screenshot catches, and — once §9 wires Sentry in M3 — into a breadcrumb on somebody else's
 * server. Returning from a fixed set makes that impossible rather than unlikely, and
 * `auth.test.ts` asserts it with a password planted inside the error.
 *
 * The same rule is why nothing here calls `console`: Sentry's React Native SDK turns console
 * output into breadcrumbs by default, so a `console.warn(error)` on a failed sign-in is a
 * password-shaped string in a crash report. The decision is made here, before Sentry exists,
 * because after it exists the leak is invisible from this file.
 */

/**
 * Which of the two things this screen does. §5 puts both on one screen; the mode is what the
 * heading, the action's label and the call below are three views of, so it is one value and
 * not three booleans.
 */
export type AuthMode = 'signIn' | 'signUp';

/** What the diver typed, as typed. Normalised inside `authenticate`, never by the caller. */
export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/** Which of the two rows a message belongs under. */
export type CredentialField = 'email' | 'password';

/**
 * A refusal this app made itself, and **the row it is about**.
 *
 * The field travels with the message because §0.6 puts a field error "under the row it belongs
 * to", and only the refusals made here can name a row: the server answers a wrong password and
 * an unknown address with one `invalid_credentials` on purpose, so anything coming back from it
 * is about the pair and lands under the second row of it. Found by looking at the screen —
 * "Enter your email address." rendered under *Password*, which is a sentence pointing two rows
 * up.
 */
export interface CredentialRefusal {
  readonly field: CredentialField;
  readonly message: string;
}

/**
 * How an attempt ended — **three states, not two**, because the owner switched email
 * confirmation **on** (M2e) and a successful sign-up is now not a sign-in.
 *
 * That is the whole reason this is a discriminated union rather than an `ok` boolean. With
 * confirmation on, `signUp` returns a user and **no session**: the account exists, nobody is
 * signed in, and nothing has been adopted because nothing has been pushed. A shape with one
 * success arm would have made that state either a lie (`adopted: 0` beside a screen saying
 * "signed in") or an error (a red note under a form after something that worked). It is
 * neither, so it is its own arm and every caller has to render it.
 *
 * `adopted` is §7.4's count: how many dives this phone handed to the account it just signed
 * into. `0` covers all three ordinary ways there is nothing to announce — a fresh phone, an
 * adoption that failed, and a build whose local-logbook seam is not wired yet (see
 * `localLogbook.ts`) — because the app says nothing in all three, and a caller that had to
 * tell them apart to stay silent would be inventing a distinction with no reader.
 *
 * `email` on the confirmation arm is the **normalised** address the mail actually went to,
 * not the raw text the diver typed. Showing it back is the point: a typo at registration is
 * exactly what confirmation catches, and it is caught only if the diver can see the address.
 */
export type AuthOutcome =
  | SignedIn
  /**
   * The phone keeps another account's logbook with rows it has not sent (#115), so the session
   * that just arrived was ended again: nobody is signed in, and nothing on the phone changed.
   * `pending` is for the account screen's way out, whose dialog says what it would lose.
   */
  | Refused
  | { readonly kind: 'confirmationSent'; readonly email: string }
  | {
      readonly kind: 'failed';
      readonly message: string;
      /**
       * Set only when this app itself decided which row was wrong — see `CredentialRefusal`.
       * **Absent is a real answer**, not an omission: a server that will not say whether the
       * address or the password was wrong is a server this app must not appear to have heard
       * an answer from.
       */
      readonly field?: CredentialField;
    };

/** How signing out ended. No count: sign-out has nothing to report but its own success. */
export type SignOutOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/** How §7.4's *start over* ended. The same two arms sign-out has, and for the same reason: the
 * refusals are sentences a diver reads, not classes a caller switches on. */
export type StartOverOutcome = SignOutOutcome;

/**
 * How §8's account deletion ended.
 *
 * **The success arm carries the two counts `delete_account` returns**, and it carries them
 * because the function goes out of its way to compute them before the delete — "so the app can
 * tell a departing diver what it is leaving behind", in its own words. §5 makes that a fact
 * worth stating rather than a nicety: a departed diver's sites stay and become editable by
 * nobody, "including the same person signing up again".
 *
 * Both default to `0` for a server that answers in a shape this build does not recognise, which
 * is the same direction §7's wire mapping takes for anything it cannot read: an account really
 * was deleted, and a sentence about how many sites survived is the part that may go missing.
 *
 * **A failure says whether the account went all the same** (`accountGone`, #163). One arm has:
 * the account was deleted and this phone's copy could not be cleared (`accountDeletedDeviceKept`),
 * and the session has been ended as after a deletion that worked. Every other failure took nothing
 * and ended nothing, so the account screen, which keeps *Account & data* drawn once a deletion is
 * asked for because a deletion that works ends the session before it answers, can let go of it.
 */
export type DeleteAccountOutcome =
  | { readonly kind: 'deleted'; readonly sitesKept: number; readonly centresKept: number }
  | { readonly kind: 'failed'; readonly message: string; readonly accountGone: boolean };

/*
 * ── What the diver reads ──────────────────────────────────────────────────────────────────
 *
 * Every one of these is a whole sentence in the app's own register, and every one of them is
 * reachable — a message with no code pointing at it would be a claim the app cannot make.
 * They are exported so the screen's test can assert on the same strings the diver sees rather
 * than on a substring somebody retyped.
 */

/** Nothing was typed in the email row. Refused here rather than at the server: the answer is
 * certain, and a round trip to be told so is a round trip a diver on a boat may not have. */
/**
 * Where the mails' links send the diver back to: the app's own scheme on a phone, the page's own
 * address in a browser (`authRedirect.ts`, `authRedirect.web.ts`, #26). Re-exported for the tests
 * that pin the phone's against `app.config.ts`.
 */
export { CONFIRMATION_REDIRECT } from './authRedirectAddress';

export function emailRequired(): string {
  return t('auth.emailRequired');
}
/** Nothing was typed in the password row. */
export function passwordRequired(): string {
  return t('auth.passwordRequired');
}
/**
 * The wrong password, or an email with no account behind it.
 *
 * **It names the pair and not either half, because the server refuses to say which.** Supabase
 * answers both cases with one `invalid_credentials`, deliberately: an error that distinguished
 * them would let anyone test whether a given address has a Ponor account. Saying "no account
 * with that email" here would be this app inventing an answer the server withheld, and
 * inventing it wrongly half the time.
 */
export function credentialsRejected(): string {
  return t('auth.credentialsRejected');
}
/** Sign-up against an address that already has an account. */
export function emailTaken(): string {
  return t('auth.emailTaken');
}
/**
 * The server's password policy said no.
 *
 * **Deliberately quotes no number.** The minimum is a Supabase project setting, so a sentence
 * saying "at least six characters" would be this app keeping a second copy of a rule it does
 * not own (§4.1) — and the copy would be wrong the day the owner changes the setting, with
 * nothing to notice.
 */
export function passwordTooWeak(): string {
  return t('auth.passwordTooWeak');
}
/** The address is not an address. */
export function emailMalformed(): string {
  return t('auth.emailMalformed');
}
/** Sign-ups are switched off for the project. */
export function signupDisabled(): string {
  return t('auth.signupDisabled');
}
/** The server is rate-limiting this address or this device. */
export function tooManyTries(): string {
  return t('auth.tooManyTries');
}
/**
 * **Signing in to an account whose address has not been confirmed yet — the one error here a
 * diver will misdiagnose, so it gets its own sentence.**
 *
 * The owner switched email confirmation **on** (M2e), so this is now an ordinary state rather
 * than a misconfiguration: sign up, do not open the link, try to sign in. Supabase answers
 * `email_not_confirmed`, whose own text is a variant of "Email not confirmed" — and everything
 * around it on screen is a password field. Left on `credentialsRejected` a diver would retype
 * a correct password four times and conclude the app is broken, which is the exact failure the
 * project's own §0.6 rule about error text exists to prevent.
 *
 * So it names a cause that is not the password and says what to do about it. It does **not**
 * say "your password is right", though it almost certainly is: whether the credential check
 * runs before or after the confirmation check is the server's business, and an app asserting
 * something it cannot see is how this project's spec has drifted before.
 */
export function confirmationRequired(): string {
  return t('auth.confirmationRequired');
}
/**
 * The network. §1: "the whole app runs offline from on-device SQLite" — so this says the thing
 * a diver actually needs to know, which is that nothing is lost, rather than reporting a
 * failure as if something were at stake.
 *
 * **It names both causes and claims neither** (#8, in the owner's approved words). It answers
 * `AuthRetryableFetchError`, which auth-js throws for two things (its `fetch.ts`): no answer came
 * back at all (status 0), or the server answered with a 5xx (its `NETWORK_ERROR_CODES`, 500–504
 * and Cloudflare's 520–530), but for the one 500 that is about a mail (`mailRefused`, #14). The
 * first is a phone that is offline or a server that cannot be reached; the second is a server that
 * is down or failing. Those are the sentence's two causes,
 * and this module cannot tell them apart. The sentence used to end *try again when you're
 * online*, and when the free Supabase project was paused it sent the owner off checking their own
 * connection.
 */
export function serverUnreachable(): string {
  return t('auth.serverUnreachable');
}
/** Anything else, per mode. Two sentences rather than one, because they name what did not
 * happen and those are different things. */
export function signInFailed(): string {
  return t('auth.signInFailed');
}
export function signUpFailed(): string {
  return t('auth.signUpFailed');
}

/** The reset mail could not be sent, for a reason the app has no better sentence for. */
export function resetFailed(): string {
  return t('auth.resetFailed');
}
/**
 * **The day's mails are used up** (#14): the provider refuses the rest, so this mail was not even
 * asked for. A new account's says that no account was made, because the diver has just filled the
 * form in, and when trying again works.
 */
export function mailsUsedUp(mail: LimitedMail): string {
  return t(mail === 'confirm' ? 'auth.mailsUsedUpSignUp' : 'auth.mailsUsedUpReset');
}
/**
 * **The server could not send the mail** (#14), for a reason it does not give: `mailRefused` below.
 * No day, since the day's limit was asked about first and was not the reason. The account was not
 * made either — the auth server takes it back with the mail — so trying again works.
 */
export function mailFailed(mail: LimitedMail): string {
  return t(mail === 'confirm' ? 'auth.mailFailedSignUp' : 'auth.mailFailedReset');
}
/** A link that failed while a new password is asked for here, whatever was wrong with it. That diver
 * has no password to sign in with, so the one way on is the one the sentence names: ask again. */
export function linkExpired(): string {
  return t('auth.linkExpired');
}
/**
 * **Any other link the server no longer takes** — Supabase's `otp_expired` (#176). It says the same of
 * one past its hour and of one that has done its work: pressed a second time, or opened ahead of the
 * diver by a mail program that checks links. The second kind has confirmed the address, so the password
 * comes first. *Ask for a new one* alone sent that diver to sign up again, for a mail the server does not
 * send to a confirmed account. Where it is wrong, signing in says the address is not confirmed yet.
 */
export function linkNotValid(): string {
  return t('auth.linkNotValid');
}
/** A confirmation link pressed after its PKCE flow state had timed out (#176): the server confirmed
 * the address as it made the code, so there is nothing to ask for again. */
export function confirmedLate(): string {
  return t('auth.confirmedLate');
}
/** A link this phone cannot use — most often a mail asked for on another phone, or asked for
 * twice, so the verifier here is not the one the code was issued against. The address is
 * confirmed either way, and the password still signs in, which is what the sentence says. */
export function linkFailed(): string {
  return t('auth.linkFailed');
}
/**
 * **A sign-in refused because the phone keeps another account's logbook with rows it has not sent**
 * (#115). Names the account, so the diver knows whose sign-in sends them; a kept owner with no
 * address (never, while §5's one method is email) gets the sentence without one.
 */
export function keptLogbookRefused(previous: LogbookOwner, pending: number): string {
  return previous.email === null
    ? t('auth.keptLogbookRefusedUnnamed', { count: pending })
    : t('auth.keptLogbookRefused', { count: pending, account: previous.email });
}
/** A new password the server refuses because it is the current one. */
export function samePassword(): string {
  return t('auth.samePassword');
}
/** The new password could not be saved, for a reason the app has no better sentence for. */
export function passwordChangeFailed(): string {
  return t('auth.passwordChangeFailed');
}

/**
 * The build cannot erase the local logbook yet, so it did not sign out (`localLogbook.ts`).
 *
 * Signing out without wiping is the one thing this must not do: §7.4 makes the erase the
 * *content* of sign-out, and the diver has just read a dialog saying their logbook will be
 * removed from this device. A control that refuses out loud can be fixed; a dialog that lies
 * about what happened cannot.
 */
export function signOutUnavailable(): string {
  return t('auth.signOutUnavailable');
}
/** The erase itself rejected. Same refusal, without the "yet". */
export function wipeFailed(): string {
  return t('auth.wipeFailed');
}
/**
 * **This phone is holding something the account has not received, so it was not erased.**
 *
 * §7.4 makes sign-out "the one destructive action in v1", and the dialog in front of it
 * promises the logbook stays in the account and comes back on the next sign-in. That promise
 * is true of a row that has been pushed and false of one that has not — so the wipe pushes
 * first and refuses when anything is still flagged (`cloud/localLogbook.ts`). This is the
 * refusal, and it is the ordinary answer for a diver signing out at sea rather than a
 * malfunction, which is why it says what to do rather than what went wrong.
 *
 * It quotes no number. §0.6 wants error text that names an action, and "3 changes" invites a
 * diver to go looking for three things no screen can point at.
 *
 * **It names no cause** (#74, in the owner's approved words). Until then it said *Connect and try
 * again*, but the refusal fires whenever the push did not reach the account: the phone offline,
 * the server down, or the server refusing a row all land here, and this module cannot tell which.
 * The action it names is the only one the diver has in all three: try again later. It does not
 * promise that later works, since a row the server keeps refusing is refused again (the engine
 * retries a refused push forever, `syncEngine.ts`), and it does not need to.
 */
export function unpushedChanges(): string {
  return t('auth.unpushedChanges');
}
/** The logbook went and the session did not. Says both halves, because the diver is now
 * looking at an empty logbook and is owed the reason. */
export function signOutFailed(): string {
  return t('auth.signOutFailed');
}

/*
 * ── §7.4's other two destructive acts (M3j) ───────────────────────────────────────────────
 *
 * Four sentences, and none of them is a reworded copy of a sign-out one, because each names a
 * state sign-out cannot be in. The temptation was `unpushedChanges` for all three refusals; it
 * says "nothing was cleared, and you're still signed in", which is true of sign-out and false
 * of a start over that has already written its tombstones.
 */

/** The build cannot erase the local logbook, so a start over would delete the account's copy
 * and leave this device's — `signOutUnavailable`'s shape, on the act where the asymmetry is
 * worse: the deletion would reach every device except the one the diver is holding. */
export function startOverUnavailable(): string {
  return t('auth.startOverUnavailable');
}
/**
 * **The tombstones are written and the account has not received them yet.**
 *
 * The one refusal in this app that reports a *partial* act, and it is partial by design
 * (`localLogbook.ts`'s `startOver`): what stopped is the hard delete, and what stands is the
 * deletion itself, flagged and waiting for a push to get through. So this says what is true on
 * this device, what is not true yet in the account, and what will finish it — rather than
 * `unpushedChanges`' "nothing was cleared", which would be a plain lie about a logbook the diver
 * can already see is empty.
 *
 * **What finishes it is a sync that gets through, and nothing the diver must do first** (#74, in
 * the owner's approved words). It said *connect, and it goes up on the next sync*. *Connect* named
 * one of three reasons the push can fall short (offline, a server that is down, a refused row) as
 * the only one. *The next sync* was a promise a row the server keeps refusing would break, since
 * the engine retries a refused push forever (`syncEngine.ts`), so it now says *once a sync gets
 * through*, which is true in every case.
 */
export function startOverUnpushed(): string {
  return t('auth.startOverUnpushed');
}
/** The erase itself rejected, after the tombstones went up. The account is empty and this
 * device is not; a diver told nothing here would be looking at dives that no longer exist
 * anywhere else. */
export function startOverFailed(): string {
  return t('auth.startOverFailed');
}
/** The build cannot erase the local logbook, so the account was not deleted either — the
 * deliberate order (`deleteAccount` below): nothing irreversible happens until the reversible
 * half is known to be possible. */
export function deleteAccountUnavailable(): string {
  return t('auth.deleteAccountUnavailable');
}
/**
 * `delete_account` did not run, so **nothing at all happened**.
 *
 * **One sentence for every way the call can fail, deliberately.** The two a diver could act on
 * differently — offline, and a server that refused — are not distinguishable from here:
 * `.rpc()` reports a fetch failure and a Postgres exception through the same `error` object, and
 * this module never reads a server's own text (see the module docblock). So it says the two
 * things that are true of both: the account is untouched, and trying again is the answer. Until
 * #8 it said *when you're online*, which named one of the two causes this note says it cannot
 * tell apart; it now says *later*.
 */
export function deleteAccountFailed(): string {
  return t('auth.deleteAccountFailed');
}
/**
 * The act was for an account that is not the one signed in any more, or whose logbook is not the one
 * here: somebody else signed in between the question and the answer. Nothing was touched, on the server
 * or here, for either of them.
 */
export function accountChanged(): string {
  return t('auth.accountChanged');
}
/**
 * **The account is gone and this device's copy is not** — the one state in this file that
 * cannot be repaired by trying again.
 *
 * It is why the erase is attempted at all rather than left to the sign-out that follows: after
 * `delete_account` there is no account to sign back into, so a device holding the logbook holds
 * it for ever. The sentence therefore names the only remaining remedy, which is the diver's and
 * not the app's.
 */
export function accountDeletedDeviceKept(): string {
  return t('auth.accountDeletedDeviceKept');
}

/**
 * What must be typed before anything is sent, or `null` when the pair is worth a call.
 *
 * **Two rules and no more.** It does not check the shape of the address — `email_address_invalid`
 * below is the server's answer to that, and a regular expression here would be a second,
 * worse copy of a rule somebody else owns (§4.1), differing from it exactly at the addresses
 * people argue about. It does not check the password's length either, for the reason
 * `passwordTooWeak` records.
 *
 * One refusal at a time, and it **names its own row** (§0.6: "a field error is text... under
 * the row it belongs to"). The email is asked for first because it is the first row: a diver
 * with both empty is told about the one their eye is already on, and the second is asked the
 * moment the first is answered.
 */
export function credentialRefusal({ email, password }: Credentials): CredentialRefusal | null {
  if (email.trim() === '') return { field: 'email', message: emailRequired() };
  if (password === '') return { field: 'password', message: passwordRequired() };
  return null;
}

/** The `code` on an `AuthError`, if this is one at all. Structural rather than
 * `isAuthApiError`, so a `CustomAuthError` — which carries a code and is not an API error —
 * is read the same way, and so a plain thrown value simply has no code. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * The one sentence for a failed attempt, chosen by the server's error **code** and never
 * built from its text.
 *
 * See this module's docblock for why the second half of that is the load-bearing one. The
 * codes are `@supabase/auth-js`'s own `ErrorCode` union; unrecognised ones — including codes
 * from a server newer than the installed client, which that union's own comment warns about —
 * fall to the mode's plain sentence rather than to anything the server wrote.
 */
export function messageFor(error: unknown, mode: AuthMode): string {
  return knownMessage(error) ?? (mode === 'signUp' ? signUpFailed() : signInFailed());
}

/**
 * Whether the auth server answered that it could not send the mail (#14). It says so with a plain
 * 500, which auth-js turns into the same error as no answer at all, and what it does in a sign-up or
 * a reset besides its own database is send a mail. So only those two calls ask this; everywhere else
 * a 500 is a server that is failing, `serverUnreachable`'s second cause.
 */
function mailRefused(error: unknown): boolean {
  return isAuthRetryableFetchError(error) && error.status === 500;
}

/**
 * `messageFor`'s table without its fallback (2026-11-14), so the reset and new-password calls
 * below read the same codes the same way and still end on a sentence of their own when nothing
 * matches — "Couldn't sign in" is the wrong thing to say about a reset mail that was not sent.
 */
function knownMessage(error: unknown): string | null {
  // Checked before the code, because neither case has a code to switch on: auth-js throws
  // `AuthRetryableFetchError` when no answer came back at all (a phone on a boat, or a server that
  // cannot be reached) and when the server answered with a 5xx. Every status, not only 0: a 5xx
  // is the server-down case `serverUnreachable` names (#8).
  if (isAuthRetryableFetchError(error)) return serverUnreachable();

  switch (codeOf(error)) {
    case 'invalid_credentials':
      return credentialsRejected();
    case 'user_already_exists':
    case 'email_exists':
      return emailTaken();
    case 'weak_password':
      return passwordTooWeak();
    case 'same_password':
      return samePassword();
    case 'email_address_invalid':
    case 'validation_failed':
      return emailMalformed();
    case 'signup_disabled':
      return signupDisabled();
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return tooManyTries();
    case 'email_not_confirmed':
      return confirmationRequired();
    default:
      return null;
  }
}

/**
 * A sign-in that went through: §7.4's count of dives adopted from a guest's logbook, and — when
 * another account's logbook, all of it sent, was erased to make room (#115) — whose it was.
 */
export type SignedIn = {
  readonly kind: 'signedIn';
  readonly adopted: number;
  readonly replaced: LogbookOwner | null;
};

/**
 * A sign-in refused over another account's unsent rows (#115) — see `AuthOutcome`. `previous` and
 * `pending` are what `message` says; `email` is the address of the account turned away, which a
 * link's refusal hands to the form for after the way out (a form's refusal has it in its row).
 */
export type Refused = {
  readonly kind: 'refused';
  readonly message: string;
  readonly previous: LogbookOwner;
  readonly pending: number;
  readonly email: string | null;
};

/**
 * **§7.4's adoption and #115's claim, and what a sign-in does with the answer.**
 *
 * "Local dives are always adopted, even by an account that already has dives... The app states
 * what it did afterwards rather than asking first: a prompt at sign-in is a wall in front of the
 * one flow §1 promises is optional." That still holds for a guest's logbook and for the account's
 * own. What #115 adds is the one case that must be a wall: **the phone keeps another account's
 * logbook, and some of it never reached that account.** Signing in over it would show the second
 * account the first one's dives and push them under its name, which the server refuses — so the
 * session that has just arrived is ended again on this phone (`scope: 'local'`, the same call
 * sign-out ends with), before anything has synced, and the refusal says whose sign-in would send
 * them. A sign-out that fails is still a refusal: the engine's cycle refuses the same session and
 * ends it too (`cloud/syncEngine.ts`).
 *
 * Every other way this can go wrong — an unwired seam, a rejected write — resolves to the app
 * saying nothing, as the adoption always has; the next cycle claims the logbook again, and the
 * session's arrival asks for that cycle at once (`cloud/syncTriggers.tsx`). If that claim refuses,
 * the cycle ends the session and the account screen says why (`onRefused`, cloud/syncEngine.ts) —
 * so a claim that threw here costs a moment of *Signed in as*, never a silent sign-out.
 */
async function claimFor(client: SupabaseClient, session: Session, logbook: LocalLogbook): Promise<SignedIn | Refused> {
  const nothing: SignedIn = { kind: 'signedIn', adopted: 0, replaced: null };
  if (!logbook.wired) return nothing;
  let outcome;
  try {
    outcome = await logbook.claim(sessionAccount(session));
  } catch {
    return nothing;
  }
  // The logbook takes this account, so a browser's other tab stops saying it was turned away (#173).
  if (outcome.kind !== 'refused') forgetTurnedAway(session.user.id);
  switch (outcome.kind) {
    case 'adopted':
      return { kind: 'signedIn', adopted: outcome.dives, replaced: null };
    case 'replaced':
      return { kind: 'signedIn', adopted: 0, replaced: outcome.previous };
    case 'refused':
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // The cycle ends the session it refuses as well; the sentence is what the diver needs here.
      }
      forgetNewPassword(session.user.id);
      return {
        kind: 'refused',
        message: keptLogbookRefused(outcome.previous, outcome.pending),
        previous: outcome.previous,
        pending: outcome.pending,
        email: sessionAccount(session).email,
      };
    case 'same':
      return nothing;
  }
}

/**
 * Signs in, or creates an account — one function, because the two differ in one call and
 * everything around them is identical, and **one function is what keeps the mode from
 * disagreeing with itself**: the same value picks the call, the message on failure and the
 * arm returned.
 *
 * **The email is trimmed and the password is not.** A soft keyboard appends a space to an
 * address as readily as it capitalises one, and an address with a trailing space matches
 * nothing; a password with a trailing space is a *different password*, and a client that
 * silently trimmed it would accept a password at sign-up and reject the same keystrokes at
 * sign-in — or the reverse, once one build trims and another does not. So one is normalised
 * and the other is passed through byte for byte.
 *
 * **Signing up does not sign anybody in** (owner's call, M2e: email confirmation is on, with a
 * `ponor://` redirect). Supabase returns a user and a null session, the diver has to open a
 * link in an email first, and `confirmationSent` is what says so — carrying the normalised
 * address, because seeing it is the only way a diver catches the typo the confirmation exists
 * to catch.
 *
 * **The session is still what decides which arm**, rather than the mode. If confirmation is
 * ever switched off again, `signUp` starts returning a session and this reports `signedIn`
 * with the local dives adopted, on the same line of code — the app follows the project
 * setting instead of hard-coding a copy of it.
 *
 * **Nothing is adopted on the confirmation path, and that is not an omission.** §7.4 adopts by
 * flagging rows for a push, and there is nobody to push to until the address is confirmed and
 * a session exists; flagging them here would leave a device full of dirty rows and no account,
 * and would put "4 dives were added to your logbook" on screen about a logbook that does not
 * exist yet.
 *
 * **A sign-up asks about the day's mails first** (#14, `mailLimit.ts`), once its two rows are filled
 * in, and makes no account on a yes: there would be no mail to confirm it with.
 */
export async function authenticate(
  client: SupabaseClient,
  mode: AuthMode,
  credentials: Credentials,
  logbook: LocalLogbook,
): Promise<AuthOutcome> {
  const refusal = credentialRefusal(credentials);
  if (refusal !== null) return { kind: 'failed', message: refusal.message, field: refusal.field };

  const email = credentials.email.trim();
  const password = credentials.password;

  let session: Session;
  try {
    if (mode === 'signUp') {
      if ((await mailLimitReached(client, 'confirm')) === true) return { kind: 'failed', message: mailsUsedUp('confirm') };
      // A refused sign-up leaves the link of the mail before it alive (`linkVerifier.ts`).
      const putBack = await keepVerifier(client);
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: confirmationRedirect() },
      });
      if (error) {
        await putBack();
        return { kind: 'failed', message: mailRefused(error) ? mailFailed('confirm') : messageFor(error, mode) };
      }
      // The next link to come is this account's, so a new password asked for by another is settled. One
      // asked for by this very address is not (`resetAsked.ts`).
      if ((await resetAskedFor(email)) === 'another') await forgetReset();
      if (data.session === null) {
        // A user with no session is confirmation waiting to happen — unless there is no user
        // either, which is a shape the client does not document and this app has no sentence
        // for. Reported as the plain failure rather than as a confirmation nobody was sent.
        if (data.user === null) return { kind: 'failed', message: signUpFailed() };
        return { kind: 'confirmationSent', email };
      }
      session = data.session;
    } else {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) return { kind: 'failed', message: messageFor(error, mode) };
      // No error and no session is not a state the client documents either. It is reported
      // rather than trusted, because the alternative is a screen that switches to "signed in"
      // on a session that does not exist.
      if (data.session === null) return { kind: 'failed', message: signInFailed() };
      session = data.session;
      // Signed in with a password, so whatever a reset asked for is settled (#173, #176).
      forgetNewPassword();
      await forgetReset();
    }
  } catch (thrown) {
    // The client answers with `{ error }` rather than throwing, so reaching here means
    // something below it did — a fetch polyfill, a storage adapter. Mapped through the same
    // function for the same reason: whatever it wrote, the diver does not read it.
    return { kind: 'failed', message: mode === 'signUp' && mailRefused(thrown) ? mailFailed('confirm') : messageFor(thrown, mode) };
  }

  return claimFor(client, session, logbook);
}

/** How asking for a reset mail ended — the address it went to, or why it did not go. */
export type ResetOutcome =
  | { readonly kind: 'resetSent'; readonly email: string }
  | { readonly kind: 'failed'; readonly message: string; readonly field?: CredentialField };

/**
 * **Sends the mail for a new password** (2026-11-14). A forgotten password used to have no way back
 * from inside the app: the screen deliberately said nothing about recovery, because the link in the
 * mail needed the app to handle its own `ponor://` links and it did not. `completeAuthLink` below is
 * that handling.
 *
 * **Asked for as a magic link, and not as a reset** (#176). The auth server counts five minutes for a
 * link's PKCE flow from the press that asked for the mail, whichever mail it is but this one, whose
 * five minutes start when the link is pressed (`FlowState.IsExpired`, supabase/auth). So a reset's link
 * was dead for anybody who took longer to get to their mail. A magic link lasts as long as the mail's
 * own token, and PKCE keeps guarding it: without this device's verifier it signs nobody in. It says
 * nothing about a password, so the device remembers whose it asked for (`resetAsked.ts`). The mail's
 * words are ours in Supabase's *Magic Link* template (supabase/README.md, *Applying #176*).
 *
 * `shouldCreateUser: false`, or an address with no account would get one. The server then refuses such
 * an address, where it answered a reset for it as it answers any other, and that is not passed on:
 * `resetSent` claims only that a mail was asked for, and the screen says so too, so nobody learns here
 * whose address has an account. It refuses what is no address at all in the same words, so the app looks
 * at that itself first.
 *
 * **The note is written before the server is asked**, as auth-js's verifier is: an iPhone may put a
 * browser's tab to sleep before the answer comes, and the mail be there already.
 *
 * **Nobody is asked for twice within a minute.** The server sends one address one mail a minute, but it
 * writes the second request down before it refuses it, and checks the first mail's link against the
 * second from then on (`MagicLink`, supabase/auth). So the app refuses it first, in the same words, and
 * the first link lives. For any address, so the answer does not tell which has an account.
 *
 * **A refused press leaves everything as it was**, verifier and note, so the link of the mail before it
 * goes on working after a typo that happens to be an address. With no mail before it, the note of a press the server did hear of stays all the same. Before an
 * address is confirmed the server drops its password at that press, mail or no mail, and then no link
 * may send the diver to sign in with it.
 *
 * The mail comes back to `confirmationRedirect()`, the address the confirmation mail already uses, so
 * the project's allowed redirect list needs nothing new. Trimmed for `authenticate`'s reason.
 *
 * **The day's mails are asked about before anything else, the address included** (#14): on a used-up
 * day no address would help, and an answer given before one is typed gives nobody's account away.
 * That refusal and a mail the server could not send are about neither row, so they stand under the
 * pair (`field: 'password'`), where everything the server says does.
 */
export async function requestPasswordReset(client: SupabaseClient, rawEmail: string): Promise<ResetOutcome> {
  if ((await mailLimitReached(client, 'reset')) === true) {
    return { kind: 'failed', message: mailsUsedUp('reset'), field: 'password' };
  }
  const email = rawEmail.trim();
  if (email === '') return { kind: 'failed', message: emailRequired(), field: 'email' };
  if (!ADDRESS.test(email)) return { kind: 'failed', message: emailMalformed(), field: 'email' };
  if (await askedWithinTheMinute(email)) return { kind: 'failed', message: tooManyTries() };
  const verifier = await keepVerifier(client);
  const note = await keepReset();
  const refused = async (error: unknown): Promise<ResetOutcome> => {
    await verifier();
    const noAccount = codeOf(error) === NO_SUCH_ACCOUNT;
    // `mailRefused` is the one answer auth-js reports the way it reports none at all.
    const unheard = isAuthRetryableFetchError(error) && !mailRefused(error);
    if (!(await note.putBack()) && (noAccount || unheard)) await forgetReset();
    if (!noAccount) return resetNotSent(error);
    await noteAsked(email);
    return { kind: 'resetSent', email };
  };
  await rememberReset(email);
  try {
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: confirmationRedirect() },
    });
    if (error) return await refused(error);
  } catch (thrown) {
    return await refused(thrown);
  }
  await noteAsked(email);
  return { kind: 'resetSent', email };
}

/** An address as the auth server takes one (`checkmail`, supabase/auth): words of these characters with
 * single dots between them, on both sides of the @, or a quoted name before it. */
const ADDRESS = /^(?:[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*|"[^"]+")@[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i;

/** What the auth server answers a magic link for an address with no account, when none may be made. */
const NO_SUCH_ACCOUNT = 'otp_disabled';

/** Why a reset mail did not go, for an error from either way the client reports one. */
function resetNotSent(error: unknown): ResetOutcome {
  if (mailRefused(error)) return { kind: 'failed', message: mailFailed('reset'), field: 'password' };
  return { kind: 'failed', message: knownMessage(error) ?? resetFailed() };
}

/**
 * What opening a link from one of the two mails did. `recovery` is a sign-in too — the diver
 * has just proved they hold the address — and says that what they came for is a new password.
 * `notAuthLink` is every other URL the app is opened with, which this leaves alone.
 */
export type LinkOutcome =
  | SignedIn
  | { readonly kind: 'recovery'; readonly adopted: number; readonly replaced: LogbookOwner | null }
  /** `recovery`: the refused link was a reset's, and the refusal used it up. */
  | (Refused & { readonly recovery: boolean })
  | { readonly kind: 'failed'; readonly message: string; readonly confirmed?: true }
  | { readonly kind: 'notAuthLink' };

/** One `a=b&c=d` run, decoded — a malformed escape kept as written rather than thrown. */
function readPairs(run: string, into: Map<string, string>): void {
  const decode = (raw: string) => {
    try {
      return decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      return raw;
    }
  };
  for (const part of run.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    into.set(decode(part.slice(0, eq)), decode(part.slice(eq + 1)));
  }
}

/**
 * Every `key=value` in a URL's query and fragment. By hand rather than through `URL`, whose
 * React Native implementation does not support reading search params, and over both halves
 * because Supabase puts an error in the query on one flow and in the fragment on the other.
 */
function linkParams(url: string): Map<string, string> {
  const params = new Map<string, string>();
  const hashAt = url.indexOf('#');
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt);
  const queryAt = beforeHash.indexOf('?');
  if (queryAt !== -1) readPairs(beforeHash.slice(queryAt + 1), params);
  if (hashAt !== -1) readPairs(url.slice(hashAt + 1), params);
  return params;
}

/**
 * **Turns a link from the confirmation or the reset mail into a session** (2026-11-14). The
 * confirmation link used to open the app and stop there: the address was confirmed on the
 * server, and the diver then had to find the account screen and type both the address and the
 * password again.
 *
 * The client runs the PKCE flow (`cloud/supabase.ts`), so the link carries a one-time `code`
 * that is worth nothing without the verifier this phone stored when it asked for the mail — a
 * link anyone else made up cannot sign this phone into their account, which is the reason the
 * flow is PKCE rather than tokens in a fragment. One redirect address serves both mails: what this
 * device asked for tells them apart (`resetAsked.ts`, #176).
 *
 * A successful link adopts this phone's dives exactly as a password sign-in does (§7.4) — it is
 * a sign-in. Never throws: every way it fails is a sentence, and none of them is the server's.
 */
/** Whether a URL the app was opened with is a link from one of the two mails — a `code` to
 * exchange, or Supabase's error for one it would not issue. Every other link is the router's. */
export function isAuthLink(url: string): boolean {
  const params = linkParams(url);
  const code = params.get('code');
  return (code !== undefined && code !== '') || params.has('error_code') || params.has('error');
}

/** What a link that signed nobody in comes to: the sentence, in the app's language, and whether it
 * confirmed the address all the same. One owner, for the copy that used it and the one that waits. */
export function linkFailure(why: LinkFailure): { readonly message: string; readonly confirmed?: true } {
  switch (why) {
    case 'confirmedLate':
      return { message: confirmedLate(), confirmed: true };
    case 'notValid':
      return { message: linkNotValid() };
    case 'expired':
      return { message: linkExpired() };
    case 'unusable':
      return { message: linkFailed() };
  }
}

/** What using a link alone did, before anything about the logbook (`openAuthLink`). */
export type OpenedLink =
  | { readonly kind: 'opened'; readonly session: Session; readonly recovery: boolean }
  /** `used`: false when the server never answered, so the same link can be tried again. `confirmed`:
   * it came too late to sign in, and confirmed the address all the same (#176). */
  | { readonly kind: 'failed'; readonly message: string; readonly used: boolean; readonly confirmed?: true }
  | { readonly kind: 'notAuthLink' };

/**
 * **The link's own half: a session, and no question about the logbook** (#173). `completeAuthLink`
 * is this and then the claim. A browser tab opened by a mail's link beside the one with the logbook
 * uses this half alone (`components/OpenElsewhere.tsx`): it has no logbook to claim, and the tab that
 * has it claims it when the session reaches it (`cloud/syncEngine.ts`).
 *
 * A reset link leaves word in the browser that a new password is owed (`platform/newPasswordOwed`),
 * so a reload does not lose the form; any other link settles one that was.
 */
export async function openAuthLink(client: SupabaseClient, url: string): Promise<OpenedLink> {
  const params = linkParams(url);
  const errorCode = params.get('error_code') ?? params.get('error');
  const code = params.get('code');
  if (errorCode === undefined && (code === undefined || code === '')) return { kind: 'notAuthLink' };

  // Both before the exchange, which deletes what they read.
  const putBack = await keepVerifier(client);
  const wasReset = await askedByOldReset(client);
  const usedUp = async (reason: string | undefined): Promise<OpenedLink> => {
    let why: LinkFailure = reason === 'otp_expired' ? 'notValid' : 'unusable';
    // The code ran out, not the mail's own token: that was good, or the server would have made no code.
    // So the address has just been confirmed.
    if (reason === 'flow_state_expired') why = 'confirmedLate';
    // But whoever asked for a new password here has none to sign in with, so whatever is wrong with the
    // link, the way on is another one.
    if (wasReset || (await resetAskedFor(undefined)) !== 'nobody') why = 'expired';
    markLinkUsed(url);
    tellLinkFailed(why);
    return { kind: 'failed', used: true, ...linkFailure(why) };
  };
  const failed = async (error: unknown): Promise<OpenedLink> => {
    if (!isAuthRetryableFetchError(error)) return usedUp(codeOf(error));
    await putBack();
    return { kind: 'failed', message: serverUnreachable(), used: false };
  };
  if (errorCode !== undefined || code === undefined) return usedUp(errorCode);

  try {
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error) return await failed(error);
    if (data.session === null) return await usedUp(undefined);
    markLinkUsed(url);
    // Whose new password was asked for here is the app's own note (#176). A build before it asked for a
    // reset, whose `redirectType` says so: it is on the object at runtime (auth-js 2.119.2's
    // `_exchangeCodeForSession` spreads it in, and its own docs name it) but not in the method's
    // declared return type, hence the narrow read rather than a cast of the whole result.
    const asked = await resetAskedFor(data.session.user.email);
    const recovery = asked === 'this' || (data as { redirectType?: unknown }).redirectType === 'recovery';
    await forgetReset();
    if (recovery) oweNewPassword(data.session.user.id);
    else forgetNewPassword();
    return { kind: 'opened', session: data.session, recovery };
  } catch (thrown) {
    return await failed(thrown);
  }
}

export async function completeAuthLink(client: SupabaseClient, url: string, logbook: LocalLogbook): Promise<LinkOutcome> {
  const opened = await openAuthLink(client, url);
  if (opened.kind === 'notAuthLink') return opened;
  if (opened.kind === 'failed') {
    return { kind: 'failed', message: opened.message, ...(opened.confirmed === true && { confirmed: true }) };
  }

  const { session, recovery } = opened;
  const claimed = await claimFor(client, session, logbook);
  if (claimed.kind === 'refused') return { ...claimed, recovery };
  return recovery ? { ...claimed, kind: 'recovery' } : claimed;
}

/** How setting a new password ended. */
export type NewPasswordOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * **Sets the signed-in account's password** — the last step of a reset, after the reset link has
 * signed the diver in. Passed through byte for byte, for `authenticate`'s reason. That a browser no
 * longer owes one is the form's to say (`NewPasswordForm.tsx`), after it has said the password is saved.
 */
export async function setNewPassword(client: SupabaseClient, password: string): Promise<NewPasswordOutcome> {
  if (password === '') return { ok: false, message: passwordRequired() };
  try {
    const { error } = await client.auth.updateUser({ password });
    if (error) return { ok: false, message: knownMessage(error) ?? passwordChangeFailed() };
  } catch (thrown) {
    return { ok: false, message: knownMessage(thrown) ?? passwordChangeFailed() };
  }
  return { ok: true };
}

/**
 * Signs out — **the wipe first, and the session only if the wipe succeeded.**
 *
 * §7.4: "Signing out wipes the local logbook... a device that keeps one person's dives after
 * they have left is the only way a second account could ever see them." That makes the order
 * a safety property rather than a preference. Wiping first means the two ways this can fail
 * are *nothing happened* and *the logbook went but the session stayed* — and neither of them
 * is a signed-out device still holding a logbook, which is the one outcome §7.4 exists to
 * prevent. The reverse order makes that outcome the ordinary result of a failed erase.
 *
 * **A refusal is a third way, and it is not a failure of anything.** The wipe pushes this
 * device's pending rows first and declines to erase what the server has not acknowledged
 * (`cloud/localLogbook.ts`); a diver signing out on a boat gets `unpushedChanges` and keeps
 * both their logbook and their session. It is told apart from a rejected erase by the value
 * the wipe returns rather than by the class of a thrown error, because a diver reads a
 * different sentence for each and `wipeFailed` would be the wrong one — it says the erase was
 * attempted and could not be done, and here it was not attempted at all.
 *
 * **`scope: 'local'`, not the default.** Supabase signs out globally unless told otherwise,
 * which revokes every refresh token the account has — so signing out on the phone would sign
 * the diver out of the tablet as well. §7 is built on one person owning several devices
 * (whole-row last-write-wins is safe precisely "because every private row has exactly one
 * author"), so one device leaving must not evict the others.
 *
 * The failure it does *not* report is the ordinary offline one: `signOut` removes the local
 * session before returning its error whenever the server refused or could not be reached, so
 * a diver signing out at sea is signed out. That is why the screen keeps this message beside
 * the *signed-in* view — if the session did go, the view has already changed and there is
 * nothing left for the sentence to be about.
 */
export async function endSession(
  client: SupabaseClient,
  logbook: LocalLogbook,
): Promise<SignOutOutcome> {
  if (!logbook.wired) return { ok: false, message: signOutUnavailable() };

  let wiped: WipeOutcome;
  try {
    wiped = await logbook.wipe();
  } catch {
    return { ok: false, message: wipeFailed() };
  }
  if (!wiped.done) return { ok: false, message: unpushedChanges() };
  forgetNewPassword();
  await forgetReset();

  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return { ok: false, message: signOutFailed() };
  } catch {
    return { ok: false, message: signOutFailed() };
  }

  return { ok: true };
}

/**
 * **§7.4's *start over*: the account survives and everything in it goes.**
 *
 * | | |
 * |---|---|
 * | Sign out | wipes this device, the account keeps everything |
 * | **Start over** | **wipes this device and the account's data, and the account survives** |
 * | Delete account | wipes both and the account with them |
 *
 * **Every step of it is `localLogbook.startOver`'s**, and that is where the ordering argument
 * lives — tombstone, push, confirm nothing is still owed, erase. This function is the session's
 * side of the same act, and the session's side is *nothing*: no sign-out, no token, no call.
 * That is the whole distinction between this and the two acts either side of it, and it is why
 * this takes no client. **`account` is the one the diver was asked about**, as for
 * `deleteAccount` below: a logbook that is somebody else's by the time they answer is not touched.
 *
 * **It is here, beside them, rather than called straight from the screen.** Two reasons, and
 * neither is tidiness. The refusal has to be turned into one of a fixed set of sentences, and
 * this module is where that set lives and where the rule that it is *fixed* is stated. And a
 * screen calling the seam directly would be the second place in the app that decides what a
 * `WipeOutcome` means — which is exactly how sign-out's own refusal would come to be worded two
 * ways.
 */
export async function startOver(logbook: LocalLogbook, account: SessionAccount): Promise<StartOverOutcome> {
  if (!logbook.wired) return { ok: false, message: startOverUnavailable() };

  let outcome: WipeOutcome | 'anotherAccount';
  try {
    outcome = await logbook.startOver(account);
  } catch {
    return { ok: false, message: startOverFailed() };
  }
  if (outcome === 'anotherAccount') return { ok: false, message: accountChanged() };
  // Told apart by the value rather than by a thrown class, for `endSession`'s stated reason:
  // a refusal is the correct answer for a diver at sea and reads differently from an erase
  // that was attempted and could not be done.
  if (!outcome.done) return { ok: false, message: startOverUnpushed() };

  return { ok: true };
}

/** The RPC §5 lists and §8 requires, named once — `PUSH_RPC`'s own reason (cloud/sync.ts). */
export const DELETE_ACCOUNT_RPC = 'delete_account';

/** One of `delete_account`'s two counts, read out of a `jsonb` this process has never been able
 * to check. Anything that is not a non-negative number is `0`, which is the app saying nothing
 * about that half rather than rendering `NaN sites` at a diver who has just left. */
function keptCount(payload: unknown, key: string): number {
  if (typeof payload !== 'object' || payload === null) return 0;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * **§8's in-app account deletion — "a hard App Store requirement" — and the only act in this
 * app with no way back at all.**
 *
 * ── Whose account, from the question to the end (#189) ────────────────────────────────────
 *
 * `delete_account` deletes whoever's token the call carries, and supabase-js reads the session for
 * it as the call goes out. Between the question and the answer somebody else can have signed in: a
 * mail's link does it below a phone's dialog, which does not stop the app, and in a browser another
 * tab does (#173). So the caller passes `accountId`, the account that was signed in **when the diver
 * was asked**, and every step is held to it: the call goes out with that account's own token or not
 * at all (`accountClient`, #186), a logbook here that is another account's stays, and a session that
 * is another account's by the end is not ended.
 *
 * ── The order, which is the whole of it ───────────────────────────────────────────────────
 *
 * **The RPC first, then the device, then the session.** `delete_account`'s own migration says
 * so from the other side: *"It does not touch the device. §7.4 already says signing out wipes
 * the local logbook; the same erase has to **follow** a deletion, on every device, or the dives
 * are still on a phone."*
 *
 * Erasing first was considered and is wrong on M2e's rule — *a destructive action may not be
 * wired before the thing that makes it safe*. If the deletion does not happen, nothing about
 * the device should change; an erase that ran first would destroy a logbook for an act that did
 * not occur, and the call is the step that fails for ordinary reasons (a diver on a boat), not
 * the local delete.
 *
 * ── Why the push-first gate is absent, and why that is not a shortcut ─────────────────────
 *
 * `localLogbook.erase` carries the argument at length. In one line: the gate exists to keep the
 * promise that the logbook comes back on the next sign-in, and this is the one act after which
 * there is no next sign-in — so pushing would upload a logbook to a server that has already
 * destroyed it, and the gate would then *refuse the erase* and leave the whole thing on a phone
 * whose account no longer exists.
 *
 * ── Three smaller decisions ───────────────────────────────────────────────────────────────
 *
 * **The call takes no arguments and this passes none.** M2c made it so deliberately, "so there
 * is no parameter through which another diver's account could be named" — the account deleted
 * is `auth.uid()` and can be nothing else. A caller that invented an argument would be handing
 * the server something to ignore, and the next reader something to wonder about.
 *
 * **A failed sign-out afterwards is not reported.** Everywhere else in this file that would be
 * a state a diver can act on; here the account it authenticated has been deleted, so the token
 * is worthless whether or not the call to revoke it succeeded, and `scope: 'local'` removes the
 * session from the keychain regardless of what the server said. A sentence about it would be
 * alarming, unactionable, and about nothing.
 *
 * **Nothing here has ever run against the real function.** No credentials exist in this
 * repository (`supabase/README.md`) and the owner's project holds his own logbook; the tests
 * drive `src/testing/fakeSyncServer.ts`, which models the FK policy the migration describes.
 * **No account has ever been deleted from this tree.**
 */
export async function deleteAccount(
  client: SupabaseClient,
  logbook: LocalLogbook,
  accountId: string,
): Promise<DeleteAccountOutcome> {
  // Checked before the call, not after: this is the one refusal that can still be made while
  // the account exists, and making it later would mean an account deleted by a build that
  // cannot then clear the phone it was deleted from.
  if (!logbook.wired) return { kind: 'failed', message: deleteAccountUnavailable(), accountGone: false };

  const own = accountClient(client, accountId);
  let payload: unknown;
  try {
    const { data, error } = await own.rpc(DELETE_ACCOUNT_RPC);
    if (error !== null && error !== undefined) {
      return { kind: 'failed', message: deleteAccountFailed(), accountGone: false };
    }
    payload = data;
  } catch {
    return { kind: 'failed', message: own.lost() ? accountChanged() : deleteAccountFailed(), accountGone: false };
  }

  const sitesKept = keptCount(payload, 'dive_sites_kept');
  const centresKept = keptCount(payload, 'dive_centers_kept');

  try {
    await logbook.erase(accountId);
  } catch {
    // The account is gone; this is the one failure here that cannot be retried into success,
    // so it is named rather than folded into the general refusal. The session is deliberately
    // still ended below — leaving a dead session in place would add a device that goes on
    // trying to sync to a logbook nobody can reach.
    await endDeadSession(client, accountId);
    return { kind: 'failed', message: accountDeletedDeviceKept(), accountGone: true };
  }

  await endDeadSession(client, accountId);
  return { kind: 'deleted', sitesKept, centresKept };
}

/** Drops the session for an account that no longer exists. Never reports: see `deleteAccount`'s
 * third decision. `scope: 'local'` for `endSession`'s stated reason, which survives the account
 * — a global sign-out is a request about other devices, and there is no account left to make
 * it about. Somebody who has signed in meanwhile stays signed in. */
async function endDeadSession(client: SupabaseClient, accountId: string): Promise<void> {
  try {
    const { data } = await client.auth.getSession();
    if (data.session !== null && data.session.user.id !== accountId) return;
    await client.auth.signOut({ scope: 'local' });
  } catch {
    // Deliberately silent, and deliberately not `console` — this module's docblock says why
    // nothing here writes one on a path a diver's own credentials travel.
  }
}

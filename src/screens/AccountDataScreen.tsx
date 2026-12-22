import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View, useColorScheme } from 'react-native';
import { router } from 'expo-router';

import { AccountOfferCard } from '../components/AccountOfferCard';
import { BackControl } from '../components/BackControl';
import { NewPasswordForm } from '../components/NewPasswordForm';
import { OutlinePill, PillRow } from '../components/OutlinePill';
import { RowMark } from '../components/RowMark';
import { SettingsPage } from '../components/SettingsPage';
import {
  deleteAccount,
  endSession,
  startOver,
  type DeleteAccountOutcome,
  type StartOverOutcome,
} from '../cloud/auth';
import { authLinkState, passwordSaved, setAuthLinkState, useAuthLinkState } from '../cloud/authLinkState';
import { sessionAccount, type SessionAccount } from '../cloud/claim';
import { currentUserId } from '../cloud/currentUser';
import { localLogbook } from '../cloud/localLogbook';
import { adoptionSentence, replacedSentence } from '../cloud/signInNotice';
import { cloud } from '../cloud/supabase';
import { offersAccount } from '../cloud/accountOffer';
import { useAuthSession, type AuthSessionState } from '../cloud/useAuthSession';
import { useNewPassword } from '../cloud/useNewPassword';
import { db } from '../db/client';
import { readExportSource } from '../db/exportSource';
import { importFiles } from '../db/importDives';
import { dismissImportNotice, importSaid, leaveImportNotice, logbookChanges, type ImportReport } from '../db/importNotice';
import { beginLogbookAct, useLogbookAct, type LogbookAct } from '../db/logbookAct';
import { useProfileNames } from '../db/useProfileNames';
import { useUnitSystem } from '../db/useUnitSystem';
import { csvExport, jsonExport, type ExportFile, type ExportSource } from '../domain/dataExport';
import { importerLabels } from '../domain/import/registry';
import { type UnitSystem } from '../format/units';
import { t, useT, type TranslationKey } from '../i18n';
import { confirmDestructive } from '../platform/confirmDestructive';
import { pickImportFiles } from '../platform/pickImportFiles';
import { shareTextFile } from '../platform/shareFile';
import { pressedStyle } from '../theme/pressed';
import { resolveScheme } from '../theme/resolve';
import { makeStyles } from '../theme/styles';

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
export function signOutTitle(): string {
  return t('account.signOutTitle');
}
export function signOutBody(): string {
  return t('account.signOutBody');
}

/**
 * **What a diver reads before §7.4's other two destructive acts** — held as functions rather
 * than inline for `signOutTitle`/`signOutBody`'s own reason (above): a test asserts
 * on the same strings the diver reads, rather than on a substring somebody retyped.
 *
 * Each body says **what goes, what stays, and that there is no way back**, in that order.
 * `account.signOutBody` established the shape and the reason — loss first, reassurance second,
 * "because a diver who reads only the first sentence must not be reassured out of noticing it"
 * — and these two have less to reassure with: a start over keeps the account and nothing else,
 * and a deletion keeps nothing at all.
 *
 * **The deletion body states §5's permanence out loud**: the sites a departed diver contributed
 * "become editable by nobody through the app — including the same person signing up again". It
 * is the surprising half, it is irreversible by anyone, and afterwards there is no account left
 * to be told it in.
 */
export function startOverTitle(): string {
  return t('settings.startOverTitle');
}
export function startOverBody(): string {
  return t('settings.startOverBody');
}
export function deleteAccountTitle(): string {
  return t('settings.deleteAccountTitle');
}
export function deleteAccountBody(): string {
  return t('settings.deleteAccountBody');
}

/**
 * **What is said to a diver who no longer has an account**, from the two counts
 * `delete_account` returns.
 *
 * §7.4's adoption sentence is the shape: a statement about what already happened, in the past
 * tense, with nothing to dismiss and nothing gated behind it. And it is the same rule about
 * nought — a count of zero is a true sentence about nothing, so the line is **absent** rather
 * than reading "0 dive sites you added stay in the community catalogue".
 *
 * **Three sentences rather than one**, because Czech governs both nouns from their own counts
 * (§0.5, and `account.adopted`'s note): *lokalita* is feminine and *centrum* is neuter, so one
 * interpolated sentence would need one plural rule to serve two declensions. i18next picks each
 * form, so nothing here compares a count with 1.
 */
export function accountDeletedSentences(sitesKept: number, centresKept: number): string[] {
  const said = [t('settings.accountDeleted')];
  if (sitesKept > 0) said.push(t('settings.accountDeletedSites', { count: sitesKept }));
  if (centresKept > 0) said.push(t('settings.accountDeletedCentres', { count: centresKept }));
  return said;
}

/**
 * **What is said where an account would be when this build has no backend at all** — where the
 * account screen's form would stand, and in *Account & data*'s account section (review of PR #201),
 * since the hub's row opens that page and says *Not signed in*. Here rather than in `AccountScreen`,
 * which imports this page, so both can read it with no import going round in a circle.
 *
 * **These two screens are the reader `cloud.ts` was waiting for.** That module deliberately says
 * nothing about a missing or refused configuration — "this module owns the fact and not the
 * telling (§4.1) — it has no screen, no locale and no idea whether anyone is looking, and a
 * `console.warn` here fires on every launch of every build forever... The sign-in surface M2
 * builds is what reads `cause` and says so, once, to someone who asked." This is that, and
 * asking is opening either screen.
 *
 * It names the variables and quotes the library's own refusal, which is the one place in this
 * app where developer-facing text is the right register: the two ways to reach this branch are
 * a checkout with no `.env` and a `.env` with a typo in it, and the only person who can act on
 * either is the one who wrote it. A diver never sees it — a store build has both values
 * inlined at build time (`supabase.ts`, "Why the two reads are spelled out literally").
 */
export function noBackendMessage(): string {
  if (cloud.configured) return '';
  if (cloud.cause !== undefined) {
    return t('account.noBackendRefused', { cause: cloud.cause.message });
  }
  return t('account.noBackendMissing', { missing: cloud.missing.join(' and ') });
}

/** The two acts of the Delete section — of the app's one act on the logbook (`db/logbookAct.ts`), so
 * two of them at once, or one beside an export or an import, is not a state this screen has: they
 * touch the same rows. */
type DestructiveAct = Extract<LogbookAct, 'startOver' | 'deleteAccount'>;

/**
 * **Which of §8's two files a press asks for**, and everything that differs between them.
 *
 * A `Record` keyed by the union rather than a pair of handlers or an `if`, on
 * `LOCATION_ROW_KEYS`' own reasoning (`PreferencesScreen`, which keys its five permission states the same way): a third file added to
 * `domain/dataExport.ts` cannot arrive here without a row label, because TypeScript requires
 * every member. §4.1's "derive, or tie at compile time".
 *
 * The screen decides *which unit system* and hands it over — it never asks a formatter to look
 * one up (`format/display.ts`'s own rule, kept here for the same reason). What it does not
 * decide is anything about the files themselves: what goes in them, what the columns are called
 * and which of the two carries the diver's units all belong to `domain/dataExport.ts`.
 */
type ExportKind = 'csv' | 'json';

const EXPORT_KINDS: Record<
  ExportKind,
  {
    readonly label: TranslationKey;
    readonly build: (source: ExportSource, system: UnitSystem) => ExportFile;
    /** The act it is while it runs (`db/logbookAct.ts`). */
    readonly act: LogbookAct;
  }
> = {
  csv: { label: 'settings.exportCsv', build: csvExport, act: 'exportCsv' },
  json: { label: 'settings.exportJson', build: (source) => jsonExport(source), act: 'exportJson' },
};

/**
 * Account & data (#163): the page Settings' export, import and the two acts that delete moved to,
 * and the account screen's signed-in half with them. Settings is a hub of rows that open pages, and
 * this is the one whose rows are acts — *Data export*, *Data import*, and for a diver with an
 * account *Sign out*, *Start over* and *Delete account* (§7.4). The page is `/account-data`, a thin
 * re-export in `src/app/account-data.tsx`; `/account` stays the account screen's own route
 * (`AccountScreen`), and once a diver is signed in that screen draws this page — so a mail link
 * that signs a diver in says what it did here, on the page they know from the hub.
 *
 * **A guest has the account card at the top** (issue #24's `AccountOfferCard`, which the hub
 * keeps at its top too), then export and import and no Delete: neither act
 * exists without an account, and the reasoning is on the Delete section below. A diver with an
 * account has, where the card would be, the account's own section — who is signed in, what a mail
 * link just did, and *Sign out* — and every section below it.
 *
 * The units the export is written in are read here and only read; `PreferencesScreen` writes
 * them, through `db/settings.ts` and nowhere else.
 *
 * **The route makes the session read, and the page goes by it** (`AccountDataPage`, below), so the
 * account screen can hand the page its own (review of #163).
 */
export default function AccountDataScreen() {
  return <AccountDataPage authSession={useAuthSession()} />;
}

/** What the page goes by: a session read, and — from the account screen — a word when a deletion
 * starts. */
export interface AccountDataPageProps {
  /**
   * **The one session read the page goes by, made by whoever draws it** (review of #163). The
   * route makes its own; the account screen, which draws this page once a diver is signed in,
   * hands in the read it already has. A second read there would start unanswered
   * (`useAuthSession`), and for a frame the page would stand titled and empty under the
   * *Account* the account screen had just drawn — and two reads can disagree, which is why
   * `offersAccount` takes a screen's read rather than making one.
   */
  readonly authSession: AuthSessionState;
  /**
   * Told the account a deletion is for as it starts, before anything is sent (review of #163). A
   * deletion ends the session before it answers (`deleteAccount`, cloud/auth.ts), and the account
   * screen, which draws this page only while somebody is signed in, would trade it for the sign-in
   * form in that moment — and the farewell with it. Told this, it keeps the page, a guest's now, as
   * the route does, until anybody else signs in. Told `null` when the deletion answered without
   * taking the account (`accountGone`, the owner's call of 15 Dec): nothing ended, so a later sign-out
   * there is the form again, as before.
   */
  readonly onDeleting?: (accountId: string | null) => void;
}

/** Account & data itself, for the route above and for the account screen signed in. */
export function AccountDataPage({ authSession, onDeleting }: AccountDataPageProps) {
  // Re-renders the page when the language changes; the words themselves come from `t`.
  useT();
  const scheme = resolveScheme(useColorScheme());
  const styles = makeStyles(scheme);
  const units = useUnitSystem();
  const names = useProfileNames();
  /**
   * **Which act on the logbook is running, wherever it was started** (`db/logbookAct.ts`; review 2 of
   * PR #201): one value for the whole app rather than a flag per act on this mount, because one act at
   * a time is the rule (#153) and since #163 this page can be left while its act runs and opened
   * again, or drawn twice — on `/account-data` and, by a mail's link, on `/account` over it. Every
   * mount reads it, so the running act's pill turns its ring and the rest dim on all of them, and
   * every handler starts through `beginLogbookAct`, which refuses while anything runs.
   */
  const running = useLogbookAct();
  /**
   * §3's **data export** (M3i). Which file is being prepared, or `null` for none — one value
   * rather than a boolean per pill, because two exports at once is not a state this screen has:
   * they read the same tables and would race each other's file names.
   */
  const exporting = (Object.keys(EXPORT_KINDS) as ExportKind[]).find((kind) => EXPORT_KINDS[kind].act === running) ?? null;
  const [exportError, setExportError] = useState<string | null>(null);

  /**
   * §7.4's other two destructive acts (M3j), and **the whole block is gated on there being an
   * account** — see the JSX below for why "nothing" is the answer for a guest.
   *
   * **This screen now reads the session, which reverses a decision it recorded** (M2e: "it says
   * nothing about who is signed in, which is a decision and not a gap"). That decision was
   * about a *row displaying* who is signed in, and its cost argument — a second live read on a
   * screen opened at every launch — is what this weighs against: `useAuthSession` is still the
   * one owner of the answer (§4.1 is about a second *implementation*, not a second caller), and
   * the alternative is drawing *Delete account* to a diver who has none, which is the dead
   * affordance §10 has an entry about. §7.5's pending indicator is the precedent: it "appears
   * only when signed in", for the same shape of reason.
   *
   * The read itself is whoever draws the page's (`AccountDataPageProps.authSession`).
   */
  const { session, resolved: sessionResolved } = authSession;
  // Issue #24: a guest's page opens with the offer card, where an account's block would be.
  // Asked of the one read above, never of a second subscription (§4.1, the review of PR #52):
  // two reads could disagree for a moment and draw both the card and the row, or neither.
  const offerAccount = offersAccount(authSession);
  // Narrowed once here rather than inside each handler, exactly as `AccountScreen` does with
  // the same union: `cloud` is a module constant and the discriminated union is what makes
  // `client` reachable at all (cloud/supabase.ts).
  const destructiveClient = cloud.configured ? cloud.client : null;
  // What the last link from a mail did (cloud/authLinkState.ts) and where a reset stands
  // (cloud/useNewPassword.ts), for the account's section to say — or, while a new password is still
  // to be set, for the page to ask for it (review of PR #201). Both are module state, so the
  // account screen — which draws this page once signed in, and reads both for its own states — and
  // this page always have one answer between them; the account they are asked about is this page's
  // own session read's.
  const link = useAuthLinkState();
  const newPassword = useNewPassword(session?.user.id ?? null);
  const destructiveAct: DestructiveAct | null = running === 'startOver' || running === 'deleteAccount' ? running : null;
  /**
   * What the last one of them did, as the lines a diver reads — **held outside the signed-in
   * branch on purpose**.
   *
   * A successful deletion ends the session, which unmounts the controls; a notice rendered
   * beside them would vanish in the same frame that produced it. It is the mirror of the bug
   * `AccountScreen` records about §7.4's adoption sentence, where the count had to survive the
   * re-render the arriving session caused. And on `/account` the whole page would go with the
   * session, so the account screen is told a deletion has started (`onDeleting`) and keeps it.
   *
   * **And held with whose it is** (#163, the owner's call of 15 Dec): the page stays mounted as a
   * guest's, and a sign-in from its card comes back to it, where a farewell kept in state would stand
   * above the next account's controls. A notice saying the account is gone (`accountGone`) is the
   * deleted account's, and is kept while nobody is signed in — that is what it is for — until a session
   * appears for anyone else. Anything else said here (a start over, a refused deletion) is about an
   * account still there and goes with the session it was said under, `signOutError`'s rule below: a
   * start over's stands while that account is signed in. "Said under" and not "pressed under": when
   * somebody else has signed in beneath the question (#189), *the signed-in account has changed* is
   * said to the account there now (`sessionUserNow`).
   */
  const [destructiveNotice, setDestructiveNotice] = useState<{
    readonly lines: string[];
    readonly userId: string | null;
    readonly accountGone: boolean;
  } | null>(null);
  const sessionUser = session?.user.id ?? null;
  // Who is signed in as an act answers, for the notice to be held with: the answer arrives in a
  // closure made renders ago, so it reads the last session drawn rather than the one it was pressed with.
  const sessionUserNow = useRef(sessionUser);
  useEffect(() => {
    sessionUserNow.current = sessionUser;
  }, [sessionUser]);
  // Set during render, as `signOutError` is dropped below: React draws the page again before anything
  // is shown, so the next account never sees the last one's notice.
  if (
    destructiveNotice !== null &&
    sessionUser !== destructiveNotice.userId &&
    !(destructiveNotice.accountGone && sessionUser === null)
  ) {
    setDestructiveNotice(null);
  }
  /**
   * Runs one of the two acts, and **reports its own outcome in every case**.
   *
   * §1: "never block", and both of these have an offline case — they could not reach the server, so
   * nothing was deleted. **Refusing
   * is correct and silence is not** (M2e's sign-out refusal is the precedent), so both arms of
   * both outcomes end in a sentence on this screen and neither ends in a dialog: §0.6 puts what
   * went wrong in text, under the pills it belongs to.
   *
   * Neither act is retried, queued or hidden behind a spinner that outlives it. The one thing
   * this function decides is the *sentence*; the sequences themselves are `cloud/auth.ts`'s,
   * which is where their ordering arguments live.
   */
  const runDestructive = (
    act: DestructiveAct,
    // What the act says, and the account it took, if it took one (`destructiveNotice`, above).
    run: () => Promise<{ readonly lines: string[]; readonly gone: string | null }>,
  ) => {
    // §10's in-flight guard, in the half that enforces anything: synchronous, so the second call of
    // a double-confirm is turned away before it reaches the network — the second call of a doubled
    // *Delete account* would be a second `delete_account` against an account that no longer exists.
    // And held for the app, not this mount (`db/logbookAct.ts`): a page opened again, or drawn twice,
    // refuses too.
    const end = beginLogbookAct(act);
    if (end === null) return;
    // Cleared at the START of the attempt, never on a timer — the rule the export pills above
    // follow too, so a sentence reads as "still true" for exactly as long as it still is.
    setDestructiveNotice(null);
    void (async () => {
      try {
        const { lines, gone } = await run();
        setDestructiveNotice({ lines, userId: gone ?? sessionUserNow.current, accountGone: gone !== null });
      } finally {
        // Released on both paths, so a refusal leaves controls a diver can press again rather
        // than ones that silently stopped working.
        end();
      }
    })();
  };

  const runStartOver = (account: SessionAccount) =>
    runDestructive('startOver', async () => {
      const outcome: StartOverOutcome = await startOver(localLogbook, account);
      // It keeps the account, so it takes none. (What an import left on the Dives list goes with the
      // logbook it empties, in the erase itself: `eraseLocalLogbook`, cloud/claim.ts.)
      return { lines: [outcome.ok ? t('settings.startOverDone') : outcome.message], gone: null };
    });

  const runDeleteAccount = (client: NonNullable<typeof destructiveClient>, accountId: string) =>
    runDestructive('deleteAccount', async () => {
      // Once the guard has let it through, and before anything is sent: the session can end before
      // the deletion answers, and whoever draws this page must know by then that it stays
      // (`onDeleting`). A second confirmation the guard turns away is not a deletion, and says nothing.
      onDeleting?.(accountId);
      const outcome: DeleteAccountOutcome = await deleteAccount(client, localLogbook, accountId);
      // A deletion that did not take the account ended nothing: its session signs out like any other,
      // and the account screen goes back to drawing the form once nobody is signed in (#163).
      if (outcome.kind === 'failed' && !outcome.accountGone) onDeleting?.(null);
      return outcome.kind === 'deleted'
        ? { lines: accountDeletedSentences(outcome.sitesKept, outcome.centresKept), gone: accountId }
        : { lines: [outcome.message], gone: outcome.accountGone ? accountId : null };
    });

  /**
   * The two confirmations, drawn by the platform and not by this app (§10: "a destructive
   * confirmation is OS chrome; the app's own control stays muted"). §0.1 reserves colour for
   * depth, so there is nothing here to make a destructive control look destructive — the weight
   * goes into a dialog this app does not draw, and `platform/confirmDestructive.ts` owns which
   * one, native and browser alike.
   *
   * **Each takes the account as it is pressed**, and the act is for that one: somebody else can sign in
   * before the question is answered (`deleteAccount`, cloud/auth.ts).
   */
  const confirmStartOver = (account: SessionAccount) => {
    confirmDestructive({
      title: startOverTitle(),
      body: startOverBody(),
      confirmLabel: t('settings.startOver'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => runStartOver(account),
    });
  };

  const confirmDeleteAccount = (client: NonNullable<typeof destructiveClient>, accountId: string) => {
    confirmDestructive({
      title: deleteAccountTitle(),
      body: deleteAccountBody(),
      confirmLabel: t('settings.deleteAccount'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => runDeleteAccount(client, accountId),
    });
  };

  /**
   * §7.4's sign-out, the first of its three destructive acts — here since #163, from the account
   * screen, beside the other two. Non-null only while a sign-out attempt has failed and not yet been
   * retried — cleared at the START of the next attempt, never on a timer, so it reads as "still true"
   * for exactly as long as it still is (`CertificationScreen`'s own rule for its notices).
   *
   * **And dropped with the session it was about** (review of #163), so it carries whose that was. A
   * sign-out at sea IS a sign-out: supabase-js removes the local session before it asks the server,
   * and `endSession` still answers with a refusal. On the account screen the notice unmounted with
   * the session; this page stays mounted as a guest's, and a sign-in from its card comes back to the
   * same page — where a refusal kept in state would be drawn again, about a sign-out that happened.
   * Dropped too when another account's session takes its place with nobody between (#186).
   */
  const [signOutError, setSignOutError] = useState<{ readonly message: string; readonly userId: string } | null>(
    null,
  );
  // Set during render, the way the account screen drops its *Check your email* once a link has
  // answered: React draws the page again before anything is shown, so the stale sentence never is.
  if (signOutError !== null && signOutError.userId !== (session?.user.id ?? null)) setSignOutError(null);
  // Whether a sign-out is on its way, for how it is shown (#153): its pill keeps its word and turns
  // the ring, and every other act on the page dims — on every mount of it (`running`, above).
  const signingOut = running === 'signOut';

  const runSignOut = async (client: NonNullable<typeof destructiveClient>, userId: string) => {
    // §10's in-flight guard, `runDestructive`'s kind and for its reason: synchronous, so the second
    // call of a double-confirm is turned away before it reaches the network, and held for the app.
    const end = beginLogbookAct('signOut');
    if (end === null) return;
    setSignOutError(null);
    // What the last link said was about the sign-in it made; it must not greet the next one.
    setAuthLinkState({ kind: 'idle' });
    try {
      // `endSession` wipes first and ends the session only if the wipe succeeded — see its own
      // docblock for why that order is a safety property rather than a preference. M2g wired the
      // seam, so the refusal below is no longer the ordinary case: it now means the push left
      // rows still owed, which is the one state in which wiping would lose them (§7.4).
      const outcome = await endSession(client, localLogbook);
      if (!outcome.ok) setSignOutError({ message: outcome.message, userId });
    } finally {
      end();
    }
  };

  // A confirmation drawn by the platform, not by this app (§10: "a destructive confirmation is
  // OS chrome"). §0.1 reserves colour for depth, so there is nothing here to make a destructive
  // control look destructive — the control is a bordered pill like every act on this page (#5),
  // never the filled primary, and the weight goes into a dialog this app does not draw;
  // `platform/confirmDestructive.ts` owns which one. It takes the account as it is pressed, as the two
  // below do: what a refusal says is about that one (`signOutError`).
  const confirmSignOut = (client: NonNullable<typeof destructiveClient>, userId: string) => {
    confirmDestructive({
      title: signOutTitle(),
      body: signOutBody(),
      confirmLabel: t('account.signOut'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => void runSignOut(client, userId),
    });
  };

  /**
   * **Reads the logbook, builds one file, and hands it over**: to the share sheet on a phone, to
   * the browser's downloads on the web (`platform/shareFile`, #141).
   *
   * Three things about it are rules rather than plumbing.
   *
   * **Nothing is caught in the middle.** `readExportSource` fails as a whole (its own docblock
   * says why), the build cannot half-succeed, and `shareTextFile` hands over nothing it could not
   * write whole — so every failure lands in the one `catch` below and the diver is told
   * nothing was written. **A partial export that looks complete is the worst outcome available
   * here**, because a diver keeps it and discards the original, and the way to not produce one
   * is to have no path that reports success over less than everything.
   *
   * **Sharing being unavailable is not a failure**, and it gets its own sentence: a pill that
   * silently did nothing is the dead-control shape §0.6 has recorded three times over. Only a
   * phone can answer so; in a browser the page is never told whether the file was kept
   * (`shareFile.web.ts`).
   *
   * **It never blocks the screen** (§1). The reads are asynchronous, the act it starts is what
   * turns the ring in the pill (#153), and a press while any act is in flight is ignored rather
   * than queued — an export is idempotent and re-pressing it buys nothing but a second copy.
   */
  const runExport = (kind: ExportKind) => {
    const end = beginLogbookAct(EXPORT_KINDS[kind].act);
    if (end === null) return;
    // Cleared at the start of the attempt, never on a timer, so the sentence stands for as long
    // as it is still true and no longer.
    setExportError(null);
    void (async () => {
      try {
        // Asked once, here, rather than subscribed to — see `cloud/currentUser.ts` for why. The
        // page reads the session live for its own sections (above); this answer decides which
        // community sites and centres are this diver's, and nothing else.
        const source = await readExportSource(db, await currentUserId());
        const file = EXPORT_KINDS[kind].build(source, units);
        const outcome = await shareTextFile(file.name, file.text);
        if (outcome === 'unavailable') setExportError(t('settings.exportUnavailable'));
      } catch {
        setExportError(t('settings.exportFailed'));
      } finally {
        end();
      }
    })();
  };

  /**
   * §9's import (M3o — Task 7). Which file is being prepared has no equivalent here — a diver
   * hands over a whole folder at once, not one of two named files — so `importing` is a plain
   * flag, read off the act running (`running`, above), and `importReport` is what came of the last
   * attempt this mount started, on `exportError`'s own shape one section above. The outcome rather
   * than its sentence (`db/importNotice.ts`), so a change of language says it in the new one.
   */
  const importing = running === 'import';
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  /**
   * **Whether the page is still on screen when an import answers** (#163, the owner's call of 15 Dec).
   * A diver can leave while the files are read and written; the dives are written all the same, and
   * what came of it is then said on the Dives list (`leaveImportNotice`) rather than lost with the
   * page. A ref, because the answer arrives in a closure made renders ago, and set in the effect, not
   * at first render, so a mount that is undone and done again (React's strict mode) still reads true.
   */
  const onScreen = useRef(false);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  // `since`: `logbookChanges()` as the import started, so an answer about a logbook that has since been
  // erased or handed to another account leaves nothing on the list (review of PR #201).
  const sayImport = (report: ImportReport, since: number) => {
    if (onScreen.current) setImportReport(report);
    else leaveImportNotice(report, since);
  };

  /**
   * **Picks, reads and writes, and says what happened — never a merge screen, a preview or an
   * undo** (this task's own boundary). §9's UDDF and the rest arrive by adding an importer to
   * the registry, not by this screen learning a new shape.
   *
   * **Guarded as every act here is, and the guard is load-bearing** (`beginLogbookAct`,
   * db/logbookAct.ts; review 2 of PR #201). It used to be a render flag of this mount's, which only
   * turned a press away once the pill had been drawn disabled — and since #163 the page can be left
   * while an import runs and opened again idle, or drawn twice. A second import of the same folder
   * beside the first is not harmless: `importFiles` reads, then writes, across awaits, so the two
   * can each miss the other's dive and write it twice. The guard is synchronous and held for the
   * app, so a second start is refused on any page, in the same frame or later.
   *
   * **`pickImportFiles` can reject, and this `try` is where that is caught.** Its own docblock
   * argues at length for rejecting — rather than resolving `'unavailable'` — when a chosen
   * file's bytes fail to read: an iCloud download stalling, a permissions problem, a genuine
   * and unexpected failure and not one of its two ordinary outcomes. `importFiles` does not
   * reject on its own account (`db/importDives.ts`'s own docblock: every failure it meets, file
   * by file and dive by dive, becomes an `ImportOutcome` entry instead), so in practice this
   * `catch` exists for the picker's read failure alone — but it is written around both calls
   * for the same reason `runExport`'s is around its own several awaits: the diver does not
   * care which line threw, only that nothing was written and that trying again is the answer,
   * which is exactly what `settings.importUnexpected` says and no more.
   *
   * **What it says goes to the page, or to the Dives list if the page has gone** (`sayImport`,
   * above; #163, the owner's call of 15 Dec). The sentences are made in one place for both
   * (`importSaid`, db/importNotice.ts), from the counts, then each reason a file failed.
   */
  const runImport = async () => {
    const end = beginLogbookAct('import');
    if (end === null) return;
    // What the last import said is about the last import; the ring in the pill says this one runs.
    // On the Dives list too, where it waits if this page was left before it answered.
    setImportReport(null);
    dismissImportNotice();
    const since = logbookChanges();
    try {
      const picked = await pickImportFiles();
      // A cancelled picker is not a failure and says nothing at all — the diver already knows
      // they backed out.
      if (picked === 'cancelled') return;
      if (picked === 'unavailable') return sayImport({ kind: 'unavailable' }, since);

      sayImport({ kind: 'done', outcome: await importFiles(db, picked) }, since);
    } catch {
      // Before this `catch` existed, a rejection here (see above) left `importing` released by
      // the `finally` below — the pill looked pressable again — and the diver was told nothing at
      // all. `runExport`'s own `catch { setExportError(t('settings.exportFailed')); }`,
      // the handler immediately above this one, is this one's exact shape.
      sayImport({ kind: 'unexpected' }, since);
    } finally {
      // Released on both paths, for the reason every busy flag in this app is: a control that
      // silently stopped working is the failure, not the failure it was reporting.
      end();
    }
  };

  // While any act runs every act pill is disabled: each handler already refuses a second press, and
  // the pills say so (#5). *Sign out* is one of them (#163): one `acting` for the page — for every
  // mount of it, since the act is the app's (`running`, above).
  const acting = running !== null;

  // Every session this app can produce carries an address, because §5's one method is email
  // and password. The branch exists because `Session`'s own type leaves `email` optional, and
  // a row reading "Signed in as" with nothing after it would be a blank claim — §0.6 omits
  // rather than drawing a dash for a figure with nothing behind it. The way out of the
  // account stands either way, which is the half that matters.
  const address = session?.user.email ?? null;
  // What a sign-in made by a mail link did (cloud/authLinkState.ts). One made by the form has left
  // the page by now and says it on the Dives list (#152, `cloud/signInNotice.ts`).
  const adoption = adoptionSentence(link.kind === 'signedIn' ? link.adopted : 0);
  const linkReplaced = link.kind === 'replaced' ? link.previous : link.kind === 'passwordChanged' ? link.replaced : undefined;
  const replacement = replacedSentence(link.kind === 'signedIn' ? link.replaced : (linkReplaced ?? null));
  // What a mail link just did, said once on arrival: the address is confirmed, or the new
  // password is saved. Statements, like §7.4's — nothing to dismiss.
  const linkNews =
    link.kind === 'signedIn' ? t('account.emailConfirmed') : newPassword === 'changed' ? t('account.passwordChanged') : null;

  // Title and way out and nothing else until the session read has answered: M1f's rule, as
  // `AccountScreen`'s own `!resolved` branch applies it — a page must not offer an account, or say
  // who is signed in, before anything has looked. **And the page waits as a whole** (#163): drawn
  // ahead of the read, export and import were pushed down a frame later by the card or the
  // account's section arriving above them. The same shell as below, so the title stays put and
  // the rest fills in under it. Once answered the read stays answered, a session that ends
  // included, so a deletion's notice is never taken back to this.
  if (!sessionResolved) return <SettingsPage title={t('settings.accountData')} scheme={scheme} />;

  // **A reset link's new password, while it is still to be set** (review of PR #201): the account
  // screen's own form, with the same parts, so this page and `/account` ask for it alike. Before #163
  // the hub's account row opened the account screen, which asks for it; the row opens this page now,
  // and a diver who left the form — ‹ Back, or a reload in a browser, where the record of it survives
  // (`useNewPassword`) — must find it here too, rather than *Sign out* and no way to set it. Once saved,
  // the page is back, saying so (`linkNews`).
  if (session !== null && destructiveClient !== null && newPassword === 'ask') {
    return (
      <NewPasswordForm
        scheme={scheme}
        client={destructiveClient}
        userId={session.user.id}
        email={session.user.email}
        back={<BackControl styles={styles} />}
        onSaved={() => setAuthLinkState(passwordSaved(authLinkState()))}
      />
    );
  }

  return (
    <SettingsPage title={t('settings.accountData')} scheme={scheme}>
      {/* **A guest's page opens with the account offer** (issue #24, the owner's call) — the
          first-run screen's card, at the top. Whether it shows is `offersAccount`'s answer, the
          same one the empty logbook and Settings read. Nothing to dismiss: signing in is what
          takes it away. */}
      {offerAccount && (
        <View style={styles.settingsAccountOffer}>
          <AccountOfferCard scheme={scheme} onPress={() => router.push('/account')} />
        </View>
      )}

      {/* **No backend, so no account** (review of PR #201): the hub's row says *Not signed in* and
          this page has no card to offer (`offersAccount` asks for a backend), so the account's section
          says why, in the account screen's words, above the acts a logbook has without one. */}
      {!cloud.configured && (
        <View>
          <Text style={styles.settingsSectionTitle}>{t('account.heading')}</Text>
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{noBackendMessage()}</Text>
          </View>
        </View>
      )}

      {/* **The account, for a diver who has one** (#163, the account screen's signed-in half):
          where a guest's card stands, above the logbook's own acts — who is signed in, what that
          does, what a mail link just did, and the way out of the account, in a section of its
          own. It is drawn once the session read has answered, as the whole page is (above). */}
      {session !== null && destructiveClient !== null && (
        <View>
          <Text style={styles.settingsSectionTitle}>{t('account.heading')}</Text>
          {/* A row that is read, never typed, in the form's own geometry (`formField`) as every row
              on these pages is — not the account screen's grouped card, which is a form's. The
              address in mono, as the hub's row sets it, and like it (`settingsValueRow`): beside the
              label while both fit, on a line of its own under it when they do not. */}
          {address !== null && (
            <View style={styles.formField}>
              <View style={[styles.formFieldRow, styles.settingsValueRow]}>
                <Text style={styles.formFieldLabel}>{t('account.signedInAs')}</Text>
                <Text numberOfLines={1} style={[styles.settingsHelpAddress, styles.settingsValueText]}>
                  {address}
                </Text>
              </View>
            </View>
          )}

          {/* **Who the diver is to others** (#147): the name, or *Not set*, and the username in mono with
              its @, as the address above it, since both are identifiers. Each opens a page of its own,
              because saving a username can be refused. The username's row waits for the first sync that
              brings it: a row with nothing in it would offer a page with nothing to change. */}
          <NameRow
            label={t('names.name')}
            value={names.name}
            mono={false}
            announce={t('names.openName')}
            onPress={() => router.push('/name')}
            styles={styles}
            scheme={scheme}
          />
          {names.username !== null && (
            <NameRow
              label={t('names.username')}
              value={`@${names.username}`}
              mono
              announce={t('names.openUsername')}
              onPress={() => router.push('/username')}
              styles={styles}
              scheme={scheme}
            />
          )}

          {/* What the account does, then what a mail link just did and §7.4's adoption message:
              statements about what already happened, in the app's own register, with nothing to
              dismiss and nothing blocked behind them. */}
          <View style={styles.settingsCaption}>
            <Text style={styles.settingsCaptionText}>{t('account.signedInSub')}</Text>
            {linkNews !== null && <Text style={styles.settingsCaptionText}>{linkNews}</Text>}
            {replacement !== null && <Text style={styles.settingsCaptionText}>{replacement}</Text>}
            {adoption !== null && <Text style={styles.settingsCaptionText}>{adoption}</Text>}
          </View>

          {/* Kept in this block on purpose. `signOut` removes the local session before
              returning its error whenever the server refused or could not be reached, so a
              diver signing out at sea IS signed out — and this page has already become a
              guest's (and `/account` its form). A notice rendered outside the block would
              outlive the state it is about and report a failure that did not happen. And it is
              dropped with that session, not only hidden (`signOutError`, above): this page
              stays mounted, and a sign-in from its card comes back to it. */}
          {signOutError !== null && (
            <View style={styles.accountSignOutNotice}>
              <Text style={styles.accountNoticeText}>{signOutError.message}</Text>
            </View>
          )}

          {/* Last in its section, a reach after what is said about the account, and never in a
              footer: signing out is not this page's primary action (it has none), and the slot
              §0.5 reserves for one would make a destructive control the easiest thing to hit. A
              bordered pill like every act here (#5), its words in ink — #5's muted words (pick
              5 B) are for *Start over* and *Delete account* below, which take the logbook off the
              server too, and this leaves it there; the platform's own dialog is still where the
              weight goes. Disabled while any act runs, and only its own act turns its ring (#153). */}
          <PillRow scheme={scheme} turning={signingOut}>
            <OutlinePill
              label={t('account.signOut')}
              onPress={() => confirmSignOut(destructiveClient, session.user.id)}
              scheme={scheme}
              disabled={acting}
              running={signingOut}
            />
          </PillRow>
        </View>
      )}

      {/* §3's **data export**, in the place §3 lists it: after account & sync, and before
          the two destructive acts below (M3j).

          **It lands before account deletion deliberately** — an app must never be able to
          destroy a diver's data before it can hand them a copy.

          **A section of two pills and one caption** (#5: an act is a pill, §0.6). Two because
          §8 names two files with two different jobs and `shareTextFile` hands over one at a
          time; a single *Export* would have to open two share sheets in a row on a phone, which
          reads as the first one having failed, and start two downloads in a browser. One
          caption for the pair rather than one under each, because two captions between two
          adjacent pills read as two sections.

          The pills announce what pressing them does, as every other control on this screen
          does. */}
      <View>
        <Text style={styles.settingsSectionTitle}>{t('settings.exportSection')}</Text>
        <PillRow scheme={scheme} turning={exporting !== null}>
          {/* Disabled while any act runs: `runExport` refuses a second press, and this is that
              refusal said to the screen reader as well as to the thumb. Only the pill that was
              pressed turns the ring (#153): one on both would claim the app is doing two things. */}
          {(Object.keys(EXPORT_KINDS) as ExportKind[]).map((kind) => (
            <OutlinePill
              key={kind}
              label={t(EXPORT_KINDS[kind].label)}
              onPress={() => runExport(kind)}
              scheme={scheme}
              disabled={acting}
              running={exporting === kind}
            />
          ))}
        </PillRow>
        <View style={styles.settingsCaption}>
          <Text style={styles.settingsCaptionText}>{t('settings.exportContents')}</Text>
          <Text style={styles.settingsCaptionText}>{t('settings.exportFiles')}</Text>
          {exportError !== null && (
            <Text style={styles.settingsCaptionText}>{exportError}</Text>
          )}
        </View>
      </View>

      {/* §9's import (M3o — Task 7), below data export: the diver takes a copy out before
          this app ever brings one in, and the section name leaves room for UDDF and the rest
          without renaming anything.

          **The caption's format list is generated, not typed out** — `importerLabels()` reads
          `domain/import/registry.ts`, so a format added there without a label cannot leave
          this sentence quietly out of date, `EXPORT_KINDS`' own reasoning one section up.

          **One pill, not two** — unlike export's CSV/JSON pair, a diver hands over a folder of
          files in one picker press, and `db/importDives.ts` works out what each one is. A pill
          and not a row, because it *does* something rather than holding a value (#5, §0.6).

          **`importSaid` already carries all three failure sentences when it needs to**
          (db/importNotice.ts) — this section draws what it says rather than choosing among
          them, so the JSX here does not repeat the reasoning for why there are three. */}
      <View>
        <Text style={styles.settingsSectionTitle}>{t('settings.importSection')}</Text>
        <PillRow scheme={scheme} turning={importing}>
          <OutlinePill
            label={t('settings.importLabel')}
            onPress={runImport}
            scheme={scheme}
            disabled={acting}
            running={importing}
          />
        </PillRow>
        <View style={styles.settingsCaption}>
          <Text style={styles.settingsCaptionText}>
            {t('settings.importFormats', { formats: importerLabels().join(', ') })}
          </Text>
          {importReport !== null && (
            <Text style={styles.settingsCaptionText}>{importSaid(importReport)}</Text>
          )}
        </View>
      </View>

      {/* §7.4's other two destructive acts (M3j), in the place §3 lists the second of them:
          "account & sync, data export (CSV + JSON), **delete account**", in that order. The
          adjacency is the point rather than the layout — §8 pairs Art. 20 with Art. 17 in one
          sentence, and this is the app never being able to destroy a diver's logbook on a
          screen that cannot also hand them a copy. The two export pills are the section
          directly above, which is what makes *"export your logbook first"* a thing a diver
          can act on rather than a reference to somewhere else.

          **This is the end of the content, where §0.6 puts a deliberate act** — "where it
          takes a reach". Nothing follows it.

          ── A guest gets nothing here, and that is the answer rather than a gap ───────────

          Neither act exists without an account: there is no account to start over on, and
          none to delete. What a guest *could* have been offered is a bulk erase of the local
          logbook, and it is refused on three grounds. §7.4 has already ruled out the third
          act for a diver who has one — "a local-only clear that keeps the account is a no-op
          with extra steps" — and for a guest the same control is the opposite extreme: the
          logbook exists **nowhere else**, so it would be the one act in this app with no undo
          of any kind. §7.4's whole gate is built to never destroy rows the server has not
          got, and for a guest *every* row is such a row, so the rule applied honestly refuses
          always — a control that can only ever refuse is the dead affordance §10 has an entry
          about. And the diver is not without a way: dives delete one at a time already, and
          since M3i they can take a copy first from the pills above.

          **The pills wait for the session read** — the whole page does (`sessionResolved`, the
          early return above), which is M1f's rule as `AccountScreen` and `DiveDetailScreen`
          both apply it: a screen must not answer "you are not signed in" before anything has
          looked.

          **The notice outlives the pills deliberately** — a successful deletion ends the
          session, so the block that reported it would otherwise unmount in the same frame. It
          stands while nobody is signed in, and goes when another account does (`destructiveNotice`). */}
      {(destructiveNotice !== null ||
        (session !== null && destructiveClient !== null)) && (
        <View>
          <Text style={styles.settingsSectionTitle}>{t('settings.destructiveSection')}</Text>
          {session !== null && destructiveClient !== null && (
            <>
              <PillRow scheme={scheme} turning={destructiveAct !== null}>
                <OutlinePill
                  label={t('settings.startOver')}
                  onPress={() => confirmStartOver(sessionAccount(session))}
                  scheme={scheme}
                  destroys
                  disabled={acting}
                  running={destructiveAct === 'startOver'}
                />
                <OutlinePill
                  label={t('settings.deleteAccount')}
                  onPress={() => confirmDeleteAccount(destructiveClient, session.user.id)}
                  scheme={scheme}
                  destroys
                  disabled={acting}
                  running={destructiveAct === 'deleteAccount'}
                />
              </PillRow>
            </>
          )}
          <View style={styles.settingsCaption}>
            {session !== null && destructiveClient !== null && (
              <Text style={styles.settingsCaptionText}>{t('settings.destructiveNote')}</Text>
            )}
            {destructiveNotice?.lines.map((line) => (
              <Text key={line} style={styles.settingsCaptionText}>
                {line}
              </Text>
            ))}
          </View>
        </View>
      )}
    </SettingsPage>
  );
}

/**
 * One of the two rows of who the diver is to others (#147): the label, the value — or *Not set*, muted —
 * and the page mark, in the form's row geometry as every row on this page is; the value beside the
 * label while both fit, under it when they do not (`settingsValueRow`).
 */
function NameRow({
  label,
  value,
  mono,
  announce,
  onPress,
  styles,
  scheme,
}: {
  label: string;
  value: string | null;
  mono: boolean;
  announce: string;
  onPress: () => void;
  styles: ReturnType<typeof makeStyles>;
  scheme: ReturnType<typeof resolveScheme>;
}) {
  return (
    <Pressable
      style={pressedStyle(styles, 'row', styles.formField)}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value ?? t('form.notSet')}`}
      accessibilityHint={announce}
    >
      <View style={[styles.formFieldRow, styles.settingsValueRow]}>
        <Text style={styles.formFieldLabel}>{label}</Text>
        <View style={[styles.settingsValueEnd, styles.settingsValueEndWrap]}>
          <Text
            numberOfLines={1}
            style={[
              value === null ? styles.settingsLocationStatusUnread : mono ? styles.settingsHelpAddress : styles.settingsLocationStatus,
              styles.settingsValueText,
            ]}
          >
            {value ?? t('form.notSet')}
          </Text>
          <RowMark kind="page" scheme={scheme} />
        </View>
      </View>
    </Pressable>
  );
}

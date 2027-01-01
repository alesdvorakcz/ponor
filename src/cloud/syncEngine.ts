import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { db } from '../db/client';
import type { LogbookOwner } from '../db/syncState';
import type { Db } from '../db/types';
import { forgetTurnedAway, tellTurnedAway } from '../platform/linkTab';
import { forgetNewPassword } from '../platform/newPasswordOwed';
import { accountClient, couldNotRenew, guestClient, type AccountClient } from './accountClient';
import { authLinkState, setAuthLinkState } from './authLinkState';
import { claimLogbook, sessionAccount } from './claim';
import { pullCatalogue, syncNow, type SyncReport } from './sync';
import { noteDownload, noteSynced } from './catalogueDownload';
import { cloud } from './supabase';

/**
 * **When a sync cycle runs, and the guarantee that only one runs at a time.**
 *
 * `cloud/sync.ts` owns what a cycle *does* (§7.1–§7.3). This module owns *when* — DESIGN.md
 * §7.5's triggers — and it owns the two rules that make four triggers into one engine rather
 * than a stampede:
 *
 * > **One cycle at a time**, **never on a build with no backend**, and **signed out, a cycle only
 * > downloads the catalogue** (#28).
 *
 * The triggers themselves are in `cloud/syncTriggers.tsx`, because they are subscriptions with
 * a lifetime and this has none: this is a module constant with no React in it, exactly as
 * `cloud/localLogbook.ts` is, so it can be executed against a real in-memory database and the
 * fake server without a renderer.
 *
 * ── Why serialising is a correctness rule and not a politeness ─────────────────────────────
 *
 * Two cycles overlapping is not two syncs, it is a corrupted one. The push reads its set,
 * remembers each row's clock *as read*, sends, and clears flags against those remembered
 * clocks (`sync.ts`). A second push starting in the middle of that reads the same rows again,
 * sends them again, and both clear against clocks the other has already had restamped — so a
 * flag is cleared for a row the server took a *different* version of, and the diver's edit is
 * on one phone with nothing left to send it. Nothing raises. Nothing shows. §7.5 hands four
 * independent triggers to one engine, and without this every one of them is a second author
 * for a protocol whose whole safety argument (§7) is that there is only ever one.
 *
 * ── Requests coalesce; exclusive work does not ────────────────────────────────────────────
 *
 * `request()` is the trigger's verb, and asking twice does not mean syncing twice. A request
 * made while a cycle is *waiting to start* joins it — the cycle has not read anything yet, so
 * it will see whatever the second caller wanted seen. A request made while a cycle is
 * *running* gets one of its own, queued behind: that cycle may already have read past what the save
 * wrote, and the save would otherwise wait for the next trigger. So a burst of four
 * triggers costs one cycle, and a save landing mid-cycle is never dropped.
 *
 * `runExclusive` is the other half, and it is for the one other thing in this app that touches
 * the same rows: §7.4's sign-out erase (`cloud/localLogbook.ts`). It takes the same lock, so
 * no cycle can run inside the wipe — a pull landing between the erase and `signOut` would put
 * the logbook back on a device that is being signed out, which is precisely the outcome §7.4
 * calls "the only way a second account could ever see them".
 *
 * ── A download gives way between two pages (#76), and a push between two parts (#114) ──────
 *
 * A download is many requests, and on a weak signal they can take minutes. Exclusive work does not
 * wait for them all: the download in front of it stops after the page in hand (`StopDownload`,
 * `cloud/sync.ts`). A push in parts stops the same way after the part in hand, and its cycle then
 * does not pull; the rows it had not sent keep their flags. It matters most to an account that is
 * being deleted, because the server's half is done by then, and an app closed in the wait would
 * keep the logbook. A guest's download stops the same way when another cycle is waiting, which is
 * how a diver who has just signed in gets their logbook first. Where it got to is stored, so
 * nothing is lost; and nothing is armed, because what comes right after the erase must not be a
 * pull.
 *
 * ── A failure is not an error the diver must dismiss ──────────────────────────────────────
 *
 * §1: "sync failures never block logging." Nothing here throws. A cycle that fails reports
 * `failed`, leaves the flag of every row the server has not acknowledged, never moves a watermark
 * forward, and arms a retry. What — if anything — a diver reads about that is the *caller's*
 * decision and not this module's: an automatic cycle says nothing, because the pending indicator
 * is already the honest account of it (`usePendingChanges.ts`), and only the diver who *asked*,
 * by pulling the list down, is answered in words (`DivesScreen.tsx`).
 */

/**
 * §7.5's "debounced 10 s after any save".
 *
 * **The window does not restart, and that is deliberate.** A textbook trailing-edge debounce
 * resets its timer on every call, so a diver saving a dive every eight seconds is a diver
 * whose logbook never syncs at all — the timer is pushed forward for as long as they keep
 * working, and "never syncs" is the exact defect class this whole task exists to close. What
 * is wanted from a debounce here is *coalescing*, not deferral: the first save arms the window
 * and every save inside it rides the same cycle, so eight edits cost one sync and the sync is
 * never more than ten seconds behind the first of them.
 */
export const SAVE_DEBOUNCE_MS = 10_000;

/**
 * §7.5 names **"connectivity restored"** as a trigger and this is what stands in for it.
 *
 * `@react-native-community/netinfo` is not installed, and installing it is a native dependency
 * and therefore a rebuild and the owner's call — so it was not installed. What is here instead
 * observes the *consequence* rather than the cause: a cycle that failed is retried on a
 * doubling delay, from 30 s to a five-minute ceiling, until one succeeds. That covers the case
 * connectivity actually is — the phone regains signal while the diver is looking at their list
 * and saving nothing — without claiming to know anything about the radio.
 *
 * Two honest limits, stated because the substitution is not free. It is **later** than netinfo
 * would be: up to five minutes rather than the moment the interface comes up. And it **cannot
 * tell a lost signal from a server that refuses this device**, so a build with a genuinely
 * broken RPC retries on the same ladder rather than giving up — which costs one call every
 * five minutes, and is the safe direction, because the alternative is a device that has
 * decided to stop trying.
 *
 * **Only its own retries climb it** (#106): a cycle somebody asked for that fails while one is waiting
 * leaves it where it is, or a diver pressing *Try again* would make Ponor's own tries rarer.
 *
 * The ladder resets on any cycle that ran, successfully or skipped, and the timer is dropped
 * by `stop()` — which `syncTriggers.tsx` calls the moment a session ends, before it asks for the
 * guest download that follows a sign-out (#28). A guest's failed download climbs the same ladder,
 * so a first launch with no signal fills the catalogue in once signal returns.
 */
export const RETRY_FIRST_MS = 30_000;
export const RETRY_CEILING_MS = 300_000;

/** How a cycle ended. `skipped` is its own arm because *"it did not run"* is not a failure and
 * must not be reported as one — a build with no backend, or a keychain that will not answer, is an
 * ordinary, specified state of this app (§1). `downloaded` is a guest's cycle that ran (#28): the catalogue came down and nothing
 * went up, which is everything a phone with no account has to do. `stopped` is a download that gave
 * way between two pages (#76), or a sync whose session changed while it ran (#186): not a
 * failure either, and the next cycle carries on. */
export type SyncOutcome =
  | { readonly kind: 'synced'; readonly report: SyncReport }
  | { readonly kind: 'downloaded'; readonly pulled: number }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'skipped' }
  /** The session is another account's, and the phone keeps a logbook with rows the first one has
   * not sent (#115): nothing ran, and the session was ended on this phone. Whose logbook, and how
   * much of it waits, for the sentence (`keptLogbookRefused`, cloud/auth.ts). */
  | { readonly kind: 'refused'; readonly previous: LogbookOwner; readonly pending: number };

export interface SyncEngine {
  /**
   * Run a cycle. Resolves when the cycle this call is answered by has finished, and **never
   * rejects** — see the module docblock's last paragraph.
   */
  readonly request: () => Promise<SyncOutcome>;
  /** §7.5's save trigger: ask for a cycle `SAVE_DEBOUNCE_MS` from now, or ride the window one
   * is already inside. */
  readonly requestAfterSave: () => void;
  /**
   * Runs `work` with the engine held: no cycle starts while it runs, and **anything already
   * scheduled is dropped**, because the caller is about to change the same rows and a cycle
   * armed before it cannot know that. A download in front of it stops after the page in hand
   * (#76). §7.4's wipe is the one caller.
   */
  readonly runExclusive: <T>(work: () => Promise<T>) => Promise<T>;
  /** Drops the save window and the retry ladder. Not a stop of anything in flight — there is
   * no way to un-send a push — and deliberately not a latch: the engine's own guard is the
   * session, checked at the moment a cycle runs, so a request arriving after this is refused
   * on its own merits rather than by a flag that would then have to be un-set. */
  readonly stop: () => void;
}

export interface SyncEngineDeps {
  /**
   * Told how the download is going (#158): `true` for a cycle that failed, or could not read its
   * session; `false` as soon as a page has landed, and for a cycle that finished. The Map says it while a device holds no catalogue yet. Optional, so a test's engine tells nobody.
   */
  readonly onDownload?: (failed: boolean) => void;
  /** Told that an account's cycle has gone all the way: the server has nothing it knows that is not here (#181). */
  readonly onSynced?: () => void;
  readonly db: Db;
  /**
   * The backend, asked for at the moment a cycle is about to run, or `null` when this build
   * has none — `cloud/localLogbook.ts`'s own dependency, in the same shape and for the same
   * reason: a function, so that building the engine reads nothing at module scope.
   */
  readonly client: () => SupabaseClient | null;
  /**
   * Told when a cycle refuses a session (#115) — whose logbook the phone keeps, how much of it
   * waits, and the address of the account turned away. A sign-in refused at the form says so
   * itself; this is for the sessions that reach a cycle without that answer — a sign-in whose claim
   * threw, a sign-in the app was closed in the middle of — so the account screen can still say why
   * the diver is signed out, and offer the way out. Optional: the tests that are not about it leave
   * it out.
   */
  readonly onRefused?: (refusal: {
    readonly previous: LogbookOwner;
    readonly pending: number;
    readonly email: string | null;
    readonly userId: string;
  }) => void;
  /** Told when a cycle erased another account's logbook, all of it sent, for the session it runs for
   * (#115): whose it was. A sign-in that claims the logbook itself says so itself. */
  readonly onReplaced?: (previous: LogbookOwner) => void;
}

/**
 * Builds an engine over one database and one backend.
 *
 * Exported so the rules above can be executed against a real (in-memory) database and
 * `src/testing/fakeSyncServer.ts`, which is the only way any of this is checked: nobody here
 * has credentials for the owner's project and **no round trip has ever been performed from
 * this repository**.
 */
export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  /**
   * The lock, as a promise chain. Every job runs after the previous one has settled — settled,
   * not succeeded, which is what the two-armed `then` is for: a failed job must not strand the
   * queue behind it for the life of the process.
   */
  let chain: Promise<void> = Promise.resolve();
  /**
   * The cycle a `request()` would be answered by, while it is still *waiting*. Cleared the
   * moment that cycle begins, which is the whole of the coalescing rule: a request arriving
   * before the read joins it, one arriving after gets its own.
   */
  let waiting: Promise<SyncOutcome> | null = null;
  /** How much exclusive work is in the queue and has not begun. */
  let exclusiveWaiting = 0;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** How many cycles have failed in a row. Reset by any cycle that ran, and by `stop()`. */
  let retryFailures = 0;

  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const job = chain.then(work);
    chain = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }

  const clearSaveTimer = () => {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
  };

  const clearRetryTimer = () => {
    if (retryTimer === null) return;
    clearTimeout(retryTimer);
    retryTimer = null;
  };

  /**
   * One cycle — and which kind, decided at the moment it runs.
   *
   * **No backend, and nothing happens at all** — no RPC, no error, no flag touched.
   * `supabase.ts`'s contract is that a build with no credentials behaves exactly as it did before
   * that file existed.
   *
   * **Nobody signed in, and the cycle is a catalogue download** (#28): `pullCatalogue`, which reads
   * the community catalogue under a watermark of its own and sends nothing. §1's guest has a
   * complete offline logbook and now the community's places with it; a guest's own rows are
   * pending and stay so — there is nobody to push as until the first sign-in adopts them (§7.4).
   *
   * **Signed in, and it is §7's cycle**: push, then pull (`syncNow`), every request of it as the account
   * the logbook was claimed for (#186, `accountClient`).
   *
   * The session is read **here**, at the moment the cycle runs, rather than remembered from
   * whenever the trigger was armed: a save-window timer armed while signed in fires ten seconds
   * later, and sign-out is one tap — that cycle must be a guest's.
   *
   * **A keychain that will not answer skips the cycle** — no push, no download, and nothing armed.
   * On screen it reads as *nobody is signed in*, `useAuthSession.ts`'s rule for the same read; but
   * it is not a guest's download (#28, review of PR #105), because supabase-js reads the same
   * keychain for every RPC's token (`_getSessionToken` → `auth.getSession()`): the download would
   * fail too, and climb the retry ladder against a keychain nothing here can unlock. A skip
   * settles the ladder, and the next trigger asks again.
   *
   * **A session with no signal to renew it fails the cycle** (#186): its diver has not left, so this is
   * no guest's download either, and the retry is what sends their dives once there is signal. supabase-js
   * keeps that answer for a minute, so the first retry may well get it again (review of PR #190).
   */
  const cycle = async (): Promise<SyncOutcome> => {
    const client = deps.client();
    if (client === null) return { kind: 'skipped' };

    let session: Session | null;
    try {
      const { data, error } = await client.auth.getSession();
      session = data.session;
      if (couldNotRenew(session, error)) {
        deps.onDownload?.(true);
        return { kind: 'failed' };
      }
    } catch {
      deps.onDownload?.(true);
      return { kind: 'skipped' };
    }
    const signedIn = session !== null;
    /** The client held to whoever this cycle is for (#186): its account, or nobody. */
    let held: AccountClient | null = null;

    const landed = () => deps.onDownload?.(false);
    let stopped = false;
    const stop = () => {
      stopped = exclusiveWaiting > 0 || (!signedIn && waiting !== null);
      return stopped;
    };

    try {
      if (session !== null) {
        // **Whose logbook this is, before anything goes up or comes down** (#115, `cloud/claim.ts`).
        // A sign-in claims it first, under this lock; this is the same claim for every session that
        // reaches a cycle without one — a phone signed in when the update arrived, a sign-in the app
        // was closed in the middle of — so no cycle ever pushes or pulls for an account the phone's
        // logbook is not. A refusal ends the session here, as the sign-in would have.
        const account = sessionAccount(session);
        const claimed = await claimLogbook(deps.db, account, 'cycle');
        if (claimed.kind === 'refused') {
          try {
            await client.auth.signOut({ scope: 'local' });
          } catch {
            // Nothing ran either way; the next cycle asks again.
          }
          deps.onRefused?.({ previous: claimed.previous, pending: claimed.pending, email: account.email, userId: account.id });
          return { kind: 'refused', previous: claimed.previous, pending: claimed.pending };
        }
        forgetTurnedAway(account.id);
        if (claimed.kind === 'replaced') deps.onReplaced?.(claimed.previous);
        held = accountClient(client, account.id);
      } else held = guestClient(client);
      const outcome: SyncOutcome = signedIn
        ? { kind: 'synced', report: await syncNow(deps.db, held, stop, landed) }
        : { kind: 'downloaded', pulled: await pullCatalogue(deps.db, held, stop, landed) };
      deps.onDownload?.(false);
      if (stopped) return { kind: 'stopped' };
      if (signedIn) deps.onSynced?.();
      return outcome;
    } catch {
      // The session is another account's now, or nobody's, or somebody's in a guest's download (#186).
      // Nothing went wrong, so nothing is said and no retry is armed: the change of session asks for a
      // cycle itself (`syncTriggers.tsx`), and that one claims the logbook for whoever it finds.
      if (held?.lost()) return { kind: 'stopped' };
      // Swallowed here and nowhere else. §1: a sync failure costs the sync, never the logbook,
      // and never a screen. The rows keep their flags, no watermark moves forward, and the
      // retry below is what tries again.
      deps.onDownload?.(true);
      return { kind: 'failed' };
    }
  };

  const armRetry = () => {
    // **One that is waiting stays as it is** (#106): only the ladder's own tries climb it. A cycle that a
    // press, a save or a return to the app asked for may fail meanwhile, and must not push the retry back.
    if (retryTimer !== null) return;
    const delay = Math.min(RETRY_FIRST_MS * 2 ** retryFailures, RETRY_CEILING_MS);
    retryFailures += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void request();
    }, delay);
  };

  const runOnce = async (): Promise<SyncOutcome> => {
    const outcome = await cycle();
    if (outcome.kind === 'failed') {
      armRetry();
      return outcome;
    }
    // A cycle that ran — or that was correctly skipped — settles the ladder. Skipped counts,
    // because a retry on a build with no backend is a timer with nothing to do.
    clearRetryTimer();
    retryFailures = 0;
    return outcome;
  };

  function request(): Promise<SyncOutcome> {
    if (waiting !== null) return waiting;
    const job = enqueue(() => {
      waiting = null;
      return runOnce();
    });
    waiting = job;
    return job;
  }

  return {
    request,

    requestAfterSave: () => {
      // Already inside a window: this save rides the cycle that window is going to ask for.
      // Not `clearTimeout` and re-arm — see `SAVE_DEBOUNCE_MS` for why a restarting window is
      // the one shape of this that can starve.
      if (saveTimer !== null) return;
      saveTimer = setTimeout(() => {
        saveTimer = null;
        void request();
      }, SAVE_DEBOUNCE_MS);
    },

    runExclusive: (work) => {
      clearSaveTimer();
      clearRetryTimer();
      retryFailures = 0;
      exclusiveWaiting += 1;
      return enqueue(() => {
        exclusiveWaiting -= 1;
        return work();
      });
    },

    stop: () => {
      clearSaveTimer();
      clearRetryTimer();
      retryFailures = 0;
    },
  };
}

/**
 * **A cycle's refusal goes where a mail link's does** (#115): the account screen reads it and says it
 * over the form, with the way out.
 *
 * In a browser the session may be another tab's work: the one a mail's link opened signs in without
 * the logbook (#173), and this cycle is the first to compare the two. So word is left for that tab,
 * and if the link was a reset's the refusal has used it up, which the screen says after the way out.
 */
export function sayRefused(refusal: { previous: LogbookOwner; pending: number; email: string | null; userId: string }): void {
  const { previous, pending, email, userId } = refusal;
  setAuthLinkState({ kind: 'refused', previous, pending, email, recovery: forgetNewPassword(userId) });
  tellTurnedAway(userId);
}

/**
 * **A cycle's erase is said as a sign-in's is** (#115): by itself, or beside what a link did. A
 * browser's tab may have used that link before it had the logbook (#173), and so without a word about
 * one. Whatever was named before, this is the newest erase. Only a link being used is left alone: it
 * has its own claim to come.
 */
export function sayReplaced(previous: LogbookOwner): void {
  const link = authLinkState();
  if (link.kind === 'working') return;
  if (link.kind === 'signedIn' || link.kind === 'recovery' || link.kind === 'passwordChanged') {
    setAuthLinkState({ ...link, replaced: previous });
  } else setAuthLinkState({ kind: 'replaced', previous });
}

/**
 * **The app's one sync engine.**
 *
 * A module-scope constant for `cloud`'s own reason (supabase.ts, "Why a module-scope
 * constant") and `localLogbook`'s: there is nothing to memoise wrongly and no second instance
 * reachable — and a *second* engine would be two serialisers, which is no serialiser at all.
 * Building it reads nothing, opens nothing and starts no timer; the first thing that happens
 * is whatever the first trigger asks for.
 */
export const syncEngine: SyncEngine = createSyncEngine({
  db,
  client: () => (cloud.configured ? cloud.client : null),
  onRefused: sayRefused,
  onReplaced: sayReplaced,
  onDownload: noteDownload,
  onSynced: noteSynced,
});

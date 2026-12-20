import type { SupabaseClient } from '@supabase/supabase-js';

import { db } from '../db/client';
import { announceLocalWrite } from '../db/dirty';
import { forgetDivesBefore, forgetProfileNames } from '../db/settings';
import { getLogbookOwner } from '../db/syncState';
import type { Db } from '../db/types';
import { accountClient, type AccountClient } from './accountClient';
import { claimLogbook, claimToStartOver, eraseLocalLogbook, type ClaimOutcome, type SessionAccount } from './claim';
import { sendQueuedReports } from './reports';
import { sendQueuedSuggestions } from './suggestions';
import { countUnsyncedRows, pushPendingRows, startOverInAccount } from './sync';
import { cloud } from './supabase';
import { syncEngine } from './syncEngine';

/**
 * **What an account arriving and an account leaving do to the local database.**
 *
 * DESIGN.md §7.4 gives an account its effects on the device, and this module is the seam all of
 * them reach the local logbook through:
 *
 * - **The claim** (#115). An account arriving is compared with the one the phone's logbook
 *   belongs to (`cloud/claim.ts` has the rule): the same account carries on, a guest's logbook is
 *   adopted — §7.4's "on first sign-in, every local row is marked dirty and pushed", resolving
 *   with the number of *dives* flagged, because that is the number §7.4 makes the app say out
 *   loud afterwards ("4 dives from this phone were added to your logbook") — and another
 *   account's is erased when all of it was sent, or refused when it was not.
 * - **The wipe.** "Signing out wipes the local logbook... it is the one destructive action in
 *   v1." `wipe` is that erase, and it refuses to run on a device that still owes the server.
 * - **Start over** (M3j). §7.4's second destructive act: "wipes this device **and the account's
 *   data**, and the account survives". `startOver` has the server delete the account's data, and only
 *   then erases the device (#194) — see its own docblock for the order.
 * - **The unconditional erase.** `erase` is the wipe with the gate taken off, and it exists for
 *   exactly one caller: `deleteAccount` (cloud/auth.ts), where the rows the gate protects have
 *   just been deleted server-side. Its docblock argues that the gate would be not merely
 *   useless there but wrong.
 *
 * ## What this file is and is not allowed to do
 *
 * Both operations are writes to tables `src/db/` owns (§4.1: "`db/dives.ts` — every write to a
 * dive", "`db/catalogue.ts` — every write to a site or centre", and `db/dirty.ts` owns the flag
 * itself). So nothing here writes a row. Every line below is a call to the repository that
 * owns the table it names, in an order this module decides — which is the whole of what it
 * owns: **what an account arriving and an account leaving mean, as a sequence.**
 *
 * ## The ordering constraint M2e wrote, and the runtime rule that replaces it
 *
 * M2e left both operations unwired and said why: *"the wipe cannot land before §7.1's push
 * exists… the confirmation this app shows before signing out says the logbook stays in your
 * account and signing back in brings it back, which is true of a row that has been pushed and
 * false of one that has not."* That was a build-order constraint standing in for a rule, and
 * M2g replaces it with the rule itself:
 *
 * > **Sign-out pushes first, and if anything is still dirty afterwards it refuses, says so,
 * > and wipes nothing.**
 *
 * That is strictly stronger than the ordering it replaces, because push existing was never
 * what made the dialog true. It also covers the diver who has been offline for a month, the
 * push that failed halfway, the build with no backend configured, and the device holding a
 * site created on the boat — none of which the ordering constraint could see.
 *
 * **And it is a check rather than a promise.** The refusal is decided by `countUnsyncedRows`
 * (`cloud/sync.ts`), which counts the flags **in SQLite**, after the push, whatever the push
 * said about itself. A rule enforced by a boolean the pusher returned would be a rule that
 * fails exactly when the pusher is wrong — which is the case it exists for. Nothing here is
 * ever told "it worked"; it looks.
 *
 * ## What "the local logbook" means
 *
 * (Owner's call, M2e; §7.4 is its home and this is a summary rather than a second copy of the
 * rule.) *Sign-out restores the device to its guest state: everything that came from an
 * account goes, everything the diver set on this device stays.* So `dives` and
 * `certifications` and `gear_items` go — a card is one person's and it syncs, and a signed-out phone still
 * holding somebody's certification numbers is precisely what that sentence is about;
 * `dive_samples` goes with it, because a profile is one dive's and has no life apart from it;
 * `sync_state` goes, because a stale watermark makes the next account's first pull skip
 * every row older than it, silently and unrepairably (§7.2 records that failure for
 * watermarks); `dive_sites` and `dive_centers` go, because they arrive by pull and a guest
 * never had them — which also closes the edge where a site created offline and never pushed
 * would sit in the *next* account's dirty set and go up as their creation. `settings`
 * **stays**, except `dives_before`: units, locale and the form-group memory are things this
 * diver set on this device, and `dives_before` is a fact about the person that §6 syncs to the
 * profile, so leaving it behind would hand the next account a pre-Ponor number that silently
 * shifts every dive number in §2.5.
 *
 * ## The shape, and why it is a union rather than a nullable pair
 *
 * The same reason `Cloud` (supabase.ts) is one: a nullable function is a null-pointer with a
 * deadline, and the forgetting compiles. `claim` and `wipe` do not exist as properties until
 * `wired` has been narrowed to `true`, so "is there a local-logbook seam yet" is a question
 * the compiler makes every caller ask. The union stays now that both arms are real: the point
 * of it was never the unfinished state, it was that a caller must handle the seam's absence,
 * and `auth.ts`'s two callers still answer that question in opposite ways.
 *
 * ## What the two callers do, and why they differ
 *
 * `authenticate` and `endSession` (auth.ts) treat the same seam in opposite ways, and that
 * asymmetry is the point:
 *
 * - **Sign-in proceeds.** §1 says an auth failure never blocks logging and §7.4 makes the
 *   adoption *a statement, not a gate* — "a prompt at sign-in is a wall in front of the one
 *   flow §1 promises is optional". So an unwired (or failing) claim costs the sentence and
 *   nothing else; the diver is signed in. **The one exception is #115's**: a phone that keeps
 *   another account's logbook with rows that account never received refuses the sign-in, because
 *   going ahead would show the second account the first one's dives — §7.4's own reason for the
 *   wipe — and the session is ended again before anything syncs.
 * - **Sign-out refuses.** The wipe is the whole content of §7.4's sign-out. Ending the session
 *   without it would leave a signed-out device holding one person's dives, which §7.4 names as
 *   "the only way a second account could ever see them" — and the diver would have just read a
 *   dialog saying the opposite. A control that refuses out loud is recoverable; a dialog that
 *   lies is not.
 */

/**
 * How a wipe ended: it happened, or it refused and said how many rows it refused over.
 *
 * **A value rather than a thrown error**, deliberately. Refusing is not a malfunction — it is
 * the correct answer for a device that has been at sea, and the diver is owed a different
 * sentence for it than for "the database would not open". A rejection would have made the two
 * one case at the point where `auth.ts` has to choose between them, and telling them apart
 * again would mean an `instanceof` across a module boundary — the one comparison that quietly
 * stops working when a bundler gives a module two instances.
 *
 * `pending` is carried for the caller that wants it and is not read by anything today: §0.6's
 * error text says what to do, not how much there is of it, and "3 changes" invites a diver to
 * hunt for three things the app cannot point at.
 */
export type WipeOutcome = { readonly done: true } | { readonly done: false; readonly pending: number };

/**
 * How a start over ended.
 *
 * - `notReached` and `anotherAccount`: **nothing was deleted**, here or in the account. The account was
 *   not asked, or did not answer, or did not take what this device still owed it; or the logbook or the
 *   session is another account's by now.
 * - `deviceKept`: the account is empty and the device is not, because a row written meanwhile could not
 *   be sent. The next sync that gets through sends it and empties the rest.
 */
export type StartOverResult = 'done' | 'notReached' | 'anotherAccount' | 'deviceKept';

export type LocalLogbook =
  | {
      readonly wired: true;
      /**
       * **Claims the phone's logbook for the account that has just signed in** (#115), under the
       * engine's lock — `cloud/claim.ts`'s `claimLogbook` in `'signIn'` mode, which says what each
       * outcome means. A guest's logbook resolves `adopted` with **how many dives** were flagged —
       * deliberately a subset of what was flagged, not a total: cards, gear, place versions and
       * profiles are adopted too and are not counted, sites and centres are not adopted at all (#28), and §7.4's
       * sentence is "4 dives from this phone were added to your logbook". A diver counts dives, and
       * a number that quietly included a card would make that sentence false about the only thing
       * it names. `0` is an ordinary answer: a fresh phone has nothing to adopt, and the app then
       * says nothing.
       */
      readonly claim: (account: SessionAccount) => Promise<ClaimOutcome>;
      /**
       * Erases this device's logbook, **or refuses because the server has not seen all of
       * it** — see this module's docblock for the rule and why it is a check rather than a
       * promise. Rejects only when the erase itself could not run, in which case the session
       * is deliberately not ended either.
       */
      readonly wipe: () => Promise<WipeOutcome>;
      /**
       * §7.4's **start over**: sends what this device still owes, has the server delete the account's
       * logbook, and only then erases the device. **Nothing is deleted until the account has answered**
       * (#194). **`account` is the one the diver was asked about.** Rejects only when this device could
       * not be cleared, with the account already empty.
       */
      readonly startOver: (account: SessionAccount) => Promise<StartOverResult>;
      /**
       * The erase with no gate on it, for the caller whose rows are already gone from the server —
       * `deleteAccount` (cloud/auth.ts) — and, since #115, for the account screen's way out of a
       * refused sign-in, whose diver has been told what it loses. **The first names the account**, and
       * then a logbook that is another's stays: its rows are not the ones that went. Rejects if the
       * erase could not run.
       */
      readonly erase: (accountId?: string) => Promise<void>;
    }
  | { readonly wired: false };

/** What the seam needs from the rest of the app: a database, and a backend if there is one. */
export interface LocalLogbookDeps {
  readonly db: Db;
  /**
   * The backend, asked for at the moment it is needed, or `null` when this build has none
   * (supabase.ts). Sign-out is then unreachable through the app, and the wipe still runs its
   * check rather than assuming so.
   *
   * **A function rather than the client itself**, so that building this object reads nothing.
   * `cloud` is a module constant and the value could not change — but a module-scope *read* of
   * another module's constant ties this one's evaluation to that one's, which is the coupling
   * this file's last paragraph promises there isn't. It showed up immediately: a screen test
   * that stubs `cloud` behind a getter had `localLogbook` evaluate first and read `undefined`.
   */
  readonly client: () => SupabaseClient | null;
  /**
   * Runs the wipe with §7.5's engine held (`cloud/syncEngine.ts`'s `runExclusive`), so that no
   * sync cycle can run inside it.
   *
   * **This became load-bearing the moment anything triggered a cycle at all** (M2h). Until
   * then `wipe` was the only caller of `pushPendingRows` in the running app and there was
   * nothing to overlap it. Now four triggers can fire while a diver is signing out, and the
   * one that lands between the erase and `auth.signOut()` **pulls the whole logbook back onto
   * a device that is being signed out** — §7.4's "the only way a second account could ever see
   * them", produced by the feature that was supposed to keep the logbook safe.
   *
   * Injected rather than imported so the rule is visible in the type: a `wipe` built without
   * it does not compile, which is what stops the next caller of `createLocalLogbook` quietly
   * getting an unprotected one.
   */
  readonly exclusive: <T>(work: () => Promise<T>) => Promise<T>;
}

/**
 * Builds the seam over one database and one backend.
 *
 * Exported so the rules below can be executed against a real (in-memory) database and a fake
 * server, which is the only way any of this is checked at all: nobody here has credentials for
 * the owner's project and **no round trip has ever been performed from this repository**.
 */
export function createLocalLogbook(deps: LocalLogbookDeps): LocalLogbook {
  /** §7.4's erase, `cloud/claim.ts`'s since #115 — every table it names, with no decision in it. */
  const eraseEverything = (): Promise<void> => eraseLocalLogbook(deps.db);

  /**
   * Whose account the push before an erase is for (#186): the one the logbook belongs to, and not
   * whoever is signed in. If that is another account by now, nothing goes up, the rows stay flagged and
   * the count below refuses the erase. A logbook nobody has claimed yet, because the sign-in's claim
   * failed and no cycle has run since, goes to the session, as a cycle would send it. Only a sign-out
   * finds one: start over has named its account by then (`claimToStartOver`).
   */
  const pushesFor = async (client: SupabaseClient): Promise<string | null> => {
    const owner = await getLogbookOwner(deps.db);
    if (owner !== null) return owner.id;
    const { data } = await client.auth.getSession();
    return data.session?.user.id ?? null;
  };

  /**
   * **Push, then look** — what §7.4 gates an erase with, shared by sign-out and by start over because it
   * is one rule: how many rows the server has not got once a push has been tried.
   *
   * The push is attempted and its failure is *ignored on purpose* — not swallowed, ignored,
   * and the difference is that nothing is decided by it. What decides is the count that
   * follows, read from the flags themselves: a push that threw leaves them set and the caller
   * refuses; a push that was never possible (no backend, no signal) leaves them set and the
   * caller refuses; a device with nothing pending answers zero however the push went, and there
   * is nothing to lose. That is why a failed push is not an error here — treating it as one
   * would refuse an erase that is provably safe.
   *
   * **Nothing is deleted before the count is taken**, which is the ordering that makes the
   * rule mean anything: the check is only a check while there is still something to refuse.
   */
  const pushThenCount = async (own: () => Promise<AccountClient | null>): Promise<number> => {
    try {
      const client = await own();
      if (client !== null) {
        await pushPendingRows(deps.db, client);
        await sendQueuedSuggestions(deps.db, client);
        // Its outcome is not counted: a report waiting never holds a sign-out (#57), and it never throws.
        await sendQueuedReports(deps.db, client);
      }
    } catch {
      // Deliberately not reported: the count below is what decides, and it is unaffected
      // by why the push did not happen.
    }
    return countUnsyncedRows(deps.db);
  };

  return {
    wired: true,

    /**
     * §7.4's adoption, and #115's claim around it — `cloud/claim.ts` has the rule. Held under the
     * engine's lock for `wipe`'s reason: a cycle landing between the look and the erase would push or
     * pull against a logbook this call is about to replace. `auth.ts` turns a rejection here into
     * saying nothing (§7.4: the adoption is a statement, not a gate); the next cycle claims again.
     */
    claim: (account) => deps.exclusive(() => claimLogbook(deps.db, account, 'signIn')),

    /**
     * §7.4's sign-out erase, gated on the rule this module's docblock states — `pushThenCount` above is
     * that rule and carries its reasoning.
     */
    wipe: () =>
      // Held for the whole of it — push, count and erase — rather than around the erase alone.
      // A cycle overlapping the *push* is the double-push `syncEngine.ts` exists to prevent,
      // and one overlapping the *count* would have the gate read flags a concurrent push was
      // in the middle of clearing. See `LocalLogbookDeps.exclusive`.
      deps.exclusive(async () => {
        const pending = await pushThenCount(async () => {
          const client = deps.client();
          if (client === null) return null;
          const accountId = await pushesFor(client);
          return accountId === null ? null : accountClient(client, accountId);
        });
        if (pending > 0) return { done: false, pending };
        await eraseEverything();
        // The username and the name are the account's (#147): a sign-out takes them, as it takes the
        // standing. A name given here and not yet sent goes too, as a queued report does. *Start over*
        // keeps them: the account keeps them, so this phone shows them still.
        await forgetProfileNames(deps.db);
        return { done: true };
      }),

    /**
     * **§7.4's start over, and the order of its steps is the whole design: push, count, delete in the
     * account, erase.** Until the server has answered, nothing is deleted (#194).
     *
     * **The account's rows are the server's to delete** (`start_over`, file 4), and it leaves tombstones,
     * which is what carries the deletion to a device that was not there (§7.4). Until #194 this device
     * wrote them, for the rows it held. A dive it had not downloaded, or that another device had sent
     * since, stayed in the account and came back with the next sync, after the diver had read that the
     * account was empty.
     *
     * **So it needs the account to answer, and it never waits for one** (the owner's call). A start over
     * kept for the next sync would run whenever that sync happened, and delete what the diver had logged
     * on another device in the meantime: half a year of dives, on a phone left in a drawer.
     *
     * **What this device still owes goes up first, and the gate is `wipe`'s own.** The dives in it are
     * deleted a moment later, but a site made on the boat belongs to the community (§5) and is nowhere
     * else. Sent before rather than after, a push that fails finds nothing deleted yet.
     *
     * **The gate is asked again before the erase.** A save does not wait for the engine's lock, so a dive
     * can be written while the server answers, and the erase is a hard delete. So the dive is sent first,
     * and the next sync brings it back. If it cannot be sent, the device keeps everything and the diver
     * reads that it was not cleared (`deviceKept`).
     *
     * **`dives_before` goes as soon as the account has answered**, not only with the erase: it counts into
     * the logbook that is gone by then (§2.5), and no sync would ever clear it on a device that was kept.
     *
     * **A database that fails before the account is asked is `notReached` too**, since nothing was deleted.
     * Only a failure after the answer rejects, and then the account really is empty.
     *
     * **That sync is asked for however this ended.** `runExclusive` has dropped the save timer and the
     * retry ladder, and an emptied device has no places until it downloads them again.
     *
     * **It does not touch the session**, because §7.4's table says the account survives. The account's
     * `profiles` row stays, and nothing in §7 pushes or pulls it (`SYNCED_TABLES`, cloud/sync.ts).
     */
    startOver: (account) =>
      deps.exclusive(async () => {
        try {
          const client = deps.client();
          if (client === null) return 'notReached';
          const own = accountClient(client, account.id);
          const refused = () => (own.lost() ? 'anotherAccount' : 'notReached');
          try {
            // Asked under the lock, where no claim can change the answer. The platform's question does not
            // stop the app on a phone, so a mail's link can have signed somebody else in below it. A logbook
            // nobody has claimed is put down to the account that was asked before any of it is sent (#189).
            if (!(await claimToStartOver(deps.db, account))) return 'anotherAccount';
            if ((await pushThenCount(async () => own)) > 0) return refused();
            await startOverInAccount(own);
          } catch {
            return refused();
          }

          await forgetDivesBefore(deps.db);
          if ((await countUnsyncedRows(deps.db)) > 0 && (await pushThenCount(async () => own)) > 0) return 'deviceKept';
          await eraseEverything();
          return 'done';
        } finally {
          announceLocalWrite();
        }
      }),

    /**
     * **The erase with the gate taken off, for the one act where the gate would be wrong.**
     *
     * `deleteAccount` (cloud/auth.ts) calls this after `delete_account` has returned. Every
     * argument the gate rests on has been inverted by that call:
     *
     * · **There is nothing to push to.** The rows the push would send belong to a `user_id`
     *   that no longer exists, and the JWT in hand outlives the account only until it expires.
     *   The push would fail; the count would then be non-zero; the erase would refuse — and a
     *   deleted account would leave a full logbook sitting on the phone, which is the one
     *   outcome §7.4 calls "the only way a second account could ever see them".
     * · **The promise the gate protects is not being made.** Sign-out's dialog says the logbook
     *   comes back on the next sign-in, and the gate is what makes that true. Deletion's dialog
     *   says the opposite, out loud: there is no next sign-in.
     * · **Pushing first would be worse than useless.** It would upload a diver's whole logbook
     *   to a server that has already destroyed it, on the one screen where a delay stands in
     *   front of an act with no way back.
     *
     * It is not a shortcut around the rule; it is the rule not applying. Kept as its own name
     * rather than as a flag on `wipe`, so a caller cannot reach the ungated erase by passing an
     * argument and no caller can acquire it by accident.
     */
    erase: (accountId) =>
      deps.exclusive(async () => {
        const owner = await getLogbookOwner(deps.db);
        if (accountId !== undefined && owner !== null && owner.id !== accountId) return;
        await eraseEverything();
      }),
  };
}

/**
 * The app's one local-logbook seam.
 *
 * A module-scope constant for `cloud`'s own reason (supabase.ts, "Why a module-scope
 * constant"): there is nothing to memoise wrongly and no second instance reachable. It reads
 * `cloud` and `db`, both of which are themselves module constants, and does nothing else —
 * building this object opens nothing, reads no row and starts nothing, so the sign-in surface
 * can go on importing it unconditionally while §1's "the app is fully usable without an
 * account" stays true.
 */
export const localLogbook: LocalLogbook = createLocalLogbook({
  db,
  client: () => (cloud.configured ? cloud.client : null),
  // Read inside the call for `client`'s reason above: a module-scope read of another module's
  // constant would tie this file's evaluation to that one's.
  exclusive: (work) => syncEngine.runExclusive(work),
});

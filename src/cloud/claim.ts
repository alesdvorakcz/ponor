import type { Session } from '@supabase/supabase-js';

import { wipeDiveCenters, wipeDiveSites, wipeUnsharedPlaces } from '../db/catalogue';
import { adoptCertifications, wipeCertifications } from '../db/certifications';
import { adoptDiveSamples, wipeDiveSamples } from '../db/diveSamples';
import { hasSyncedRow, type PushableTable } from '../db/dirty';
import { adoptDives, wipeDives } from '../db/dives';
import { adoptGearItems, wipeGearItems } from '../db/gearItems';
import { adoptPlaceVersions, wipePlaceVersions } from '../db/placeVersions';
import { wipeDiveRegions } from '../db/regions';
import { forgetDivesBefore, forgetProfileNames, forgetSuspended, forgetTrusted } from '../db/settings';
import { certifications, diveSamples, dives, gearItems, placeVersions } from '../db/schema';
import { wipeQueuedReports } from '../db/reportQueue';
import { wipeQueuedSuggestions } from '../db/suggestionQueue';
import {
  forgetLastPulledAt,
  getLogbookOwner,
  hasAccountDownload,
  recordLogbookOwner,
  type LogbookOwner,
} from '../db/syncState';
import type { Db } from '../db/types';
import { logbookChanged } from '../db/importNotice';
import { forgetReviewReports } from './reviewReports';
import { countUnsyncedRows } from './sync';

/**
 * **Whose logbook the phone keeps, and what an account arriving does about it** (#115).
 *
 * A sign-in can end without *Sign out*: when the server refuses to renew it (an account deleted on
 * another device, for one), supabase-js removes the session and the app looks signed out — and
 * nothing is erased, rightly, because the logbook may hold dives that were never sent. Until #115
 * the phone did not know whose that logbook was, so whoever signed in next got it wrong: another
 * account saw the dives and nothing synced, and the same account had every row marked unsent and
 * pushed an old copy over a newer edit made on another device.
 *
 * So the phone keeps the account's id and address in `sync_state` (`db/syncState.ts`), and every
 * account that arrives — at a sign-in (`localLogbook.claim`, `cloud/auth.ts`) and at the start of
 * every sync cycle (`cloud/syncEngine.ts`) — is compared with it, under the engine's lock:
 *
 * - **The same account** carries on. Nothing is marked; what was really unsent is still flagged.
 * - **Nobody's yet** — a guest's logbook. A sign-in adopts it, as §7.4 always has (every row
 *   flagged, the dives counted for the sentence). A cycle only records the owner: a guest's own
 *   rows are flagged already, and the one way a cycle meets an unclaimed logbook is a sign-in that
 *   has not finished claiming it, or a phone an older build kept (below).
 * - **Another account**, with everything sent: the first logbook is in its account, so the phone
 *   erases it — sign-out's erase, watermark included, so the new account's first pull is a full
 *   one — and the new account's downloads.
 * - **Another account**, with something unsent: refused, and nothing is touched. What to do about
 *   the session is the caller's (`cloud/auth.ts` signs it out again; so does the engine).
 *
 * **A phone an older build kept for an account it did not name** holds no owner, and rows that came
 * through an account — a watermark, or a personal row the server has seen (`keptForAnAccount`). It
 * is claimed by the first account that shows up — the session it next syncs with, or the next
 * sign-in — and nothing is marked, because a pulled row is that account's already. The account that
 * shows up is almost always the one that pulled: a phone signed in when the update arrives names
 * its account at its first cycle (the owner's call on PR #128).
 *
 * **What a cycle that beats the sign-in costs.** A sign-in claims under the engine's lock as soon
 * as its session is saved, and the trigger that answers a session's arrival runs after React has
 * rendered it, so in practice the sign-in's claim is first. A retry or a foreground landing in
 * between would claim in `'cycle'` mode instead, and then the sign-in sees `same`: the rows are
 * right either way — a guest's are flagged already, and an erase is an erase — and what is lost is
 * how many dives were adopted (review of PR #128, kept as it is). An erase is said by the cycle
 * itself since #173 (`sayReplaced`, cloud/syncEngine.ts), but for one that beats a link's own claim.
 */

/** The account a session belongs to: its user id, and the address it reports. */
export type SessionAccount = LogbookOwner;

/** The account a session belongs to, as the claim compares it — a blank address is none. */
export function sessionAccount(session: Pick<Session, 'user'>): SessionAccount {
  const email = session.user.email;
  return { id: session.user.id, email: typeof email === 'string' && email.trim() !== '' ? email.trim() : null };
}

/**
 * Whether a phone that names no owner keeps a logbook that came through an account, rather than a
 * guest's. A download says so (`hasAccountDownload`), and so does any personal row the server has
 * seen: a guest's dives, cards, gear, place versions (#55) and profiles are flagged from the moment they are written, so a
 * clean one was pulled, or pushed. The second still answers when the watermark is gone —
 * `forgetPull` forgets it when the server refuses a stored position (#76), and a session that lapsed
 * on an older build before the next pull finished would leave exactly that: an account's rows, no
 * watermark and no owner. Adopting those would mark every one of them, and push an old copy over
 * a newer edit, or — for another account — a push the server refuses for good (review of PR #128).
 * Not the catalogue: a guest's download writes clean sites and centres too.
 */
const PERSONAL_TABLES: readonly PushableTable[] = [dives, certifications, gearItems, placeVersions, diveSamples];

async function keptForAnAccount(db: Db): Promise<boolean> {
  if (await hasAccountDownload(db)) return true;
  for (const table of PERSONAL_TABLES) {
    if (await hasSyncedRow(db, table)) return true;
  }
  return false;
}

/** Who is asking: a sign-in adopts a guest's logbook, a sync cycle does not. See the docblock. */
export type ClaimMode = 'signIn' | 'cycle';

export type ClaimOutcome =
  /** The phone's logbook was this account's already — or an unnamed one is now. */
  | { readonly kind: 'same' }
  /** A guest's logbook, adopted at a sign-in; `dives` is §7.4's count. */
  | { readonly kind: 'adopted'; readonly dives: number }
  /** Another account's logbook, everything in it sent, erased from this phone. */
  | { readonly kind: 'replaced'; readonly previous: LogbookOwner }
  /** Another account's logbook with rows it has not sent: nothing was touched. */
  | { readonly kind: 'refused'; readonly previous: LogbookOwner; readonly pending: number };

/**
 * **The erase itself: every table §7.4 names, in one place, with no decision in it.**
 *
 * Extracted in M3j because three acts end with it — sign-out, start over and account deletion —
 * and moved here from `cloud/localLogbook.ts` in #115, because a fourth caller now needs it: the
 * claim, when another account arrives at a logbook that is all in its own account, and the
 * engine, which cannot import `localLogbook` (that module imports the engine). What differs
 * between the callers is entirely *what has to be true before it runs*, and that is where each
 * keeps its own argument; a second copy of this list is a table that one act erases and another
 * leaves on a phone, which is §4.1's defining defect on the one operation that destroys a logbook.
 *
 * §7.4's own account of what "the local logbook" is: "everything that came from an account goes,
 * everything the diver set on this device stays" — `settings` survives except `dives_before` and
 * the standing, and `cloud/localLogbook.ts`'s docblock carries the reasoning for each table. The
 * owner (#115) goes with the rest of `sync_state`: an erased phone is nobody's.
 *
 * **The whole logbook or none of it** (#214). It is some fifteen statements, and one can fail, or the app
 * can be closed between two. Run one by one, that left a phone with no dives and a watermark that said it
 * had them all, so no sync brought them back; or with rows and no owner, which the next account to sign in
 * took for its own. So it is one transaction, and a caller finds a failed erase as if it had not been asked
 * for. The drivers this app runs on are synchronous, and so is every function in it: one that returned a
 * promise would run after the commit, and its failure would undo nothing.
 *
 * **The community's places go after it, on their own.** They are most of the rows, and until a transaction
 * ends SQLite keeps the old copy of the pages it changes in a file beside the database. In Safari that file
 * grows only as far as was asked for ahead (`db/makeRoom.web.ts`). Measured with the catalogue in the same
 * transaction: today's went through, and five times as many places stood still for 30 s and failed, the
 * rollback too. A table at a time, the same rows took 0.2 s. If this part fails, the erase has still
 * happened: what is left is what every device downloads, and with both watermarks gone the next download
 * writes all of it again. A place that is not public does not wait for it (`wipeUnsharedPlaces`).
 *
 * **One failure is not undone until the app is loaded again**: a browser's delete that runs out of time
 * takes the rollback with it, and the transaction stays open. Seen in WebKit with 17,250 dives of 1,000
 * characters of notes each (review of PR #215); 4,000 of them, each with a profile, took 0.1 s. After a
 * reload the whole logbook is back, without anything logged in between.
 *
 * **And what an import or an export left on the Dives list goes with it** (`logbookChanged`,
 * db/importNotice.ts; #163, review of PR #201; #216): it was about this logbook, and one still on its way
 * leaves nothing afterwards. Here, the one place a logbook is erased, so every act that erases one says it — a
 * sign-out, a start over, a deletion, the way out of #115, and a claim that replaces another account's
 * logbook, whose sign-in notice then says the logbook was removed — and none can forget to. Said once
 * the logbook has gone: after an erase that failed, the notice is still about the logbook that is here.
 *
 * **The username and the name go too** (#147), one still waiting to be sent included: who the diver is to
 * others is the account's, and left behind it would be exported by a guest and sent for whoever signs in
 * next. `keepNames` is a start over's alone, whose account goes on and keeps both.
 */
export async function eraseLocalLogbook(db: Db, { keepNames = false }: { keepNames?: boolean } = {}): Promise<void> {
  await db.transaction((tx) => {
    wipeDives(tx);
    wipeCertifications(tx);
    wipeGearItems(tx);
    wipePlaceVersions(tx);
    wipeDiveSamples(tx);
    wipeUnsharedPlaces(tx);
    forgetLastPulledAt(tx);
    forgetDivesBefore(tx);
    forgetTrusted(tx);
    forgetSuspended(tx);
    if (!keepNames) forgetProfileNames(tx);
    // Empty by now for the gated acts (the gate sends it first); the ungated ones take it as it is.
    wipeQueuedSuggestions(tx);
    wipeQueuedReports(tx);
  });
  logbookChanged();
  forgetReviewReports();
  try {
    wipeDiveSites(db);
    wipeDiveCenters(db);
    wipeDiveRegions(db);
  } catch {
    // Not reported: the logbook is gone, which is what was asked for. See above for what is left.
  }
}

/**
 * §7.4's adoption, table by table, resolving with how many **dives** it flagged.
 *
 * **Dives first, and the order is the whole of the error handling here.** There is no transaction: the
 * drivers this app runs on are synchronous and these writers are not, unlike the erase's above, so a
 * `db.transaction` would commit before their awaits had run — worse than none. What is
 * left is ordering, chosen so that the rows a failure could strand are the ones that matter least:
 * dives are flagged before anything else can throw, and a certification, a gear item or a place
 * version (#55) that misses adoption is a card, a piece of kit or a note on a place, not a logbook. Not the catalogue (#28): a guest's own places
 * are already the dirty ones, and every clean row there is the community's — `db/catalogue.ts` has
 * the whole of why.
 */
async function adoptGuestLogbook(db: Db): Promise<number> {
  const dives = await adoptDives(db);
  await adoptCertifications(db);
  await adoptGearItems(db);
  await adoptPlaceVersions(db);
  await adoptDiveSamples(db);
  return dives;
}

/**
 * Compares the account that has arrived with the one the phone's logbook belongs to, and does what
 * the module docblock says. **Run it under the sync engine's lock** — `localLogbook.claim` and the
 * engine's cycle both do — so no push or pull can land between the look and the erase.
 *
 * **The count is read from the flags, never believed** (§7.4's sign-out gate, the same function):
 * a refusal rests on rows SQLite still holds as unsent, queued suggestions included.
 */
export async function claimLogbook(db: Db, account: SessionAccount, mode: ClaimMode): Promise<ClaimOutcome> {
  const owner = await getLogbookOwner(db);

  if (owner !== null && owner.id === account.id) {
    // A changed address is the session's to report; one it does not report is not a change.
    if (account.email !== null && account.email !== owner.email) await recordLogbookOwner(db, account);
    return { kind: 'same' };
  }

  if (owner === null) {
    if (mode === 'signIn' && !(await keptForAnAccount(db))) {
      const dives = await adoptGuestLogbook(db);
      await recordLogbookOwner(db, account);
      return { kind: 'adopted', dives };
    }
    await recordLogbookOwner(db, account);
    return { kind: 'same' };
  }

  const pending = await countUnsyncedRows(db);
  if (pending > 0) return { kind: 'refused', previous: owner, pending };
  await eraseLocalLogbook(db);
  await recordLogbookOwner(db, account);
  return { kind: 'replaced', previous: owner };
}

/**
 * Whether the phone's logbook is `account`'s to start over (#189), and from here on it is: **one nobody
 * has claimed is put down to the account the diver was asked about**. What it still owes is sent before
 * anything is deleted, and if that stops half way, the rest would otherwise be nobody's, and the next
 * account to sign in would adopt it at its claim. Another account's is left as it is, and no row is touched either way. Under the engine's lock, as
 * `claimLogbook`.
 */
export async function claimToStartOver(db: Db, account: SessionAccount): Promise<boolean> {
  const owner = await getLogbookOwner(db);
  if (owner === null) await recordLogbookOwner(db, account);
  return owner === null || owner.id === account.id;
}

import { eq, inArray } from 'drizzle-orm';
import { readAll } from './readAll';
import { syncState } from './schema';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';

/**
 * What `sync_state` *means* — the one reader and the one writer of §7's pull watermark, and
 * the coercion contract for what a missing or unreadable row degrades to.
 *
 * This is `db/settings.ts`'s job for a different table, and it is written as a separate
 * module for the reason §4.1 gives that one: "a second key/value path is the defect this
 * table exists to name". `settings` is the diver's preferences, keyed by text and coerced on
 * the way out; this is protocol state with one meaning, one type and one row. Mixing them
 * would put the watermark within reach of anything that clears, exports or resets a
 * preference, and would make `last_pulled_at` a string that has to be told apart from
 * `dives_before` and `units` at the point of reading.
 *
 * ── The value ─────────────────────────────────────────────────────────────────────────────
 *
 * **It is the server's clock and never this phone's** (§7.3: "`last_pulled_at` comes from the
 * server's response, never the phone's clock — divers change time zones constantly"). Nothing
 * in this module produces a timestamp. There is no `new Date()` here and there must not be
 * one: a watermark invented locally on a phone whose clock runs fast skips every row the
 * server changed in between, on that device, permanently and silently.
 *
 * **A stored value is opaque.** It is handed back to `pull_changes` exactly as it arrived and
 * is never parsed, compared, or rendered. The one thing this module knows about it is that
 * §7.2 makes the whole protocol a *string* comparison in the client's own ISO-Z spelling
 * (M2a) — which is a fact about the server's rendering, not about anything happening here.
 *
 * **An obligation on whoever writes sign-out** (§7.4: "signing out wipes the local logbook"),
 * written here because it is invisible from there: **this row has to go with it.** A watermark
 * left behind belongs to the account that left, and the next account's first pull would start
 * from a moment it has never seen — so every row changed before it is skipped, on that device,
 * for ever. Losing the watermark costs one full pull; keeping somebody else's costs the
 * logbook. M2d wrote that as a sentence because there was no sign-out path to attach it to;
 * `forgetLastPulledAt` at the bottom of this file is that sentence with a caller
 * (`cloud/localLogbook.ts`) and a test.
 *
 * ── Two watermarks, and they never meet (#28) ─────────────────────────────────────────────
 *
 * Since #28 a guest — a phone with no account — downloads the community catalogue through
 * `pull_catalogue`, and that download keeps **a watermark of its own**, in a second row. If it
 * moved the account's, a guest who downloaded the catalogue at 10:00 and then signed in would ask
 * `pull_changes` for "everything since 10:00", and every dive of that account older than that
 * would be skipped on this device, for ever — the hole the paragraph above describes, reached
 * from the other side. So each watermark is read and written by its own name, and the account's
 * first pull after a sign-in is a full one whatever the guest's says. Sign-out forgets both.
 *
 * ── The position of an unfinished download (#76) ──────────────────────────────────────────
 *
 * A pull comes in pages, so it can stop half way: the signal goes, the app is closed. Beside each
 * watermark its row keeps the **position** — where the next page starts, in the server's own words,
 * opaque here as the watermark is. While it is there, the next pull carries on from it. Recording
 * the watermark clears it in the same statement, so the two can never both be current: a position
 * left behind would send the next pull back to a place the watermark has already passed.
 *
 * ── A row with neither (#141) ─────────────────────────────────────────────────────────────
 *
 * The account's row is written before the first row of its first download is, so on this table **no row
 * and an empty row are two facts**: nothing of the account has come down, or some of it may have. Only
 * `accountDownload` asks which. Every other reader takes both for *never pulled*, which they are.
 */

/**
 * Each row's key. `sync_state` holds **one row per watermark**, and these are what make that true
 * at runtime: each writer upserts on its own key, so a second pull updates rather than inserts,
 * and each reader asks for its row by name rather than taking whatever row comes first. A table
 * with an unconstrained id and a reader that took `rows.at(0)` would answer differently depending
 * on SQLite's storage order — and since #28 there IS a second row, so that reader would hand the
 * account's pull the guest's watermark.
 */
const SYNC_STATE_ROW = 'sync_state';
const GUEST_CATALOGUE_ROW = 'guest_catalogue';
/**
 * Whose logbook the phone keeps (#115) — a row of its own rather than two more columns read off the
 * account's watermark row. `forgetPull` deleted that row then, and an owner forgotten there would have
 * made the next sign-in read a kept logbook as a guest's. Since #141 it empties the row, and that the
 * row is there at all says a download has begun (`accountDownload`), which an owner in it would blur.
 */
const ACCOUNT_ROW = 'account';

function watermarkQuery(db: Db, key: string) {
  return db.select().from(syncState).where(eq(syncState.id, key));
}

/** A stored string, or null for "nothing here" — a blank one is nothing too. */
function storedString(rows: unknown[], key: 'lastPulledAt' | 'position' | 'userId' | 'email'): string | null {
  const row = Array.isArray(rows) ? rows.at(0) : undefined;
  const value =
    row !== null && typeof row === 'object' ? (row as Partial<Record<typeof key, unknown>>)[key] : undefined;
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The account's row as a builder, for `useLiveQuery` — the shape `db/settings.ts`'s readers take. */
export function lastPulledAtQuery(db: Db) {
  return watermarkQuery(db, SYNC_STATE_ROW);
}

/**
 * The watermark to hand the next `pull_changes`, or `null` for "pull everything".
 *
 * **What a missing or nonsense row degrades to, and why it is not a throw.** `db/settings.ts`
 * draws a line between the two answers, and this value falls on `readUnitSystem`'s side
 * rather than `getDivesBefore`'s: a lost watermark costs a full pull, which §7 makes free
 * because "the upsert is idempotent", and the device ends up with exactly the same rows. A
 * *wrong* watermark is the dangerous one — one that is too new skips rows for ever — and the
 * way to be wrong is to invent a value, which is precisely what a fallback other than null
 * would do. So: absent row, non-string value, or empty string all read as **never pulled**,
 * and the device re-reads the world once. Nothing about that is worth failing a diver's
 * screen over, which is why this never throws.
 *
 * `rows` is `unknown[]` rather than this query's real return type, because `useLiveQuery`'s
 * `.data` is typed that loosely — the same reason `db/settings.ts`'s readers take it.
 */
export function readLastPulledAt(rows: unknown[]): string | null {
  return storedString(rows, 'lastPulledAt')?.trim() ?? null;
}

/** The awaited form of the read above — one row, one meaning, one degrade rule. */
export async function getLastPulledAt(db: Db): Promise<string | null> {
  return readLastPulledAt(await lastPulledAtQuery(db));
}

/**
 * Records the watermark a pull returned.
 *
 * **Takes the server's string and stores it unread**, surrounding whitespace apart — which is
 * trimmed only so that "the server sent nothing" is a question this function can answer. It
 * does not validate what is left, because
 * nothing here can: the only authority on what a watermark means is the server that issued
 * it, and a client that rejected a spelling it did not recognise would stop syncing rather
 * than lose an hour of overlap. It does refuse an empty one, because an empty string and "no
 * watermark" are the same fact and storing the first would be a second way to say the second
 * — `readLastPulledAt` would have to know both, which is exactly the "two ways to say one
 * thing" §6 rejects for a nullable `tanks`.
 *
 * **A push must never call this** (M2c's README says the same thing about a search):
 * `push_changes` deliberately returns no watermark, and `search_sites` returns a filtered
 * subset — advancing the watermark on either would step it past rows the device has not
 * seen, which the next pull then skips for ever.
 */
export async function recordPull(db: Db, serverTimestamp: string): Promise<void> {
  await writeWatermark(db, SYNC_STATE_ROW, 'recordPull', serverTimestamp);
}

/**
 * The guest download's watermark (#28) — `getLastPulledAt`'s rules, its own row. Read only by
 * `pullCatalogue` (`cloud/sync.ts`); nothing signed in ever asks for it.
 */
export async function getGuestCatalogueWatermark(db: Db): Promise<string | null> {
  return readLastPulledAt(await watermarkQuery(db, GUEST_CATALOGUE_ROW));
}

/**
 * Records the watermark a guest's `pull_catalogue` returned (#28) — `recordPull`'s rules, its own
 * row, so it can never become the account's.
 */
export async function recordGuestCataloguePull(db: Db, serverTimestamp: string): Promise<void> {
  await writeWatermark(db, GUEST_CATALOGUE_ROW, 'recordGuestCataloguePull', serverTimestamp);
}

/**
 * Where the account's unfinished download got to (#76), or `null` for none. Read only by
 * `pullChanges` (`cloud/sync.ts`).
 */
export async function getPullPosition(db: Db): Promise<string | null> {
  return storedString(await watermarkQuery(db, SYNC_STATE_ROW), 'position');
}

/**
 * Records where the next page of the account's download starts. The watermark is left alone: it is the last **finished** pull's, and this one has not finished.
 */
export async function recordPullPosition(db: Db, position: string): Promise<void> {
  await writePosition(db, SYNC_STATE_ROW, position);
}

/**
 * Records that the account's first download has begun (#141), before the first of its rows is written: the
 * row with neither a watermark nor a position. The two say where a download got to, and nothing did until
 * the end of its first page, so an app closed while that page was being written left dives of the account
 * behind and no sign that they were not all. Leaves a row that is there as it is.
 */
export async function recordPullBegun(db: Db): Promise<void> {
  await db.insert(syncState).values({ id: SYNC_STATE_ROW }).onConflictDoNothing();
}

/** How much of an account's logbook has come down to this device (#141). */
export type AccountDownload =
  /** Nothing yet: whatever is here was made here. A guest's device is this one. */
  | 'none'
  /** A first download has begun and not ended, so there may be dives this device does not know of. */
  | 'part'
  /** A download has ended. One part way since then changes nothing: the logbook is as old as that one. */
  | 'whole';

/**
 * What an export asks before it reads, and again after (`db/exportSource.ts`). Through `readAll`, since in
 * a browser it is asked exactly while pages are being written. A download that `forgetPull` sent back to
 * the start is `part` until it ends, though the logbook was whole: the device cannot tell it from the
 * other account's that `forgetPull` allows for.
 */
export async function accountDownload(db: Db): Promise<AccountDownload> {
  const rows = await readAll(lastPulledAtQuery(db));
  if (readLastPulledAt(rows) !== null) return 'whole';
  return rows.length > 0 ? 'part' : 'none';
}

/**
 * Forgets the account's watermark and position together, so that the next pull is a full one. For a
 * position the server refused (#76, `cloud/sync.ts`): it may be another account's, and then so is
 * the watermark beside it.
 *
 * Empties the row and leaves it (#141): what had landed is still here, so until a download ends this
 * device holds a part. Deleted, the row said nothing had come, and an export took the part for a whole.
 */
export async function forgetPull(db: Db): Promise<void> {
  await db.update(syncState).set({ lastPulledAt: null, position: null }).where(eq(syncState.id, SYNC_STATE_ROW));
}

/**
 * Whether this phone has downloaded as an account at all: a finished pull's watermark, or a position
 * of one under way. Read by the claim (`cloud/claim.ts`, #115) to tell a guest's logbook from one an
 * installed build pulled for an account before the owner was kept — the only phones whose owner
 * the claim has to infer.
 */
export async function hasAccountDownload(db: Db): Promise<boolean> {
  const rows = await watermarkQuery(db, SYNC_STATE_ROW);
  return storedString(rows, 'lastPulledAt') !== null || storedString(rows, 'position') !== null;
}

/** The account a phone's logbook belongs to (#115): its user id, and the address its session gave. */
export interface LogbookOwner {
  readonly id: string;
  readonly email: string | null;
}

/** The owner's row as a builder, for `useLiveQuery` — the account screen names a kept logbook. */
export function logbookOwnerQuery(db: Db) {
  return watermarkQuery(db, ACCOUNT_ROW);
}

/**
 * **Whose logbook this phone keeps, or `null` for nobody's** (#115) — a guest's logbook, an empty
 * phone, or one an installed build kept before the owner was stored. Degrades like the watermark:
 * an unreadable row is nobody's, and the claim then treats the logbook as a guest's or infers its
 * owner, never as somebody else's — a refusal the diver could do nothing about would be the
 * worse wrong answer. Never throws.
 */
export function readLogbookOwner(rows: unknown[]): LogbookOwner | null {
  const id = storedString(rows, 'userId');
  if (id === null) return null;
  return { id, email: storedString(rows, 'email')?.trim() ?? null };
}

/** The awaited form of the read above. */
export async function getLogbookOwner(db: Db): Promise<LogbookOwner | null> {
  return readLogbookOwner(await logbookOwnerQuery(db));
}

/**
 * Records the account a phone's logbook now belongs to — written by the claim alone
 * (`cloud/claim.ts`), and forgotten by every erase with the rest of this table. Refuses an account
 * with no id, `recordPull`'s reason: a blank id and "nobody" are one fact, and storing the first
 * would be a second way to say the second.
 */
export async function recordLogbookOwner(db: Db, owner: LogbookOwner): Promise<void> {
  const id = owner.id.trim();
  if (id === '') throw new Error('recordLogbookOwner: an account with no id; refusing to store one');
  const email = owner.email?.trim() || null;
  await db
    .insert(syncState)
    .values({ id: ACCOUNT_ROW, userId: id, email })
    .onConflictDoUpdate({ target: syncState.id, set: { userId: id, email } });
}

/** `getPullPosition` for a guest's catalogue download — its own row. */
export async function getGuestCataloguePosition(db: Db): Promise<string | null> {
  return storedString(await watermarkQuery(db, GUEST_CATALOGUE_ROW), 'position');
}

/** `recordPullPosition` for a guest's catalogue download — its own row. */
export async function recordGuestCataloguePosition(db: Db, position: string): Promise<void> {
  await writePosition(db, GUEST_CATALOGUE_ROW, position);
}

/**
 * `forgetPull` for a guest's catalogue download — its own row, and deleted: what a guest has of the
 * catalogue is no part of a logbook, and whether all of it has come down is read off the watermark alone
 * (`readDownloadFinished`), so an empty row would say nothing more.
 */
export async function forgetGuestCataloguePull(db: Db): Promise<void> {
  await db.delete(syncState).where(eq(syncState.id, GUEST_CATALOGUE_ROW));
}

async function writePosition(db: Db, key: string, position: string): Promise<void> {
  await db
    .insert(syncState)
    .values({ id: key, position })
    .onConflictDoUpdate({ target: syncState.id, set: { position } });
}

/** One writer for both rows, so the two cannot come to disagree about what they refuse. It clears
 * the position in the same statement: a download that has a watermark has no pages left. */
async function writeWatermark(db: Db, key: string, caller: string, serverTimestamp: string): Promise<void> {
  const value = serverTimestamp.trim();
  if (value === '') {
    throw new Error(`${caller}: the server returned no watermark; refusing to store an empty one`);
  }
  await db
    .insert(syncState)
    .values({ id: key, lastPulledAt: value, position: null })
    .onConflictDoUpdate({ target: syncState.id, set: { lastPulledAt: value, position: null } });
}

/**
 * Forgets **both** watermarks, and any position beside them — §7.4's sign-out, and the obligation this module's docblock has
 * carried since M2d as a sentence with nothing to enforce it. The guest one goes too (#28): a
 * signed-out phone keeps nothing that came from the account, the erase takes the catalogue with
 * it, and the next guest download must start from nothing to bring it back whole.
 *
 * "A watermark left behind belongs to the account that left, and the next account's first pull
 * would start from a moment it has never seen — so every row changed before it is skipped, on
 * that device, for ever. Losing the watermark costs one full pull; keeping somebody else's
 * costs the logbook." There is a sign-out path in the repository now (`cloud/localLogbook.ts`),
 * so it is a function.
 *
 * Deletes the rows rather than emptying them (#141): an empty row says that some of an account's
 * logbook may be here, and after an erase none of it is.
 *
 * **`EVERY_ROW` looks pointless on a table that holds one row and is not** — `db/wipe.ts` has
 * the reason, and it is the same reason on one row as on a hundred: a `delete` with no WHERE
 * is a truncate, and a truncate notifies nobody. Nothing draws the watermark today, so this is
 * the site where the missing clause would cost nothing *yet*, which is exactly how the other
 * four would come back.
 */
export async function forgetLastPulledAt(db: Db): Promise<void> {
  await db.delete(syncState).where(EVERY_ROW);
}

/** Both watermarks' rows as a builder, for `useLiveQuery` (#158). */
export function downloadFinishedQuery(db: Db) {
  return db.select().from(syncState).where(inArray(syncState.id, [SYNC_STATE_ROW, GUEST_CATALOGUE_ROW]));
}

/**
 * **Whether a whole catalogue has ever come down to this device** — a guest's or an account's, the
 * first records a watermark only once its last page is in. A position alone is a download part way.
 * The erase takes both rows, so a phone just signed out reads as one that has none, which it has.
 */
export function readDownloadFinished(rows: unknown[]): boolean {
  return Array.isArray(rows) && rows.some((row) => storedString([row], 'lastPulledAt') !== null);
}

import { and, asc, eq, getTableColumns, gt, or, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { inBatches } from './batches';
import { liveRows } from './tombstone';
import type { Db } from './types';

/**
 * The dirty flag's mechanics, shared by every table that carries one — `db/dives.ts`,
 * `db/certifications.ts` and `db/catalogue.ts` are the owners that *use* it, exactly as they
 * use `db/tombstone.ts`'s `liveRows`.
 *
 * DESIGN.md §7.1 is three clauses: "rows flagged dirty go up … the server stamps updated_at
 * and returns canonical rows … the client clears its flags". The first clause is
 * `stampLocalWrite` below, the third is `clearDirtyFlags`, and the second belongs to the
 * server. Nothing here talks to one.
 *
 * M2g added the three other ways the flag legitimately moves, each of them §7 as well:
 * `flagAllRows` is §7.4's adoption ("every local row is marked dirty and pushed"),
 * `applyPulledRows` is §7.2's upsert (a row that came down is a row that does not have to go
 * up), and `countPendingRows` is what §7.4's wipe is gated on. M3j added a fourth,
 * `tombstoneAllRows` — §7.4's *start over*, which is a deletion that has to travel and is
 * therefore a stamp and a flag like any other write. #54 added `applyPushedRows`, the same
 * upsert as a pull's for a push's answer, with one rule changed. They are here rather than
 * copied into three repositories for this file's whole reason: the rules are identical on all
 * four synced tables, and the copy that got one wrong would be the one nobody looked at.
 *
 * **Every failure this file exists to prevent is silent.** A write that forgets the flag is a
 * row that never reaches the server and raises nothing, on one device, possibly for months. A
 * flag cleared for a row that changed while the push was in flight is the diver's edit gone
 * the same way. Neither shows up in a log, a screen or a gate — which is why both are held
 * structurally here rather than by remembering.
 */

/**
 * Any table §7 pushes: it has an id, a clock, and a flag. Structural rather than a union of
 * the four tables, for the reason `liveRows` takes a column rather than a table — `settings`
 * and `sync_state` have no flag, so passing one of them is a compile error rather than a
 * runtime surprise, and a fifth synced table needs no edit here.
 */
export type PushableTable = SQLiteTable & {
  readonly id: SQLiteColumn;
  readonly updatedAt: SQLiteColumn;
  readonly dirty: SQLiteColumn;
};

/**
 * The two property keys `applyPulledRows` reasons about by name, tied to the type so that
 * renaming either on `PushableTable` is a compile error rather than a sweep that quietly
 * stops excluding anything. `schema.ts`'s `DIRTY_COLUMN` is the *SQL* name of the same flag
 * and is a different fact — that one is what must never appear in a payload; this one is what
 * must never be taken from `excluded`.
 */
const ID_KEY = 'id' satisfies keyof PushableTable;
const DIRTY_KEY = 'dirty' satisfies keyof PushableTable;

/**
 * **The stamp every local write carries: the clock and the flag, produced together.**
 *
 * The two are one fact — "this device changed this row and the server has not seen it yet" —
 * and §7's whole-row last-write-wins reads one half while §7's push reads the other. Written
 * separately they can come apart in the one direction nothing notices: `updated_at` advanced
 * without the flag is a row that wins a conflict it will never be in, because it never goes
 * up. So a writer takes both from here or neither.
 *
 * Callers that need a second timestamp equal to this one — `createDive`'s `created_at`, a
 * soft delete's `deleted_at` — take it from the returned `updatedAt` rather than calling
 * `new Date()` again, so the row's stamps cannot disagree by a millisecond.
 *
 * **It promises *a* moment, not *the* moment, and the difference is the caller's to close.**
 * Each call reads the clock afresh, so an act that writes more than one row through more than
 * one call gets more than one instant — which is right for two separate saves and wrong for
 * one act. An act spanning several tables therefore takes the stamp *once, at the act*, and
 * hands it down; §7.4's start over is the only such act in the app and does exactly that
 * (`tombstonePersonalRows`, cloud/sync.ts). M3j's first version did not: it let each table's
 * sweep stamp itself, and three tombstones written by one tap could land a millisecond apart.
 *
 * **A write that changes nothing must not call this.** §6 states that rule for `updated_at`
 * ("a device that did nothing must not win against one that did") and the flag inherits it
 * whole: a no-op write that flagged the row would push an unchanged row and let the server
 * restamp it, which is the same conflict lost by a slower route. `updateCertification` compares
 * before it writes and `updateDive` returns early on an empty patch; both are tested.
 *
 * **It also announces the write** (`onLocalWrite`, below — §7.5's debounced trigger). That is
 * not a second job: the announcement says exactly what the stamp means, and it is made here
 * because here is the one place in the app where a row becomes something the server has not
 * seen.
 */
export function stampLocalWrite(): LocalWriteStamp {
  const stamp = { updatedAt: new Date().toISOString(), dirty: true } as const;
  announceLocalWrite();
  return stamp;
}

/**
 * One instant and the flag that goes with it — what `stampLocalWrite` produces, named so it
 * can be *passed*. A caller that takes one stamp and hands it to several writes is saying
 * those writes are one act; there is no other way to say that, since a second call to
 * `stampLocalWrite` is by definition a second act.
 */
export interface LocalWriteStamp {
  readonly updatedAt: string;
  readonly dirty: true;
}

/** Told that this device has just made a change the server has not seen. Takes no argument:
 * §7.5's trigger is "after any save", and which row it was makes no difference to a cycle
 * that reads the whole push set for itself. */
export type LocalWriteListener = () => void;

const localWriteListeners = new Set<LocalWriteListener>();

/**
 * **Subscribes to "this device just wrote something the server has not seen."** DESIGN.md
 * §7.5's third trigger — "a debounced 10 s after any save" — needs to know when a save
 * happened, and this is the only honest place to learn it.
 *
 * **Here rather than in the three repositories, for this file's whole reason.** `db/dives.ts`,
 * `db/certifications.ts` and `db/catalogue.ts` between them hold many writes that flag a row,
 * and another arrives with every feature; a notification bolted onto each of them is a place
 * to forget and one of them would be the one nobody looked at. `stampLocalWrite` is already
 * the single choke point — §4.1 and the docblock above make it so — and the fact it produces
 * *is* the fact §7.5 wants.
 *
 * **And it is why sync cannot trigger itself.** `applyPulledRows`, `clearDirtyFlags`,
 * `flagAllRows` and `recordPull` all write rows and none of them takes a stamp, deliberately
 * and for reasons that predate this. So a cycle's own writes announce nothing, and there is no
 * loop to break — which the obvious alternative, `expo-sqlite`'s `addDatabaseChangeListener`,
 * would have needed a filter to avoid (every pull writes `sync_state`, so every cycle would
 * have scheduled the next one, for ever).
 *
 * **The announcement comes a moment before the row lands.** The stamp is taken, announced, and
 * then used in the UPDATE or INSERT, so a listener that went and *read* the database here
 * would see the row as it was. The one subscriber schedules a cycle ten seconds out
 * (`cloud/syncEngine.ts`), which is why that is safe; anything wanting to act immediately must
 * not be wired here.
 *
 * Returns its own unsubscribe, so a caller with a lifetime — a mounted component — can end it.
 */
export function onLocalWrite(listener: LocalWriteListener): () => void {
  localWriteListeners.add(listener);
  return () => {
    localWriteListeners.delete(listener);
  };
}

/**
 * Tells every listener, and **lets none of them cost the diver their save**.
 *
 * §10 draws the line this catch sits on: a *local save* failure is shown to the diver and a
 * *sync* failure is not. A listener that threw would come back out of `createDive` as a failed
 * save — the app reporting that a dive was not written when it was about to be — which is the
 * loudest possible version of the wrong one of those two rules. The listener is a sync
 * trigger; the worst its failure can cost is a cycle, and the next trigger runs one anyway.
 *
 * **Iterated over the set itself, not a copy**, and that is a decision rather than an
 * oversight. A `Set` is well defined under both mutations during iteration — a value deleted
 * before it is reached is skipped, one added is visited — so the copy buys nothing structural,
 * and the two differ only in what happens to a listener that has *just unsubscribed*: over a
 * copy it is called anyway. Called-after-unsubscribing is the wrong answer, and a copy taken
 * "for safety" would have been a line no test could ever have failed over.
 */
export function announceLocalWrite(): void {
  for (const listener of localWriteListeners) {
    try {
      listener();
    } catch {
      // Deliberately silent, and deliberately not `console`: §9 wires Sentry in M3 and turns
      // console output into breadcrumbs, and `cloud/auth.ts` records why nothing in this app
      // writes one on a path a diver's own data travels.
    }
  }
}

/**
 * The condition selecting the rows that still have to go up.
 *
 * **Deliberately not tombstone-filtered**, which is the one thing about it worth stating out
 * loud: §7 propagates a deletion as a row, so a soft-deleted dive is a dive that must be
 * pushed. Reusing `liveRows` here — the filter every *read* applies, and the obvious thing to
 * reach for — would mean deletions never left the device, and the diver's other phone would
 * keep showing a dive they deleted, with nothing raised anywhere. `db/dives.ts`'s own
 * `liveDives` docblock says every read of dives must go through `listDives`/`getDive`; this
 * is not a read of dives for the diver, it is the push set.
 */
export function pendingRows(table: PushableTable): SQL {
  return eq(table.dirty, true);
}

/** Where a push is in reading one table's rows still owed (#114). */
export interface PushPage {
  /** The id the previous page ended on; `null` for a table's first page. */
  readonly after: string | null;
  /** How many rows this page holds at most. */
  readonly size: number;
}

/**
 * One page of a table's push set (#114): the rows still owed (`pendingRows`), past `page.after` in
 * id order, at most `page.size` of them. A push reads its set this way so a phone has read no more
 * than the part it is filling and one page, rather than every row and every profile it owes at once.
 *
 * **By position, not by the flag alone.** A row the server did not acknowledge keeps its flag, so
 * "the next rows still owed" would hand it back in the same push — for ever, if the server kept
 * leaving it out. Past the id the last page ended on, no page meets a row an earlier page held. A
 * row written behind that position while the push is running (a profile added to an older dive)
 * waits for the next push, flagged, as a row written after the whole set was read always did.
 *
 * The order and the comparison are both SQLite's on the id's text, so no row falls between two
 * pages, whatever the ids look like.
 */
export function pendingPage<T extends PushableTable>(db: Db, table: T, page: PushPage) {
  const owed = page.after === null ? pendingRows(table) : and(pendingRows(table), gt(table.id, page.after));
  return db.select().from(table).where(owed).orderBy(asc(table.id)).limit(page.size);
}

/**
 * Whether any row of `table` is one the server has seen — pulled, or pushed and cleared since. Read
 * by the claim (#115, `cloud/claim.ts`) on the four personal tables, where a guest's rows are
 * flagged from the moment they are written and a clean one can only have come through an account.
 */
export async function hasSyncedRow<T extends PushableTable>(db: Db, table: T): Promise<boolean> {
  const seen = await db.select({ id: table.id }).from(table).where(eq(table.dirty, false)).limit(1);
  return seen.length > 0;
}

/** A row as it was when it went up: the id that was pushed, and the clock it was pushed at. */
export interface PushedRow {
  readonly id: string;
  readonly updatedAt: string;
}

/**
 * Clears the flag on rows that went up — **and only where the row has not changed since**.
 *
 * §7.1's last clause is "the client clears its flags", and the naive reading of it (clear
 * every flag that was set when the push started) loses data on a device that is still being
 * used: a push takes a second or two, a diver edits a dive while it is in flight, and the
 * clear sweeps away the flag for an edit the server has never seen. The dive stays on the
 * phone, correct on screen, and never syncs again — no error, nothing to notice.
 *
 * So the caller says which rows it pushed *and what their clock read at the time*, and a row
 * whose `updated_at` has moved since keeps its flag. The comparison is a plain string
 * equality on the value this device wrote, not a parse and not an ordering: `stampLocalWrite`
 * is the only producer of these strings, and any change to a row produces a new one.
 *
 * **An empty list clears nothing.** Drizzle's `and`/`or` return `undefined` for no arguments
 * and `.where(undefined)` is an UPDATE with no WHERE clause — every row in the table,
 * silently. The early return is that hazard, closed; it is tested.
 *
 * **Cleared a batch at a time** (`inBatches`, #114). Each row is one more `or` in the condition,
 * and SQLite refuses a condition deeper than 1,000: in one statement, a push of 998 rows of one
 * table was stored by the server and never cleared here, so the phone sent it again on every sync
 * and never pulled. The comparison above is what makes the pause between two batches safe — a row
 * the diver edits in it has a new clock by the time its batch comes, and keeps its flag.
 *
 * Returns the ids actually cleared, so a caller can tell what changed under it rather than
 * assuming its own list.
 */
export async function clearDirtyFlags(
  db: Db,
  table: PushableTable,
  pushed: readonly PushedRow[],
): Promise<string[]> {
  if (pushed.length === 0) return [];

  return inBatches(pushed, async (batch) => {
    const matches = batch.map((row) => and(eq(table.id, row.id), eq(table.updatedAt, row.updatedAt)));
    const cleared = await db
      .update(table)
      .set({ dirty: false } as Record<string, unknown>)
      .where(or(...matches))
      .returning({ id: table.id });

    return cleared.flatMap((row) => (typeof row.id === 'string' ? [row.id] : []));
  });
}

/**
 * Flags **every** row of a table, tombstones included — DESIGN.md §7.4's adoption: "on first
 * sign-in, every local row is marked dirty and pushed". Returns the ids it flagged.
 *
 * **It sets the flag and nothing else, and that is the whole of it.** No `stampLocalWrite`
 * here, deliberately: adoption changes no dive, so advancing `updated_at` would be this
 * device claiming a write it did not make, and §6's last-write-wins would then let it beat a
 * genuine edit made on the diver's other phone a moment earlier. §7.4 says the same thing
 * from the other end — "nothing on the client changes at sign-in but the dirty flags".
 *
 * Tombstoned rows are flagged too, for `pendingRows`' reason: a deletion travels as a row, so
 * an adoption that skipped the tombstones would hand the account a logbook containing dives
 * the diver had already thrown away.
 */
export async function flagAllRows(db: Db, table: PushableTable): Promise<string[]> {
  const flagged = await db
    .update(table)
    .set({ dirty: true } as Record<string, unknown>)
    .returning({ id: table.id });
  return flagged.flatMap((row) => (typeof row.id === 'string' ? [row.id] : []));
}

/**
 * A synced table that also carries a tombstone — everything `PushableTable` is, plus the
 * `deleted_at` §6 gives every synced table. Structural for `PushableTable`'s own reason: the
 * one table this app has *without* a tombstone (`settings`, §6) is a compile error here rather
 * than a sweep that silently matched nothing.
 */
export type TombstonableTable = PushableTable & { readonly deletedAt: SQLiteColumn };

/**
 * **Tombstones every live row of a table — DESIGN.md §7.4's *start over*, on one table.**
 *
 * §7.4: *"Start over must go through tombstones, not a server-side purge… A hard delete on the
 * server leaves a second device holding rows it believes are unsynced — and its next push puts
 * the whole logbook back. A tombstone is the only form of deletion §7 can carry to a device
 * that was not there when it happened."* This is that deletion being written down; getting it
 * to the server is `cloud/sync.ts`'s push and `cloud/localLogbook.ts`'s ordering.
 *
 * **It is `softDeleteDive` applied to a whole table, not a new rule**, and it is here beside
 * `flagAllRows` for this file's stated reason: the three personal tables need exactly this and
 * the copy that got one wrong would be the one nobody looked at. Each of the three keeps its
 * own named wrapper, so `db/dives.ts` stays the only writer to dives (§4.1).
 *
 * Three things it does deliberately:
 *
 * · **The stamp is a `LocalWriteStamp`**, so `deleted_at`, `updated_at` and the flag are the
 *   one fact this file exists to keep together. A tombstone written without the flag never
 *   leaves the phone, and start over would then be a local hide that the next pull undoes.
 * · **The stamp is handed in rather than taken here, and that is a required argument.** A
 *   start over sweeps three tables and is *one act*, so its rows carry one instant — which is
 *   only true if the clock is read once, above all three. Taking it here read it three times:
 *   the tombstones of one tap could disagree by a millisecond, and the docblock that used to
 *   sit on this line claimed they could not. The parameter is what makes the claim structural
 *   — a fourth personal table cannot join the sweep without being handed the act's own moment,
 *   because it will not compile otherwise. `tombstonePersonalRows` (cloud/sync.ts) is the act;
 *   a lone caller passes `stampLocalWrite()` at the call site, which is the act being one row.
 * · **Only live rows** (`liveRows`, db/tombstone.ts). A row that is already tombstoned is
 *   already deleted, and re-stamping it would advance `updated_at` on a row nothing changed —
 *   which §6 forbids and §7's last-write-wins punishes, here by letting a start over beat the
 *   diver's other phone's genuine edit of a dive they had both already deleted.
 *
 * Returns the ids it tombstoned, so a caller can report what it did rather than assume.
 *
 * The write is announced by whoever took the stamp, whether or not there turns out to be a row
 * to take — which costs at most one sync cycle that finds nothing, and the alternative, a read
 * before the write to decide whether to announce, is a second answer to "are there live rows"
 * standing beside the `where` that already asks it. One act announcing once rather than once
 * per table is the same correction as the stamp, and §7.5's window is ten seconds wide either
 * way.
 */
export async function tombstoneAllRows(
  db: Db,
  table: TombstonableTable,
  stamp: LocalWriteStamp,
): Promise<string[]> {
  const tombstoned = await db
    .update(table)
    .set({ deletedAt: stamp.updatedAt, ...stamp } as Record<string, unknown>)
    .where(liveRows(table))
    .returning({ id: table.id });
  return tombstoned.flatMap((row) => (typeof row.id === 'string' ? [row.id] : []));
}

/**
 * How many rows of this table the server has not acknowledged yet.
 *
 * **This is the question the wipe is gated on** (`cloud/localLogbook.ts`), which is why it is
 * a read of the database and not a number a push handed back. §7.4 promises a diver that
 * their logbook "stays in your account, and signing back in brings it back", and that is true
 * of a pushed row and false of a dirty one — so the erase has to be able to *check*, from the
 * rows themselves, rather than to trust a caller's account of what it sent. A push that threw,
 * a push that half-succeeded and a push that was never attempted all read the same here.
 *
 * The same condition `pendingRows` builds, counted rather than selected, so the gate and the
 * push set can never disagree about what "still owed" means.
 */
export async function countPendingRows(db: Db, table: PushableTable): Promise<number> {
  return (await pendingRowsQuery(db, table)).length;
}

/**
 * The same question as a query builder, for `useLiveQuery` — §7.5's quiet indicator
 * (`cloud/usePendingChanges.ts`) watching what this device still owes.
 *
 * **One builder, two readers**, which is the point: the awaited count above and the live one
 * the indicator draws must never be able to disagree about which rows are owed. It selects the
 * id alone because the count is all either reader wants, and because a `select()` of whole
 * dives re-read on every write would be the logbook coming back through a second door.
 */
export function pendingRowsQuery(db: Db, table: PushableTable) {
  return db.select({ id: table.id }).from(table).where(pendingRows(table));
}

/**
 * Writes rows the server sent, **clean**, and only where they may safely replace what is here.
 *
 * Lifted out of `db/catalogue.ts` in M2g, unchanged in intent and with one condition added
 * (see 3 below): `dives` and `certifications` need exactly this and the copy that got it wrong
 * would be the one nobody looked at (§4.1). The three tables' owners keep the named wrappers.
 *
 * Three rules, all of them §7.2's ("the client upserts by comparing `updated_at`"), and every
 * one of them silent when wrong:
 *
 * 1. **Never dirty.** A pulled row that arrived flagged would push itself straight back on the
 *    next sync, ask the server to restamp `updated_at`, and hand the conflict to whichever
 *    device echoed last — for ever, because every echo re-arms it. The flag is written here,
 *    from types (`PulledDive`, `PulledSite`, …) that cannot carry one.
 * 2. **Only if newer.** An older row must not overwrite a newer one. The comparison is
 *    `excluded.updated_at > <table>.updated_at`, a plain string comparison in the ISO-Z
 *    spelling §7 makes the RPCs return (M2a): the client's own `toISOString()` shape, so the
 *    two sides sort together. Both sides of it are read off the table's own column rather than
 *    spelled here, so a renamed column cannot leave this comparing something else.
 * 3. **Never over a row this device still owes the server** (M2g). This is the one that was
 *    missing, and the case is not exotic — it is the ordinary one. `push_changes` restamps
 *    `updated_at` with the *server's* clock, so the server's echo of a row can carry a later
 *    timestamp than a local edit made after the push went out, purely because the phone's
 *    clock runs behind. Rule 2 alone would then let that echo win, silently dropping an edit
 *    that exists nowhere else — the very edit `clearDirtyFlags` just went to the trouble of
 *    keeping flagged. A dirty row is therefore left alone until it has gone up; the next push
 *    sends it and the server resolves the conflict, which is where §7 puts that decision.
 *
 * **The update set is derived from the table's own columns**, never listed here. §10 records
 * why in M2b's words — "a helper is only a single owner if its output cannot lose a column" —
 * and the failure a hand-written list produces is a column that quietly stops being updated by
 * pulls: it would arrive on first insert, look right, and then never change again.
 *
 * Returns the ids actually written, so a caller can tell what landed rather than assume its
 * own list did.
 *
 * **Written a batch at a time** (`inBatches`, #76): the catalogue is thousands of rows, more than
 * one statement can bind. Rule 3 is what makes the pause between two batches safe — a row the diver
 * edits in it is dirty by the time its batch comes, and is left alone.
 */
export async function applyPulledRows(
  db: Db,
  table: PushableTable,
  rows: readonly Record<string, unknown>[],
): Promise<string[]> {
  return writeServerRows(
    db,
    table,
    rows,
    and(sql`${sql.raw(`excluded.${table.updatedAt.name}`)} > ${table.updatedAt}`, eq(table.dirty, false)),
  );
}

/**
 * Writes a push's answer (#54): **each row whose flag this push just cleared (`cleared`, the ids
 * `clearDirtyFlags` returned) takes the server's copy, whatever its `updated_at`**, and still only
 * while the local row is clean. Every other row is left alone.
 *
 * `applyPulledRows`' rule 2 is wrong for these rows, and only for these. A push's answer is the
 * server's row *after* that push — the newest copy there is — but its clock is the server's, and a
 * row the server did not write carries the stamp it already had. A place held public comes back that
 * way (file 4 files the edit as a suggestion and answers the held row), and so does a place in review
 * the server decided differently from the phone (a position removed makes it private): both usually
 * older than the edit the phone pushed. Under rule 2 the phone would keep its own edit, now clean,
 * and show a state the server does not hold — and each further edit of a public place would file
 * another suggestion. For a row the server wrote, the answer is also the server's clock, which is
 * what §7.2's next pull would compare against anyway.
 *
 * Rules 1 and 3 hold as they are: never dirty, and never over a row edited again since the push read
 * it — that edit made the row dirty, so its flag was not cleared or is set again, and the next push
 * sends it. A row the answer carries that this push did not clear is dirty for the same reason.
 */
export async function applyPushedRows(
  db: Db,
  table: PushableTable,
  rows: readonly Record<string, unknown>[],
  cleared: ReadonlySet<string>,
): Promise<string[]> {
  const taken = rows.filter((row) => typeof row[ID_KEY] === 'string' && cleared.has(row[ID_KEY]));
  return writeServerRows(db, table, taken, eq(table.dirty, false));
}

/** The upsert both writers share: every column from the server's row but the flag, which is written
 * clean, and the row replaced only where `replaceWhere` holds. */
async function writeServerRows(
  db: Db,
  table: PushableTable,
  rows: readonly Record<string, unknown>[],
  replaceWhere: SQL | undefined,
): Promise<string[]> {
  if (rows.length === 0) return [];

  const columns = getTableColumns(table);
  const fromServer = Object.entries(columns)
    .filter(([key]) => key !== ID_KEY && key !== DIRTY_KEY)
    .map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)] as const);
  const set: Record<string, unknown> = Object.fromEntries(fromServer);
  // Not from `excluded`: the server has no flag to send, and this is rule 1 — a row that came
  // down is a row that does not have to go up.
  set[DIRTY_KEY] = false;

  return inBatches(rows, async (batch) => {
    const written = await db
      .insert(table)
      .values(batch.map((row) => ({ ...row, [DIRTY_KEY]: false })))
      .onConflictDoUpdate({ target: table.id, set, setWhere: replaceWhere })
      .returning({ id: table.id });

    return written.flatMap((row) => (typeof row.id === 'string' ? [row.id] : []));
  });
}

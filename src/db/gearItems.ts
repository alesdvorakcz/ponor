import { and, eq, getTableColumns } from 'drizzle-orm';

import { compareGear } from '../domain/gear';
import { newId } from '../domain/ids';
import type { GearItem } from '../domain/types';
import { liveDives } from './dives';
import {
  applyPulledRows,
  clearDirtyFlags,
  countPendingRows,
  flagAllRows,
  pendingPage,
  stampLocalWrite,
  tombstoneAllRows,
  type LocalWriteStamp,
  type PushPage,
  type PushedRow,
} from './dirty';
import { dives, gearItems } from './schema';
import { liveRows } from './tombstone';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';
import { readAll } from './readAll';

/**
 * Every write to one of the diver's own gear items (#58), and the `undefined` = don't touch /
 * `null` = clear patch contract.
 *
 * **`db/certifications.ts` is this file's model, function for function**, and its docblocks
 * carry the reasoning this one points at rather than repeats: both tables are private, synced
 * and wholly nullable, and both are edited by a screen that hands over every field on every
 * save. §4.1 gives every write to this table to this file for the reason it gives every write to
 * a dive to `db/dives.ts`: a screen issuing its own UPDATE would be outside every rule in
 * `db/dirty.ts`, and would fail nothing.
 *
 * What a dive's `gear` list means — which members resolve, how often an item was used — is not
 * here: it is `domain/gear.ts`'s, because every one of those questions is asked by a screen.
 */

/** Fields nothing may set after the row is created — `db/certifications.ts`' five, for its reasons. */
const IMMUTABLE_FIELDS = ['id', 'createdAt', 'updatedAt', 'deletedAt', 'dirty'] as const;
type ImmutableField = (typeof IMMUTABLE_FIELDS)[number];

/**
 * Anything a caller may set, and **nothing is required**: §6 makes every column here nullable.
 * That an item with neither a name nor a type may not be *authored* is `gearRefusal`'s verdict
 * (domain/gear.ts), on the editor, which can say why — `NewCertificationInput` records why it is
 * not repeated here.
 */
export type NewGearItemInput = Partial<Pick<GearItem, 'name' | 'type' | 'retiredAt'>>;

/**
 * What `updateGearItem` accepts: any of the three fields, each a new value or `null` to clear
 * it. Retiring an item is this patch with `retiredAt` set, and *Put back in use* is the same
 * patch with it `null` — so the untouched/cleared distinction (`CertificationPatch`) is the
 * difference between leaving an item alone and un-retiring it.
 */
export type GearItemPatch = Partial<Pick<GearItem, 'name' | 'type' | 'retiredAt'>>;

/**
 * Type-level proof that the `gear_items` row and `GearItem` describe the same shape, so
 * `toGearItem`'s plain widening has a contract to lean on — `MutualCertification`'s assertion.
 * If it stops compiling, `schema.ts` and `domain/types.ts` have drifted apart: fix the drift.
 */
type Assert<T extends true> = T;
export type MutualGearItem = Assert<
  (typeof gearItems.$inferSelect extends GearItem ? true : false) extends true
    ? (GearItem extends typeof gearItems.$inferSelect ? true : false)
    : false
>;

/** The tombstone filter for this table (`liveRows`, db/tombstone.ts). Every read below goes through it. */
const liveGearItems = liveRows(gearItems);

function toGearItem(row: typeof gearItems.$inferSelect): GearItem {
  // Every column is `text` or the boolean flag, so there is no blob to re-check and no integer
  // affinity to round. `MutualGearItem` above is what makes this sound.
  return row;
}

/** A cast or untyped payload could still carry an immutable field past the type, so it is
 * stripped at runtime too — `db/certifications.ts`' strip, for its reasons. */
function withoutImmutableFields<T extends object>(patch: T): Omit<T, ImmutableField> {
  const safe = { ...patch } as Record<string, unknown>;
  for (const field of IMMUTABLE_FIELDS) delete safe[field];
  return safe as Omit<T, ImmutableField>;
}

/** Drops keys carried with `undefined`, keeping keys set to `null`: every column is nullable, so
 * a carried `undefined` written through would erase a field the caller never mentioned. */
function withoutUndefinedFields<T extends object>(patch: T): T {
  const out = { ...patch } as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    if (out[key] === undefined) delete out[key];
  }
  return out as T;
}

export async function createGearItem(db: Db, input: NewGearItemInput = {}): Promise<GearItem> {
  // The clock, the flag and `createdAt` from one stamp (`stampLocalWrite`, db/dirty.ts), and
  // RETURNING rather than a trailing read, for `createCertification`'s two reasons.
  const stamp = stampLocalWrite();
  const id = newId();
  const row = {
    ...withoutUndefinedFields(withoutImmutableFields(input)),
    id,
    createdAt: stamp.updatedAt,
    ...stamp,
    deletedAt: null,
  };
  const rows = await db.insert(gearItems).values(row).returning();
  const created = rows.at(0);
  if (created === undefined) {
    throw new Error(`createGearItem: insert returned no row: ${id}`);
  }
  return toGearItem(created);
}

export async function getGearItem(db: Db, id: string): Promise<GearItem | null> {
  const rows = await db
    .select()
    .from(gearItems)
    .where(and(eq(gearItems.id, id), liveGearItems))
    .limit(1);
  const row = rows.at(0);
  return row === undefined ? null : toGearItem(row);
}

/**
 * The gear list read, tombstone-filtered and deliberately UNSORTED — `certificationRowsQuery`'s
 * split: `listGearItems` awaits it and `useGearItems` hands it to `useLiveQuery`, which needs a
 * synchronous query it can re-run. Retired items are in it, because a retired item still
 * resolves on the dives that hold it; leaving it out of the form's offer is the form's call.
 */
export function gearItemRowsQuery(db: Db) {
  return db.select().from(gearItems).where(liveGearItems);
}

/**
 * Raw rows to domain items in `compareGear`'s order (domain/gear.ts), the one order both readers
 * use. Takes `unknown[]` because `useLiveQuery`'s `.data` is typed that loosely, and sorts
 * rather than trusting the caller, because `useLiveQuery` makes no ordering promise.
 */
export function toGearItems(rows: unknown[]): GearItem[] {
  return (rows as (typeof gearItems.$inferSelect)[]).map(toGearItem).sort(compareGear);
}

/** Every live item, retired ones included, in `compareGear`'s order. */
export async function listGearItems(db: Db): Promise<GearItem[]> {
  return toGearItems(await readAll(gearItemRowsQuery(db)));
}

/**
 * What `countGearUse` (domain/gear.ts) counts an item's use over: each live dive's `gear`
 * list, and nothing else — every dive, so one holder is one use (*Used on N dives*, and the
 * *Delete item* rule). A builder rather than a Promise for
 * `gearItemRowsQuery`'s reason: `useGearUse` hands it to `useLiveQuery`.
 *
 * **Here rather than in `db/dives.ts`**, though it reads `dives`: it is a read about gear, its
 * one caller is the gear hook, and it goes through `liveDives`, the dive tombstone filter every
 * dive read shares, so a deleted dive is no item's holder. The list comes through the column's
 * `jsonArray` decoder, so a corrupt blob arrives as `[]` and counts nothing.
 */
export function gearUseRowsQuery(db: Db) {
  return db.select({ gear: dives.gear }).from(dives).where(liveDives);
}

/**
 * Edits an item — renames it, retypes it, retires it or puts it back — `null` to clear a field.
 *
 * **A write that changes nothing must not advance `updated_at`** (§6, §7), and the editor hands
 * over every field on every save, so the comparison is per field against the row as it stands
 * (`updateCertification`'s rule and its reasons). A patch asking for what is already stored
 * writes nothing, flags nothing and announces nothing.
 *
 * A key that names no column is refused before anything else, `undefined` or not: Drizzle's SET
 * builder would drop it and run the update anyway, bumping the clock for a write of nothing.
 */
export async function updateGearItem(db: Db, id: string, patch: GearItemPatch): Promise<void> {
  const named = withoutImmutableFields(patch) as Record<string, unknown>;

  const columns = getTableColumns(gearItems);
  const unknown = Object.keys(named).filter((key) => !(key in columns));
  if (unknown.length > 0) {
    throw new Error(`updateGearItem: unknown field(s): ${unknown.join(', ')} (${id})`);
  }

  const current = await getGearItem(db, id);
  if (current === null) throw new Error(`updateGearItem: gear item not found: ${id}`);

  // `!==` over `string | null`, which is the whole domain of these three columns.
  const stored = current as unknown as Record<string, unknown>;
  const changes = Object.fromEntries(
    Object.entries(withoutUndefinedFields(named)).filter(([key, value]) => value !== stored[key]),
  );
  if (Object.keys(changes).length === 0) return;

  const rows = await db
    .update(gearItems)
    .set({ ...changes, ...stampLocalWrite() })
    .where(and(eq(gearItems.id, id), liveGearItems))
    .returning({ id: gearItems.id });
  if (rows.length === 0) throw new Error(`updateGearItem: gear item not found: ${id}`);
}

/**
 * Tombstones the item (§6: never hard-deleted, so the deletion reaches the diver's other devices,
 * §7.2). The item page offers it only while no dive holds the id, so no dive is left naming it;
 * a dive that somehow still does skips it on read (domain/gear.ts).
 *
 * Rejects when nothing live matched — "nothing may silently do nothing", `softDeleteDive`'s rule.
 */
export async function softDeleteGearItem(db: Db, id: string): Promise<void> {
  const stamp = stampLocalWrite();
  const result = await db
    .update(gearItems)
    .set({ deletedAt: stamp.updatedAt, ...stamp })
    .where(and(eq(gearItems.id, id), liveGearItems))
    .returning({ id: gearItems.id });
  if (result.length === 0) throw new Error(`softDeleteGearItem: gear item not found: ${id}`);
}

/** Every item still waiting to go up (§7.1), tombstoned ones included, one page at a time
 * (`pendingPage`, #114) — see `pendingRows` (db/dirty.ts) for why the tombstone filter is absent. */
export async function pendingGearItems(db: Db, page: PushPage): Promise<GearItem[]> {
  const rows = await pendingPage(db, gearItems, page);
  return rows.map(toGearItem);
}

/** Clears the flag on items that have gone up, and only where the item has not been edited since
 * it was read for the push — see `clearDirtyFlags` (db/dirty.ts). */
export async function clearGearItemDirtyFlags(db: Db, pushed: readonly PushedRow[]): Promise<string[]> {
  return clearDirtyFlags(db, gearItems, pushed);
}

/** How many items this device still owes the server — `countPendingRows` (db/dirty.ts). */
export async function countPendingGearItems(db: Db): Promise<number> {
  return countPendingRows(db, gearItems);
}

/** An item as `pull_changes` hands it over — `PulledDive` (db/dives.ts) for why the flag is
 * missing from the type rather than merely unset. */
export type PulledGearItem = Omit<GearItem, 'dirty'>;

/** Writes items the server sent, clean, and only where they may safely replace what is here —
 * `applyPulledRows` (db/dirty.ts) is the rule. */
export async function applyPulledGearItems(db: Db, rows: readonly PulledGearItem[]): Promise<string[]> {
  return applyPulledRows(db, gearItems, rows);
}

/** §7.4's adoption, for the gear list — `flagAllRows` (db/dirty.ts) is the rule and `adoptDives`
 * (db/dives.ts) carries the reasoning. */
export async function adoptGearItems(db: Db): Promise<void> {
  await flagAllRows(db, gearItems);
}

/**
 * §7.4's **start over**, for the gear list — `tombstoneAllRows` (db/dirty.ts) is the rule,
 * including why the act's moment is handed in. The items are the diver's own and they sync, so a
 * start over that left them would leave a gear list standing in an account just emptied of the
 * dives it was for.
 */
export async function tombstoneAllGearItems(db: Db, stamp: LocalWriteStamp): Promise<string[]> {
  return tombstoneAllRows(db, gearItems, stamp);
}

/**
 * §7.4's sign-out erase, for the gear list: it came from the account, so it goes —
 * "everything that came from an account goes, everything the diver set on this device stays".
 * `wipeCertifications` carries why this is a hard delete and `db/wipe.ts` why the WHERE is there.
 */
export async function wipeGearItems(db: Db): Promise<void> {
  await db.delete(gearItems).where(EVERY_ROW);
}

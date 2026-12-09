import { and, eq } from 'drizzle-orm';

import type { ExportedPlaceVersion } from '../domain/dataExport';
import type { PlaceKind } from '../domain/placePicker';
import { placeFieldKey, sameValue } from '../domain/suggestion';
import type { DiveCenter, DiveSite, OwnVersion } from '../domain/types';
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
import { placeVersions } from './schema';
import { liveRows } from './tombstone';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';

/**
 * Every write to the diver's own versions of public places (#55), `gearItems.ts`' shape: §4.1 gives
 * every write to this table to this file, so a screen issuing its own UPDATE would be outside every
 * rule in `db/dirty.ts`.
 *
 * **The row is `{ fields }`, only what the diver changed**, by wire names (`domain/suggestion.ts`),
 * the position as `latitude` + `longitude`. **`waiting` is the server's word and is never written
 * here**: a pull lays it down, a push sends the row as held and the server ignores the column.
 *
 * **One row per place, and a row with nothing in it is a tombstone**, not a hard delete (§6), so
 * the emptying reaches the diver's other devices; the next save of the same place revives the same
 * id (the id IS the place's).
 */

/** The tombstone filter for this table (`liveRows`, db/tombstone.ts). */
const livePlaceVersions = liveRows(placeVersions);

const POSITION = ['latitude', 'longitude'] as const;

function isKind(value: unknown): value is PlaceKind {
  return value === 'site' || value === 'center';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toOwnVersion(row: typeof placeVersions.$inferSelect): OwnVersion | null {
  if (!isKind(row.kind)) return null;
  return {
    id: row.id,
    kind: row.kind,
    fields: isPlainObject(row.fields) ? row.fields : {},
    waiting: isPlainObject(row.waiting) ? (row.waiting as Record<string, string>) : {},
  };
}

/** The live versions read, unsorted, for `useLiveQuery` (`gearItemRowsQuery`'s split). */
export function placeVersionRowsQuery(db: Db) {
  return db.select().from(placeVersions).where(livePlaceVersions);
}

/** Raw rows to versions; a row whose `kind` is neither word (another build's) is dropped. */
export function toOwnVersions(rows: unknown[]): OwnVersion[] {
  return (rows as (typeof placeVersions.$inferSelect)[]).flatMap((row) => {
    const version = toOwnVersion(row);
    return version === null ? [] : [version];
  });
}

export async function listOwnVersions(db: Db): Promise<OwnVersion[]> {
  return toOwnVersions(await placeVersionRowsQuery(db));
}

/** Every live version as held, with its stamps and flag — what the export carries (#55). */
export async function listHeldVersions(db: Db): Promise<ExportedPlaceVersion[]> {
  const rows = await placeVersionRowsQuery(db);
  return rows.flatMap((row) => {
    const version = toOwnVersion(row);
    return version === null
      ? []
      : [{ ...version, createdAt: row.createdAt, updatedAt: row.updatedAt, deletedAt: row.deletedAt, dirty: row.dirty }];
  });
}

export async function getOwnVersion(db: Db, id: string): Promise<OwnVersion | null> {
  const rows = await db
    .select()
    .from(placeVersions)
    .where(and(eq(placeVersions.id, id), livePlaceVersions))
    .limit(1);
  const row = rows.at(0);
  return row === undefined ? null : toOwnVersions([row]).at(0) ?? null;
}

/** The row for `id` whether live or tombstoned — a save revives a tombstone rather than adding a second row. */
async function rowOf(db: Db, id: string) {
  const rows = await db.select().from(placeVersions).where(eq(placeVersions.id, id)).limit(1);
  return rows.at(0) ?? null;
}

/** `fields` with every field that equals the public place's dropped; the position goes as a pair. */
function foldedFields(
  kind: PlaceKind,
  fields: Readonly<Record<string, unknown>>,
  publicPlace: DiveSite | DiveCenter,
): Record<string, unknown> {
  const was = publicPlace as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [wire, value] of Object.entries(fields)) {
    if ((POSITION as readonly string[]).includes(wire)) continue;
    const key = placeFieldKey(kind, wire);
    if (!sameValue(key, was[key], value)) out[wire] = value;
  }
  const [lat, lon] = POSITION;
  const hasPosition = lat in fields || lon in fields;
  if (hasPosition) {
    const samePosition = fields[lat] === was[lat] && fields[lon] === was[lon];
    if (!samePosition) {
      out[lat] = fields[lat];
      out[lon] = fields[lon];
    }
  }
  return out;
}

/** Same document, key order aside — a save that arrives at what is already stored writes nothing. */
function sameFields(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
  const left = Object.keys(a).sort();
  const right = Object.keys(b).sort();
  return left.length === right.length && left.every((key, at) => key === right[at] && JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

/**
 * Lays `changed` (wire names) over the diver's version of the place, drops every field that now
 * equals the public place's (the position as a pair), and writes the result: a new row, a revived
 * tombstone, an updated row, or — when nothing is left — a tombstone. **A save that changes nothing
 * writes nothing and stamps nothing** (§6: a device that did nothing must not win), and **`waiting`
 * is never written**.
 */
export async function saveOwnChanges(
  db: Db,
  kind: PlaceKind,
  placeId: string,
  changed: Readonly<Record<string, unknown>>,
  publicPlace: DiveSite | DiveCenter,
): Promise<void> {
  const row = await rowOf(db, placeId);
  const held = row !== null && row.deletedAt === null && isPlainObject(row.fields) ? row.fields : {};
  const next = foldedFields(kind, { ...held, ...changed }, publicPlace);
  await writeFields(db, kind, placeId, row, held, next);
}

/**
 * Takes one field back to the public value: `field` is a wire name, or `'position'` for both halves.
 * Nothing held for it is nothing to do.
 */
export async function dropOwnField(db: Db, kind: PlaceKind, placeId: string, field: string): Promise<void> {
  const row = await rowOf(db, placeId);
  if (row === null || row.deletedAt !== null) return;
  const held = isPlainObject(row.fields) ? row.fields : {};
  const next = { ...held };
  for (const name of field === 'position' ? POSITION : [field]) delete next[name];
  await writeFields(db, kind, placeId, row, held, next);
}

async function writeFields(
  db: Db,
  kind: PlaceKind,
  placeId: string,
  row: typeof placeVersions.$inferSelect | null,
  held: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): Promise<void> {
  const live = row !== null && row.deletedAt === null;
  const empty = Object.keys(next).length === 0;

  if (empty) {
    // Nothing of the diver's left: tombstone a live row, and leave an absent or already-dead one alone.
    if (!live) return;
    const stamp = stampLocalWrite();
    await db
      .update(placeVersions)
      .set({ fields: {}, deletedAt: stamp.updatedAt, ...stamp })
      .where(eq(placeVersions.id, placeId));
    return;
  }
  if (live && sameFields(held, next)) return;

  const stamp = stampLocalWrite();
  if (row === null) {
    await db.insert(placeVersions).values({
      id: placeId,
      kind,
      fields: next as Record<string, unknown>,
      waiting: {},
      createdAt: stamp.updatedAt,
      deletedAt: null,
      ...stamp,
    });
    return;
  }
  // A tombstone is revived as it is, `waiting` untouched: that column is the server's word alone.
  await db
    .update(placeVersions)
    .set({ kind, fields: next as Record<string, unknown>, deletedAt: null, ...stamp })
    .where(eq(placeVersions.id, placeId));
}

/** Every version still waiting to go up (§7.1), tombstones included, one page at a time (`pendingPage`, #114). */
export async function pendingPlaceVersions(db: Db, page: PushPage) {
  return pendingPage(db, placeVersions, page);
}

export async function clearPlaceVersionDirtyFlags(db: Db, pushed: readonly PushedRow[]): Promise<string[]> {
  return clearDirtyFlags(db, placeVersions, pushed);
}

export async function countPendingPlaceVersions(db: Db): Promise<number> {
  return countPendingRows(db, placeVersions);
}

/** A version as `pull_changes` hands it over — `PulledGearItem`'s reasoning for the missing flag. */
export type PulledPlaceVersion = Omit<typeof placeVersions.$inferSelect, 'dirty'>;

export async function applyPulledPlaceVersions(db: Db, rows: readonly PulledPlaceVersion[]): Promise<string[]> {
  return applyPulledRows(db, placeVersions, rows);
}

/** §7.4's adoption, for the versions — `flagAllRows` (db/dirty.ts) is the rule. */
export async function adoptPlaceVersions(db: Db): Promise<void> {
  await flagAllRows(db, placeVersions);
}

/** §7.4's start over, for the versions — `tombstoneAllRows` (db/dirty.ts) is the rule. */
export async function tombstoneAllPlaceVersions(db: Db, stamp: LocalWriteStamp): Promise<string[]> {
  return tombstoneAllRows(db, placeVersions, stamp);
}

/** §7.4's sign-out erase: the versions came from the account, so they go (`wipeGearItems`' reasons). */
export async function wipePlaceVersions(db: Db): Promise<void> {
  await db.delete(placeVersions).where(EVERY_ROW);
}

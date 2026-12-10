import { and, eq } from 'drizzle-orm';

import type { ExportedPlaceVersion } from '../domain/dataExport';
import type { PlaceKind } from '../domain/placePicker';
import { fieldsUnlike, placeFieldKey, sameValue } from '../domain/suggestion';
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
import { readAll } from './readAll';

/**
 * Every write to the diver's own versions of public places (#55), `gearItems.ts`' shape: §4.1 gives
 * every write to this table to this file, so a screen issuing its own UPDATE would be outside every
 * rule in `db/dirty.ts`.
 *
 * **The row is `{ fields }`, only what the diver changed**, by wire names (`domain/suggestion.ts`),
 * the position as `latitude` + `longitude`, and only ever as that pair. **`waiting` is the server's
 * word, and nothing here adds to it**: a pull lays it down, a push sends the row as held and the
 * server ignores the column. A write only **drops** marks — those of the fields it changes or takes
 * away, as the server's push does (R17) — so a field the diver changed offline after suggesting it
 * never reads *waiting* under its new value until the next push answers.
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
  return toOwnVersions(await readAll(placeVersionRowsQuery(db)));
}

/** Every live version as held, with its stamps and flag — what the export carries (#55). */
export async function listHeldVersions(db: Db): Promise<ExportedPlaceVersion[]> {
  const rows = await readAll(placeVersionRowsQuery(db));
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

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * `changed` with the position whole: a lone half takes its other half from the version's held pair, and
 * is left out when there is none to take — a version never stores half a position (the phone reads one
 * as no position of the diver's).
 */
function withWholePosition(
  changed: Readonly<Record<string, unknown>>,
  held: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out = { ...changed };
  const has = (key: string) => Object.prototype.hasOwnProperty.call(out, key);
  if (has('latitude') === has('longitude')) return out;
  if (isNumber(held.latitude) && isNumber(held.longitude)) {
    return { latitude: held.latitude, longitude: held.longitude, ...out };
  }
  delete out.latitude;
  delete out.longitude;
  return out;
}

/** `fields` less a lone half of the position — one a hand-written or older row may hold. */
function withoutHalfPosition(fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(fields, key);
  if (has('latitude') === has('longitude')) return { ...fields };
  const out = { ...fields };
  delete out.latitude;
  delete out.longitude;
  return out;
}

/**
 * The marks a write keeps (R17): only those of fields it leaves as they were — held before and after,
 * with the same value (`sameValue`, the server's `place_value_equal`). The marks of a field it changes
 * or takes away go, as the server's push drops them; none is ever added. A revived tombstone held
 * nothing, so it keeps none.
 */
function keptMarks(
  kind: PlaceKind,
  waiting: Readonly<Record<string, unknown>>,
  held: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): Record<string, string> {
  const has = (fields: Readonly<Record<string, unknown>>, key: string) => Object.prototype.hasOwnProperty.call(fields, key);
  const kept: Record<string, string> = {};
  for (const [field, mark] of Object.entries(waiting)) {
    if (typeof mark !== 'string' || !has(held, field) || !has(next, field)) continue;
    if (sameValue(placeFieldKey(kind, field), held[field], next[field])) kept[field] = mark;
  }
  return kept;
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
 * only loses the marks of the fields the save changes** (R17). Half a position in `changed` is made
 * whole from the held pair, or left out when there is none.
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
  // Every field that now equals the public place's is dropped, the position as a pair (`fieldsUnlike`,
  // the one rule the Suggest page also sends by).
  const next = fieldsUnlike(kind, withoutHalfPosition({ ...held, ...withWholePosition(changed, held) }), publicPlace);
  await writeFields(db, kind, placeId, row, held, next);
}

/**
 * Takes one field back to the public value: `field` is a wire name, or `'position'` for both halves —
 * as is either half by name, since a version never holds half a position. Nothing held for it is
 * nothing to do.
 */
export async function dropOwnField(db: Db, kind: PlaceKind, placeId: string, field: string): Promise<void> {
  const row = await rowOf(db, placeId);
  if (row === null || row.deletedAt !== null) return;
  const held = isPlainObject(row.fields) ? row.fields : {};
  const next = { ...held };
  const position = field === 'position' || (POSITION as readonly string[]).includes(field);
  for (const name of position ? POSITION : [field]) delete next[name];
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
    // A tombstone holds no mark, as the server's does.
    if (!live) return;
    const stamp = stampLocalWrite();
    await db
      .update(placeVersions)
      .set({ fields: {}, waiting: {}, deletedAt: stamp.updatedAt, ...stamp })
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
  // Updated, or a tombstone revived: `waiting` keeps only the marks of the fields left as they were
  // (`keptMarks`) — a revived tombstone held nothing, so none. It never gains one: that is the server's.
  const waiting = keptMarks(kind, isPlainObject(row.waiting) ? row.waiting : {}, held, next);
  await db
    .update(placeVersions)
    .set({ kind, fields: next as Record<string, unknown>, waiting, deletedAt: null, ...stamp })
    .where(eq(placeVersions.id, placeId));
}

/**
 * Whether the diver's version of the place is still owed to the server (§7.1), a tombstone included —
 * the sending of a suggestion for that place waits for it (`cloud/suggestions.ts`), since the server
 * marks the version the suggestion files on.
 */
export async function hasUnsentVersion(db: Db, placeId: string): Promise<boolean> {
  const rows = await db
    .select({ id: placeVersions.id })
    .from(placeVersions)
    .where(and(eq(placeVersions.id, placeId), eq(placeVersions.dirty, true)))
    .limit(1);
  return rows.length > 0;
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

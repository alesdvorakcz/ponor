import { asc, eq } from 'drizzle-orm';

import { newId } from '../domain/ids';
import type { PlaceKind } from '../domain/placePicker';
import { announceLocalWrite } from './dirty';
import { queuedSuggestions as queue } from './schema';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';

/**
 * **Suggestions waiting on the phone (#54, strip 5).** *Send suggestion* writes one row here, the way
 * saving a dive writes one, and `cloud/suggestions.ts` sends the queue after the next push. The owner's
 * call (2026-12-06): *Send* never needs signal.
 *
 * Not one of §7's synced tables, so none of `db/dirty.ts`'s machinery: no flag, no clock, no tombstone.
 * It still **announces the write**, so the 10 s debounce of §7.5 fires as it does for any save.
 */

export interface QueuedSuggestion {
  readonly id: string;
  readonly kind: PlaceKind;
  readonly placeId: string;
  /** Only the fields the diver changed, in the server's column names. */
  readonly fields: Record<string, unknown>;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface NewSuggestion {
  readonly kind: PlaceKind;
  readonly placeId: string;
  readonly fields: Record<string, unknown>;
  readonly note: string | null;
}

/** Queues one suggestion and returns its id — made here, once, so a resend files once. */
export async function queueSuggestion(db: Db, suggestion: NewSuggestion): Promise<string> {
  const id = newId();
  announceLocalWrite();
  await db.insert(queue).values({
    id,
    kind: suggestion.kind,
    placeId: suggestion.placeId,
    fields: JSON.stringify(suggestion.fields),
    note: suggestion.note,
    createdAt: new Date().toISOString(),
  });
  return id;
}

/**
 * What is waiting, oldest first, as a builder — `queuedSuggestions` awaits it, and a `useLiveQuery`
 * caller (`usePlaceVersion`, #55: a field the diver suggested waits for approval) needs the builder.
 */
export function queuedSuggestionRowsQuery(db: Db) {
  return db.select().from(queue).orderBy(asc(queue.createdAt), asc(queue.id));
}

/** Raw rows to suggestions — one decoder for the one-shot read and the live one. */
export function toQueuedSuggestions(rows: readonly (typeof queue.$inferSelect)[]): QueuedSuggestion[] {
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind === 'center' ? 'center' : 'site',
    placeId: row.placeId,
    fields: parseFields(row.fields),
    note: row.note,
    createdAt: row.createdAt,
  }));
}

/** What is waiting, oldest first. */
export async function queuedSuggestions(db: Db): Promise<QueuedSuggestion[]> {
  return toQueuedSuggestions(await queuedSuggestionRowsQuery(db));
}

/** A row that is not an object (it never is, since only this file writes it) reads as no fields. */
function parseFields(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Removes one — the server has it, or refused it for good. */
export async function dropQueuedSuggestion(db: Db, id: string): Promise<void> {
  await db.delete(queue).where(eq(queue.id, id));
}

export async function countQueuedSuggestions(db: Db): Promise<number> {
  return (await queuedSuggestionsCountQuery(db)).length;
}

/** The same question as a builder, for `useLiveQuery` (the indicator) — one builder, two readers, as
 * `pendingRowsQuery` is for the synced tables. */
export function queuedSuggestionsCountQuery(db: Db) {
  return db.select({ id: queue.id }).from(queue);
}

/** Empties the queue. `EVERY_ROW` for the reason `db/wipe.ts` gives. */
export async function wipeQueuedSuggestions(db: Db): Promise<void> {
  await db.delete(queue).where(EVERY_ROW);
}

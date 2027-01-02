import { and, asc, eq, ne } from 'drizzle-orm';

import { newId } from '../domain/ids';
import { isReportReason, type ReportKind, type ReportReason } from '../domain/report';
import { announceLocalWrite } from './dirty';
import { queuedReports as queue } from './schema';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';

/**
 * **Reports waiting on the phone (#57).** *Send report* writes one row here, as *Send suggestion* does
 * into `suggestionQueue.ts`, and `cloud/reports.ts` sends the queue after the suggestions. *Send* never
 * needs signal.
 *
 * Not one of §7's synced tables, so none of `db/dirty.ts`'s machinery — and, unlike the synced rows,
 * **never counted as unsynced**: a report waiting never holds a sign-out (spec §6.1), because the report
 * is the diver's word about someone else's text and not a part of their logbook. It still **announces
 * the write**, so the 10 s debounce of §7.5 fires as it does for any save.
 */

export interface QueuedReport {
  readonly id: string;
  readonly kind: ReportKind;
  /** What is reported: the place's id, or a review's (#43). */
  readonly placeId: string;
  readonly reason: ReportReason;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface NewReport {
  readonly kind: ReportKind;
  /** What is reported: the place's id, or a review's (#43). */
  readonly placeId: string;
  readonly reason: ReportReason;
  readonly note: string | null;
}

/**
 * Queues one report and returns the id of the row now queued. **One row per place:** a second report
 * for a place already waiting replaces the first (its reason, its note, its time) under a **new id** —
 * the server answers a resend of one id as "no change" and a new id for the same target as "replace",
 * so a report that was filed but whose answer was lost is replaced, never doubled.
 *
 * **The new row first, the old ones after, no transaction** (Drizzle's are synchronous on both
 * drivers, as `attachProfile` says). A write that fails (the full disk the report page's catch is for)
 * leaves the report already waiting in place; a failure between the two leaves both, which go oldest
 * first and end as the new one on the server, its replace rule. The other order lost the waiting
 * report on a failed insert (found in the PR's review).
 */
export async function queueReport(db: Db, report: NewReport): Promise<string> {
  const id = newId();
  announceLocalWrite();
  await db.insert(queue).values({
    id,
    kind: report.kind,
    placeId: report.placeId,
    reason: report.reason,
    note: report.note,
    createdAt: new Date().toISOString(),
  });
  await db
    .delete(queue)
    .where(and(eq(queue.kind, report.kind), eq(queue.placeId, report.placeId), ne(queue.id, id)));
  return id;
}

/**
 * What is waiting, oldest first. A reason this build does not know (a later build wrote it) reads as
 * `other`; a row of an unknown kind is skipped, since there is nothing it could name.
 */
export async function queuedReports(db: Db): Promise<QueuedReport[]> {
  const rows = await db.select().from(queue).orderBy(asc(queue.createdAt), asc(queue.id));
  const reports: QueuedReport[] = [];
  for (const row of rows) {
    if (row.kind !== 'site' && row.kind !== 'center' && row.kind !== 'review') continue;
    reports.push({
      id: row.id,
      kind: row.kind,
      placeId: row.placeId,
      reason: isReportReason(row.reason) ? row.reason : 'other',
      note: row.note,
      createdAt: row.createdAt,
    });
  }
  return reports;
}

/** Removes one — the server has it, or refused it for good. */
export async function dropQueuedReport(db: Db, id: string): Promise<void> {
  await db.delete(queue).where(eq(queue.id, id));
}

/** Empties the queue. `EVERY_ROW` for the reason `db/wipe.ts` gives. */
export function wipeQueuedReports(db: Db): void {
  db.delete(queue).where(EVERY_ROW).run();
}

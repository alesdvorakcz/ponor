import type { PlaceKind } from './placePicker';

/** What a report can be about: a public place (#57), or since #43 a review. */
export type ReportKind = PlaceKind | 'review';

/**
 * **Why a diver reports a public place (#57).** The four words the server stores in `reports.reason`
 * (`report_place` stores any other as `other`, never refusing it, since a later build may know more), in
 * the order the report page lists them. Kept apart from the
 * queue so the page, the queue and the sender share one list.
 */
export type ReportReason = 'offensive' | 'spam' | 'personal' | 'other';

export const REPORT_REASONS: readonly ReportReason[] = ['offensive', 'spam', 'personal', 'other'];

export function isReportReason(value: string): value is ReportReason {
  return (REPORT_REASONS as readonly string[]).includes(value);
}

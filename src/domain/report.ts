/**
 * **Why a diver reports a public place (#57).** The four words the server stores in `reports.reason`
 * (`report_place` refuses any other), in the order the report page lists them. Kept apart from the
 * queue so the page, the queue and the sender share one list.
 */
export type ReportReason = 'offensive' | 'spam' | 'personal' | 'other';

export const REPORT_REASONS: readonly ReportReason[] = ['offensive', 'spam', 'personal', 'other'];

export function isReportReason(value: string): value is ReportReason {
  return (REPORT_REASONS as readonly string[]).includes(value);
}

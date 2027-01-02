import { useSyncExternalStore } from 'react';

import { type Review } from '../../cloud/reviews';
import { reviewSignature } from '../../format/reviewFormat';

/**
 * **What the page that reports a review needs to say whose and where** (#43), handed over when the ⋯ opens it.
 * A review is never kept on the phone, so there is nothing to look it up in by its id; after a reload in a
 * browser the page has nothing to report and says so.
 */
export interface ReportedReview {
  id: string;
  who: string;
  at: string | null;
  place: string;
}

const subjects = new Map<string, ReportedReview>();
let sent: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export function aboutToReport(review: Pick<Review, 'id' | 'name' | 'username'>, place: string): void {
  subjects.set(review.id, { id: review.id, ...reviewSignature(review), place });
}

export function reviewToReport(id: string): ReportedReview | null {
  return subjects.get(id) ?? null;
}

/** The review says that its report went, until Ponor is closed: the report itself is nobody's to read back. */
export function reviewReported(id: string): void {
  sent = new Set([...sent, id]);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useReportedReviews(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => sent, () => sent);
}

/** Empties both, for a test. */
export function forgetReviewReports(): void {
  subjects.clear();
  sent = new Set();
}

/**
 * **What a pushed place becomes** (#54) — the fake sync server's copy of file 10's trigger,
 * `place_review_status` (`supabase/migrations/20260902090900_review.sql`), which is the rule's
 * owner. `reviewStatus.test.ts` holds this copy to the cases `supabase/tests/review.sql` runs
 * against Postgres, under the same names.
 *
 * The pushed `status` is a **wish**: `private` means keep the place to its creator, and every
 * other value means share it — `pending` from this build, `active` from a build ≤ 16 (which told a
 * guest their place "joins the community map when you sign in"), a word the server does not know,
 * or no value at all.
 *
 * - A held place that is public (`approvedAt` set), merged or hidden is never changed by a push:
 *   `'held'`, and the server keeps its status.
 * - A tombstone (`deleted`) is never a share: a held place keeps its status, a new one is `private`,
 *   and neither is approved.
 * - A share of a place the admin rejected counts only from a phone that has seen that rejection
 *   (`seenRejectedAt`, the pushed row's `rejected_at`, is the held one): a phone pushes before it
 *   pulls, so an edit made offline while the place was turned down still says `pending`. Anything
 *   else keeps the place `private`. This step is `push_changes`' (file 4), before the trigger runs.
 * - Otherwise: keep → `private`; share without a position → `private`; share a place the admin
 *   rejected → `pending`, trusted or not (a trusted diver does not overrule a rejection); share,
 *   trusted → `active`, approved now; share → `pending`.
 *
 * `held.createdBy` is carried so a caller can hand over the row it holds, and is not read: who
 * may write a place at all is RLS's question (file 3), answered before the trigger runs.
 */

export interface HeldPlace {
  readonly status: string;
  readonly approvedAt: string | null;
  readonly rejectedAt: string | null;
  readonly createdBy: string | null;
}

export interface ReviewInput {
  /** The row the server holds, or null for a place arriving for the first time. */
  readonly held: HeldPlace | null;
  /** The pushed `status`. */
  readonly wish: string | null;
  /** Whether the pusher is trusted (`is_trusted`). */
  readonly trusted: boolean;
  /** Whether the row, as it will be stored, has a position. */
  readonly hasPosition: boolean;
  /** Whether the row, as it will be stored, is a tombstone (`deleted_at` set). */
  readonly deleted: boolean;
  /** The pushed row's `rejected_at`: the rejection the pushing phone has pulled, or null. */
  readonly seenRejectedAt: string | null;
}

export interface ReviewOutcome {
  readonly status: string;
  /** Set it public now: `approved_at = now()`, `approved_via = 'trusted'`. */
  readonly approve: boolean;
}

const KEEP = 'private';
const SETTLED = ['merged', 'hidden'];

export function reviewStatusOf(input: ReviewInput): ReviewOutcome | 'held' {
  const { held, wish, trusted, hasPosition, deleted, seenRejectedAt } = input;
  if (held !== null && (held.approvedAt !== null || SETTLED.includes(held.status))) return 'held';
  if (deleted) return { status: held?.status ?? KEEP, approve: false };
  if (held?.status === KEEP && held.rejectedAt !== null && !sameInstant(seenRejectedAt, held.rejectedAt)) {
    return { status: 'private', approve: false };
  }
  if (wish === KEEP || !hasPosition) return { status: 'private', approve: false };
  if (held?.rejectedAt != null) return { status: 'pending', approve: false };
  if (trusted) return { status: 'active', approve: true };
  return { status: 'pending', approve: false };
}

/** Whether two timestamps name one instant, as Postgres compares `timestamptz`; null is none. */
function sameInstant(seen: string | null, held: string): boolean {
  return seen !== null && Date.parse(seen) === Date.parse(held);
}

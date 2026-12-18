import { db } from '../db/client';
import { pendingRowsQuery, type PushableTable } from '../db/dirty';
import { certifications, diveCenters, diveSamples, diveSites, dives, gearItems, placeVersions } from '../db/schema';
import { queuedSuggestionsCountQuery } from '../db/suggestionQueue';
import { readStartOverOwed, startOverOwedQuery } from '../db/syncState';
import { useLiveQuery } from '../db/useLiveQuery';

/**
 * **How many rows this device still owes the server, live.**
 *
 * DESIGN.md §7.5's last sentence — "a quiet indicator shows pending changes" — needs a number
 * that changes when a dive is saved and again when the sync that carries it lands.
 * `countUnsyncedRows` (cloud/sync.ts) answers the same question once, for §7.4's wipe; this is
 * the same question asked continuously, and both are built on `db/dirty.ts`'s one condition so
 * the gate and the indicator can never disagree about what "still owed" means.
 *
 * ── One read per table, written out ───────────────────────────────────────────────────────
 *
 * `useLiveQuery` subscribes to exactly one table — it reads `query.config.table` and re-runs
 * only when `addDatabaseChangeListener` names that table
 * (db/useLiveQuery.ts) — so six synced tables is six hooks. They are spelled
 * out rather than mapped over `SYNCED_TABLES` because a hook inside a loop is a hook whose
 * call order depends on a list, and React's rule is not negotiable for a list that "cannot"
 * change. What keeps this list honest instead is `usePendingChanges.test.tsx`, which compares
 * `PENDING_TABLES` against `cloud/sync.ts`'s own list: a table added to the protocol fails
 * that test rather than quietly being left out of the count. **It has now done exactly that
 * twice** — M3b's `certifications` turned it red first, and the dive-import task's
 * `dive_samples` again — which is the whole reason the tie is a test and not a comment.
 *
 * ── Why there is no `resolved` field, which is not an oversight ───────────────────────────
 *
 * `db/liveQuery.ts` owns the distinction between "nothing there" and "nothing read yet", and
 * §10 records it costing a diver their whole list for a frame. It is deliberately **not**
 * applied here, and the reason is that this indicator makes no statement at zero: it draws
 * nothing. A read that has not answered yet counts 0 and draws nothing; a device with nothing
 * owed counts 0 and draws nothing. There is no sentence for an unresolved read to get wrong,
 * so a `resolved` gate on it would be a guard that could not fail — which this codebase has
 * twice found to be worse than no guard, because it reads as a defence and defends nothing.
 *
 * The one thing that *would* need it is an indicator that said something at zero — "all
 * synced", a tick, anything — and §7 does not ask for one: it asks for an indicator that shows
 * pending changes. If that ever changes, this is where `isResolved` comes in.
 *
 * ── Failure is silence, on purpose ────────────────────────────────────────────────────────
 *
 * A count read that rejects leaves `data` at its last value and the indicator says whatever it
 * said before. §1 is the rule: a sync-side failure never blocks logging and never takes over a
 * screen, and there is nothing a diver could do about a failed count of their own dirty flags.
 */

/**
 * Every table §7 pushes, in `cloud/sync.ts`'s own order. Exported for the test that ties this
 * list to `SYNCED_TABLES` — see the docblock above for why the tie is a test rather than a
 * loop.
 */
export const PENDING_TABLES: readonly PushableTable[] = [
  dives,
  certifications,
  gearItems,
  placeVersions,
  diveSamples,
  diveSites,
  diveCenters,
];

/** How many rows across the whole device are waiting to go up. `0` is an ordinary answer and
 * is also what a device that has not read yet reports — see the docblock. */
export function usePendingChanges(): number {
  const pendingDives = useLiveQuery(pendingRowsQuery(db, dives));
  const pendingCards = useLiveQuery(pendingRowsQuery(db, certifications));
  const pendingGear = useLiveQuery(pendingRowsQuery(db, gearItems));
  const pendingVersions = useLiveQuery(pendingRowsQuery(db, placeVersions));
  const pendingSamples = useLiveQuery(pendingRowsQuery(db, diveSamples));
  const pendingSites = useLiveQuery(pendingRowsQuery(db, diveSites));
  const pendingCenters = useLiveQuery(pendingRowsQuery(db, diveCenters));
  // Not a synced table, so not in `PENDING_TABLES`: a suggestion still to be sent is owed all the same (#54).
  const pendingSuggestions = useLiveQuery(queuedSuggestionsCountQuery(db));
  // Nor is a start over the server has not run (#194), `countUnsyncedRows`' one change for it.
  const startOverOwed = useLiveQuery(startOverOwedQuery(db));

  return (
    pendingDives.data.length +
    pendingCards.data.length +
    pendingGear.data.length +
    pendingVersions.data.length +
    pendingSamples.data.length +
    pendingSites.data.length +
    pendingCenters.data.length +
    pendingSuggestions.data.length +
    (readStartOverOwed(startOverOwed.data) === null ? 0 : 1)
  );
}

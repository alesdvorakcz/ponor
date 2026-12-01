import { and, eq, ne } from 'drizzle-orm';

import { putDiveSamples } from './diveSamples';
import { getDive, liveDives, updateDive, type DivePatch } from './dives';
import { dives, type DiveSample } from './schema';
import { type Db } from './types';

/** Why a file cannot be attached to this dive. */
export type AttachRefusal =
  | { kind: 'heldBy'; diveId: string }
  | { kind: 'otherFile' }
  | { kind: 'gone' };

export type IdentityCheck = { ok: true; same: boolean } | { ok: false; refusal: AttachRefusal };

/**
 * **May this file's `(source, importId)` identity go on this dive?** (#25, spec §1 and §5.)
 *
 * In this order:
 * 1. the dive is not live (missing or soft-deleted) → `gone`;
 * 2. the dive already carries exactly this identity → `same` (the file only completes its profile);
 * 3. the dive carries a different identity, in either column → `otherFile` (attaching would
 *    re-point it, and re-importing the first file would then duplicate the dive);
 * 4. another **live** dive carries this identity → `heldBy` that dive;
 * 5. otherwise free.
 *
 * Deleted holders never block: Settings import keeps a deleted dive deleted
 * (db/importDives.ts), and the identity is free for a live dive to take, which that file's
 * lookup prefers (spec §7).
 */
export async function checkIdentity(
  db: Db,
  diveId: string,
  source: string,
  importId: string,
): Promise<IdentityCheck> {
  const dive = await getDive(db, diveId);
  if (dive === null || dive.deletedAt !== null) return { ok: false, refusal: { kind: 'gone' } };

  if (dive.importSource === source && dive.importId === importId) return { ok: true, same: true };
  if (dive.importSource !== null || dive.importId !== null) {
    return { ok: false, refusal: { kind: 'otherFile' } };
  }

  const [holder] = await db
    .select({ id: dives.id })
    .from(dives)
    .where(
      and(eq(dives.importSource, source), eq(dives.importId, importId), ne(dives.id, diveId), liveDives),
    )
    .limit(1);
  if (holder) return { ok: false, refusal: { kind: 'heldBy', diveId: holder.id } };

  return { ok: true, same: false };
}

/**
 * **Attaches one dive-computer file to a dive logged by hand** (#25, spec §5).
 *
 * Re-checks the identity first: another live dive may have taken it since the page opened. When
 * the dive already carries this file's identity, the merge happened earlier, so only the samples
 * are written and `patch` is ignored (the same rule as Settings import's completion, #9: only
 * the profile, never the dive). Otherwise `patch` is required.
 *
 * **Dive first, samples second, no transaction.** Drizzle's transactions are synchronous on both
 * drivers and these writers are not (DESIGN.md §10, #9), so the two writes cannot be atomic. In
 * this order a failure between them leaves a dive that carries the file's identity and has no
 * series — exactly the state the #9 completion in db/importDives.ts finishes, and the state the
 * `same` branch above lets the diver retry. The other order would leave an orphaned series with
 * nothing to point at the problem. Errors from either write propagate: the page says *Couldn't
 * save* and stays.
 */
export async function attachProfile(
  db: Db,
  diveId: string,
  input: {
    source: string;
    importId: string;
    patch: DivePatch | null;
    series: readonly DiveSample[] | null;
  },
): Promise<{ written: true } | { written: false; refusal: AttachRefusal }> {
  const check = await checkIdentity(db, diveId, input.source, input.importId);
  if (!check.ok) return { written: false, refusal: check.refusal };

  if (check.same) {
    if (input.series !== null) await putDiveSamples(db, diveId, input.series);
    return { written: true };
  }

  if (input.patch === null) {
    throw new Error(`attachProfile: a patch is required for a dive that does not hold the file's identity (${diveId})`);
  }
  await updateDive(db, diveId, input.patch);
  if (input.series !== null) await putDiveSamples(db, diveId, input.series);
  return { written: true };
}

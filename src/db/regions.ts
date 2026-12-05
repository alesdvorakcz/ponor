import { getTableColumns, isNull, sql } from 'drizzle-orm';

import type { DiveRegion } from '../domain/types';
import { inBatches } from './batches';
import { diveRegions } from './schema';
import type { Db } from './types';
import { EVERY_ROW } from './wipe';

/**
 * **The curated list of dive regions on this phone** (#91, DESIGN.md §6) — its one writer.
 *
 * Every phone pulls the whole list and none writes it: the research import and the admin do, on
 * the server. So this module has exactly two jobs, both §7's: apply what a pull delivered, and
 * forget it at sign-out with the rest of the catalogue. There is no dirty flag to clear and no
 * push to build, which is why the region list is not one of `cloud/sync.ts`' `SYNCED_TABLES`.
 */

/**
 * Writes the regions a pull delivered, each only where it is **newer** than the copy here — §7.2's
 * comparison, as `applyPulledRows` (db/dirty.ts) makes it for the pushed tables: a plain string
 * comparison of `updated_at` in the ISO-Z spelling both RPCs return. A tombstone is a row like any
 * other, so a retired region is stored retired rather than deleted; a place may still point at it.
 *
 * **The update set is every column but the id, derived from the table**, for `applyPulledRows`'
 * reason: a hand-written list is a column that arrives on first insert and never changes again.
 * Returns the ids actually written. A batch at a time, as `applyPulledRows` does it (#76).
 */
export async function applyPulledRegions(db: Db, rows: readonly DiveRegion[]): Promise<string[]> {
  if (rows.length === 0) return [];

  const set = Object.fromEntries(
    Object.entries(getTableColumns(diveRegions))
      .filter(([key]) => key !== 'id')
      .map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)] as const),
  );

  return inBatches(rows, async (batch) => {
    const written = await db
      .insert(diveRegions)
      .values([...batch])
      .onConflictDoUpdate({
        target: diveRegions.id,
        set,
        setWhere: sql`${sql.raw(`excluded.${diveRegions.updatedAt.name}`)} > ${diveRegions.updatedAt}`,
      })
      .returning({ id: diveRegions.id });

    return written.map((row) => row.id);
  });
}

/**
 * **The live region list** (#93) — every region but a retired one, unsorted: the site page names a
 * place's region by its id, and a list that shows them orders them itself. A query builder rather
 * than a read, so `useDiveRegions` can subscribe to it (`useLiveQuery`).
 */
export function liveRegionsQuery(db: Db) {
  return db.select().from(diveRegions).where(isNull(diveRegions.deletedAt));
}

/**
 * §7.4's sign-out erase, for the region list: it goes with the catalogue, because a signed-out
 * phone keeps nothing that came from the account (#28), and the next pull — a guest's download or
 * an account's first pull — brings it back whole. **`EVERY_ROW` is not decoration** — db/wipe.ts
 * has why: without a WHERE, SQLite truncates without telling anything on screen.
 */
export async function wipeDiveRegions(db: Db): Promise<void> {
  await db.delete(diveRegions).where(EVERY_ROW);
}

import type { SupabaseClient } from '@supabase/supabase-js';

import { dropQueuedReport, queuedReports } from '../db/reportQueue';
import type { Db } from '../db/types';
import type { PlaceKind } from '../domain/placePicker';
import { isPermanentRefusal } from './suggestions';

/**
 * **Sending the report queue (#57, spec §6.1): the half of *Send report* that needs signal.**
 *
 * The sync calls this right after `sendQueuedSuggestions`, and sign-out calls it beside it. Oldest first,
 * one call each, with the row's own id: the server files by it, so a call whose answer was lost and is
 * sent again files once.
 *
 *  · **Took it** → the row is deleted, and it is counted.
 *  · **A refusal a retry cannot fix** (`isPermanentRefusal`: the place is gone, hidden or not public) →
 *    the row is deleted and the sending goes on. The diver was thanked already.
 *  · **Anything else** — no signal, an expired session, a server that does not have the function yet
 *    (`PGRST202`, a build ahead of its *Applying #57*), a throw — → the row and the rest of the queue
 *    stay for the next cycle, and this **returns**.
 *
 * **It never throws**, unlike the suggestions' sending: a report is not part of the diver's logbook, so
 * nothing about one may fail a sync cycle or hold a sign-out (spec §2, anti-goals). It is not counted by
 * `countUnsyncedRows` for the same reason.
 */

/** The server's function that files a report. */
export const REPORT_RPC = 'report_place';

/** The words the server stores for each kind of place; the phone says `center`, the server `centre`. */
const SERVER_KIND: Record<PlaceKind, string> = { site: 'site', center: 'centre' };

/** How many reports the server took (a dropped one is not counted). Never throws. */
export async function sendQueuedReports(db: Db, client: SupabaseClient): Promise<number> {
  let filed = 0;
  try {
    for (const report of await queuedReports(db)) {
      const { error } = await client.rpc(REPORT_RPC, {
        p_id: report.id,
        p_kind: SERVER_KIND[report.kind],
        p_target_id: report.placeId,
        p_reason: report.reason,
        p_note: report.note,
      });
      if (error !== null && error !== undefined) {
        const code = (error as { code?: unknown }).code;
        if (!isPermanentRefusal(typeof code === 'string' ? code : undefined)) return filed;
        await dropQueuedReport(db, report.id);
        continue;
      }
      await dropQueuedReport(db, report.id);
      filed += 1;
    }
  } catch {
    // Nothing about a report may fail a cycle: what is left stays queued for the next one.
  }
  return filed;
}

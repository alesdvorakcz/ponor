import type { SupabaseClient } from '@supabase/supabase-js';

import { hasUnsentVersion } from '../db/placeVersions';
import { dropQueuedSuggestion, queuedSuggestions } from '../db/suggestionQueue';
import type { Db } from '../db/types';
import type { PlaceKind } from '../domain/placePicker';

/**
 * **Sending the queue (#54, strip 5): the half of *Send suggestion* that needs signal.**
 *
 * The sync calls this between its push and its pull, so a place the push just made public can take a
 * suggestion at once. Oldest first, one call each, with the row's own id: the server files by it
 * (`on conflict (id) do nothing`), so a call whose answer was lost and is sent again files once.
 *
 *  · **Took it** → the row is deleted.
 *  · **A refusal a retry cannot fix** (`isPermanentRefusal`) → the row is deleted and the sending goes
 *    on: one bad row must not hold up every later suggestion, nor the diver's sync. The diver is not
 *    told; they were thanked already, and the place is gone from their view.
 *  · **Anything else** (no signal, a paused server, a timeout, an expired session) → the row stays, the
 *    sending stops, and this throws, so the cycle fails as a failed push does and the engine's back-off
 *    tries again. Stopping rather than skipping keeps the order.
 *
 * **A suggestion waits for the diver's version of its place** (#55). The server marks that version's
 * fields *waiting* when it files the suggestion, so the version must be there first — and in one cycle
 * it is, since the push goes before this. But a version saved while the push was out (after its part
 * was read) is still owed when its queued suggestion comes up, and sent now the suggestion would mark
 * nothing. So when the next suggestion's place has an unsent version, the sending stops there — no
 * throw: the cycle ends as it would, and the next one, which that unsent row brings about, pushes the
 * version and then sends the queue in its order.
 */

/** The server's function for each kind of place. */
export const SUGGEST_RPC: Record<PlaceKind, string> = {
  site: 'suggest_site_edit',
  center: 'suggest_center_edit',
};

/** The argument that names the place, which differs by function. */
const PLACE_ARGUMENT: Record<PlaceKind, string> = { site: 'p_site_id', center: 'p_center_id' };

/**
 * SQLSTATEs the suggest functions raise for something no retry fixes: `23503` no public place to
 * suggest on, `22023` bad fields (or nothing to send, or a cleared position), `42703` a field a
 * suggestion may not propose. `28000` (no user) is deliberately not here: signing in again fixes it.
 */
const PERMANENT_REFUSALS: readonly string[] = ['23503', '22023', '42703'];

export function isPermanentRefusal(code: string | undefined): boolean {
  return code !== undefined && PERMANENT_REFUSALS.includes(code);
}

/** How many suggestions the server took (a dropped one is not counted). Throws on a retryable failure. */
export async function sendQueuedSuggestions(db: Db, client: SupabaseClient): Promise<number> {
  let filed = 0;
  for (const suggestion of await queuedSuggestions(db)) {
    if (await hasUnsentVersion(db, suggestion.placeId)) break;
    const rpc = SUGGEST_RPC[suggestion.kind];
    const { error } = await client.rpc(rpc, {
      p_id: suggestion.id,
      [PLACE_ARGUMENT[suggestion.kind]]: suggestion.placeId,
      p_fields: suggestion.fields,
      p_note: suggestion.note,
    });
    if (error !== null && error !== undefined) {
      const code = (error as { code?: unknown }).code;
      if (!isPermanentRefusal(typeof code === 'string' ? code : undefined)) {
        // The server's own text stays on `cause`, never in the message (`cloud/auth.ts` says why).
        throw new Error(`${rpc}: the server refused the call`, { cause: error });
      }
      await dropQueuedSuggestion(db, suggestion.id);
      continue;
    }
    await dropQueuedSuggestion(db, suggestion.id);
    filed += 1;
  }
  return filed;
}

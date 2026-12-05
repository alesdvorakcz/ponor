import type { SupabaseClient } from '@supabase/supabase-js';

import { storeSiteDetails } from '../db/siteDetailsCache';
import type { Db } from '../db/types';
import { parseSiteDetails, type SiteDetails } from '../domain/siteDetails';

/**
 * **Fetching a site's researched detail** (#91, DESIGN.md §5–§6).
 *
 * One call to `site_details` (file 9), which answers one site's document or null, to a guest as to
 * a signed-in diver (#28) — so there is no session check here. A good answer replaces the phone's
 * copy and a null forgets it; **a failed call touches nothing**, so the page goes on showing the
 * last copy offline (`readSiteDetails`); **a failed save keeps the answer** (`keepCopy`). Nothing in
 * the dive form waits on this.
 *
 * As everywhere in `cloud/`, the server's own text is not in the message it throws; the original
 * travels on `cause`.
 */
export const SITE_DETAILS_RPC = 'site_details';

export async function fetchSiteDetails(client: SupabaseClient, db: Db, siteId: string): Promise<SiteDetails | null> {
  const { data, error } = await client.rpc(SITE_DETAILS_RPC, { p_site_id: siteId });
  if (error !== null && error !== undefined) {
    throw new Error(`${SITE_DETAILS_RPC}: the server refused the call`, { cause: error });
  }

  const fetchedAt = new Date().toISOString();
  if (data === null || data === undefined) {
    await keepCopy(db, siteId, null, fetchedAt);
    return null;
  }

  // An answer that is not this site's document is a confused server, not an empty page: keep the
  // copy this phone has rather than replace it with something it cannot show.
  const parsed = parseSiteDetails(data);
  if (parsed === null || parsed.siteId !== siteId) {
    throw new Error(`${SITE_DETAILS_RPC}: the server answered with no document for this site`);
  }
  await keepCopy(db, siteId, data, fetchedAt);
  return parsed;
}

/**
 * Makes the answer the phone's copy, and **a failed save does not fail the fetch** (#93's review): the
 * server answered, so the page shows that answer rather than the older copy as one that could not be
 * refreshed. What the failure costs is the copy alone, which stays the one before (or none) until a
 * later opening saves again. The swallow is specified rather than silent, on `similarSites`'
 * reasoning: there is nothing the diver could do with the sentence. Nothing is logged, for
 * `cloud/auth.ts`'s reason: §9's Sentry turns console output into breadcrumbs.
 */
async function keepCopy(db: Db, siteId: string, document: unknown, fetchedAt: string): Promise<void> {
  try {
    await storeSiteDetails(db, siteId, document, fetchedAt);
  } catch {
    // Specified above: the answer stands, and the copy waits for the next fetch.
  }
}

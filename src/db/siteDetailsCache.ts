import { eq } from 'drizzle-orm';

import { parseSiteDetails, type SiteDetails } from '../domain/siteDetails';
import { siteDetailsCache } from './schema';
import type { Db } from './types';

/**
 * **The phone's copy of a site's researched detail** (#91) — the one writer of `site_details_cache`.
 *
 * It keeps the document `site_details` returned **as it came**, and parses it when read: a field a
 * newer server adds is stored by this build and drawn by the build that knows it. Device-only and
 * public, so nothing here is synced, flagged or wiped at sign-out; `cloud/siteDetails.ts` is the one
 * caller that writes, after a fetch.
 */

/**
 * The cached detail for a site, parsed, with the phone's clock at the fetch that saved it; null when
 * this phone never fetched it, or cannot read the copy.
 */
export async function readSiteDetailsCopy(
  db: Db,
  siteId: string,
): Promise<{ details: SiteDetails; fetchedAt: string } | null> {
  const rows = await db
    .select({ document: siteDetailsCache.document, fetchedAt: siteDetailsCache.fetchedAt })
    .from(siteDetailsCache)
    .where(eq(siteDetailsCache.siteId, siteId));
  const row = rows.at(0);
  if (row === undefined) return null;
  try {
    const details = parseSiteDetails(JSON.parse(row.document));
    return details === null ? null : { details, fetchedAt: row.fetchedAt };
  } catch {
    // A copy this build cannot read is no copy: the next fetch replaces it.
    return null;
  }
}

/** The cached detail for a site, parsed; null when this phone never fetched it, or cannot read the copy. */
export async function readSiteDetails(db: Db, siteId: string): Promise<SiteDetails | null> {
  return (await readSiteDetailsCopy(db, siteId))?.details ?? null;
}

/**
 * Keeps what the server answered for a site, replacing any earlier copy. A `null` document is the
 * server saying the site has no detail (any more), so the copy here goes too. `fetchedAt` is the
 * caller's clock, for "last updated" on the page — never compared with anything the server sent.
 */
export async function storeSiteDetails(db: Db, siteId: string, document: unknown, fetchedAt: string): Promise<void> {
  if (document === null) {
    await db.delete(siteDetailsCache).where(eq(siteDetailsCache.siteId, siteId));
    return;
  }
  const row = { siteId, document: JSON.stringify(document), fetchedAt };
  await db
    .insert(siteDetailsCache)
    .values(row)
    .onConflictDoUpdate({ target: siteDetailsCache.siteId, set: { document: row.document, fetchedAt } });
}

import { useEffect, useState } from 'react';

import { cloud } from '../cloud/supabase';
import { fetchSiteDetails } from '../cloud/siteDetails';
import { db } from '../db/client';
import { readSiteDetailsCopy } from '../db/siteDetailsCache';
import type { SiteDetailsState } from '../domain/sitePage';

/**
 * **A site's researched detail for the page: the saved copy first, a fresh one after** (#93).
 *
 * The page never states something before it knows. While the phone's copy is being read and the
 * server asked, it is `loading`; a copy found shows at once (`offline: false` while the ask runs);
 * a good answer is `fresh` (the document, or null when the server has none — the copy is gone), even
 * one the phone could not save (`fetchSiteDetails`' `keepCopy`);
 * a failed ask keeps the copy and says so (`offline: true`, the stored `fetchedAt`) or, with no copy,
 * is `unavailable`. A build with no backend is a failed ask. One ask per mount and per site; a
 * different site starts over, and an answer that lands after unmount or a site change is dropped.
 */
export function useSiteDetails(siteId: string | undefined): SiteDetailsState {
  // Tagged with its site so a state from the previous site is never read as this one's.
  const [held, setHeld] = useState<{ siteId: string; state: SiteDetailsState } | null>(null);

  useEffect(() => {
    if (siteId === undefined) return;
    let current = true;
    const set = (state: SiteDetailsState) => {
      if (current) setHeld({ siteId, state });
    };

    void (async () => {
      let copy: Awaited<ReturnType<typeof readSiteDetailsCopy>> = null;
      try {
        copy = await readSiteDetailsCopy(db, siteId);
      } catch {
        // An unreadable table is no copy.
      }
      if (copy !== null) set({ kind: 'copy', details: copy.details, fetchedAt: copy.fetchedAt, offline: false });

      try {
        if (!cloud.configured) throw new Error('no backend in this build');
        set({ kind: 'fresh', details: await fetchSiteDetails(cloud.client, db, siteId) });
      } catch {
        set(
          copy === null
            ? { kind: 'unavailable' }
            : { kind: 'copy', details: copy.details, fetchedAt: copy.fetchedAt, offline: true },
        );
      }
    })();

    return () => {
      current = false;
    };
  }, [siteId]);

  return held !== null && held.siteId === siteId ? held.state : { kind: 'loading' };
}

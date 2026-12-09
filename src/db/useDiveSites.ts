import { useMemo } from 'react';

import { overlayPlaces } from '../domain/ownVersion';
import { type DiveSite } from '../domain/types';
import { diveSiteRowsQuery } from './catalogue';
import { db } from './client';
import { isResolved, useCurrentError } from './liveQuery';
import { useLiveQuery } from './useLiveQuery';
import { useOwnVersions } from './useOwnVersions';

export interface DiveSiteListState {
  /** Every site the device holds that may be offered — `diveSiteRowsQuery`'s own filter: live,
   * and `status = 'active'` (or the diver's own `pending` / `private`), so a duplicate an admin
   * merged away is not drawn on the map beside the site it was merged into (db/catalogue.ts).
   * **As the diver sees each one** (#55): a site they keep a version of has their fields laid over
   * it (`overlayPlaces`, domain/ownVersion.ts) — the name, the position and every other field they
   * changed. `[]` until both reads have answered. Unsorted, because a map has no order. */
  sites: DiveSite[];
  /**
   * Whether **both** reads have produced an answer yet — the sites and the diver's versions
   * (`useOwnVersions`), each rows or a failure (`isResolved`, db/liveQuery.ts). The same name and
   * the same meaning as `useDives`' and `useCertifications`' own `resolved`, which is the
   * requirement rather than a coincidence: three hooks growing three vocabularies for one fact is
   * §4.1's defining defect. Both, since #55, because sites drawn before the versions answer would
   * show the public name and pin for a moment where the diver keeps their own.
   *
   * **It matters more here than on either of those**, because the honest empty case is the
   * common one. `dive_sites` reaches a device only through a pull (§5, §7), and nothing creates
   * a site yet — so this table is empty on every device today, and "the catalogue holds no
   * sites" and "the catalogue has not been read" are the same `[]`. A community layer that said
   * "no sites yet" before it had looked would be the false statement `resolved` exists to stop,
   * on the one layer where it is indistinguishable from the truth.
   */
  resolved: boolean;
  /**
   * Set when the catalogue could not be read at all, and **only while that failure is still what
   * the read last said** (`useCurrentError`, db/liveQuery.ts — `useLiveQuery` never clears its
   * own `error`).
   *
   * The Map tab reports it rather than ignoring it, for the reason §3's Settings list reports a
   * failed certification read: "couldn't read the catalogue" and "there are no community sites yet" are
   * different sentences, and today they would look identical — an empty layer is the expected
   * state, which is exactly what would let a failure hide inside it for ever.
   *
   * The catalogue's read only: a failed read of the diver's versions leaves the sites public
   * (`useOwnVersions`), and "couldn't read the catalogue" would be untrue of it.
   */
  error: Error | undefined;
}

/**
 * **The device's copy of the community catalogue, live, as the diver sees it** — §5's *"the
 * compact site/center catalogue syncs to every device"*, read for the first time by anything on
 * screen, and since #55 with the diver's own versions laid over it.
 *
 * `db/catalogue.ts` has owned this table since M2d and nothing has drawn from it: §2.3's
 * autocomplete still suggests from the diver's own history alone, so the Map tab's community
 * layer (§3: *"toggle to explore all community sites"*) is the catalogue's first reader. That
 * is worth saying plainly because of what it implies about the empty state — the layer is not a
 * placeholder waiting on code, it is a real read of a real table that has nothing in it yet, and
 * it fills the day a pull brings sites down.
 *
 * **Its own hook rather than a field on `useDives()`**, for the reason `useCertifications` records
 * at length: merging a second read into the dives read once let a failed *settings* read blank
 * the whole logbook. Here the direction that matters is that a failed catalogue read must not
 * take the diver's own pins off the map — they are two layers, and only one of them is being
 * read by this.
 *
 * **Two live reads, one memo** (#55): the sites, and the diver's versions (`useOwnVersions` —
 * `useLiveQuery` reads one plain table, so the versions are a read of their own), laid together by
 * `overlayPlaces`. That is what puts the diver's own name and pin on the Map tab, in the picker
 * and its distances, in the Sites directory and its search, and in Stats' region counts, with no
 * change to any of them. The memo holds the array still until either read answers anew; with no
 * version on any site it is the rows exactly as `useLiveQuery` holds them. **Ordering is
 * deliberately absent**: a map has no first site.
 *
 * **Screens call this; components take the answer as a prop** — the rule `useUnitSystem` states,
 * so `DiveMap` stays a pure function of its props that a test can render without a database.
 */
export function useDiveSites(): DiveSiteListState {
  const rows = useLiveQuery(diveSiteRowsQuery(db));
  const own = useOwnVersions();
  const resolved = isResolved(rows) && own.resolved;
  const sites = useMemo(
    () => (resolved ? overlayPlaces('site', rows.data, own.versions) : []),
    [resolved, rows.data, own.versions],
  );
  return { sites, resolved, error: useCurrentError(rows) };
}

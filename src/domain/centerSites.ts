import { divesOfRow } from './catalogueDives';
import { distanceKm } from './geo';
import { pointOf } from './mapSites';
import { NEAR_YOU_SHOWN } from './placePicker';
import { foldForMatching } from './search';
import { siteDiveLookup, type DiveSitePair } from './siteDives';
import { type DiveCenter, type DiveSite } from './types';

/**
 * **Where a centre goes** (#196, DESIGN.md §0.6): the sites of `DiveCenter.siteIds` as the centre's
 * page lists them, each with how far it is from the centre and how many of the diver's dives were there.
 *
 * **Only the sites handed over are listed**, and the caller hands over what this device holds and may
 * show (`useDiveSites`). That is how an id the device does not have, and a hidden, merged or deleted
 * site, are left out without a word: the centre's list keeps them (§6).
 *
 * **The diver's own first, then the nearest.** Sites they have dived lead, as *Dived here* leads in
 * the picker, and within each half the nearest to the centre comes first. A site with no distance,
 * because it or the centre has no position, comes after those that have one, by its folded name as
 * the directories stand (`browseCatalogue`), and by id so that equal rows never swap.
 *
 * **Every dive at the site counts, whichever centre it was with**: the row says *3 of your dives*, the
 * number the site's own page opens on.
 */
export interface CenterSiteRow<T> {
  site: T;
  /** From the centre, or null where either has no position. */
  km: number | null;
  dives: number;
}

/** How many stand before *Show all N*: as many as *Near you* shows in the picker, whose row it is. */
export const CENTER_SITES_SHOWN = NEAR_YOU_SHOWN;

export function centerSiteRows<T extends Pick<DiveSite, 'id' | 'name' | 'latitude' | 'longitude'>>(
  center: Pick<DiveCenter, 'latitude' | 'longitude' | 'siteIds'>,
  sites: readonly T[],
  dives: readonly DiveSitePair[],
): CenterSiteRow<T>[] {
  const listed = new Set(center.siteIds);
  if (listed.size === 0) return [];
  const from = pointOf(center);
  const lookup = siteDiveLookup(dives);
  return sites
    .filter((site) => listed.has(site.id))
    .map((site) => {
      const at = pointOf(site);
      return {
        row: { site, km: from === null || at === null ? null : distanceKm(from, at), dives: divesOfRow(lookup, site).length },
        folded: foldForMatching(site.name ?? ''),
      };
    })
    .sort(
      (a, b) =>
        Number(b.row.dives > 0) - Number(a.row.dives > 0) ||
        compare(a.row.km ?? Infinity, b.row.km ?? Infinity) ||
        compare(a.folded, b.folded) ||
        compare(a.row.site.id, b.row.site.id),
    )
    .map(({ row }) => row);
}

const compare = <V extends number | string>(a: V, b: V): number => (a < b ? -1 : a > b ? 1 : 0);

import { distanceKm } from './geo';
import { pointOf, type MapPoint } from './mapSites';
import type { DiveCenter, DiveSite } from './types';

/**
 * **Which of the last dive's two places comes along when a dive is logged from a place** (#157).
 *
 * Carry-over (§2.1) assumes the next dive is where the last one was. A dive opened from a place says
 * where it is, so from far away the last dive's centre (or, from a centre, its site) is on another
 * trip: a wrong centre that looks filled in is worse than an empty row. Everything else still carries.
 */

/** Further than this is another trip (the owner's call on b157's strip 2). */
export const FAR_KM = 100;

/** The place a dive is being logged from, as the diver sees it (#55). */
export type PlaceToLog = { kind: 'site'; place: DiveSite } | { kind: 'center'; place: DiveCenter };

type Located = Parameters<typeof pointOf>[0];

/** Where the last dive was: at its site, or at its centre when the site cannot say. */
export function lastDiveAt(site: Located | null, center: Located | null): MapPoint | null {
  return (site && pointOf(site)) ?? (center && pointOf(center));
}

/** Whether the last dive's other place carries. An unknown position is no reason to drop anything. */
export function carriesOtherPlace(last: MapPoint | null, pressed: MapPoint | null): boolean {
  return last === null || pressed === null || distanceKm(last, pressed) <= FAR_KM;
}

/**
 * **What the map beside a list shows** (#181): every site of the list, not only the hundred on the page.
 * Made by the Worker, the camera too: the app's rule for it brings the app's every word along, and the
 * browser is handed none of that. So the browser takes only the types from here.
 */
import { nearestLongitude, regionFor } from '@app/domain/mapSites';

import type { ListedSite } from '../catalogueLists';
import type { PlaceLine } from '../placeWords';

/** What stands there: a site nobody has confirmed, one somebody has, or a dive centre. */
export type MarkOf = 0 | 1 | 2;
export type ListMark = [longitude: number, latitude: number, of: MarkOf, line: PlaceLine];
/** The south-west and the north-east corner of what is to be seen. */
export type Bounds = [[number, number], [number, number]];

export interface PlacesMapData {
  marks: ListMark[];
  bounds: Bounds;
}

/** The map's own ends: Mercator has no poles. */
const HIGHEST = 85;
const onMap = (latitude: number): number => Math.min(Math.max(latitude, -HIGHEST), HIGHEST);
/** Five places, a metre, which is what the catalogue gives (file 16). */
const rounded = (degrees: number): number => Math.round(degrees * 1e5) / 1e5;

/** Null when no site has a position: there is nothing to draw. */
export function placesMapData<T extends Pick<ListedSite, 'latitude' | 'longitude'>>(sites: readonly T[], lineOf: (site: T) => PlaceLine, markOf: (site: T) => MarkOf): PlacesMapData | null {
  const placed = sites.flatMap((site) => (site.latitude === null || site.longitude === null ? [] : [{ site, latitude: site.latitude, longitude: site.longitude }]));
  const region = regionFor(placed);
  if (region === null) return null;
  const { latitude, longitude, latitudeDelta, longitudeDelta } = region;
  return {
    // Beside the camera the short way round the world, not a world away from it.
    marks: placed.map(({ site, ...at }) => [rounded(nearestLongitude(at.longitude, longitude)), at.latitude, markOf(site), lineOf(site)]),
    bounds: [
      [rounded(longitude - longitudeDelta / 2), rounded(onMap(latitude - latitudeDelta / 2))],
      [rounded(longitude + longitudeDelta / 2), rounded(onMap(latitude + latitudeDelta / 2))],
    ],
  };
}

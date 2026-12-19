import { distanceKm } from './geo';
import { NEAREST_MARKS, type MapPoint, type MapRegion } from './mapSites';

/**
 * **Where the Map tab opens for a diver with no dives of their own to open on** (issue #158, the
 * owner's pick 2 B; DESIGN.md §3). With dives it opens on them, which is `regionFor`'s
 * (domain/mapSites.ts). Without, around the diver when Ponor may already use the location, else on
 * one of the two views below. Which of them applies, and when it is decided, is
 * `hooks/useOpeningView.ts`.
 */

/** Europe, Africa and the Red Sea: as much of the world as a phone held upright shows, over the
 * stretch that holds 58 % of the catalogue's sites. */
export const EUROPE_AFRICA: MapRegion = { latitude: 25, longitude: 20, latitudeDelta: 110, longitudeDelta: 120 };

/** Every place people dive, for a window with the width for it: Hawaii to Fiji, Svalbard to Tasmania. */
export const WORLD: MapRegion = { latitude: 15, longitude: 10, latitudeDelta: 130, longitudeDelta: 340 };

/** The view the map opens on when there is neither a dive nor a position to open around. */
export function openingView(window: { width: number; height: number }): MapRegion {
  return window.width > window.height ? WORLD : EUROPE_AFRICA;
}

/** The nearest it looks, each way, in kilometres: ten reefs in one bay would otherwise open the map on the bay. */
export const NEAREST_KM = 25;

/** How far it looks while the device holds too few sites to measure by: the first download. */
export const UNKNOWN_KM = 100;

/** Room past the last site it reaches, so its mark does not stand on the map's edge. */
const PADDING = 1.15;

const KM_PER_DEGREE = 111.32;

/**
 * **Around the diver, as close as the ten nearest sites allow.** A fixed distance was drawn first and
 * was wrong inland: 50 km around Prague holds one site and eleven dive centres, while the tenth site
 * is 127 km away. No upper limit either: from Denver it is 1,640 km, and the view is a continent,
 * which is the truth about diving from Denver.
 *
 * Both spans are held to what a map accepts: near a pole the middle would otherwise put an edge past 90°.
 */
export function aroundRegion(at: MapPoint, sites: readonly MapPoint[]): MapRegion {
  const tenth = sites.map((site) => distanceKm(at, site)).sort((a, b) => a - b)[NEAREST_MARKS - 1];
  const reach = (tenth === undefined ? UNKNOWN_KM : Math.max(tenth, NEAREST_KM)) * PADDING;
  const halfLatitude = Math.min(reach / KM_PER_DEGREE, 90 - Math.abs(at.latitude));
  const narrowing = Math.max(Math.cos((at.latitude * Math.PI) / 180), 1e-6);
  return {
    latitude: at.latitude,
    longitude: at.longitude,
    latitudeDelta: halfLatitude * 2,
    longitudeDelta: Math.min((reach * 2) / (KM_PER_DEGREE * narrowing), 360),
  };
}

/** How far off the middle still counts as on it: a twentieth of what the map shows, about 20 points on a phone. */
const ON_THE_MIDDLE = 1 / 20;

/**
 * **Whether a map stands on a point** (#159): what keeps *Show where I am* standing on. Measured by what
 * the map shows rather than in metres, since the Map shows 60 km around the diver and the picker's map
 * two. The longitudes are compared the short way round, across the 180° line too.
 */
export function centredOn(region: MapRegion, at: MapPoint): boolean {
  const apart = Math.abs(region.longitude - at.longitude) % 360;
  return (
    Math.abs(region.latitude - at.latitude) <= region.latitudeDelta * ON_THE_MIDDLE &&
    Math.min(apart, 360 - apart) <= region.longitudeDelta * ON_THE_MIDDLE
  );
}

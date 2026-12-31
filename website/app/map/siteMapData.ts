/**
 * **What the map on a site's page shows** (#181): the site and the places near it. Made by the Worker
 * with the rest of the page; the browser only draws it (`drawSiteMap.client.ts`).
 */
import { nearestLongitude } from '@app/domain/mapSites';
import { unnamedSite } from '@app/format/display';

import { sitePath } from '../address';
import type { NearPlace, PublicSite } from '../siteAnswer';

/** The page's own place, a site or a dive centre, one somebody confirmed that divers dive at, and one nobody has yet. */
export type MarkKind = 'here' | 'centre' | 'confirmed' | 'other';

export interface Mark {
  type: 'Feature';
  /** `path` is the place's page; the page's own place has none. */
  properties: { kind: MarkKind; name: string; path: string | null };
  geometry: { type: 'Point'; coordinates: [longitude: number, latitude: number] };
}

export interface SiteMapData {
  center: [longitude: number, latitude: number];
  /** How far from there the farthest mark is, each way, in degrees. */
  reach: [longitude: number, latitude: number];
  marks: { type: 'FeatureCollection'; features: Mark[] };
}

/** Five places, a metre, which is what the catalogue gives (file 16). */
const rounded = (degrees: number): number => Math.round(degrees * 1e5) / 1e5;

type Positioned = Pick<PublicSite, 'name' | 'latitude' | 'longitude'>;

/** Null for a place nobody knows the position of: its page has no map. */
export function siteMapData(site: Positioned, near: readonly NearPlace[], here: 'here' | 'centre' = 'here'): SiteMapData | null {
  if (site.latitude === null || site.longitude === null) return null;
  const center: SiteMapData['center'] = [site.longitude, site.latitude];

  const mark = (place: Positioned, kind: MarkKind, path: string | null): Mark[] =>
    place.latitude === null || place.longitude === null
      ? []
      : [
          {
            type: 'Feature',
            properties: { kind, name: place.name?.trim() || unnamedSite(), path },
            // Beside the site the short way round the world, not a world away from it.
            geometry: { type: 'Point', coordinates: [rounded(nearestLongitude(place.longitude, center[0])), place.latitude] },
          },
        ];
  const features = [
    ...mark(site, here, null),
    ...near.flatMap((place) => mark(place, place.research === 'verified' ? 'confirmed' : 'other', sitePath(place))),
  ];

  const farthest = (axis: 0 | 1) => Math.max(...features.map(({ geometry }) => Math.abs(geometry.coordinates[axis] - center[axis])));
  return { center, reach: [farthest(0), farthest(1)], marks: { type: 'FeatureCollection', features } };
}

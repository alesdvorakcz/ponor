import { router } from 'expo-router';

import { type MapFocus } from '../domain/mapFocus';
import { type MapPoint } from '../domain/mapSites';
import { mapFocusHref } from '../navigation/mapFocusLink';

/**
 * **Where *Show on map* goes** (issue #21): Ponor's own map, pointed at the place.
 *
 * The map is pushed over the page (`navigation/mapFocusLink.ts` says why it is pushed rather than
 * the Map tab switched to). **The browser does the same since #26**, now that it draws a real map
 * (`DiveMap.web.tsx`): until then it had its own `showOnMap.web.ts` that opened OpenStreetMap,
 * because pointing the browser's sentence of a map at a place showed nothing.
 *
 * `point` and `label` were that file's, and are unread here; they stay because every caller passes
 * them, and dropping them is a change to the callers that #26 did not need.
 */
export function showOnMap(focus: MapFocus, _point: MapPoint, _label: string): void {
  router.push(mapFocusHref(focus));
}

/** The mark *Show on map* earns: Ponor's own map is a page, in the browser too since #26 (until
 * then the browser's twin earned ↗, since OpenStreetMap left Ponor). */
export const SHOW_ON_MAP_MARK: 'page' | 'out' = 'page';

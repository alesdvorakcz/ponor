import type { PlaceKind } from '../domain/placePicker';
import { firstParam } from './placePick';

/**
 * The link to a new dive at a place (#157), and how `/dive/new` reads it back.
 *
 * **The place travels in the address**, unlike a pick's answer (`placePick.ts`): a reload in a browser
 * keeps the form at its place, and *Cancel* still knows which page to land on when nothing is beneath.
 */

/** The place a new dive was opened from: what the address says, before anything has read the row. */
export interface PressedPlace {
  kind: PlaceKind;
  id: string;
}

export interface LogDiveHref {
  /** The route's own path, checked by typed routes against `src/app/dive/new.tsx`. */
  pathname: '/dive/new';
  params: { site: string } | { center: string };
}

export function logDiveHref(kind: PlaceKind, id: string): LogDiveHref {
  return { pathname: '/dive/new', params: kind === 'site' ? { site: id } : { center: id } };
}

/** The place an address names, or `null` for *+*'s. A param is text anyone can type into a link. */
export function pressedPlaceFrom(params: { site?: string | string[]; center?: string | string[] }): PressedPlace | null {
  const site = firstParam(params.site);
  if (site) return { kind: 'site', id: site };
  const center = firstParam(params.center);
  return center ? { kind: 'center', id: center } : null;
}

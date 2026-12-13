import { router } from 'expo-router';

import { newId } from '../domain/ids';
import { type MapPoint } from '../domain/mapSites';
import type { PlaceKind } from '../domain/placePicker';
import { backToSites } from './leaveScreen';

/**
 * **Handing a position back to the create page** (issue #30) — `navigation/placePick.ts`'s shape
 * for the second screen in the app that returns a value: the placing screen (`/pick/position`),
 * pushed by *Choose on map* on *New dive site* / *New dive centre*, hands the point under its pin
 * back to the page that pushed it.
 *
 * Everything that file says about why a registry (a callback cannot travel in a URL), why module
 * state (it outlives a few seconds, and a reload loses it harmlessly), and why completing is
 * idempotent holds here unchanged, one screen down: a settled token does nothing, a token this
 * module never saw (a JS reload under the open screen) still goes back, and going back happens
 * even when the page throws on the point, so a failure there cannot leave the map standing.
 *
 * **Reloaded in the browser there is no page to go back to** (#177), and no request to say which kind
 * the place was: the placing screen asks *Where is the site?* then, so it is left for the sites.
 */

/** What the placing screen needs: which catalogue to draw, the place's name for its card, and
 * where to open — the page's own pin, when it holds one. */
export interface PositionPickRequest {
  kind: PlaceKind;
  name: string;
  start: MapPoint | null;
  onPlace: (point: MapPoint) => void;
}

const requests = new Map<string, PositionPickRequest>();
const settled = new Set<string>();

/** Registers the request under a fresh token and pushes the placing screen. */
export function openPositionPicker(request: PositionPickRequest): void {
  const token = newId();
  requests.set(token, request);
  router.push({ pathname: '/pick/position', params: { token } });
}

/** The request behind a token, or null when it was completed, forgotten or lost to a reload. */
export function positionPickRequest(token: string): PositionPickRequest | null {
  return requests.get(token) ?? null;
}

/** Delivers the point once, settles the token, and goes back to the page. */
export function completePositionPick(token: string, point: MapPoint): void {
  if (settled.has(token)) return;
  const request = requests.get(token);
  requests.delete(token);
  settled.add(token);
  try {
    request?.onPlace(point);
  } finally {
    backToSites();
  }
}

/** Drops a request without delivering anything — the screen closed with no point — and settles
 * the token, so a press that lands after `‹ Cancel` cannot go back a second time. */
export function forgetPositionPick(token: string): void {
  requests.delete(token);
  settled.add(token);
}

import { router } from 'expo-router';

import { newId } from '../domain/ids';
import { type MapPoint } from '../domain/mapSites';
import type { PlaceKind } from '../domain/placePicker';

/**
 * **Handing a position back to the create page** (issue #30) — `navigation/placePick.ts`'s shape
 * for the second screen in the app that returns a value: the placing screen (`/pick/position`),
 * pushed by the position's *Set position* card or *Position* row on *New dive site* / *New dive
 * centre* (*Choose on map* until #162), hands the point under its pin back to the page that pushed it.
 *
 * Everything that file says about why a registry (a callback cannot travel in a URL), why module
 * state (it outlives a few seconds, and a reload loses it harmlessly), and why completing is
 * idempotent holds here unchanged, one screen down: a settled token does nothing, a token this
 * module never saw (a JS reload under the open screen) still goes back, and going back happens
 * even when the page throws on the point, so a failure there cannot leave the map standing.
 */

/** What the placing screen needs: which catalogue to draw, the place's name for its card, and
 * where to open — the page's own pin, when it holds one. */
export interface PositionPickRequest {
  kind: PlaceKind;
  name: string;
  start: MapPoint | null;
  /** `altitude` is the phone's fix's (`PositionOutcome.altitude`: iOS only, vouched for), handed
   * back only when the pin was placed on the phone's own position (#162, #31's offer). */
  onPlace: (point: MapPoint, altitude?: number) => void;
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

/** Delivers the point once, with the altitude when the pin was on the phone's own position (#162),
 * settles the token, and goes back to the page. */
export function completePositionPick(token: string, point: MapPoint, altitude?: number): void {
  if (settled.has(token)) return;
  const request = requests.get(token);
  requests.delete(token);
  settled.add(token);
  try {
    request?.onPlace(point, altitude);
  } finally {
    router.back();
  }
}

/** Drops a request without delivering anything — the screen closed with no point — and settles
 * the token, so a press that lands after `‹ Cancel` cannot go back a second time. */
export function forgetPositionPick(token: string): void {
  requests.delete(token);
  settled.add(token);
}

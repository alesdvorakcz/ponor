import { router } from 'expo-router';

import { newId } from '../domain/ids';
import { pointOf, type MapPoint } from '../domain/mapSites';
import type { PlaceKind } from '../domain/placePicker';
import type { Entry, Salinity, WaterBody } from '../domain/types';

/**
 * Handing a pick back to the dive form — the one place that makes a pushed screen *return a
 * value*, which expo-router routes cannot do.
 *
 * The picker (and the *New dive site / centre* pages stacked on it, and a near-match's own site
 * page stacked on *New dive site*) are routes pushed over the dive form, which stays mounted underneath with its half-typed values. A route's params are
 * strings in a URL, so a callback cannot travel through them; instead the form registers a
 * request here under a fresh token, pushes the picker with only that token as its param, and the
 * picker (or a page stacked above it) completes the token. Today those are the picker's rows, the
 * *New dive site / centre* pages, a near-match's site page, and — added with #161 — the map page
 * (`/pick/site/map`, `/pick/center/map`) and a centre's page (`/center/[id]`) opened from a card. Completing calls the form's
 * `onPick` once and closes the screens that were pushed for the pick.
 *
 * **The picker has a second answer: *Clear*** (#156), on the card over its search that shows the place
 * the field holds. It calls the form's `onClear` in `onPick`'s place and is one answer with it: whatever
 * comes first settles the token, and everything below about completing holds for it too.
 *
 * **The registry is module state on purpose.** A request holds a function and the form's live
 * context, neither of which survives a URL, and it only needs to outlive the few seconds the
 * picker is open. The cost is that a JS reload under an open picker loses it — which is why
 * completing a token this module does not know *must not throw and must still close the
 * screens*: the diver is left looking at the form, unchanged, rather than at a stuck picker.
 *
 * **Completing is idempotent, and that is the registry's job, not each screen's.** A token is
 * *settled* once it has been completed or forgotten, and completing a settled token does nothing
 * at all: `onPick` has run (or never will), and the screens it would close are already going — a
 * second `dismiss` would pop the dive form itself and lose what was typed in it. So a double tap,
 * a pick racing `‹ Cancel`, or the next completer (the map picker, #30) cannot reach the form
 * twice, whatever guards its screen does or does not keep.
 *
 * That leaves two kinds of token this module cannot find, and they must be told apart: a **settled**
 * one (do nothing) and one it **never saw** in this JS context — the reload above — which still
 * closes the screens. Settled tokens are therefore remembered rather than only deleted; a token is
 * a short string and there is one per pick, so the set lives as long as the app does. The one cost:
 * under Fast Refresh in a dev build, the picker's unmount effect re-runs and forgets its token, so a
 * pick on that still-open page then does nothing and `‹ Cancel` is the way off.
 *
 * **A page that found no request when it opened does not complete at all; it leaves by its own plain
 * way out** (`navigation/leaveScreen.ts`, #177). A browser makes two such pages, and completing would
 * strand the diver on both. A reload takes the form too, so there is no screen to close to. And Forward,
 * after Back, opens the page again with the token its closing settled, for which completing does
 * nothing. The pick reaches no form in either case, because the request that knew the form is gone.
 */

/** What the picker needs to know about the dive being edited — the water and the entry type.
 * `siteId` lets a centre pick look at the chosen site. `diveId` is the dive under edit, null in
 * create mode: the picker leaves it out of *Dived here*, as the form leaves it out of its own
 * history (DiveFormScreen.tsx's `history`).
 *
 * The water and the entry are what a new site would inherit (`siteFactsFrom`), so the entry is
 * already the site's shape: a set, holding the dive's one way in or nothing (#31). The dive's pin
 * was handed over too until #39 took the position off the dive. */
export interface DiveContext {
  entry: Entry[];
  salinity: Salinity | null;
  waterBody: WaterBody | null;
  siteId: string | null;
  diveId: string | null;
}

/** A chosen place: always a catalogue row. Emptying the field is the request's `onClear`, never a pick
 * of nothing. */
export type PlacePick = { id: string; name: string };

export interface PlacePickRequest {
  kind: PlaceKind;
  /** What the form holds now, so the picker can show it, mark its row and offer to clear it. */
  selected: { id: string | null; name: string } | null;
  dive: DiveContext;
  onPick: (pick: PlacePick) => void;
  /** The diver cleared the field from the picker. The form decides what the empty row then says: it
   * alone knows whether the value was carried. */
  onClear: () => void;
}

const requests = new Map<string, PlacePickRequest>();
/** Tokens completed or forgotten — see "Completing is idempotent" above. */
const settled = new Set<string>();

/** Registers the request under a fresh token and pushes the picker for its kind. */
export function openPlacePicker(request: PlacePickRequest): void {
  const token = newId();
  requests.set(token, request);
  router.push({ pathname: request.kind === 'site' ? '/pick/site' : '/pick/center', params: { token } });
}

/**
 * A route param as one string: expo-router types a param as `string | string[]`, and the picker's
 * `token` and the create page's `name` are each sent once, so the first is the one.
 */
export function firstParam(param: string | string[] | undefined): string | undefined {
  return Array.isArray(param) ? param[0] : param;
}

/**
 * **A point carried in a route's params** (issue #30: the picker's *Create a site here* opens the
 * create page on the pinned point). A param is text anyone can type into a link, so both halves
 * must parse as finite numbers on the earth (`pointOf`'s own test) or there is no point at all.
 */
export function pointFromParams(latitude: string | undefined, longitude: string | undefined): MapPoint | null {
  if (latitude === undefined || longitude === undefined || latitude.trim() === '' || longitude.trim() === '') return null;
  return pointOf({ latitude: Number(latitude), longitude: Number(longitude) });
}

/**
 * The most screens a pick can ever close: the deepest page is a near-match's site page on a create
 * page opened from the map page's pin (picker 1 + map 2 + create 3 + site page 4). Dismissing more
 * would pop past the picker and take the dive form itself, losing what was typed in it.
 */
export const PICK_DEPTH_MAX = 4;

/**
 * How many screens a pick closes, as a page was told in its `depth` route param. The picker now
 * has pages of its own — a map, a place's page opened from a card — so a pick can sit one, two or
 * more screens above the form, and each page passes on its own depth plus one. A param is text
 * anyone can type into a link, so only a whole number from 1 up to `PICK_DEPTH_MAX` counts; anything else is the
 * `fallback` the page would have closed anyway.
 */
export function depthParam(param: string | string[] | undefined, fallback: number): number {
  const text = firstParam(param);
  if (text === undefined || !/^\d+$/.test(text.trim())) return fallback;
  const depth = Number(text);
  return Number.isInteger(depth) && depth >= 1 && depth <= PICK_DEPTH_MAX ? depth : fallback;
}

/** The request behind a token, or null when it was completed, forgotten or lost to a reload. */
export function placePickRequest(token: string): PlacePickRequest | null {
  return requests.get(token) ?? null;
}

/**
 * Delivers the pick to the form once, settles the token, and closes `screensToClose` screens —
 * 1 from the picker itself, 2 from a create page or the map page stacked on it, 3 from a near-match's
 * site page stacked on that (*Use this site*, PR #35), and more from pages opened on those (#161).
 * Anything that is not a whole number of 1 or more closes just 1, never none. A token already settled does
 * nothing; one this module never saw (a reload) still closes the screens. The screens close even
 * when `onPick` throws, so a failure in the form cannot leave the picker standing over it.
 */
export function completePlacePick(token: string, pick: PlacePick, screensToClose: number): void {
  answer(token, (request) => request.onPick(pick), screensToClose);
}

/** Empties the form's field from the picker (#156): `completePlacePick` in every way but the answer. */
export function clearPlacePick(token: string, screensToClose: number): void {
  answer(token, (request) => request.onClear(), screensToClose);
}

/** The one answer a token gets, whichever of the two it is — see `completePlacePick`. */
function answer(token: string, tell: (request: PlacePickRequest) => void, screensToClose: number): void {
  if (settled.has(token)) return;
  const request = requests.get(token);
  requests.delete(token);
  settled.add(token);
  try {
    if (request !== undefined) tell(request);
  } finally {
    router.dismiss(Number.isInteger(screensToClose) && screensToClose >= 1 ? screensToClose : 1);
  }
}

/** Drops a request without delivering anything — the picker closed with no pick — and settles the
 * token, so a pick that lands after `‹ Cancel` cannot close a second screen. */
export function forgetPlacePick(token: string): void {
  requests.delete(token);
  settled.add(token);
}

/**
 * Whether the request behind a token has been answered or dropped. *New dive site* asks it when
 * something would close it: *Use this site* on a near-match's page closes the half-written page under
 * it, and the site that was chosen is the diver's answer about what they had typed (#143).
 */
export function placePickSettled(token: string): boolean {
  return settled.has(token);
}

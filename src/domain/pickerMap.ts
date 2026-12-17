import { distanceKm } from './geo';
import { regionFor, type MapPoint, type MapRegion } from './mapSites';

/**
 * ── The picker's map: where it opens, and when a point may be kept (issue #30) ──────────────
 *
 * The site and centre pickers can show a map (§0.6), and the create pages can place a new place
 * on one. Two questions are decided here, pure, so the screens only carry them out: **where the
 * map opens**, and **whether a point picked on it is precise enough to store**.
 */

/**
 * **The widest view a point may be stored from** — a `longitudeDelta` of 0.05°, about 4 km across a
 * phone at 43° N, where a fingertip's few points are some 50 m on the ground. A stored pin claims
 * precision (M2l's 100 m rule, `COARSEST_USABLE_FIX_M` in platform/location.ts): a pin dropped on a
 * map showing a whole country would be kilometres off and look exact. Zoomed out past this, a tap
 * on the water flies in instead of dropping a pin, and placing's *Use this position* waits.
 */
export const PLACING_MAX_DELTA = 0.05;

/** Whether a point picked on a map showing `region` is precise enough to keep. */
export function preciseEnough(region: MapRegion): boolean {
  return region.longitudeDelta <= PLACING_MAX_DELTA;
}

/** Below a millionth of a degree (about 10 cm) a centre has not moved: a map reporting where it
 * opened may round it. */
const SAME_CENTRE = 1e-6;

/**
 * **Whether the map has been moved since it opened on `opened`** — its centre has gone somewhere
 * else; a change of zoom alone is no move. Placing asks this when it opened on a point the diver
 * did not choose (#30, final review).
 */
export function movedFrom(opened: MapRegion, settled: MapRegion): boolean {
  return (
    Math.abs(settled.latitude - opened.latitude) > SAME_CENTRE ||
    Math.abs(settled.longitude - opened.longitude) > SAME_CENTRE
  );
}

/**
 * **How near the phone's own position a pin counts as on it** — 50 m (#162). Placing's *Show where
 * I am* finds a fix; while the pin sits within this of it the card says *your position*, and only
 * then may the fix's altitude go back with the point (#31's offer): further off, that altitude
 * would be the height of somewhere else.
 */
export const ON_YOUR_POSITION_M = 50;

/** Whether `pin` is on the phone's own position `fix` — within `ON_YOUR_POSITION_M` of it. */
export function onYourPosition(pin: MapPoint, fix: MapPoint): boolean {
  return distanceKm(pin, fix) * 1000 <= ON_YOUR_POSITION_M;
}

/**
 * **A single place's view of `point`** — `regionFor`'s own zoom for one point (`MIN_REGION_DELTA`,
 * "a dive site with its shoreline"), which is precise enough by construction. Where a tap on the
 * water flies when the map was too far out to pin it, and where placing opens on a known point.
 */
export function zoomTowards(point: MapPoint): MapRegion {
  // One point always frames: `regionFor` returns null only for none.
  return regionFor([point]) as MapRegion;
}

/** What the map could open on, most telling first (see `pickerMapOpening`). */
export interface OpeningInput {
  /** A place the diver asked to see on the map (a card's *Show on map*), when they did. */
  chosen: MapPoint | null;
  /** The diver's position, when access is already granted and it was read quietly. */
  fix: MapPoint | null;
  /** The place the field already holds, when it has a position. */
  selected: MapPoint | null;
  /** The centre picker's dive site, when the dive is paired to one with a position; null for
   * sites. */
  anchor: MapPoint | null;
  /** The places the diver has dived (of the picker's kind) that have a position. */
  dived: readonly MapPoint[];
}

/**
 * **Where the picker's map opens** (issue #161, spec section 4): on the place the diver asked to see
 * (`chosen`, zoomed towards); else on the place the field already holds; else, in the centre
 * picker, on the dive's own site — the centres near it are the likely ones; else on the diver's
 * position; else framing the places the diver has dived. **With none of those it answers
 * `'ask'`**: the screen asks for the rough location and opens on `refusedRegion` if that is refused.
 *
 * The held place now beats the position. The position used to lead because it was only ever there
 * after a *Near me* press, an explicit "show me where I am". Now it is read quietly whenever access
 * is already granted, so it is always there, and letting it win would pull the map away from a
 * place the dive already holds, which is what the diver came to look at.
 */
export function pickerMapOpening(input: OpeningInput): MapRegion | 'ask' {
  for (const point of [input.chosen, input.selected, input.anchor, input.fix]) {
    if (point !== null) return zoomTowards(point);
  }
  return regionFor(input.dived) ?? 'ask';
}

/**
 * **Whether the screen needs the diver's position to decide where the map opens**: only when no
 * place was asked for, held or anchored, since each of those wins over the position. The screen
 * skips the quiet read (and any prompt) when this is false.
 */
export function needsPosition(input: Omit<OpeningInput, 'fix'>): boolean {
  return input.chosen === null && input.selected === null && input.anchor === null;
}

/**
 * **Most of the earth in one view** — what a phone holding no place opens on when refused. Inside
 * MapKit's limits rather than on them: a region reaching a pole or spanning the whole 360° is one
 * some versions refuse outright ("Invalid Region"), and a phone's map shows the same world either way.
 */
export const WORLD_REGION: MapRegion = { latitude: 20, longitude: 0, latitudeDelta: 120, longitudeDelta: 180 };

/**
 * **Where the map opens when the location was refused**: zoomed out on every place the phone holds,
 * or the whole world when it holds none (a guest's first dive) — a tap on the water still drops a
 * pin once zoomed in.
 */
export function refusedRegion(all: readonly MapPoint[]): MapRegion {
  return regionFor(all) ?? WORLD_REGION;
}

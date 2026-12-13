import { nearestLongitude, type MapPoint, type MapRegion } from './mapSites';

/**
 * ── Which marks on the map carry their name, and on which side (issue #84) ─────────────────
 *
 * The owner's pick D puts **a name beside every mark** — the look of the map he sent as the one he
 * likes — and a name is a rectangle about a hundred points wide. A bay with nine sites in it is
 * nine of those rectangles, which is why DiveMap's marks carried no visible name until now (M3c:
 * *"a bay with nine sites in it would be nine overlapping labels"*). This module is the answer to
 * that sentence: **a label is drawn only where it fits**, and the marks that say the most get the
 * room first.
 *
 * **The rule, in the order it is applied:**
 *
 *  1. **The chosen mark first**, so the place a sheet is describing is named whenever it can be.
 *     Its label may cover a neighbouring mark **drawn beneath its own** — a lower `layer`, which
 *     is DiveMap's `MARK_Z` — and never one at its level or above: MapKit keeps a chosen mark at
 *     its kind's level rather than lifting it (DiveMap's `MARK_Z` note measured that), so a
 *     focused community site's name laid over one of the diver's pills would be drawn under it.
 *  2. **Then the diver's own places, most dives first; then centres; then community sites.** The
 *     same order as DiveMap's `MARK_Z` — the mark that says the most wins an overlap — applied to
 *     the one thing marks now compete for that `zIndex` cannot settle.
 *  3. **Each label tries the mark's right side, then its left**, and takes the first that stays on
 *     screen and covers neither another label nor another mark — nor a chosen mark's halo, which
 *     is wider than the mark (`clearRadius`). Neither fits: no label — the mark is still drawn,
 *     still pressable, and named by its sheet or page.
 *
 * **Pure, and asked again whenever the camera settles** (`onRegionChangeComplete`), never per
 * frame of a gesture: a pinch shows the labels it started with until it comes to rest, then the set
 * that fits the new zoom. Zooming in names more marks, which is the gesture a diver already makes
 * to tell a crowded bay apart.
 *
 * **Projected, not measured.** The map knows exactly where a coordinate lands, but asking it is an
 * asynchronous native call per mark; projecting from the settled region is synchronous, testable,
 * and correct to within a point or two at the zoom a label can be read at. A label's width is
 * likewise estimated from its text (`estimateLabelWidth`), so two labels that only just touch may
 * be judged a few points apart either way — which the gap below absorbs.
 *
 * **The label's sizes come from what draws it** (`LabelMetrics`, passed in by DiveMap from
 * theme/styles.ts' `MAP_LABEL_METRICS`), never a copy of them here, so placing a label and
 * drawing it cannot disagree about how big it is.
 */

/** Which side of its mark a label is drawn on. */
export type LabelSide = 'right' | 'left';

/** One mark that would like a name drawn beside it. */
export interface LabelCandidate {
  id: string;
  point: MapPoint;
  /** Half the mark's drawn width, in points — its own label starts this far from the coordinate,
   * plus the gap. */
  markRadius: number;
  /** Half the width of what the mark puts on the map, which every other label keeps clear of: the
   * mark itself, or for a chosen mark its halo, which is wider than the grown mark. */
  clearRadius: number;
  /** The label's width in points (`estimateLabelWidth`). */
  labelWidth: number;
  /** Higher is placed first; the chosen mark is always placed before any other. */
  priority: number;
  /** Which marks are drawn over which, the higher on top (DiveMap's `MARK_Z`): a chosen mark's
   * label may cover only a mark with a lower layer than its own. */
  layer: number;
  chosen: boolean;
}

/** **How big a label is drawn**, in points — the pill DiveMap draws (`mapLabel`,
 * theme/styles.ts), which owns these numbers. */
export interface LabelMetrics {
  /** The pill's height. */
  height: number;
  /** Between a mark's edge and the near end of its label. */
  gap: number;
  /** The pill's padding on each side of its text. */
  padding: number;
  /** The widest the pill is drawn; a longer name is cut with an ellipsis inside it. */
  maxWidth: number;
}

/** The map's size in points, from its layout. */
export interface MapSize {
  width: number;
  height: number;
}

/**
 * Points added to every estimated width. The pill's pointer reaches back into the gap rather than
 * past the pill's far end, so this is slack, not the pointer: a misjudged width drops a label
 * rather than letting two touch.
 */
const ESTIMATE_SLACK = 4;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Web Mercator's y for a latitude — what a map's vertical axis is linear in. */
export function mercatorY(latitude: number): number {
  const radians = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

/**
 * **Where a coordinate lands on the map, in points from its top-left corner**, for a camera
 * settled on `region`.
 *
 * **Fitted, as MapKit fits it**: a region is centred on its centre and scaled so that the whole of
 * it shows, so on a phone's tall map the longitude span fills the width and more latitude than was
 * asked for shows above and below. One scale serves both axes — Mercator is conformal — and it is
 * the smaller of the two the region would need. Measured, not assumed: projecting the requested
 * region onto the map's whole height spread the marks apart vertically, and a name was placed over
 * a mark it judged to be clear of. A region the map itself reported already has the view's shape,
 * so both scales agree and the fit changes nothing.
 *
 * **The short way round the world**: −179.98 is just across 180° from a camera at 179.95, not a world
 * away from it, and a map draws it there (review of PR #187).
 */
export function projectPoint(point: MapPoint, region: MapRegion, size: MapSize): { x: number; y: number } {
  const toX = (longitude: number) => (longitude * Math.PI) / 180;
  const ySpan = mercatorY(region.latitude + region.latitudeDelta / 2) - mercatorY(region.latitude - region.latitudeDelta / 2);
  const scale = Math.min(size.width / toX(region.longitudeDelta), size.height / ySpan);
  return {
    x: size.width / 2 + (toX(nearestLongitude(point.longitude, region.longitude)) - toX(region.longitude)) * scale,
    y: size.height / 2 - (mercatorY(point.latitude) - mercatorY(region.latitude)) * scale,
  };
}

/**
 * **A label's width from its text**, in points: Archivo Medium at 12.5 averages a little over
 * half its size per character, plus the pill's padding — and **never more than the pill is drawn**
 * (`maxWidth`), since a longer name is cut with an ellipsis rather than widening it. Unbounded, a
 * thirty-letter name was judged about 250 pt wide: dropped where its real pill fitted, and its
 * phantom pushing its neighbours' names off too. An estimate on purpose — see this module's note —
 * and generous rather than tight (`ESTIMATE_SLACK`).
 */
export function estimateLabelWidth(name: string, metrics: Pick<LabelMetrics, 'padding' | 'maxWidth'>): number {
  return Math.min(Math.ceil(name.length * 7.2) + metrics.padding * 2, metrics.maxWidth) + ESTIMATE_SLACK;
}

/** **Where a label is drawn** beside its mark at `p`, on `side` — one rectangle for placing a
 * label and for finding what a press landed on, so the two cannot disagree. */
function labelRect(
  p: { x: number; y: number },
  side: LabelSide,
  c: Pick<LabelCandidate, 'markRadius' | 'labelWidth'>,
  metrics: Pick<LabelMetrics, 'height' | 'gap'>,
): Rect {
  const top = p.y - metrics.height / 2;
  const bottom = top + metrics.height;
  const near = c.markRadius + metrics.gap;
  return side === 'right'
    ? { left: p.x + near, top, right: p.x + near + c.labelWidth, bottom }
    : { left: p.x - near - c.labelWidth, top, right: p.x - near, bottom };
}

/**
 * **Which mark a press on the map landed on** — its drawn mark or the name `placed` gave it — or
 * null for the open map (#30). On iOS only a mark's 22 pt box answers as a marker (§0.5), so a
 * press on its name, or on a wide count pill's ends, reaches the map instead, and a picker would
 * take it for the water beside the place the diver meant.
 *
 * The press is a coordinate, projected as the marks are, so it and they share one frame whatever
 * the map does with its own insets. An overlap goes to the chosen mark, then to the one drawn on
 * top (`layer`), as a finger would meet them.
 */
export function markAtPress(
  pressed: MapPoint,
  candidates: readonly LabelCandidate[],
  placed: ReadonlyMap<string, LabelSide>,
  region: MapRegion,
  size: MapSize,
  metrics: Pick<LabelMetrics, 'height' | 'gap'>,
): string | null {
  if (size.width <= 0 || size.height <= 0 || region.longitudeDelta <= 0 || region.latitudeDelta <= 0) return null;
  const p = projectPoint(pressed, region, size);
  const inside = (r: Rect) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
  const order = [...candidates].sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.layer - a.layer);
  for (const c of order) {
    const at = projectPoint(c.point, region, size);
    const r = c.markRadius;
    if (inside({ left: at.x - r, top: at.y - r, right: at.x + r, bottom: at.y + r })) return c.id;
    const side = placed.get(c.id);
    if (side !== undefined && inside(labelRect(at, side, c, metrics))) return c.id;
  }
  return null;
}

/**
 * **Which mark a press was meant for**, when it is known to have landed on one: the mark or the name it
 * is on (`markAtPress`), else the nearest. For the browser's map, where a mark answers over the whole
 * square it is drawn in and the squares of two marks close together overlap (#158).
 */
export function markMeant(
  pressed: MapPoint,
  candidates: readonly LabelCandidate[],
  placed: ReadonlyMap<string, LabelSide>,
  region: MapRegion,
  size: MapSize,
  metrics: Pick<LabelMetrics, 'height' | 'gap'>,
): string | null {
  const on = markAtPress(pressed, candidates, placed, region, size, metrics);
  if (on !== null || size.width <= 0 || size.height <= 0) return on;
  const p = projectPoint(pressed, region, size);
  let nearest: { id: string; away: number } | null = null;
  for (const c of candidates) {
    const at = projectPoint(c.point, region, size);
    const away = Math.hypot(at.x - p.x, at.y - p.y);
    if (nearest === null || away < nearest.away) nearest = { id: c.id, away };
  }
  return nearest?.id ?? null;
}

/**
 * **Which marks get a label, and on which side** — the rule in this module's note. Marks that get
 * none are absent from the answer. A region or size of zero places nothing.
 */
export function placeLabels(
  candidates: readonly LabelCandidate[],
  region: MapRegion,
  size: MapSize,
  metrics: Pick<LabelMetrics, 'height' | 'gap'>,
): Map<string, LabelSide> {
  const placed = new Map<string, LabelSide>();
  if (size.width <= 0 || size.height <= 0 || region.longitudeDelta <= 0 || region.latitudeDelta <= 0) return placed;
  const at = new Map(candidates.map((c) => [c.id, projectPoint(c.point, region, size)]));
  const map: Rect = { left: 0, top: 0, right: size.width, bottom: size.height };
  // Every mark is an obstacle, so a label never covers a mark it does not belong to — every mark
  // that is on the map, that is: a label never leaves the map, so a mark wholly off it can never be
  // in one's way, and a catalogue the size of a country's need not be compared against it.
  const marks: { id: string; layer: number; rect: Rect }[] = [];
  for (const c of candidates) {
    const p = at.get(c.id) as { x: number; y: number };
    const r = c.clearRadius;
    const rect = { left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r };
    if (overlaps(rect, map)) marks.push({ id: c.id, layer: c.layer, rect });
  }
  const labels: Rect[] = [];
  const order = [...candidates].sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.priority - a.priority);
  for (const c of order) {
    const p = at.get(c.id) as { x: number; y: number };
    if (p.x < 0 || p.x > size.width || p.y < 0 || p.y > size.height) continue;
    for (const side of ['right', 'left'] as const) {
      const rect = labelRect(p, side, c, metrics);
      const onScreen = rect.left >= 0 && rect.right <= size.width && rect.top >= 0 && rect.bottom <= size.height;
      if (!onScreen) continue;
      if (labels.some((l) => overlaps(l, rect))) continue;
      // The chosen mark's label may cover a mark drawn beneath its own, and only that (rule 1 in
      // this module's note).
      const covered = (m: { id: string; layer: number; rect: Rect }) =>
        m.id !== c.id && overlaps(m.rect, rect) && !(c.chosen && m.layer < c.layer);
      if (marks.some(covered)) continue;
      placed.set(c.id, side);
      labels.push(rect);
      break;
    }
  }
  return placed;
}

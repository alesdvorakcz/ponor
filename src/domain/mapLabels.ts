import { type MapPoint, type MapRegion } from './mapSites';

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
 *  1. **The chosen mark first**, so the place a sheet is describing is always named — its label
 *     may cover a neighbouring mark, since it is drawn above every mark, but never leaves the map.
 *  2. **Then the diver's own places, most dives first; then centres; then community sites.** The
 *     same order as DiveMap's `MARK_Z` — the mark that says the most wins an overlap — applied to
 *     the one thing marks now compete for that `zIndex` cannot settle.
 *  3. **Each label tries the mark's right side, then its left**, and takes the first that stays on
 *     screen and covers neither another label nor another mark. Neither fits: no label — the mark
 *     is still drawn, still pressable, and named by its sheet or page.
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
 */

/** Which side of its mark a label is drawn on. */
export type LabelSide = 'right' | 'left';

/** One mark that would like a name drawn beside it. */
export interface LabelCandidate {
  id: string;
  point: MapPoint;
  /** Half the mark's drawn width, in points — the label starts this far from the coordinate. */
  markRadius: number;
  /** The label's width in points (`estimateLabelWidth`). */
  labelWidth: number;
  /** Higher is placed first; the chosen mark is always placed before any other. */
  priority: number;
  chosen: boolean;
}

/** The map's size in points, from its layout. */
export interface MapSize {
  width: number;
  height: number;
}

/** A label's height in points — the pill DiveMap draws (`mapLabel`, theme/styles.ts). */
export const LABEL_HEIGHT = 22;
/** Between a mark's edge and its label's pointer, in points. */
export const LABEL_GAP = 6;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Web Mercator's y for a latitude — what a map's vertical axis is linear in. */
function mercatorY(latitude: number): number {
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
 */
export function projectPoint(point: MapPoint, region: MapRegion, size: MapSize): { x: number; y: number } {
  const toX = (longitude: number) => (longitude * Math.PI) / 180;
  const ySpan = mercatorY(region.latitude + region.latitudeDelta / 2) - mercatorY(region.latitude - region.latitudeDelta / 2);
  const scale = Math.min(size.width / toX(region.longitudeDelta), size.height / ySpan);
  return {
    x: size.width / 2 + (toX(point.longitude) - toX(region.longitude)) * scale,
    y: size.height / 2 - (mercatorY(point.latitude) - mercatorY(region.latitude)) * scale,
  };
}

/**
 * **A label's width from its text**, in points: Archivo Medium at 12.5 averages a little over
 * half its size per character, plus the pill's padding and its pointer. An estimate on purpose —
 * see this module's note — and generous rather than tight, so a misjudgement drops a label rather
 * than letting two overlap.
 */
export function estimateLabelWidth(name: string): number {
  return Math.ceil(name.length * 7.2) + 8 * 2 + 4;
}

/**
 * **Which marks get a label, and on which side** — the rule in this module's note. Marks that get
 * none are absent from the answer. A region or size of zero places nothing.
 */
export function placeLabels(
  candidates: readonly LabelCandidate[],
  region: MapRegion,
  size: MapSize,
): Map<string, LabelSide> {
  const placed = new Map<string, LabelSide>();
  if (size.width <= 0 || size.height <= 0 || region.longitudeDelta <= 0 || region.latitudeDelta <= 0) return placed;
  const at = new Map(candidates.map((c) => [c.id, projectPoint(c.point, region, size)]));
  // Every mark is an obstacle, so a label never covers a mark it does not belong to.
  const marks: { id: string; rect: Rect }[] = candidates.map((c) => {
    const p = at.get(c.id) as { x: number; y: number };
    return { id: c.id, rect: { left: p.x - c.markRadius, top: p.y - c.markRadius, right: p.x + c.markRadius, bottom: p.y + c.markRadius } };
  });
  const labels: Rect[] = [];
  const order = [...candidates].sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.priority - a.priority);
  for (const c of order) {
    const p = at.get(c.id) as { x: number; y: number };
    if (p.x < 0 || p.x > size.width || p.y < 0 || p.y > size.height) continue;
    const top = p.y - LABEL_HEIGHT / 2;
    const sides: [LabelSide, Rect][] = [
      ['right', { left: p.x + c.markRadius + LABEL_GAP, top, right: p.x + c.markRadius + LABEL_GAP + c.labelWidth, bottom: top + LABEL_HEIGHT }],
      ['left', { left: p.x - c.markRadius - LABEL_GAP - c.labelWidth, top, right: p.x - c.markRadius - LABEL_GAP, bottom: top + LABEL_HEIGHT }],
    ];
    for (const [side, rect] of sides) {
      const onScreen = rect.left >= 0 && rect.right <= size.width && rect.top >= 0 && rect.bottom <= size.height;
      if (!onScreen) continue;
      if (labels.some((l) => overlaps(l, rect))) continue;
      // The chosen mark's label may cover a neighbouring mark — it is drawn above every mark, and
      // the place its sheet is describing must be named (rule 1 in this module's note).
      if (!c.chosen && marks.some((m) => m.id !== c.id && overlaps(m.rect, rect))) continue;
      placed.set(c.id, side);
      labels.push(rect);
      break;
    }
  }
  return placed;
}

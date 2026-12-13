import { mercatorY, type MapSize } from './mapLabels';
import { normaliseLongitude, type MapPoint, type MapRegion } from './mapSites';

/**
 * ── Which marks the map draws, for where the camera is (issue #113) ───────────────────────
 *
 * Every mark DiveMap draws is a native view, and the map's whole set of them is handed over again
 * each time the camera comes to rest — so with the whole catalogue on (about 3,700 sites and 4,300
 * centres) a settle cost what all 8,000 cost, on screen or not, zoomed into one bay as much as at
 * the whole world. Measured on a Release build in the simulator: 126–176 ms of blocked JavaScript
 * per settle with the sites, 300–540 ms with the centres too, about 40 µs a mark (DESIGN.md §10 has
 * the rest). Two rules bring that down, and this module owns both.
 *
 * **1. Only the marks on the map and within half a map of its edges** (`inDrawnArea`). Half a map,
 * so a short pan finds its marks already there: the set is worked out again when the camera
 * settles, never during a gesture, so a pan of up to half the map's width shows marks that were
 * drawn before it began, and a longer one finds the far part bare until the finger lifts.
 * Projected as MapKit fits a region: a phone's map is taller than the region it was asked for, so
 * it shows more latitude than that region holds (`projectPoint`'s note), and a mark up there is on
 * screen. Until the map has a size, the region asked for is all there is to go by.
 *
 * **2. Zoomed out, only the marks that cover each other by half at most** (`appearSteps`, the
 * owner's pick B on the canvas board *Fewer marks when the map is zoomed out*). Culling alone left
 * the world view drawing 7,600 marks, most of them under others. Each mark gets **the zoom it is
 * first drawn at**, worked out once for the whole set rather than per camera, so zooming in only
 * ever adds marks and a pan never changes which are drawn — the map does not reshuffle under the
 * finger. The marks are taken in the order the caller gives, most important first: the diver's own
 * places, which are drawn at every zoom and in the way of every other mark, then sites, then
 * centres. Nothing is merged and nothing is counted, so this is not the clustering §3 turned down.
 */

/** How far past each edge of the map a mark is still drawn, in map widths and heights. */
export const DRAW_MARGIN = 0.5;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * **How much of the world the map shows** for a camera on `region` over a map of `size`: radians of
 * longitude across it and Mercator y down it. MapKit fits a region by one scale for both axes, the
 * smaller of the two the region needs, so a region taller than the map shows more longitude than it
 * asked for, and a wide one more latitude. Without a size, the region asked for is all there is.
 */
function shownSpans(region: MapRegion, size: MapSize): { spanX: number; spanY: number } {
  const spanX = radians(region.longitudeDelta);
  const spanY = mercatorY(region.latitude + region.latitudeDelta / 2) - mercatorY(region.latitude - region.latitudeDelta / 2);
  if (size.width <= 0 || size.height <= 0 || spanX <= 0 || spanY <= 0) return { spanX, spanY };
  const scale = Math.min(size.width / spanX, size.height / spanY);
  return { spanX: size.width / scale, spanY: size.height / scale };
}

/** **Whether a mark at a point is drawn**, for a camera settled on `region` over a map of `size`. */
export function inDrawnArea(region: MapRegion, size: MapSize, margin = DRAW_MARGIN): (point: MapPoint) => boolean {
  const centreY = mercatorY(region.latitude);
  const { spanX, spanY } = shownSpans(region, size);
  const reachX = spanX * (0.5 + margin);
  const reachY = spanY * (0.5 + margin);
  return (point) =>
    Math.abs(radians(normaliseLongitude(point.longitude - region.longitude))) <= reachX &&
    Math.abs(mercatorY(point.latitude) - centreY) <= reachY;
}

/**
 * **The step the dive centres are drawn from while the sites are on** (#158, the owner's pick): a
 * phone's map is then about 300 km across in Europe, and 470 km at the equator. Zoomed further out the
 * map answers *where to dive*, and the names on it are sites; with whom is the next question. A step
 * rather than kilometres because a step is what thinning counts in, so a wide window and a phone hold
 * centres back at the same density.
 */
export const CENTRES_FROM_STEP = 14;

/** One mark as thinning sees it: where it is, how big, and whether it is always drawn. */
export interface SpacedMark {
  id: string;
  point: MapPoint;
  /** Half the mark's drawn width, in points. */
  radius: number;
  /** The diver's own places: drawn at every zoom, and in the way of every other mark. */
  always: boolean;
}

/** **How close two marks may be drawn**, centre to centre, in points. */
export type Spacing = (a: SpacedMark, b: SpacedMark) => number;

/**
 * **Two marks may cover each other by half and no more** (the owner's pick B): their centres stay
 * at least half their two widths apart. A, where no two marks touched, read cleaner and lost where
 * diving is dense — a coast of a hundred sites looked like a lake with ten.
 */
export const halfOverlap: Spacing = (a, b) => (a.radius + b.radius) / 2;

/** Zoom steps per doubling of the map's scale: two, so a mark arrives within half a zoom level. */
const STEPS_PER_DOUBLING = 2;

/** Points across the whole world at step 0. */
const WORLD_POINTS = 256;

/**
 * **The step from which every mark is drawn** — zoom 18, about 250 m across a phone's map, well
 * short of MapKit's closest zoom so it is always reachable. A mark that never gets clear of another
 * is drawn from here: places at one coordinate (12 such spots in the catalogue of 2026-12-05, seven
 * of them a centre on a site) would otherwise be hidden for good.
 */
export const LAST_STEP = 36;

/**
 * **Which zoom step the camera is at** — one step per half doubling of the scale — over a map of
 * `size`, fitted as `inDrawnArea` fits it (review of PR #124): a region asked for, such as the one
 * the map opens on or flies to, may be taller than the map, and then the map shows more longitude
 * and is further out than its `longitudeDelta` says.
 */
export function zoomStep(region: MapRegion, size: MapSize): number {
  const { spanX } = shownSpans(region, size);
  const perWorld = (size.width * 2 * Math.PI) / Math.max(spanX, 1e-12);
  const step = Math.floor(STEPS_PER_DOUBLING * Math.log2(perWorld / WORLD_POINTS) + 1e-9);
  // A map narrower than the world at step 0, or one with no size yet, is at step 0, never below
  // it (review of PR #124): no step below 0 is worked out, so it would draw nothing at all.
  return Number.isFinite(step) ? Math.max(0, step) : 0;
}

/**
 * **The steps of a set of marks, worked out as far as they are asked for.** `drawnAt(id, step)`
 * says whether a mark is drawn at a zoom step, working the steps out up to that one first if they
 * are not yet; asked again further in, it carries on from where it stopped.
 *
 * Lazy because the whole ladder for the catalogue cost 70–150 ms of a Release build in the
 * simulator (review of PR #124: a stall on every switch in the layers sheet), and most of it is
 * the steps a zoomed-out map never needs: the marks drawn late are the crowded ones, and every step
 * walks them all. A map of the world asks for three or four steps; zooming in asks for the rest a
 * few at a time.
 */
export interface StepLadder {
  drawnAt: (id: string, step: number) => boolean;
}

/**
 * **The ladder for marks in the order given, most important first.** At each step, from the world
 * down, a mark not yet drawn is drawn when it keeps `spacing` from every mark already drawn — marks
 * drawn at an earlier step first, whatever their place in the order, so a mark once drawn is never
 * pushed out again. A mark marked `always` is drawn at step 0 whatever it covers. Worked on a grid
 * of cells as wide as the largest spacing, so each step is one pass over the marks not yet drawn.
 */
export function stepLadder(marks: readonly SpacedMark[], spacing: Spacing): StepLadder {
  const n = marks.length;
  const worldX = new Float64Array(n);
  const worldY = new Float64Array(n);
  const step = new Int16Array(n).fill(-1);
  const index = new Map<string, number>();
  let cell = 1;
  marks.forEach((m, i) => {
    worldX[i] = ((m.point.longitude + 180) / 360) * WORLD_POINTS;
    worldY[i] = ((Math.PI - mercatorY(m.point.latitude)) / (2 * Math.PI)) * WORLD_POINTS;
    index.set(m.id, i);
    // `spacing(a, b)` is at most the larger of `spacing(a, a)` and `spacing(b, b)` for any spacing
    // that grows with the marks' sizes, so the largest of these is wide enough for a cell.
    cell = Math.max(cell, spacing(m, m));
  });
  // A cell's key as one number: a column times a stride past any row (rows stay under 2^26 up to
  // `LAST_STEP`; past it a shared key only means a few more neighbours measured).
  const STRIDE = 2 ** 26;
  const drawn: number[] = [];
  let left = n;
  let next = 0;

  const workOut = (k: number) => {
    const scale = 2 ** (k / STEPS_PER_DOUBLING);
    // The map's x wraps at 180°, so the last column of cells borders the first, and a distance
    // across the seam is the short way round (review of PR #124: Fiji's reefs straddle it). The
    // columns split the world exactly, each at least a cell wide, so no column is a narrow
    // remainder that would put two close marks either side of the seam two columns apart.
    const width = WORLD_POINTS * scale;
    const columns = Math.max(1, Math.floor(width / cell));
    const columnWidth = width / columns;
    const column = (cx: number) => ((cx % columns) + columns) % columns;
    const grid = new Map<number, number[]>();
    const add = (i: number) => {
      const key = column(Math.floor(((worldX[i] as number) * scale) / columnWidth)) * STRIDE + Math.floor(((worldY[i] as number) * scale) / cell);
      const list = grid.get(key);
      if (list === undefined) grid.set(key, [i]);
      else list.push(i);
    };
    for (const i of drawn) add(i);
    for (let i = 0; i < n; i += 1) {
      if ((step[i] as number) >= 0) continue;
      const m = marks[i] as SpacedMark;
      const x = (worldX[i] as number) * scale;
      const y = (worldY[i] as number) * scale;
      let clear = true;
      if (!m.always) {
        const cx = Math.floor(x / columnWidth);
        const cy = Math.floor(y / cell);
        for (let dx = -1; dx <= 1 && clear; dx += 1) {
          for (let dy = -1; dy <= 1 && clear; dy += 1) {
            const near = grid.get(column(cx + dx) * STRIDE + (cy + dy));
            if (near === undefined) continue;
            for (const j of near) {
              let ex = (worldX[j] as number) * scale - x;
              if (ex > width / 2) ex -= width;
              else if (ex < -width / 2) ex += width;
              const ey = (worldY[j] as number) * scale - y;
              const d = spacing(m, marks[j] as SpacedMark);
              if (ex * ex + ey * ey < d * d) {
                clear = false;
                break;
              }
            }
          }
        }
      }
      if (clear) {
        step[i] = k;
        drawn.push(i);
        add(i);
        left -= 1;
      }
    }
  };

  return {
    drawnAt: (id, asked) => {
      // Step 0 is the furthest out there is; a step below it is step 0 (review of PR #124).
      const at = Math.max(0, asked);
      for (; next <= at && next < LAST_STEP && left > 0; next += 1) workOut(next);
      const i = index.get(id);
      if (i === undefined) return true;
      const first = step[i] as number;
      // Not drawn by the steps worked out so far: from `LAST_STEP`, or at a step past `at`.
      return (first >= 0 ? first : LAST_STEP) <= at;
    },
  };
}

/**
 * **The first zoom step each mark is drawn at**, every step worked out — the ladder's whole answer,
 * for a caller that wants all of it at once (the tests, and anything that is not a map).
 */
export function appearSteps(marks: readonly SpacedMark[], spacing: Spacing): Map<string, number> {
  const ladder = stepLadder(marks, spacing);
  return new Map(
    marks.map((m) => {
      let k = 0;
      while (k < LAST_STEP && !ladder.drawnAt(m.id, k)) k += 1;
      return [m.id, k];
    }),
  );
}

/** The two ladders asked for last, by what their marks are (`stepLadderFor`). */
const recentLadders: { key: string; spacing: Spacing; ladder: StepLadder }[] = [];

/**
 * **The ladder for these marks, reusing one already started for the same marks.** A map is handed
 * a new array of marks whenever anything they are built from changes — a dive edited, the language
 * switched — and most of those leave every mark where it was; keyed by what the ladder depends on
 * (each mark's id, point, size and whether it is always drawn, in order), such a change costs a
 * string rather than the steps again. Two are kept: the Map tab's and a picker's.
 */
export function stepLadderFor(marks: readonly SpacedMark[], spacing: Spacing): StepLadder {
  const key = marks.map((m) => `${m.id} ${m.point.latitude} ${m.point.longitude} ${m.radius} ${m.always ? 1 : 0}`).join('\n');
  const hit = recentLadders.find((r) => r.key === key && r.spacing === spacing);
  if (hit !== undefined) return hit.ladder;
  const ladder = stepLadder(marks, spacing);
  recentLadders.unshift({ key, spacing, ladder });
  recentLadders.length = Math.min(recentLadders.length, 2);
  return ladder;
}

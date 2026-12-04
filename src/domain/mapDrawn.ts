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

/** **Whether a mark at a point is drawn**, for a camera settled on `region` over a map of `size`. */
export function inDrawnArea(region: MapRegion, size: MapSize, margin = DRAW_MARGIN): (point: MapPoint) => boolean {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const centreY = mercatorY(region.latitude);
  let spanX = radians(region.longitudeDelta);
  let spanY = mercatorY(region.latitude + region.latitudeDelta / 2) - mercatorY(region.latitude - region.latitudeDelta / 2);
  if (size.width > 0 && size.height > 0 && spanX > 0 && spanY > 0) {
    // One scale for both axes, the smaller of the two the region needs — what the map shows.
    const scale = Math.min(size.width / spanX, size.height / spanY);
    spanX = size.width / scale;
    spanY = size.height / scale;
  }
  const reachX = spanX * (0.5 + margin);
  const reachY = spanY * (0.5 + margin);
  return (point) =>
    Math.abs(radians(normaliseLongitude(point.longitude - region.longitude))) <= reachX &&
    Math.abs(mercatorY(point.latitude) - centreY) <= reachY;
}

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

/** **Which zoom step the camera is at**, over a map `width` points wide: one step per half doubling. */
export function zoomStep(region: MapRegion, width: number): number {
  const perWorld = (width * 360) / Math.max(region.longitudeDelta, 1e-9);
  return Math.floor(STEPS_PER_DOUBLING * Math.log2(perWorld / WORLD_POINTS) + 1e-9);
}

/**
 * **The first zoom step each mark is drawn at**, for marks in the order given, most important
 * first. At each step, from the world down, a mark not yet drawn is drawn when it keeps `spacing`
 * from every mark already drawn — marks drawn at an earlier step first, whatever their place in the
 * order, so a mark once drawn is never pushed out again. A mark marked `always` is drawn at step 0
 * whatever it covers.
 *
 * Worked on a grid of cells as wide as the largest spacing, so each step is one pass over the
 * marks; at catalogue size (8,000) this runs once when the marks change, never per camera.
 */
export function appearSteps(marks: readonly SpacedMark[], spacing: Spacing): Map<string, number> {
  const n = marks.length;
  const worldX = new Float64Array(n);
  const worldY = new Float64Array(n);
  const step = new Int16Array(n).fill(-1);
  let cell = 1;
  marks.forEach((m, i) => {
    worldX[i] = ((m.point.longitude + 180) / 360) * WORLD_POINTS;
    worldY[i] = ((Math.PI - mercatorY(m.point.latitude)) / (2 * Math.PI)) * WORLD_POINTS;
    // `spacing(a, b)` is at most the larger of `spacing(a, a)` and `spacing(b, b)` for any spacing
    // that grows with the marks' sizes, so the largest of these is wide enough for a cell.
    cell = Math.max(cell, spacing(m, m));
  });
  // A cell's key as one number: a column times a stride past any row (rows stay under 2^26 up to
  // `LAST_STEP`; past it a shared key only means a few more neighbours measured).
  const STRIDE = 2 ** 26;
  const drawn: number[] = [];
  let left = n;
  for (let k = 0; k < LAST_STEP && left > 0; k += 1) {
    const scale = 2 ** (k / STEPS_PER_DOUBLING);
    const grid = new Map<number, number[]>();
    const add = (i: number) => {
      const key = Math.floor((worldX[i] as number) * scale / cell) * STRIDE + Math.floor((worldY[i] as number) * scale / cell);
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
        const cx = Math.floor(x / cell);
        const cy = Math.floor(y / cell);
        for (let dx = -1; dx <= 1 && clear; dx += 1) {
          for (let dy = -1; dy <= 1 && clear; dy += 1) {
            const near = grid.get((cx + dx) * STRIDE + (cy + dy));
            if (near === undefined) continue;
            for (const j of near) {
              const ex = (worldX[j] as number) * scale - x;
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
  }
  return new Map(marks.map((m, i) => [m.id, (step[i] as number) >= 0 ? (step[i] as number) : LAST_STEP]));
}

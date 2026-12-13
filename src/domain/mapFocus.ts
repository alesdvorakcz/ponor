import { latitudeOf, mercatorY, projectPoint, type MapSize } from './mapLabels';
import { groupDivesByPlace, nearestLongitude, pointOf, regionFor, type MapPoint, type MapRegion } from './mapSites';
import { catalogueSiteIdentity } from './siteIdentity';
import { type Dive, type DiveCenter, type DiveSite } from './types';

/**
 * ── A map pointed at one place (issue #21) ──────────────────────────────────────────────────
 *
 * *Show on map* on a dive, a site's page or a centre's page opens Ponor's own map centred on that
 * place, with its mark selected. Until #21 it opened the device's maps, because the Map tab could
 * not be pointed at anything: it framed every mark it drew and had no way to be asked for one.
 *
 * **What this module owns is the answer to "which mark is that place, and where is it"** — the
 * part of the feature that is a rule rather than a screen. `MapScreen` owns the filter and the
 * selection and asks this module once per render; `navigation/mapFocusLink.ts` owns the route.
 *
 * **The question has three spellings and one subtle case.** A dive is drawn as the site it was at
 * (§3 groups by site identity, and since #39 the site is a dive's place), so a dive's mark is its
 * *site's* mark, shared with every other dive there. A centre is its own mark. A **site is either
 * of two marks**, and which one is not a choice made here: a site the diver has dived is drawn as
 * *their* place and its catalogue dot is taken off the map (`sitesWithoutYourMark`, M3e), so
 * focusing on it must select the diver's mark — the one actually standing there, whose sheet
 * carries the site's facts and the way back to its page. Focusing on the dot instead would point at
 * a mark that is not drawn.
 */

/** What a focused map can be pointed at, as a list with the type derived from it (§4.1). */
export const MAP_FOCUS_KINDS = ['dive', 'site', 'center'] as const;
export type MapFocusKind = (typeof MAP_FOCUS_KINDS)[number];

/** The route's half of a focus: what kind of record, which one, and what the map was opened over. */
export interface MapFocus {
  kind: MapFocusKind;
  id: string;
  /**
   * **Whether the map was pushed over this record's own page** — the dive's detail, the site's
   * page, the centre's page — said by the page that pushed it (#27's second review).
   *
   * Only then is "this record's page" the page beneath the map, so only then may a link to it go
   * back instead of pushing a copy (`MapScreen`'s `openPage`). A link into a running app is
   * pushed over whatever was showing: going back from it would land on the wrong page, so it
   * does not set it. Absent means no — a link from outside the app never claims it.
   */
  overItsPage?: boolean;
}

/**
 * The three kinds of mark, restated because `domain/` does not import from `components/` —
 * `MapScreen` ties this to `DiveMap`'s `MapMarkKind` at compile time, so the two cannot drift.
 */
export type FocusMarkKind = 'mine' | 'community' | 'centers';

/**
 * A focus that has been found on the map: the record, which drawn mark is that record, and where
 * it stands.
 *
 * `point` is **the mark's position, and the record's own** — what its page's card shows, where the
 * camera centres and where *Directions* goes: a site's or a centre's catalogue position, and for a
 * dive its site's. **One point since #39.** #27's two reviews had split it in two (`markAt` beside
 * `point`), because a place of the diver's own stood at one dive's pin for the whole group and a
 * dive's own pin or a site's catalogue position could sit apart from it. A mark stands on its
 * site's own position now, so the two are the same point by construction.
 */
export type FocusTarget = {
  point: MapPoint;
  mark: { kind: FocusMarkKind; key: string };
} & ({ kind: 'dive'; dive: Dive } | { kind: 'site'; site: DiveSite } | { kind: 'center'; center: DiveCenter });

/**
 * What the focus is read from. **`null` means that read has not answered yet**, which is a
 * different thing from an empty list — the same split `db/liveQuery.ts` makes with `resolved`,
 * for the same reason: "still looking" and "nothing there" are what an empty array cannot tell
 * apart. A read that *failed* has answered (with whatever it last held), so a focus on it simply
 * finds nothing and the screen's own failure notice says why.
 */
export interface FocusSources {
  dives: readonly Dive[] | null;
  sites: readonly DiveSite[] | null;
  centers: readonly DiveCenter[] | null;
}

/**
 * **Which mark a focus is, or why there is none.**
 *
 * - `'pending'` — a read this focus depends on has not answered. The screen draws no map yet,
 *   because a `MapView` reads its region once (M3l) and a map opened on the wrong place could not
 *   be moved to the right one without a visible jump.
 * - `null` — the record is gone (deleted, or merged away by a pull), has no position a map can
 *   draw (`pointOf`; for a dive, its site's), or is on no mark (`groupDivesByPlace` is the owner of
 *   that rule, so it is asked rather than restated here). The screen then opens the way the Map tab does, framing everything.
 * - a `FocusTarget` — found.
 *
 * **A site waits for the logbook as well as for the catalogue**, because whether its mark is the
 * diver's place or the community's dot depends on both; answering from the catalogue alone would
 * select the dot for one frame and then a mark that replaced it. **A dive waits for both too**
 * (#39): its mark stands on its site's position, which only the catalogue holds.
 *
 * **Independent of the filter, on purpose.** It reads every dive rather than the places the
 * filter currently draws, so switching *your dives* off does not make a focus disappear — the
 * Directions pill is about the place, not about what is switched on.
 */
export function focusTarget(focus: MapFocus, sources: FocusSources): FocusTarget | 'pending' | null {
  switch (focus.kind) {
    case 'dive': {
      if (sources.dives === null || sources.sites === null) return 'pending';
      const dive = sources.dives.find((row) => row?.id === focus.id);
      if (dive === undefined) return null;
      // **A dive is focused as its site's mark** (#39): the place `groupDivesByPlace` puts it in,
      // which a dive with no site and a site with no position are in none of — so each of
      // those is not focusable, and the dive's page shows no card to open it from.
      const place = groupDivesByPlace(sources.dives, sources.sites).find((group) =>
        group.dives.some((member) => member.id === dive.id),
      );
      if (place === undefined) return null;
      return { kind: 'dive', dive, point: place.point, mark: { kind: 'mine', key: place.key } };
    }
    case 'site': {
      if (sources.sites === null || sources.dives === null) return 'pending';
      const site = sources.sites.find((row) => row?.id === focus.id);
      if (site === undefined) return null;
      // A site with no position is on no map, dived or not (#39).
      const point = pointOf(site);
      if (point === null) return null;
      // The same identity `sitesWithoutYourMark` drops the dot by (domain/mapSites.ts), asked of
      // the same places — so this selects the diver's mark exactly when the dot is not drawn.
      const identity = catalogueSiteIdentity(site.id);
      const yours = groupDivesByPlace(sources.dives, [site]).find((group) => group.key === identity);
      if (yours !== undefined) return { kind: 'site', site, point, mark: { kind: 'mine', key: yours.key } };
      return { kind: 'site', site, point, mark: { kind: 'community', key: site.id } };
    }
    case 'center': {
      if (sources.centers === null) return 'pending';
      const center = sources.centers.find((row) => row?.id === focus.id);
      if (center === undefined) return null;
      const point = pointOf(center);
      if (point === null) return null;
      return { kind: 'center', center, point, mark: { kind: 'centers', key: center.id } };
    }
  }
}

/**
 * **How far south of the place the camera sits, under the sheet that opens over the map**, as a
 * fraction of the region's height.
 *
 * The place's sheet covers the bottom of the map (`mapSheet`, theme/styles.ts: up to half of the
 * area), so a place framed dead centre would be the one thing on the map the sheet hides — and a
 * place with five dives makes a sheet tall enough to do exactly that. Moving the camera's centre
 * south by a quarter of the span puts the place a quarter of the way down, the middle of the half
 * a sheet can never reach.
 *
 * MapKit fits a region to the view rather than stretching it, and a phone's map is taller than it
 * is wide, so it shows more latitude than was asked for and the place lands a little lower than
 * the quarter line — still above the half a sheet can cover, by arithmetic. Whether that holds on
 * a device, over the tallest sheet, is the simulator's question rather than this comment's.
 */
const SHEET_CLEARANCE = 0.25;

/**
 * **Where a focused map opens**: the place at the zoom the map already gives a single mark, and
 * clear of its sheet.
 *
 * The zoom is `regionFor`'s for one point rather than a constant of its own — about 2.2 km, "a
 * dive site with its shoreline" (`MIN_REGION_DELTA`). A second number for "a sensible zoom on one
 * place" would be the same judgement written twice, and the Map tab opening on a logbook of one
 * dive already makes it.
 *
 * Every mark opens a sheet since #158, so the room for one is always kept.
 */
export function focusRegion(point: MapPoint): MapRegion {
  // One point always frames: `regionFor` returns null only for none.
  const framed = regionFor([point]) as MapRegion;
  // **Never south of the pole** (#27's review): a place within a quarter-span of it would put the
  // centre below −90°, which MapKit rejects as an invalid region rather than clamping. At the pole
  // itself the region is `regionFor`'s own for that point, as on the Map tab.
  return { ...framed, latitude: Math.max(-90, framed.latitude - framed.latitudeDelta * SHEET_CLEARANCE) };
}

/** What stands over the bottom of a map: how far it reaches up from the map's bottom edge, and
 * between which two points across. The phone's sheet is the whole width; a wide window's card is not. */
export interface Covered {
  height: number;
  left: number;
  right: number;
}

/**
 * **How far above the middle of its view a map's camera really points**, in points. Apple Maps centres
 * on what the safe area leaves (#30), so over a tab bar or a home indicator every mark stands half the
 * inset higher than `projectPoint` says. Taken off what a sheet covers, it keeps `clearOf` from moving
 * the map further than it must. Google's map and the browser's fill their whole view.
 */
export function cameraRise(os: string, bottomInset: number): number {
  return os === 'ios' ? bottomInset / 2 : 0;
}

/** How far above the cover a mark's middle is put, in points: its halo, and air. */
const CLEARANCE = 44;

/**
 * **How far up a mark has to go to stand clear of what covers it**, in points; 0 for one that does, for
 * one beside a card, and on a map that has not been laid out. The one piece of arithmetic both maps
 * share (#158): the phone's knows where its camera is (`clearOf`), and the browser's knows where a
 * point is on it, to the pixel.
 */
export function riseFor(at: { x: number; y: number }, size: MapSize, covered: Covered): number {
  if (size.width <= 0 || size.height <= 0) return 0;
  if (at.x < covered.left - CLEARANCE / 2 || at.x > covered.right + CLEARANCE / 2) return 0;
  return Math.max(0, at.y - (size.height - covered.height - CLEARANCE));
}

/**
 * **Where the camera goes so that a place stands clear of the sheet it opened** (#158), or null when it
 * already does. The map moves straight up and no further than it must: the diver pressed a mark they
 * could see, so the map around it should stay the map they were reading.
 */
export function clearOf(point: MapPoint, camera: MapRegion, size: MapSize, covered: Covered): MapRegion | null {
  // The short way round: a mark just across 180° is beside the camera, not a world away.
  const near = { latitude: point.latitude, longitude: nearestLongitude(point.longitude, camera.longitude) };
  const up = riseFor(projectPoint(near, camera, size), size, covered);
  if (up === 0) return null;
  // One scale serves both axes (`projectPoint`), so a degree of longitude measures it.
  const degree = projectPoint({ latitude: camera.latitude, longitude: camera.longitude + 1 }, camera, size).x - size.width / 2;
  const latitude = latitudeOf(mercatorY(camera.latitude) - (up / degree) * (Math.PI / 180));
  // The same stretch of map is fewer degrees of latitude nearer a pole.
  const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
  return { ...camera, latitude, latitudeDelta: camera.latitudeDelta * (cosine(latitude) / cosine(camera.latitude)) };
}

import { diveBelongsToCatalogueRow, divesOfRow, type CatalogueDiveLookup } from './catalogueDives';
import { centerDiveLookup } from './centerDives';
import { compareDiveOrder } from './diveNumber';
import { distanceKm } from './geo';
import { hasHappened } from './logbookStats';
import { pointOf, type MapPoint } from './mapSites';
import { isOwnPlace, placeStateOf } from './placeState';
import { alsoCalled, browseCatalogue, foldForMatching } from './search';
import { siteDiveLookup } from './siteDives';
import { listMark, type ListMark } from './sitePage';
import { historyOf, type SuggestionHistory } from './suggest';
import { ACTIVE_CATALOGUE_STATUS, type Dive, type DiveSite } from './types';

/**
 * **What the site and centre picker lists, and under which heading** (the site-picker design,
 * "The picker page"; issue #19). The screen renders this and decides nothing: which rows appear,
 * in which group, in what order, marked how — all of it is here, so it can be tested without a
 * screen and so the site picker and the centre picker cannot drift apart.
 *
 * ── One list, grouped by one question: *have you dived here?* ─────────────────────────────
 *
 * `'dived'` is the diver's own history ("Dived here" / "Dived with"), `'other'` is everything
 * else the catalogue holds that the query names. **That second group is what makes typing find
 * things**: the form used to search only what the diver had already typed into a dive, so a
 * community site nobody on this phone had dived was unreachable by name, and a site created a
 * moment ago was unfindable (the design's defects 1, 3, 4 and 5). Typing is never limited by
 * distance either — a diver at home back-fills a dive from another country.
 *
 * `'near'` is **Near you** and `'nearSite'` is the centre picker's "near the site this dive is at";
 * both are groups of their own because each answers a different question than history does. Near
 * you is not a mode the diver switches on (issue #161): with nothing typed and the diver's position
 * known it simply **leads the list**, a few places close by, with *Dived here* under it. A place
 * stands once — a dived place among the nearest shown is under Near you only — so the diver never
 * reads the same row twice. `'nearSite'` still sits beside *Dived with*, as it always did.
 *
 * ── Which dives count, and why this does not match ids itself ─────────────────────────────
 *
 * A row is *dived* when the rule `divesAtSite` / `divesWithCenter` apply pairs at least one
 * dive to it — read through `siteDiveLookup` / `centerDiveLookup` (#36), which sort the
 * logbook once rather than walking it per row. That rule is the one the site and centre pages
 * use — an id decides on its own, a dive without an id belongs by its folded name, and a merge's repointed dives already point at the survivor — so the picker shows a diver
 * the same history the row's own page would. A hand-rolled `siteId === id` here would list a site
 * the diver has dived forty times, from before the catalogue, as never visited. The counts are
 * `historyOf`'s (domain/suggest.ts), the recipe the form's buddy and guide suggestions count with
 * too: `logbookStats` for the number and the deepest, the latest date, `distinctSites` for
 * the distinct places.
 *
 * **Only dives that have happened pair** (`hasHappened`, domain/logbookStats.ts; the PR review of
 * #40): *Dived here* means dived, so a dive written ahead for a trip neither counts on a row, nor
 * puts a place in the group on its own, nor ranks it above one dived more recently — the reading
 * Stats' sites visited gives the same dive.
 *
 * Nothing here throws on a malformed row. The picker is built during render over whatever the
 * database handed back, and the stance everywhere in `domain/` is that a row it cannot read
 * costs that row, not the list.
 */

/** Which table the picker is choosing from. */
export type PlaceKind = 'site' | 'center';

/**
 * Where a row came from, in the terms the diver reads on its meta line: `'community'` (the
 * shared catalogue), `'yours'` (this diver contributed it and it is in the catalogue),
 * `'inReview'` / `'onlyYours'` (their own place waiting for an admin, or kept private — #54), or
 * `'phoneOnly'` (a guest's legacy row, which nothing pushes until they sign in).
 */
export type Provenance = 'community' | 'yours' | 'inReview' | 'onlyYours' | 'phoneOnly';

/** Near you's radius (the design: **NEAR YOU · WITHIN 50 KM**). */
export const NEAR_ME_RADIUS_KM = 50;

/**
 * How many places Near you shows before the diver asks for the rest: enough to see what is close
 * by, few enough that *Dived here* is not pushed off the screen the diver opened the picker for.
 */
export const NEAR_YOU_SHOWN = 5;

/** How close a centre must be to the dive's site to be offered under **NEAR [SITE]**. */
export const NEAR_SITE_RADIUS_KM = 10;

/**
 * The columns the picker reads. Sites and centres share them (§5 covers "a site or center" in
 * one sentence), and the `Pick` of `DiveSite` is what a `DiveCenter` row satisfies structurally.
 * `altNames` is a site's alone (#31) — a centre goes by one name — so it is optional, and a row
 * without it is matched by its name as before. So are research's verdict, its notice and the
 * place's region (#91, read since #93): a centre has none of them, and is never marked or found
 * by a region.
 */
export type PickerPlace = Pick<
  DiveSite,
  'id' | 'name' | 'country' | 'latitude' | 'longitude' | 'createdBy' | 'dirty' | 'status' | 'rejectedAt'
> & {
  altNames?: readonly string[];
  research?: DiveSite['research'];
  notice?: DiveSite['notice'];
  regionId?: DiveSite['regionId'];
  /** The catalogue's description of a site or a centre — both carry one; read for the row's card (#161). */
  description?: string | null;
};

/** One line of the list, as far as the rules go; wording and formatting belong to the screen. */
export interface PickerRow {
  id: string;
  /** As stored. A place without a name stays `null` here; how that reads is the screen's. */
  name: string | null;
  country: string | null;
  provenance: Provenance;
  /** What the dives paired to this row add up to (`historyOf`); null when there are none. */
  dived: SuggestionHistory | null;
  /** Only in the `'near'` and `'nearSite'` groups. */
  distanceKm: number | null;
  /** Whether this is the place the field already holds. */
  selected: boolean;
  /**
   * The other name the typed query found this row by (`alsoCalled`, #31), so the row can say
   * *also called Stone Gate*; null when nothing is typed or the row's own name matched.
   */
  alsoCalled: string | null;
  /** Research's one word for the row (`listMark`, #93): *unconfirmed*, *diving prohibited*, or none. */
  mark: ListMark | null;
  /** The place's catalogue description, trimmed; null when it has none or it is blank (#161). */
  description: string | null;
  /** Where the place is, when its coordinates make a usable point (`pointOf`); else null (#161). */
  point: MapPoint | null;
}

export type PickerGroupKey = 'dived' | 'other' | 'near' | 'nearSite';
export interface PickerGroup {
  key: PickerGroupKey;
  rows: PickerRow[];
  /**
   * On the `'near'` group only, and only when it is capped and more places qualify: how many places
   * are within `NEAR_ME_RADIUS_KM` in all, so the screen can offer *Show all N* (#161).
   */
  allCount?: number;
}

export interface PickerInput {
  kind: PlaceKind;
  /** The device's catalogue, live — including rows created here and not yet pushed. */
  places: readonly PickerPlace[];
  /**
   * The logbook, **treated as immutable** (#36): `pickerGroups` keeps its pairing lookup against
   * this array, so a changed logbook must arrive as a new array — as every live read hands one
   * over — and never as this one edited in place, or *Dived here* would answer for the old one.
   */
  dives: readonly Dive[];
  query: string;
  selectedId: string | null;
  /**
   * **The field's value as it reads** — its name, which decides which row it is only when it has
   * no id (`selectedId` null): a value carried from a dive that names its place without pairing it,
   * as old and imported dives do. Such a value is marked by the rule its dives are counted by
   * (`diveBelongsToCatalogueRow`'s folded name), so the row the list counts that dive under is the
   * row it marks as the field's (#161, found on the simulator).
   */
  selectedName: string | null;
  /**
   * **The diver's position**, read or asked for; null when it is not known. It is used **only with
   * nothing typed**, to lead the list with Near you; typing never looks at it, so a diver
   * back-filling a dive from another country is not steered by where they are now.
   */
  near: MapPoint | null;
  /** Whether Near you lists every place within `NEAR_ME_RADIUS_KM`; false shows the nearest `NEAR_YOU_SHOWN`. */
  showAllNear: boolean;
  /** Centre picker only: the position of the site the dive is paired to. */
  nearSite: MapPoint | null;
  viewer: { signedIn: boolean; userId: string | null };
  /** Today's calendar date (`todayCalendarDate()`), which a dive must not be dated after to
   * count as dived here. A parameter, so this stays pure and its tests need no clock. */
  today: string;
  /**
   * Each region's name by its id, **folded** (`foldedRegionNames`, domain/regions.ts — once per
   * region, memoised on the region list, so a keystroke folds none), so typing a region's name finds
   * the places in it (#93, strip 8). The centre picker and a page with nothing typed hand
   * `NO_REGION_NAMES`: a centre is in no region.
   */
  foldedRegionNames: ReadonlyMap<string, string>;
}

/** The region list of a page that never searches by region — the centre picker, the placing map. */
export const NO_REGION_NAMES: ReadonlyMap<string, string> = new Map();

/**
 * Where a row came from, for the viewer looking at it. What the place's state is belongs to
 * `placeStateOf` (#54); this only words it for a meta line — *not added* reads *only yours*, the
 * place being private again. A guest's own row that is still `active` (made before sharing was a
 * choice) keeps the third word, the only one that says nothing is shared yet.
 */
export function provenanceOf(
  place: PickerPlace,
  viewer: PickerInput['viewer'],
): Provenance {
  const state = placeStateOf(place, viewer);
  if (state === 'inReview' && !viewer.signedIn && place.status === ACTIVE_CATALOGUE_STATUS) return 'phoneOnly';
  if (state === 'inReview') return 'inReview';
  if (state === 'onlyYours' || state === 'notAdded') return 'onlyYours';
  return isOwnPlace(place, viewer) ? 'yours' : 'community';
}

/** A catalogue row we can read: an object with a string id. Anything else is skipped. */
function isReadable(
  place: PickerPlace | null | undefined,
): place is PickerPlace {
  return !!place && typeof place.id === 'string' && place.id !== '';
}

/**
 * **The logbook sorted once per logbook, not once per keystroke** (#36). The screen hands
 * `pickerGroups` the same dives array until the logbook changes (`PlacePickerScreen`'s `history`,
 * memoised on the live read), so the lookup is kept against that array: typing reuses it, and a
 * dive saved while the picker is open arrives as a new array and gets a new lookup. One cache per
 * kind, because a site's lookup and a centre's read different columns of the same dives. A
 * `WeakMap`, so a logbook nobody holds any more takes its lookup with it.
 */
const lookups: Record<PlaceKind, WeakMap<readonly Dive[], CatalogueDiveLookup<Dive>>> = {
  site: new WeakMap(),
  center: new WeakMap(),
};

/** What a logbook the picker cannot read is paired against: one shared array, so one lookup. */
const NO_DIVES: readonly Dive[] = [];

function lookupFor(kind: PlaceKind, dives: readonly Dive[]): CatalogueDiveLookup<Dive> {
  const cached = lookups[kind].get(dives);
  if (cached !== undefined) return cached;
  const built = kind === 'site' ? siteDiveLookup(dives) : centerDiveLookup(dives);
  lookups[kind].set(dives, built);
  return built;
}

/** The counts a dived row shows, or null when no dive that has happened is paired to it. */
function divedOf(paired: readonly Dive[], today: string): PickerRow['dived'] {
  const history = historyOf(paired, today);
  return history.dives === 0 ? null : history;
}

/** The dives paired to a row that have happened — the only ones *Dived here* speaks of. Filtered
 * after the lookup, which files every dive, so its cache holds whatever day it is. */
function divedAt(lookup: CatalogueDiveLookup<Dive>, place: PickerPlace, today: string): Dive[] {
  return divesOfRow(lookup, place).filter((d) => hasHappened(d.date, today));
}

/**
 * A row's latest dive in the logbook's own order — `compareDiveOrder`, §2.5's one owner:
 * date, then time in, then hand order, then the order they were logged. What *most recently
 * dived* sorts on, so two sites dived on one boat day stand in the order the dive numbers put
 * them rather than in the alphabet's.
 */
function latestOf(paired: readonly Dive[]): Dive | null {
  let latest: Dive | null = null;
  for (const d of paired) {
    if (latest === null || compareDiveOrder(d, latest) > 0) latest = d;
  }
  return latest;
}

/** What every row of one answer shares: the field's value, the viewer, the typed text and today. */
interface RowContext {
  selectedId: string | null;
  selectedName: string | null;
  viewer: PickerInput['viewer'];
  text: string;
  today: string;
}

/**
 * **One place as a row** — the one recipe behind a list row and a map mark's card (#30), so the
 * two can never describe a place differently.
 */
function rowOf(place: PickerPlace, paired: readonly Dive[], distance: number | null, context: RowContext): PickerRow {
  return {
    id: place.id,
    name: typeof place.name === 'string' ? place.name : null,
    country: typeof place.country === 'string' ? place.country : null,
    provenance: provenanceOf(place, context.viewer),
    dived: divedOf(paired, context.today),
    distanceKm: distance,
    // An id decides on its own; with none, the folded name does — the rule the field's dives are
    // counted by, so a carried name-only value is marked on the row its dive is counted under.
    selected: diveBelongsToCatalogueRow({ pairedId: context.selectedId, snapshot: context.selectedName }, place),
    alsoCalled: alsoCalled(place, context.text),
    mark: listMark(place),
    description: typeof place.description === 'string' && place.description.trim() !== '' ? place.description.trim() : null,
    point: pointOf(place),
  };
}

/** Whether a row sorts after the places that match as well as it does (#93, strip 5's pick A): an
 * unconfirmed place does; a prohibited one keeps its rank — it is a real site, and a dive there may
 * predate the ban — so a place both banned and unconfirmed keeps it too (`listMark` says *prohibited*). */
const ranksLower = (row: PickerRow): boolean => row.mark === 'unclear';

/**
 * The part of an answer the list and the map share: the readable places the query matches, the
 * dives each has seen happen (`divedAt`, over the logbook's pairing lookup), the diver's position as
 * a usable point, and the rows' context.
 */
function prepare(input: PickerInput) {
  const places = Array.isArray(input.places) ? input.places.filter(isReadable) : [];
  // The lookup files every dive, so there is no filter of its own here.
  const lookup = lookupFor(input.kind, Array.isArray(input.dives) ? input.dives : NO_DIVES);
  const text = typeof input.query === 'string' ? input.query : '';
  const rowContext: RowContext = {
    selectedId: input.selectedId,
    selectedName: input.selectedName,
    viewer: input.viewer,
    text,
    today: input.today,
  };
  const dived = (place: PickerPlace) => divedAt(lookup, place, input.today);
  const foldedRegionOf = (place: PickerPlace): string | null =>
    typeof place.regionId === 'string' ? (input.foldedRegionNames.get(place.regionId) ?? null) : null;
  return { matching: browseCatalogue(places, text, foldedRegionOf), dived, text, rowContext };
}

/**
 * The picker's groups, empty ones omitted.
 *
 * - **Something typed** → `'dived'` (every dived row the query finds — by its name, another name it
 *   goes by, or its region's name (#93), so typing a region lists the places the diver dived there
 *   first — most recent first, by each row's latest dive in the logbook's order, so a same-day tie
 *   goes to the later dive), then
 *   `'other'` (every other matching row at any distance, in three tiers: a name that begins with
 *   the query, then a name — or another name — that contains it, then a place found only by its
 *   region's name (#93); inside each tier the catalogue's own alphabetical order from
 *   `browseCatalogue`, with the unconfirmed places last). `'dived'` comes first and is untouched by
 *   the marks: an unconfirmed place is never above a place the diver dived, and one the diver dived
 *   keeps its place there. **The position plays no part** (`near` is ignored).
 * - **Nothing typed, the position known** (`near`) → `'near'` first (#161): every readable place
 *   with a usable position within 50 km, dived or not, nearest first, capped at `NEAR_YOU_SHOWN`
 *   unless `showAllNear` — when capped and more qualify, `allCount` says how many. **An
 *   unconfirmed place sorts after every other at the same distance as a metric row shows it**
 *   (#93) — `shownBin`: tens of metres under 1 km, tenths of a kilometre under 10 km, whole
 *   kilometres from 10; the bins follow the metric figure whatever unit the diver reads — and only
 *   there, so the list stays a distance list: moving it further would make Near you lie about what
 *   is near. A row with no usable position cannot be placed on a distance list and is left out; it
 *   is still found by typing. Then `'dived'` as below, **minus the places already shown under Near
 *   you**: one place once. A dived place within 50 km but beyond the cap stays in `'dived'` only —
 *   until `showAllNear` brings it up into `'near'`.
 * - **Nothing typed, otherwise** → `'dived'` alone — and, for the centre picker with the dive's
 *   site positioned, `'nearSite'`: every catalogue centre with a usable position within 10 km of
 *   it, nearest first, minus any already in `'dived'` so no row appears twice. Whatever its
 *   provenance: a centre the diver added and never dived with is as near as any other. That centre
 *   picker has no Near you: the site's neighbourhood answers *where* better than the diver's
 *   position does, whatever it is. Without a positioned site it leads with Near you like the site
 *   picker.
 *
 * `selected` is a mark on whichever row is the field's value wherever it already qualifies. The
 * selected place is never added to a group it does not belong to — a site created a moment ago
 * has no dives, so with nothing typed it is in no group unless it is near, and the screen's
 * *Selected* card shows it.
 *
 * A row *matches* by its name or by any other name it goes by (`browseCatalogue`, #31), and one
 * found only by another name carries that name in `alsoCalled` for its meta line to say. It is
 * never a name-prefix match, since the row shows its own name, so it follows those under `'other'`.
 * Since #93 a row also matches by its region's name (`foldedRegionNames`) and says nothing more
 * about it: under `'other'` it follows every name match; a place the diver dived there stands in
 * `'dived'` like any other dived match, but after the dived rows found by a name or another name
 * (each part by its latest dive), so a short query never buries a name match under a region's
 * places. Under Near you, distance ties are binned by `shownBin`: the figure a metric row shows.
 */
export function pickerGroups(input: PickerInput): PickerGroup[] {
  const { kind } = input;
  const { matching, dived: divedAtPlace, text, rowContext } = prepare(input);
  const near = input.near ? pointOf(input.near) : null;
  const needle = foldForMatching(text);
  const typed = needle !== '';
  const nearSite = input.nearSite ? pointOf(input.nearSite) : null;

  const row = (place: PickerPlace, paired: readonly Dive[], distance: number | null): PickerRow =>
    rowOf(place, paired, distance, rowContext);

  const pairedOf = new Map<string, Dive[]>();
  for (const place of matching)
    pairedOf.set(place.id, divedAtPlace(place));

  const distanceTo = (from: MapPoint, place: PickerPlace): number | null => {
    const at = pointOf(place);
    return at === null ? null : distanceKm(from, at);
  };

  const groups: PickerGroup[] = [];

  // The tier a row matched in: its own name's beginning, a name it goes by, or its region alone.
  // `matching` holds only rows that matched one of the three, so a row that is neither of the
  // first two is a region match.
  const tierOf = (place: PickerPlace, r: PickerRow): number => {
    const own = typeof place.name === 'string' ? foldForMatching(place.name) : null;
    if (own !== null && own.startsWith(needle)) return 0;
    if ((own !== null && own.includes(needle)) || r.alsoCalled !== null) return 1;
    return 2;
  };

  // Latest dive first (`latestOf`). Two rows tie only when their latest dive is the same dive —
  // one with no id belongs to every row its name matches — and then `matching`'s own order, the
  // catalogue's alphabet, decides: by position, so it never rests on `sort` being stable.
  const dived = matching
    .flatMap((place, index) => {
      const paired = pairedOf.get(place.id) ?? [];
      const latest = latestOf(paired);
      const r = row(place, paired, null);
      if (r.dived === null || latest === null) return [];
      return [{ row: r, latest, index, regionOnly: typed && tierOf(place, r) === 2 }];
    })
    .sort((a, b) => {
      if (a.regionOnly !== b.regionOnly) return a.regionOnly ? 1 : -1;
      const order = compareDiveOrder(b.latest, a.latest);
      return order !== 0 ? order : a.index - b.index;
    })
    .map((entry) => entry.row);

  // Near you leads, with nothing typed and the position known — except for the centre picker whose
  // dive's site is positioned, which keeps Dived with and Near [site] whatever the position.
  let shown: PickerRow[] = [];
  let allCount: number | undefined;
  if (!typed && near !== null && !(kind === 'center' && nearSite !== null)) {
    const within: { row: PickerRow; km: number }[] = [];
    for (const place of matching) {
      const km = distanceTo(near, place);
      if (km === null || km > NEAR_ME_RADIUS_KM) continue;
      within.push({ row: row(place, pairedOf.get(place.id) ?? [], km), km });
    }
    within.sort((a, b) => {
      const bins = shownBin(a.km) - shownBin(b.km);
      if (bins !== 0) return bins;
      const lower = Number(ranksLower(a.row)) - Number(ranksLower(b.row));
      return lower !== 0 ? lower : a.km - b.km;
    });
    const capped = !input.showAllNear && within.length > NEAR_YOU_SHOWN;
    shown = within.slice(0, capped ? NEAR_YOU_SHOWN : within.length).map((entry) => entry.row);
    if (capped) allCount = within.length;
    if (shown.length > 0) groups.push(allCount === undefined ? { key: 'near', rows: shown } : { key: 'near', rows: shown, allCount });
  }
  const shownIds = new Set(shown.map((r) => r.id));
  const divedRows = dived.filter((r) => !shownIds.has(r.id));
  if (divedRows.length > 0) groups.push({ key: 'dived', rows: divedRows });
  const divedIds = new Set(divedRows.map((r) => r.id));

  if (typed) {
    // By tier, then confirmed before unconfirmed, then the catalogue's alphabet — by position, so
    // it never rests on `sort` being stable.
    const ordered = matching
      .flatMap((place, index) => {
        if (divedIds.has(place.id)) return [];
        const r = row(place, [], null);
        return [{ row: r, tier: tierOf(place, r), lower: ranksLower(r), index }];
      })
      .sort((a, b) => a.tier - b.tier || Number(a.lower) - Number(b.lower) || a.index - b.index)
      .map((entry) => entry.row);
    if (ordered.length > 0) {
      groups.push({ key: 'other', rows: ordered });
    }
    return groups;
  }

  if (kind === 'center' && nearSite !== null) {
    const rows: { row: PickerRow; km: number }[] = [];
    for (const place of matching) {
      if (divedIds.has(place.id)) continue;
      const km = distanceTo(nearSite, place);
      if (km === null || km > NEAR_SITE_RADIUS_KM) continue;
      rows.push({ row: row(place, [], km), km });
    }
    rows.sort((a, b) => a.km - b.km);
    if (rows.length > 0)
      groups.push({ key: 'nearSite', rows: rows.map((r) => r.row) });
  }

  return groups;
}

/** Which part of the picker a mark's card speaks for — the list's own group keys (#30). */
export type PickerMapGroup = 'dived' | 'other';

/** One mark on the picker's map: the row the list would give the place, and where it is. */
export interface PickerMapPlace {
  row: PickerRow;
  group: PickerMapGroup;
  point: MapPoint;
}

/**
 * **The distance as a metric Near you row shows it, as a whole number to compare** — as
 * `formatDistance` words it in metric: under 1 km by tens of metres, under 10 km by tenths of a
 * kilometre, from 10 km by whole kilometres. Two rows with the same key show the same metric figure,
 * so there an unconfirmed place ranks after a confirmed one only at a distance the diver reads as
 * equal; the list stays a distance list. The bins follow the metric figure in every unit system
 * (DESIGN.md §10): in feet and miles two rows of one key can read a step apart, and two rows that
 * read the same can fall in neighbouring keys.
 */
export function shownBin(km: number): number {
  // Offsets keep the key rising with the distance across the two thresholds: the tens-of-metres
  // range ends at 100, the tenths range spans 100–200, the whole-kilometre range starts above it.
  if (km < 1) return Math.round(km * 100);
  if (km < 10) return 100 + Math.round(km * 10);
  return 200 + Math.round(km);
}

/**
 * **What the picker's map draws** (issue #30): every readable place the query matches **that has
 * a usable point**, as the row the list would give it.
 *
 * The list shows the diver's history until something is typed; the map shows every place it can
 * draw, so a place can be found by where it is. `group` is the list's word for each one —
 * `'dived'` for a place with a dive, else `'other'` — so its card reads exactly as that place's
 * list row (`formatPickerMeta`). Dived places come first, in the list's own order, then the rest
 * in the catalogue's. **The diver's position (`near`) is ignored**: the map frames what it shows
 * itself, and a card here carries no distance (#161).
 */
export function pickerMapPlaces(input: PickerInput): PickerMapPlace[] {
  const { matching, dived: divedAtPlace, rowContext } = prepare(input);
  const dived: { place: PickerMapPlace; latest: Dive; index: number }[] = [];
  const rest: PickerMapPlace[] = [];
  matching.forEach((place, index) => {
    const point = pointOf(place);
    if (point === null) return;
    const paired = divedAtPlace(place);
    const row = rowOf(place, paired, null, rowContext);
    const latest = latestOf(paired);
    if (row.dived !== null && latest !== null) dived.push({ place: { row, group: 'dived', point }, latest, index });
    else rest.push({ row, group: 'other', point });
  });
  dived.sort((a, b) => {
    const order = compareDiveOrder(b.latest, a.latest);
    return order !== 0 ? order : a.index - b.index;
  });
  return [...dived.map((entry) => entry.place), ...rest];
}

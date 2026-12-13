import { diveSiteLabel } from '../format/display';
import { distanceKm } from './geo';
import { catalogueSiteIdentity } from './siteIdentity';
import { type Dive } from './types';

/**
 * **What the Map tab knows about places** (DESIGN.md §3: *"clustered pins of your dives (badge
 * = count per site); tapping a site shows your dives there with a depth/temp summary; toggle to
 * explore all community sites"*).
 *
 * Everything here is pure and takes no renderer, no database and no `MapView` — which is the
 * point of the split. `react-native-maps` cannot be exercised under Jest in any way that means
 * anything (`components/DiveMap.tsx` records exactly what a mocked map can and cannot prove),
 * so every rule the map obeys that is *ours* lives here instead: which dives are on the map,
 * which of them share a mark, where that mark sits, and what rectangle frames the lot.
 *
 * ── Where a mark stands, which is the fact that shapes this whole screen ────────────────────
 *
 * **On a catalogue row's own position, and nowhere else** (issue #39, the owner's call of
 * 2026-11-16: *a dive's place is its site*). The diver's own layer is *sites you have dived* — one
 * mark per site, at the site's position, badged with how many of their dives were there — and the
 * community layers are the rows they have not dived. A dive carries no position of its own any
 * more: M2l's GPS point came off the form and its two columns off `dives`. So **a dive with no
 * site, or whose site has no position, is not on the map**, and the screen's summary line counts
 * the dives that are against the logbook.
 *
 * Until #39 it was the other way round: a mark stood at one of its dives' own pins and never
 * consulted the site's (§5 said *"the personal map prefers it"*), because most sites were typed by
 * hand and had no catalogue row to hold a position. Since #19 every site on a new dive is a
 * catalogue row, so the site is where a position belongs — and a site dived ten times with no phone
 * fix, which had no mark of the diver's at all, now has one.
 *
 * **Since M3e the two are drawn together**, because §3's layers became a filter rather than a
 * mode — which makes "where both exist" a thing a diver can now see rather than a rule about
 * which of two screens is showing. `sitesWithoutYourMark` below is the whole of what that
 * changed here: it is the only function in this module that takes both populations at once, and
 * it decides nothing about position, only about whether a row still needs a mark.
 */

/** A point on the earth, in the two numbers §6 stores. Named rather than reusing
 * `react-native-maps`' `LatLng` so that nothing in `src/domain/` imports a native module. */
export interface MapPoint {
  latitude: number;
  longitude: number;
}

/**
 * A site the diver has dived, with a position: one marker on the map, and one sheet when it is
 * tapped.
 *
 * `dives` is **every dive at that site** — §3 says tapping a site shows *"your dives
 * there"* — and the badge counts them.
 */
export interface MapSite {
  /** Stable across renders and unique within one grouping: the site's `catalogueSiteIdentity`
   * (`site:<id>`, domain/siteIdentity.ts). */
  key: string;
  /** What the marker announces and the sheet is titled: `diveSiteLabel`'s answer for the
   * group's first dive, so a place is called on this screen exactly what it is called in a
   * dive row and on the dive detail. */
  label: string;
  /** Where the marker goes: the site's own position, from its catalogue row (#39). */
  point: MapPoint;
  /** Every dive at this place, in the order it arrived (newest first, from `useDives`). */
  dives: Dive[];
}

/** The coldest and warmest water recorded at a place, in °C. Both fields are real readings
 * from real dives; a place with one temperature reading has them equal. */
export interface WaterTempRange {
  coldestC: number;
  warmestC: number;
}

/** What a `MapView` is handed as its `initialRegion` — the shape react-native-maps calls
 * `Region`, restated here for the same reason `MapPoint` is. */
export interface MapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

/**
 * **How tightly a region hugs its pins, and the floor under it.**
 *
 * `REGION_PADDING` is a multiplier rather than a margin in degrees, because a degree is a
 * different distance at every zoom: a trip's four pins 300 m apart and a lifetime's pins across
 * two oceans both want the same *proportional* air around them.
 *
 * `MIN_REGION_DELTA` is what a single pin gets, since its bounding box is a point and any
 * multiple of zero is zero — a map handed `latitudeDelta: 0` renders at maximum zoom, which is
 * a view of the sea floor from six inches. 0.02° of latitude is about 2.2 km, which frames a
 * dive site with its shoreline. It is a floor on both axes rather than only on the degenerate
 * case, so two pins 50 m apart are also framed rather than filling the screen.
 */
const REGION_PADDING = 1.4;
const MIN_REGION_DELTA = 0.02;

/**
 * Whether a stored pair is a point that can be drawn — finite, and on the earth.
 *
 * The range check is not decoration. §1's write boundary stores what it is given and §7 will
 * apply rows this build never composed, so a latitude of 200 can arrive; handed to a map it is
 * either clamped somewhere arbitrary or it drags the whole region with it, and either way the
 * screen shows a place nobody dived. This is the same shape as `isDisplayableDepth`
 * (format/display.ts): one predicate deciding what may be shown, so the thing that draws and
 * the thing that frames cannot disagree about which dives are on the map.
 *
 * `0, 0` is accepted. It is in the Gulf of Guinea, it is a legal fix, and refusing it would be
 * this module inventing a rule about what a plausible dive is — §1's "never shame the form",
 * one layer down. `platform/location.ts` already refuses a fix too rough to be a claim (§10).
 */
export function pointOf(source: { latitude: number | null; longitude: number | null }): MapPoint | null {
  const { latitude, longitude } = source;
  if (latitude === null || longitude === null) return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90) return null;
  if (longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

/**
 * **Which dives share a mark, and where it stands** — §3's clustering, and the reason it needs no
 * library.
 *
 * §3 asks for a *"badge = count per site"*, and dives at one site already carry the thing that
 * says so: §6's `site_id`. So the grouping is by identity rather than by geometry, which is both
 * cheaper and more truthful — two dives at the same site are one place whatever the zoom, and
 * geometric clustering would merge or split marks as the diver pinched. §4 rejected FlashList
 * partly to avoid another New-Architecture dependency and the same instinct applies here: a
 * personal logbook is hundreds of sites, not thousands.
 *
 * **One mark per catalogue site the diver has logged a dive at, standing on that site's own
 * position** (issue #39). `sites` is the device's catalogue, and a row is looked up by
 * `catalogueSiteIdentity` — the same key `sitesWithoutYourMark` below drops the row's community
 * dot by, so a dived site is drawn once and the two layers cannot disagree about which. What is
 * left off, and why:
 *
 *  · **A dive with no `site_id`.** No site, no position: a dive's place is its site (#39). That
 *    includes a site typed by hand and never published (`site_name` alone), which every dive
 *    logged before M2o is — §2.3 makes those test data, and **a name is never matched against the
 *    catalogue here**: folding `Blue Hole` into a row's name would put a Croatian dive on
 *    Egypt's rock. Until #39 this function had two more tiers — a folded name, and a pinned dive
 *    with no site at all standing alone as *Unnamed site* — both of which only ever existed to
 *    give a dive's own pin somewhere to stand.
 *  · **A site this device holds no row for, or whose row has no position** (`pointOf`). Not an
 *    error: a new site needs nothing but a name (§5), and the screen counts the dives on the map
 *    against the logbook rather than this function reporting the gap.
 *
 * **This is the fourth reader of a dive's place and §4.1 requires it to name the other three.**
 * `tripKeyOf` (domain/trips.ts) groups a TRIP — centre first, and nullable, because a trip is
 * "the same shop over a few days" and "no place recorded" has to stay distinguishable.
 * `diveSiteLabel` (format/display.ts) DISPLAYS — site first, never null. `ReorderControls`'
 * `rowLabel` SPEAKS. This one groups a MAP, and it differs from `tripKeyOf` on the one axis
 * that matters here: **it never falls back to the centre.** A dive centre is a shop, not a
 * place you dived; grouping by it would put four dives at four different sites under one shop's
 * marker. Do not unify these. (`siteIdentityOf`, domain/siteIdentity.ts, is Stats' *sites
 * visited* key; its first tier is this one, and its second — the folded name — is the one a map
 * cannot use, since a name has no position.)
 *
 * **A merge needs nothing here** (M2r): when an admin folds one site into another, `db/dives.ts`
 * rewrites the dives' `site_id` to the survivor and leaves every snapshot alone, so two markers
 * collapse into one standing on the survivor — see `domain/merges.ts` for why it is a rewrite.
 *
 * The **label** is `diveSiteLabel`'s answer for the group's first dive, so a place is called on
 * this screen exactly what it is called in a dive row and on the dive detail — after a rename or a
 * merge, the newest dive's own recorded spelling.
 *
 * **Every dive reaches the map** (#40: a dive written before diving is an ordinary dive), so the
 * badge and the sheet's `logbookStats` count are equal by construction rather than by two
 * filters that happen to agree — the two-populations-in-one-line defect §0.6 names for the
 * header.
 *
 * **Order in, order out.** Groups come back in the order their first dive appeared and each
 * group holds its dives in that order too, exactly as `groupIntoTrips` operates on the order
 * `useDives()` already hands back rather than re-deriving one.
 */
export function groupDivesByPlace<T extends { id: string; latitude: number | null; longitude: number | null }>(
  dives: readonly Dive[],
  sites: readonly T[],
): MapSite[] {
  const positions = new Map<string, MapPoint>();
  for (const site of sites) {
    if (!site) continue;
    const key = catalogueSiteIdentity(site.id);
    const point = pointOf(site);
    if (key !== null && point !== null) positions.set(key, point);
  }

  const groups = new Map<string, Dive[]>();
  for (const dive of dives) {
    if (!dive) continue;
    const key = catalogueSiteIdentity(dive.siteId);
    // No site: not on the map (see above). A site with no position is dropped below, as a group.
    if (key === null) continue;
    const existing = groups.get(key);
    if (existing === undefined) groups.set(key, [dive]);
    else existing.push(dive);
  }

  const places: MapSite[] = [];
  for (const [key, group] of groups) {
    const first = group[0];
    const point = positions.get(key);
    // **A site this device holds no row for, or whose row has no position, has nowhere to stand**
    // (see above). `first` is unreachable — a key exists only because a dive was pushed under it —
    // but typed rather than asserted past, as `toListEntries` (DivesScreen.tsx) does.
    if (first === undefined || point === undefined) continue;
    places.push({ key, label: diveSiteLabel(first), point, dives: group });
  }
  return places;
}

/**
 * **The community layers' markers** — §3's *"toggle to explore all community sites"*, and since
 * M3c the same question asked of `dive_centers`.
 *
 * A different question from the personal layer's, and deliberately a different function rather
 * than one that takes both: a community mark is a row and nothing else, a personal place is a row
 * with your dives at it. Since #39 both stand on the row's own position, and since M3e made §3's
 * layers a filter, `sitesWithoutYourMark` below settles which of the two gets a mark when they are
 * the same place.
 *
 * **Generic over the row rather than duplicated per table** (M3c), and that is §4.1 read
 * strictly rather than loosely: `dive_sites` and `dive_centers` are the *same* table under two
 * names (file 2 of the migrations gives them the same shape, §5 covers them in one sentence),
 * and "can this row be drawn" has exactly one answer for both. A `centersWithPoints` beside this
 * would not be a deliberate near-duplicate answering a different question — it would be the same
 * six lines twice, which is the defect §4.1 opens with.
 *
 * `db/catalogue.ts` has already filtered to what may be offered (live, and `status = 'active'`,
 * so a merged duplicate is not drawn twice); what is left to decide here is only whether a row
 * has a position at all — **which most centres never will**, by design: §2.3 gives a new centre
 * its name alone, and a position only when the diver gives it one on its create page.
 */
export function withPoints<T extends { latitude: number | null; longitude: number | null }>(
  rows: readonly T[],
): { row: T; point: MapPoint }[] {
  const placed: { row: T; point: MapPoint }[] = [];
  for (const row of rows) {
    if (!row) continue;
    const point = pointOf(row);
    if (point !== null) placed.push({ row, point });
  }
  return placed;
}

/**
 * **The catalogue sites that do not already have a mark of the diver's own standing on them**
 * (M3e) — the rule that stops one place being drawn twice now that §3's layers are a filter and
 * the diver's dives and the community catalogue are on the map together.
 *
 * ── Why this is needed at all, which is sharper than "they might overlap" ──────────────────
 *
 * A dived site's mark and that site's community dot are not *near* each other: they are the
 * **same coordinate**, by construction since #39 — `groupDivesByPlace` stands the diver's mark on
 * the row's own position. (Before #39 they were the same coordinate for the site a dive created,
 * which copied the dive's own pin.) Two marks in one pixel is not an overlap a diver can read as
 * two things; it is one mark hiding another, and which one wins is whichever the platform happens
 * to draw last.
 *
 * ── The rule, and what it deliberately does not do ────────────────────────────────────────
 *
 * **A catalogue row whose identity is already a place on this map is not drawn again**, because
 * the diver's own mark is standing on it and says strictly more: `2 dives here` against `a
 * catalogue row is here`. Nothing is hidden — the place is on the map, wearing the better of the
 * two marks, and `MapScreen`'s sheet for it carries the catalogue's own facts line so the row's
 * information is not lost with its dot.
 *
 * **By identity, never by distance.** That is the same rule §3 already groups markers by — M2n
 * rejected geometric clustering because "two dives 40 m apart at the same site are one place
 * whatever the zoom, and geometric clustering would merge or split them as the diver pinched" —
 * and a proximity threshold here would have the same fault plus a worse one: it would suppress a
 * catalogue row for being *near* one of the diver's dives, which is a claim nothing in the data
 * supports.
 *
 * **Sites only. A centre is never absorbed**, and that is this module's oldest rule rather than
 * an omission: `groupDivesByPlace` never falls back to the centre because "a dive centre is a
 * shop, not a place you dived". A shop that happens to sit near a dive of yours is a different
 * thing at a different address, so it keeps its own mark — and its mark now carries a glyph
 * (`components/DiveMap.tsx`) precisely so a diver can tell the two apart where they land close
 * together.
 *
 * Generic over the row for `withPoints`' reason and no more: it takes what that function returns
 * and hands back the same shape, so the two compose without the caller unpacking either.
 */
export function sitesWithoutYourMark<T extends { id: string }>(
  placed: readonly { row: T; point: MapPoint }[],
  places: readonly MapSite[],
): { row: T; point: MapPoint }[] {
  const drawn = new Set(places.map((place) => place.key));
  return placed.filter(({ row }) => {
    const identity = catalogueSiteIdentity(row.id);
    return identity === null || !drawn.has(identity);
  });
}

/**
 * The coldest and warmest water recorded at a set of dives, or `null` when none recorded one —
 * the *temp* half of §3's *"depth/temp summary"*. (The depth half is `logbookStats`, which
 * already owns "deepest dive" and is called rather than re-derived.)
 *
 * A **range** rather than a mean, because a mean is a number no dive recorded: a site dived in
 * February and August is 9 °C and 24 °C, and "16 °C" describes neither visit. It is also the
 * figure a diver is actually asking the map for, which is what to wear.
 *
 * `Number.isFinite` for the reason `logbookStats` gives about durations: a corrupt reading
 * collapses into "no reading here" rather than poisoning the pair. Sub-zero is kept — sea water
 * freezes below zero and `formatTemperature` prints the sign for exactly this.
 */
export function waterTempRange(dives: readonly Dive[]): WaterTempRange | null {
  let coldestC: number | null = null;
  let warmestC: number | null = null;
  for (const dive of dives) {
    if (!dive) continue;
    const value = dive.waterTempC;
    if (value === null || !Number.isFinite(value)) continue;
    if (coldestC === null || value < coldestC) coldestC = value;
    if (warmestC === null || value > warmestC) warmestC = value;
  }
  if (coldestC === null || warmestC === null) return null;
  return { coldestC, warmestC };
}

/**
 * **The rectangle that frames a set of pins**, or `null` when there are none to frame.
 *
 * Null rather than a default region: what a map without a pin to frame shows is the caller's to say.
 * The Map tab has an answer since #158 (`domain/mapOpening.ts`), and a picker has its own.
 *
 * **Longitude is wrapped and latitude is not**, which is the only interesting line in here. A
 * logbook spanning Fiji and Hawaii holds −179 and +179, and the naive `max − min` reads that as
 * a 358° span — the whole earth, the long way round, framed on the Atlantic. So the longitudes
 * are sorted, the LARGEST GAP between neighbours (wrapping past the antimeridian) is found, and
 * the region is the complementary arc: the shortest arc containing every pin. For a logbook
 * that does not cross the line this is arithmetically identical to `max − min`, so there is no
 * second code path for the ordinary case to drift away from. Latitude has no wrap — the poles
 * are not adjacent — and is a plain span.
 *
 * The result is a `Region` and not a fitted camera on purpose: `fitToCoordinates` is an
 * imperative call on a ref after layout, which means a frame of some other region first and a
 * ref this screen would otherwise not need. A computed `initialRegion` is a pure function of
 * the pins, which is also the half of this screen a test can actually check.
 */
export function regionFor(points: readonly MapPoint[]): MapRegion | null {
  if (points.length === 0) return null;

  const latitudes = points.map((p) => p.latitude);
  const north = Math.max(...latitudes);
  const south = Math.min(...latitudes);

  const { center: longitude, span: longitudeSpan } = longitudeArc(points.map((p) => p.longitude));

  return {
    latitude: (north + south) / 2,
    longitude,
    latitudeDelta: Math.min(Math.max((north - south) * REGION_PADDING, MIN_REGION_DELTA), 180),
    longitudeDelta: Math.min(Math.max(longitudeSpan * REGION_PADDING, MIN_REGION_DELTA), 360),
  };
}

/**
 * The shortest arc of longitude containing every value, as its centre and its width.
 *
 * The arc is the complement of the widest empty gap between two neighbouring longitudes, taken
 * cyclically — so a single value yields a 360° gap and a 0° span centred on itself, and a pair
 * straddling the antimeridian yields the two-degree arc across it rather than the 358° arc the
 * other way. `normaliseLongitude` brings the centre back into the [−180, 180) a map expects.
 */
function longitudeArc(longitudes: readonly number[]): { center: number; span: number } {
  const sorted = [...longitudes].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  // Unreachable: `regionFor` has already refused an empty set of points, and a non-empty array
  // has both ends. Typed rather than asserted past (`noUncheckedIndexedAccess`).
  if (first === undefined || last === undefined) return { center: 0, span: 0 };

  // The gap that wraps past the antimeridian, from the easternmost value round to the
  // westernmost. Every other candidate below is an ordinary interior gap.
  let widestGap = first + 360 - last;
  let gapStart = last;
  for (let i = 1; i < sorted.length; i += 1) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (previous === undefined || current === undefined) continue;
    const gap = current - previous;
    if (gap > widestGap) {
      widestGap = gap;
      gapStart = previous;
    }
  }

  // The arc runs from the far side of that gap all the way round to its near side, so its
  // centre is half a turn from the gap's own centre.
  return { center: normaliseLongitude(gapStart + widestGap / 2 + 180), span: 360 - widestGap };
}

/** A longitude brought into [−180, 180), which is what a map region wants and what adding 180
 * to a gap's centre above can leave. */
export function normaliseLongitude(longitude: number): number {
  return (((longitude + 180) % 360) + 360) % 360 - 180;
}

/** The same meridian named the way that is nearest to another: −179.98 beside 179.95 is 180.02. */
export function nearestLongitude(longitude: number, around: number): number {
  return around + normaliseLongitude(longitude - around);
}

/**
 * **A region as the map reported it settling, with its width the way round the map shows it**
 * (review of PR #124). react-native-maps on Android reports a region's longitude span as its
 * north-east corner's longitude less its south-west corner's, which goes negative when the view
 * crosses 180° — a camera over Fiji 4° wide arrives as −356° — and every rule that measures a
 * region would then see nothing in it. A span of 0 or less is taken the other way round the world,
 * and none is wider than the world. Anything already right is returned as it came.
 */
export function settledRegion(region: MapRegion): MapRegion {
  const { longitudeDelta } = region;
  if (longitudeDelta > 0 && longitudeDelta <= 360) return region;
  return { ...region, longitudeDelta: Math.min(longitudeDelta <= 0 ? longitudeDelta + 360 : longitudeDelta, 360) };
}

/**
 * **Whether a point is inside a region** — the second question this module answers about a
 * rectangle, and the one the refit rule is decided by.
 *
 * **The region is taken exactly, with no margin in either direction, and the choice is real
 * rather than an omission** (M3l). A `MapView` reports the region it is *showing*, so "inside the
 * region" is "on the screen", and the two temptations both make it worse:
 *
 *  · **Generous** — inflate the rectangle before testing — calls a mark just off the screen
 *    *visible*, which is precisely the defect the refit exists to fix, reintroduced as a
 *    tolerance.
 *  · **Stingy** — shrink it — moves a camera the diver placed by hand in order to show them
 *    something they can already see, which is the other half of §1 of the rule.
 *
 * The residue is half a mark's width and it falls the safe way. A mark is drawn around its
 * coordinate (since #84 a dot, pill or square of 15–21 pt), so a coordinate a hair OUTSIDE the
 * frame still shows a sliver; this
 * calls that invisible and refits, which costs a camera move that brings it fully into view. A
 * coordinate a hair INSIDE is a mark whose middle is on screen, which is a mark on screen.
 * Converting half a mark into degrees would need the map's pixel size, which nothing here has — so the
 * exact rectangle is also the only version of this that can be computed from a `Region` alone.
 *
 * **Longitude wraps and latitude does not**, the same asymmetry `regionFor` is built on: a region
 * centred on 179.5° spans past the antimeridian, and a naive `|point − centre|` reads a pin at
 * −179.5° as 359° away rather than 1°. `normaliseLongitude` on the DIFFERENCE is what makes the
 * comparison the short way round. Latitude has no wrap — the poles are not adjacent.
 *
 * Inclusive of the edge, so a point exactly on the boundary is in view; the alternative would make
 * a region built by `regionFor` from a single pin fail to contain that pin at `MIN_REGION_DELTA`
 * of zero, which is a rectangle disagreeing with the function that drew it.
 */
export function regionContains(region: MapRegion, point: MapPoint): boolean {
  const halfLatitude = region.latitudeDelta / 2;
  if (Math.abs(point.latitude - region.latitude) > halfLatitude) return false;
  const halfLongitude = region.longitudeDelta / 2;
  return Math.abs(normaliseLongitude(point.longitude - region.longitude)) <= halfLongitude;
}

/** How many of the nearest marks a map reaches for, around a diver (`aroundRegion`) and for a kind
 * switched on (`refitRegion`): enough to choose from, few enough to stay near. */
export const NEAREST_MARKS = 10;

/**
 * **Where the camera must go when a filter has just been switched ON, or `null` to leave it
 * exactly where it is** (M3l, DESIGN.md §3).
 *
 * ── The defect ────────────────────────────────────────────────────────────────────────────
 *
 * Switching sites and centres on made the header read `1 dive · 2 sites · 1 centre` while the map
 * went on showing only the dive: the four new marks were off-frame and nothing said so. That is
 * the *common first experience* of this filter rather than an edge case — the catalogue arrives
 * from a sync and will be nowhere near wherever the map happens to be sitting, so a diver who
 * turns sites on sees a header claiming rows and a map with none.
 *
 * ── The rule, and the judgement inside it ─────────────────────────────────────────────────
 *
 * **Refit when the kind that has just arrived has nothing in view.** Both halves are load-bearing
 * and each rules out an easier rule:
 *
 *  · **Not on every switch.** A diver who has panned to a headland and then turns a layer on must
 *    not be yanked elsewhere when they can already see some of what they just asked for. That is
 *    what `arriving.some(...)` buys, and it is why the CURRENT camera is an argument rather than
 *    something this function could derive.
 *  · **Not only when the map is empty.** The failure is *nothing of the NEW kind in view*, which
 *    is a different state from *no marks at all in view* — the reported case had the diver's own
 *    mark filling the screen the whole time.
 *
 * **Switching a kind OFF refits nothing**, which the caller expresses by handing an empty
 * `arriving`: there is nothing new to bring into view, and moving the map because something
 * disappeared would be gratuitous.
 *
 * **A kind that arrives with no marks refits nothing either, and that is §1 rather than an
 * optimisation.** A catalogue with no rows, or rows with no pins, already has a sentence of its
 * own on this screen (M3e wrote one and corrected a false one) — refitting there would be the
 * camera moving to frame nothing, which is the degenerate region `regionFor` refuses to invent.
 *
 * ── Where it moves to ─────────────────────────────────────────────────────────────────────
 *
 * **As far as the ten nearest of what arrived, with the middle of the map kept in view.** The map
 * opens out from where the diver is reading it, no further than it must, and it never comes closer than
 * it was. It used to frame
 * everything drawn, so that nothing on the map was off it; since #158 the whole catalogue is among what
 * is drawn, and that frame was the world at every such switch, whatever had been pressed (review of PR
 * #187).
 *
 * `camera` may be `null` — a map that has not reported a region yet, which includes the frame
 * where one is drawn for the first time. Nothing is refitted then, and nothing needs to be: a map
 * that has just mounted stands where it was told to open.
 */
export function refitRegion(camera: MapRegion | null, arriving: readonly MapPoint[]): MapRegion | null {
  if (camera === null) return null;
  if (arriving.length === 0) return null;
  if (arriving.some((point) => regionContains(camera, point))) return null;
  const nearest = arriving
    .map((point) => ({ point, away: distanceKm(camera, point) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, NEAREST_MARKS)
    .map(({ point }) => point);
  // Never null: `regionFor` refuses only an empty list.
  const reached = regionFor([camera, ...nearest]) as MapRegion;
  const toPole = 2 * (90 - Math.abs(reached.latitude));
  return {
    ...reached,
    latitudeDelta: Math.max(reached.latitudeDelta, Math.min(camera.latitudeDelta, toPole)),
    longitudeDelta: Math.max(reached.longitudeDelta, camera.longitudeDelta),
  };
}

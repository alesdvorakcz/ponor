import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import MapView, { Marker } from 'react-native-maps';
import { Platform, Text, useWindowDimensions, View } from 'react-native';

import { halfOverlap, inDrawnArea, stepLadderFor, zoomStep } from '../domain/mapDrawn';
import { estimateLabelWidth, markAtPress, placeLabels, projectPoint, type LabelSide, type MapSize } from '../domain/mapLabels';
import { settledRegion, type MapPoint, type MapRegion } from '../domain/mapSites';
import {
  makeStyles,
  MAP_CHOSEN,
  MAP_COUNT,
  MAP_DOT,
  MAP_HALO_SIZE,
  MAP_LABEL_GAP,
  MAP_LABEL_METRICS,
  MAP_MARK_SLOT,
  MAP_PIN,
  MAP_PIN_HEAD,
  MAP_PIN_HEIGHT,
  MAP_SQUARE,
} from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { themeFor } from '../theme/resolve';
import { DroppedPinDrawing } from './DroppedPin';
import { symbolName } from './symbolName';

/**
 * **The three kinds of thing this map draws**, as a list with the type derived from it rather
 * than written twice (§4.1's "derive, or tie at compile time").
 *
 * It lives here rather than on the screen because a *kind* is a mark vocabulary and this file
 * owns what a mark is; `MapScreen`'s filter is derived from this list, so a fourth kind would be
 * one entry here and would appear in the filter on its own.
 */
export const MAP_MARK_KINDS = ['mine', 'community', 'centers'] as const;
export type MapMarkKind = (typeof MAP_MARK_KINDS)[number];

/**
 * **The shop a centre's mark carries** (M3e, #84) — drawn inside every centre on the map and in the
 * centres row of the sheet of what the map shows (`MapKindGlyph` below), one symbol in both places
 * so the legend and the mark cannot drift apart (§4.1's "derive, or tie"). Until #113 the other two
 * kinds had symbols of their own too, for the capsule's three switches; the sheet draws each kind's
 * own mark instead, so they went.
 *
 * Exported because `symbolName.test.tsx` checks its Android half against a real Material name.
 */
export const CENTERS_GLYPH = { ios: 'storefront', android: 'storefront' } as const;

/** What names one mark, everywhere it is spoken about. Two fields rather than one string,
 * because the three kinds share a key space now that they are drawn together — a catalogue
 * site's row id and a place key are different vocabularies and a bare string could not say
 * which one a selection came from. */
export interface MapMarkRef {
  kind: MapMarkKind;
  key: string;
}

/**
 * One mark on the map.
 *
 * **A discriminated union, so a mark's interior cannot disagree with what it is** — only the
 * diver's own place carries a count, and `badge` exists on no other member rather than being a
 * nullable field every kind has to remember to leave null.
 */
export type MapMark = MapMarkRef & {
  /** What a screen reader announces, and what the sheet beneath is titled. Since M3e it has to
   * name the **kind** as well as the place, because three kinds are on one map at once and the
   * shape that tells them apart by eye tells a screen reader nothing (`format/display.ts` owns
   * the words). */
  label: string;
  /**
   * **The place's name, drawn beside the mark** (issue #84, the owner's pick D): the site's or
   * centre's own name, without the kind — the mark's shape says that. Until #84 a mark carried no
   * visible name, because a bay with nine sites in it would be nine overlapping labels;
   * `placeLabels` (domain/mapLabels.ts) is what makes them affordable now, by drawing a name only
   * where it fits.
   */
  name: string;
  point: MapPoint;
} & (
    | { kind: 'mine'; badge: string }
    | { kind: 'community' }
    // `dived`: a centre the diver has dived with, filled (`mapSquareDived`) — the centre picker's
    // map draws it (#30); the Map tab never sets it.
    | { kind: 'centers'; dived?: boolean }
  );

export interface DiveMapProps {
  scheme: ColorScheme;
  /** Where the map opens. Computed by `regionFor` (domain/mapSites.ts) from the marks
   * themselves, never guessed here — see that function for why it is a region and not a
   * `fitToCoordinates` call on a ref. */
  region: MapRegion;
  /**
   * **Where the camera is, reported whenever that changes** — when the map opens, when the diver's
   * pan or pinch comes to rest, and when a `moveTo` has finished flying.
   *
   * The screen needs this and cannot derive it: the refit rule (`refitRegion`, domain/mapSites.ts)
   * turns on whether a newly switched-on kind is *in view*, and after a pan the only thing that
   * knows what is in view is the map. It is reported at mount as well as after a gesture, so the
   * screen's idea of the camera is never older than the map itself — the map is torn down and
   * rebuilt whenever the last mark goes away, and the one that comes back is somewhere else.
   *
   * Wired to `onRegionChangeComplete` rather than `onRegionChange`: the latter fires continuously
   * through a gesture, which would be an update per frame of every drag for an answer that is only
   * ever read when a switch is pressed.
   */
  onRegionSettled: (region: MapRegion) => void;
  marks: readonly MapMark[];
  selected: MapMarkRef | null;
  onSelect: (mark: MapMark) => void;
  /**
   * Whether to draw the diver's own position.
   *
   * **The caller decides, and it must decide from a READ rather than an ask** (`platform/
   * locationPermission.ts`, §4.1's owner, which keeps `locationPermission` — the read — apart
   * from `requestLocationPermission` — the ask). DESIGN.md §3 and M2m spend a whole Settings
   * row on the fact that iOS raises its permission sheet once ever; a map that prompted merely
   * by being opened would spend that one sheet on a screen nobody tapped a location control on.
   * Showing the blue dot is a nicety, and a nicety never gets to ask.
   */
  showsUserLocation: boolean;
  /**
   * **A press on the map itself, as the point pressed** (issue #30) — the picker drops a pin
   * there. Not called for a press on a mark: on iOS the library hands a mark's press to the map's
   * `onPress` too, marked `action: 'marker-press'`, and a pin under every chosen mark would offer
   * to create a place on top of the one just chosen, nor for a press on a mark's name, which picks
   * the mark (`onSelect`) on every map. Left out, a press on the open map does nothing.
   */
  onPressMap?: (point: MapPoint) => void;
  /** **The dropped pin** (#30), its tip on this point; none when null or absent. */
  pin?: MapPoint | null;
}

/**
 * **What a caller may ask this map to DO, as opposed to what it may ask it to show** — one verb,
 * and it exists because a camera move is an event rather than a state (M3l).
 *
 * The alternative was tried first and is worth recording: a `moveTo: MapRegion | null` prop, with
 * an effect in here reacting to it changing. It reads more like the rest of this file and it is
 * wrong on two counts. The screen would have to hold a *command* in `useState` and therefore set
 * that state from an effect, which is the cascading-render shape the linter refuses outright; and
 * a standing value survives the map that earned it, so a `MapView` rebuilt after the last mark
 * went away would mount holding a refit computed for a map that no longer exists and fly off the
 * region it had just opened on. A call happens once, to whatever map exists at the time, and is
 * dropped on the floor when there is none — which is exactly the right behaviour in that case,
 * since a map that is about to mount opens on `regionFor` already.
 */
export interface DiveMapHandle {
  /**
   * Fly the camera to a region. **The screen decides whether and where** (`refitRegion`,
   * domain/mapSites.ts, which owns the rule and the judgement in it); this carries it out.
   */
  moveTo: (region: MapRegion) => void;
}

/**
 * **The map surface** (DESIGN.md §3's Map tab) — Apple's cartography with Ponor's marks on it,
 * and nothing else.
 *
 * ── The one design question this screen had that no other screen has ──────────────────────
 *
 * §0.1 spends every hue in the app on depth. **A map is made of colour**, and the marks on it
 * are ours. So: does a dive's mark take its depth band's colour? It would be the one place where
 * §0.1's rule and the map's own nature agree — a pin's hue would mean exactly what a depth
 * figure's hue means everywhere else.
 *
 * **It does not, and three separate reasons each settle it on their own.**
 *
 * 1. **Every mark here is a set, and §0.6 already ruled on a set.** §3's unit on this screen is
 *    the *site*, badged with a count — so the common mark stands for four dives at four depths.
 *    The Dives header's `deepest 41.2 m` takes no band colour for exactly this reason: *"any
 *    one band would be a claim about a set that no band is true of"*. Colouring only the marks
 *    that happen to hold one dive would be worse than either answer, because hue would then
 *    encode **how many dives are here**, which is not depth and is not anything.
 * 2. **§0.1's guarantee is redundancy, and a map has nowhere to put the number.** *"Depth is
 *    always redundantly encoded by the number itself, so the scale never carries meaning on
 *    its own: colour-blind safe, and legible in glare."* Every coloured thing in Ponor sits
 *    beside its own figure. A coloured pin at map scale would be the first place in the app
 *    where hue carries information alone — the property §0.1 exists to guarantee the app never
 *    has, given up on the one screen a diver uses in the sun on a deck.
 * 3. **Two of the six bands are the colour of the sea.** Band 5 and band 6 are `#2E9BE0` and
 *    `#6673E4` in dark, `#0B76B8` and `#3A49C0` in light, and most dive sites are pins on
 *    water. That was looked at rather than reasoned about; the report for this task has what
 *    the screenshots showed.
 *
 * A fourth option was considered and rejected rather than missed: **colour a site only when all
 * its dives fall in one band**, which is the "claim that is true of the set" version. It makes
 * the *absence* of colour mean "mixed depths" — a second meaning for plain ink, indistinguishable
 * from the monochrome the rest of the app is drawn in — and a site's colour would silently drain
 * away the day a diver went 2 m deeper there. Recorded because §10's convention is that a
 * rejected option is named, not because it was close.
 *
 * **So the depth palette is on this screen exactly where it is on every other one: beside a
 * number.** Tap a site and its dives are `DiveRow`s, each with its own depth in its own band.
 * The marks are drawn in the app's own two inks and in nothing else — `surface` and `fg`, one way
 * round or the other — and a mark that can be chosen takes §0.6's own option-chip treatment for
 * saying so ("the chosen thing is the inverted thing") applied to a map. No colour was invented
 * for this screen.
 *
 * ── What this component's tests can and cannot claim ──────────────────────────────────────
 *
 * `react-native-maps` is mocked under Jest (`__mocks__/react-native-maps.js`) and **a mocked map
 * asserts almost nothing**. What the suite beside this file really carries is the app's side of
 * the boundary: which coordinate each mark is given, what its badge says, that pressing one
 * reports the right key, that the selected mark inverts, and that no paint outside the sheet
 * reaches a `View`. What it cannot carry, and what the simulator pass is for: that the marks are
 * legible over water and terrain in both themes, that the region actually frames the pins, that
 * a mark's 48 dp target (§0.5) is really 48 dp on a device, and that the map renders at all.
 *
 * **The camera is the one place that split had to be drawn again** (M3l). The mock models where
 * the camera IS — `initialRegion` until an `animateToRegion` or a settled region moves it — which
 * is bookkeeping of this app's own commands rather than a layout answer, so the suite can say that
 * a `moveTo` puts the map somewhere else and that a recomputed `region` does not. What it cannot
 * say is anything about the flight: that `REFIT_MS` reads as a movement rather than a teleport,
 * that the frame it lands on is legible at that zoom, or that a mark inside the rectangle is a
 * mark a diver can actually see. Those were looked at.
 *
 * **The browser gets `DiveMap.web.tsx` instead**, and that is not a nicety either: importing
 * this module in a web bundle is a hard crash. `react-native-maps`' `index.ts` pulls in
 * `MapMarkerNativeComponent`, which calls `codegenNativeCommands` at module scope, and
 * `react-native-web` exports no such function — so the failure is a `TypeError` while the module
 * is being evaluated, not a component that renders nothing. DESIGN.md §9 already records the
 * gap ("`react-native-maps` has no web support, so M2's Map tab will not render there"); the
 * `.web` sibling is what turns it from a crash into a sentence.
 *
 * ── What a mark is, and what it is not (M3c) ──────────────────────────────────────────────
 *
 * Each mark used to sit inside a transparent 48 dp box, on `capsuleGlyph`'s pattern, so §0.5's
 * tap floor could be met without drawing a mark that size. **On a device that buys nothing**: an
 * `MKAnnotationView` is hit-tested over the mark it actually draws, so the 14 pt community dot
 * could not be pressed at all — found by being the first task with a catalogue row positioned to
 * tap, and confirmed by growing the dot until it answered. So the box went, the marks became
 * 26 pt discs, and the size of the mark was the target. A mocked map could never have said so: it
 * measures no view and produces no gesture. **Since #84 the drawn marks are smaller again, and on
 * iOS the target is the 22 pt box** Apple Maps centres on the coordinate (`mapPin`), not the drawing
 * and not the 44 pt slot it sits in (`mapPinSlot`): on the simulator a press 10 pt off a 15 pt
 * dot's centre reached it, and presses 12 to 26 pt off a pill's centre did not (review of PR #85).
 * The slot overflows the native view, and what overflows it is not hit-tested by the marker — the
 * name beside a mark is the same case (`MapMarkItem`). Since #30 a press there reaches the map,
 * which hands one on a mark's ink or name to the mark (`markAtPress`); the target is otherwise
 * below M3c's 26 pt, recorded in DESIGN.md §0.5 as the price of the one layout that sits true.
 *
 * ── Three kinds on one map, told apart by shape and by name (issue #84) ───────────────────
 *
 * §3's layers became a filter, so a diver can have their dives, the community's sites and the
 * community's centres drawn at once. **§0.1 leaves no hue to separate them.** Two vocabularies
 * were tried and the owner found both hard to use: M3e's one disc with three interiors, and M3k's
 * one disc in two ink weights (a community site solid, the other two outlined). The owner then
 * sent another dive app's map as the look he wanted and picked option D on the design canvas:
 *
 *  · **three small shapes**, so the kinds read apart before anything inside them does — the
 *    diver's own place an **ink pill carrying its count**, a community site a **hollow dot with an
 *    ink pip**, a dive centre a **square with the shop** (`CENTERS_GLYPH`, the
 *    centres row's own in the sheet of what the map shows). The square is the one kind that is not round, because §3's one forbidden
 *    confusion is a centre reading as a site;
 *  · **a name beside every mark**, where it fits (`placeLabels`, domain/mapLabels.ts) — which is
 *    what lets the map do without colour or a legend: the shape says the kind, the name says the
 *    place. M3c's square-beside-a-circle "reads as the same mark drawn wrong" was measured at 26 pt
 *    with no names; with a name beside each, nothing has to be read off the shape alone;
 *  · **Apple's muted map** underneath, so the cartography steps back and the marks lead.
 *
 * **A chosen mark grows and is haloed, every kind the same way, and its name inverts** — the
 * canvas's selected place. No inverted fill: `action` is `fg` (§0.2), so the ink pill would have
 * nothing to invert into, and one treatment for all three is what makes a focused site and a
 * pressed place the same state.
 *
 * **A tap does not mean the same thing on all three** (M3e, M3f): a catalogue row goes to its page
 * and the diver's own dives open a sheet. The mark that opens a sheet is the one wearing a count.
 */

/** A mark sits on its coordinate by its middle — see the `anchor` prop below. Hoisted out of
 * the render so the object identity is stable across renders rather than a new one per mark. */
const MARK_ANCHOR = { x: 0.5, y: 0.5 } as const;

/**
 * The centre glyph's drawn size inside its square (`mapSquare`, theme/styles.ts) — about three
 * fifths of the square, as the old 14 was of the 26 pt disc, settled by looking at whether an
 * awning still reads over Apple's muted cartography (issue #84).
 */
const MARK_GLYPH_SIZE = 12;

/** The chosen centre's glyph, grown with its square. */
const MARK_GLYPH_SIZE_CHOSEN = Math.round(MARK_GLYPH_SIZE * MAP_CHOSEN);

/**
 * **How wide a mark is drawn, halved** — so its label starts `MAP_LABEL_GAP` clear of the mark's
 * own edge whatever its kind, and `placeLabels` knows what another label must not cover (for a
 * chosen mark, its wider halo: `clearRadius` below). The diver's own
 * pill grows with its count; its width here is an estimate from the digits (Plex Mono is fixed
 * pitch, so the estimate is close), never a measurement.
 */
export function markHalfWidth(mark: MapMark, chosen: boolean): number {
  const k = chosen ? MAP_CHOSEN : 1;
  if (mark.kind === 'community') return (MAP_DOT * k) / 2;
  if (mark.kind === 'centers') return (MAP_SQUARE * k) / 2;
  return (Math.max(MAP_COUNT, 14 + 6.7 * mark.badge.length) * k) / 2;
}

/**
 * **Which order the names are given room in**, the higher first — the same order `MARK_Z` gives
 * an overlap, for the same reason: the mark that says the most is the one kept legible. Within
 * the diver's own places, the one with more dives first.
 */
function labelPriority(mark: MapMark): number {
  if (mark.kind === 'mine') return 3000 + Number(mark.badge);
  return mark.kind === 'centers' ? 2000 : 1000;
}

/**
 * **Which mark wins when two land on one pixel** (M3e), and the rule is: **the one that says the
 * most is on top, so an overlap can only ever hide the mark that says the least.**
 *
 * This is a defect the simulator found and nothing else could have. A dive at a catalogue site
 * the diver never paired — a site typed by hand, or one another diver surveyed at the same rock —
 * draws a badge and a dot on the same coordinate, and the dot went **over** the badge: the count
 * disappeared completely and the place read as somewhere the diver had never been. A mocked map
 * has no z-order and would never have said so.
 *
 * Ordered by how much each mark carries. A place's pill holds a figure that exists nowhere else
 * on the screen. A centre's square says which catalogue it is from. A community site says "a
 * catalogue row is here", which any visible edge of its dot still says under anything drawn over
 * it, so it is the one that can afford to be behind. (The names beside the marks are ordered the
 * same way, by `labelPriority`.)
 *
 * **`zIndex` rather than the order of the children**, because `MKMapView` reorders annotations as
 * it pleases — the library maps this onto `zPriority` and `layer.zPosition` (AIRMapMarker.m), and
 * that is the only thing on iOS that holds.
 *
 * **A selected mark is deliberately NOT lifted, and that was measured rather than decided.** The
 * obvious extra — add a constant to the chosen mark's `zIndex`, so the mark a diver has just
 * pressed is the one they can see — was written, run on the simulator, and **had no effect**:
 * two coincident badges kept the order they were first drawn in while the sheet below described
 * the one behind. Selection itself repaints (an isolated dot inverts to solid ink in the same
 * frame), so the re-render happens; what does not happen is `MKMapView` re-sorting an annotation
 * view it already holds. The line is gone rather than left in as a claim nothing could support —
 * and the cost is small, because a mark that is *fully* covered cannot be pressed in the first
 * place, so the case only ever arises for a mark whose visible edge shows its halo anyway.
 */
const MARK_Z: Record<MapMarkKind, number> = { community: 1, centers: 2, mine: 3 };

/**
 * **Who gets the room first when the map is zoomed out** (#113, the owner's call): the diver's own
 * places, which are always drawn, then sites, then centres — a diving map leads with where to dive,
 * and centres take the room left between them. Not `MARK_Z`'s order, which still decides which of
 * two marks is drawn on top and `labelPriority`, which still decides whose name is drawn: those say
 * which mark carries more, and this says what a zoomed-out map is for.
 */
const THINNING_ORDER: Record<MapMarkKind, number> = { mine: 0, community: 1, centers: 2 };

/** The dropped pin is above every mark (#30). */
const PIN_Z = 4;

/**
 * How long a refit takes, in milliseconds.
 *
 * **Animated rather than instant, and that is the whole point of using `animateToRegion` over
 * `setRegion`.** A camera that teleports leaves a diver holding a map of somewhere else with no
 * account of how they got there; a camera that flies says *the map moved, and this is where from*.
 * The move is one a diver did not ask for in so many words — they pressed a switch, not a
 * coordinate — so it has to be legible as a move.
 */
const REFIT_MS = 400;

export const DiveMap = forwardRef<DiveMapHandle, DiveMapProps>(function DiveMap(
  { scheme, region, onRegionSettled, marks, selected, onSelect, showsUserLocation, onPressMap, pin },
  handle,
) {
  const styles = makeStyles(scheme);
  /**
   * **The one ref on the map itself, and it is here rather than on the screen** (M3l).
   *
   * M2n chose a computed `initialRegion` over `fitToCoordinates` precisely so that the Map screen
   * would need no ref — *"an imperative call on a ref after layout means a frame of some other
   * region first"*. That reasoning is untouched and is why `region` is still what the map OPENS
   * on: a pure function of the pins, applied before the first frame. What it never covered is a
   * camera move **after** mount, which `initialRegion` cannot express at all — the prop is read
   * once and every later value of it is ignored, which is exactly how the header came to count
   * marks the map was not showing.
   *
   * So the ref buys the one thing a prop cannot, and buys nothing else: no reading of the camera,
   * no `fitToCoordinates`, no measurement. Where to move is still computed purely, off this
   * component, by `refitRegion`.
   */
  const map = useRef<MapView | null>(null);
  // Where the camera is, for placing the names beside the marks (issue #84; see `sides` below).
  const [camera, setCamera] = useState<MapRegion>(region);
  useImperativeHandle(
    handle,
    () => ({
      moveTo: (to) => {
        // The names are placed against where the camera is going, at once — the map's own report
        // arrives only when the flight ends (issue #84).
        setCamera(to);
        map.current?.animateToRegion(to, REFIT_MS);
      },
    }),
    [],
  );
  /**
   * **Where the map opened, handed to the caller once.**
   *
   * A real `MKMapView` reports its region for itself once it has laid out, so this is not a fact
   * being invented — it is the same fact, delivered a frame earlier and without depending on the
   * platform to volunteer it. It matters because the map is **rebuilt** whenever the last mark
   * goes away, and a caller left holding the region of a map that no longer exists would judge the
   * next switch against a rectangle from a different place.
   *
   * One ref does both halves — it holds the region to report, and being emptied is what records
   * that it has been — so an unstable `onRegionSettled` cannot make this fire twice and stamp a
   * stale opening region over a camera the diver has since moved.
   */
  const opened = useRef<MapRegion | null>(region);
  useEffect(() => {
    const at = opened.current;
    if (at === null) return;
    opened.current = null;
    onRegionSettled(at);
  }, [onRegionSettled]);
  /**
   * **Where the camera rests and how big the map is — what the names are placed against**
   * (issue #84). `placeLabels` projects every mark onto the map from these two and gives each name
   * the room that is left; they change when a gesture comes to rest and when the map is laid out,
   * never per frame. Before the first layout the size is zero and no name is drawn, which is also
   * what a mocked map (no layout at all) shows until a test lays it out.
   */
  const [size, setSize] = useState<MapSize>({ width: 0, height: 0 });
  // Before the map is laid out its size is the window's, near enough: the map runs edge to edge.
  const window = useWindowDimensions();
  /**
   * **The zoom each mark is first drawn at** (issue #113, domain/mapDrawn.ts), for the whole set in
   * `THINNING_ORDER`, keys breaking ties so the answer never depends on the order the marks were read
   * in. A ladder started when the marks change and worked out only as far in as the camera has been
   * (`stepLadder`), and reused when new marks are the same marks (`stepLadderFor`).
   */
  const ladder = useMemo(() => {
    const ordered = [...marks].sort(
      (a, b) => THINNING_ORDER[a.kind] - THINNING_ORDER[b.kind] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    );
    return stepLadderFor(
      ordered.map((mark) => ({ id: `${mark.kind}:${mark.key}`, point: mark.point, radius: markHalfWidth(mark, false), always: mark.kind === 'mine' })),
      halfOverlap,
    );
  }, [marks]);
  /**
   * **The marks drawn: those near where the camera is and roomy enough at its zoom, and the chosen
   * one wherever it is** (issue #113). Every mark is a native view, and the whole set is handed to
   * the map again each time the camera settles, so a whole catalogue cost the same zoomed into a bay
   * as at the world; domain/mapDrawn.ts has the two rules and the numbers. The chosen mark stays
   * because the sheet or page beneath is about it.
   */
  const drawn = useMemo(() => {
    const near = inDrawnArea(camera, size);
    const step = zoomStep(camera, size.width > 0 && size.height > 0 ? size : { width: window.width, height: window.height });
    return marks.filter(
      (mark) => isChosen(mark, selected) || (near(mark.point) && ladder.drawnAt(`${mark.kind}:${mark.key}`, step)),
    );
  }, [marks, selected, camera, size, window.width, window.height, ladder]);
  const candidates = useMemo(
    () =>
      drawn.map((mark) => {
        const chosen = isChosen(mark, selected);
        const half = markHalfWidth(mark, chosen);
        return {
          id: `${mark.kind}:${mark.key}`,
          point: mark.point,
          markRadius: half,
          // A chosen mark's halo is wider than the grown mark, and no other name is laid across it.
          clearRadius: chosen ? Math.max(half, MAP_HALO_SIZE / 2) : half,
          labelWidth: estimateLabelWidth(mark.name, MAP_LABEL_METRICS),
          priority: labelPriority(mark),
          // A chosen name may cover only what is drawn beneath it, and MapKit keeps a chosen mark
          // at its kind's level (`MARK_Z`'s note).
          layer: MARK_Z[mark.kind],
          chosen,
        };
      }),
    [drawn, selected],
  );
  const sides = useMemo(() => placeLabels(candidates, camera, size, MAP_LABEL_METRICS), [candidates, camera, size]);
  return (
    <MapView
      ref={map}
      style={styles.mapSurface}
      initialRegion={region}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      // Where the camera came to rest, handed back to the screen — `…Complete`, so it is one
      // update at the end of a gesture rather than one per frame of it (see the prop's docblock)
      // — and kept here too, because the names beside the marks are placed against it.
      onRegionChangeComplete={(reported) => {
        // Android measures the width across 180° the wrong way round (`settledRegion`), so the
        // region is put right once, here, for the names, the marks drawn and the screen alike.
        const settled = settledRegion(reported);
        setCamera(settled);
        onRegionSettled(settled);
      }}
      // **Apple's muted map** (issue #84, the owner's pick D, after the dive app's map he sent):
      // the same cartography with its colour taken down, so land and sea step back and the marks
      // and their names lead. iOS only — `MKMapTypeMutedStandard` has no Google Maps twin, and an
      // Android style that imitates it is its own job; Android keeps the standard map.
      mapType={Platform.OS === 'ios' ? 'mutedStandard' : 'standard'}
      // **The map follows the theme the app resolved, not the one it would resolve itself.**
      // Left unset this defaults to `'system'`, which reads the OS directly — the same answer
      // today, and one that would drift the moment anything in Ponor lets a diver pick a scheme.
      // `resolveScheme` is the app's one reading of light-or-dark and this is that reading
      // applied to the one surface that would otherwise have its own.
      userInterfaceStyle={scheme}
      // §3's Map tab is about the diver's own dives and the community's sites. Apple's own
      // points of interest are a second, denser set of marks in a palette that is not ours,
      // sitting under the marks that are — so they are off, for the same reason §0.1 keeps
      // everything else on screen monochrome.
      //
      // **`showsPointsOfInterests`, plural**, which is the library's own spelling and not a
      // typo here: `MapViewProps` declares `showsPointsOfInterests` and has no singular
      // sibling. Written singular it is simply not a prop of this component — `tsc` catches
      // that, which is the only reason to say so, since the same slip in a plain JSX file
      // would have left the POIs on and nothing would have reported it.
      showsPointsOfInterests={false}
      // **Never asked for, only reported** — see the prop's own docblock above. The library's
      // own documentation for this prop says it "will cause iOS to ask for location
      // permissions"; modern MapKit does not, and it does not matter which is right, because
      // the caller only ever passes `true` when the standing permission has already been READ
      // as granted. There is no state in which this prop is set and a sheet could still appear.
      showsUserLocation={showsUserLocation}
      // The compass appears while the map is rotated and is the platform's own control, in the
      // platform's own material — the same category as the pull-to-refresh spinner §0.6 allows
      // and the destructive dialog §10 keeps: chrome the app does not draw.
      showsCompass
      onPress={(e) => {
        const { action, coordinate } = e.nativeEvent;
        if (action === 'marker-press') return;
        const point = { latitude: coordinate.latitude, longitude: coordinate.longitude };
        // A press on the dropped pin is the pin (review of PR #88): drawn above its point, outside
        // the box iOS answers to, it would otherwise be taken for the water and moved off the spot.
        if (pin != null && pressOnPin(point, pin, camera, size)) return;
        // A press on a mark's name, or on its ink beyond the 22 pt box iOS answers to (§0.5), meant
        // the place, not the map beside it (#30) — on every map, the Map tab's included.
        const hit = markAtPress(point, candidates, sides, camera, size, MAP_LABEL_METRICS);
        const mark = hit === null ? undefined : drawn.find((m) => `${m.kind}:${m.key}` === hit);
        if (mark !== undefined) {
          onSelect(mark);
          return;
        }
        onPressMap?.(point);
      }}
    >
      {drawn.map((mark) => (
        <MapMarkItem
          key={`${mark.kind}:${mark.key}`}
          mark={mark}
          chosen={isChosen(mark, selected)}
          side={sides.get(`${mark.kind}:${mark.key}`) ?? null}
          onSelect={onSelect}
          scheme={scheme}
        />
      ))}
      {pin !== undefined && pin !== null && (
        <Marker
          key="dropped-pin"
          coordinate={pin}
          // Above every mark (`MARK_Z`): the pin is what the card beneath is about.
          zIndex={PIN_Z}
          // The point is the tip, and the tip is the centre of the pin's square frame
          // (`mapDroppedPinFrame`) — so the frame's middle is the coordinate, as a mark's is.
          anchor={MARK_ANCHOR}
          // The card says what the pin is; the pin itself is neither pressed nor read out.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {Platform.OS === 'ios' ? (
            // Both real views, never flattened: the 22 pt box is what the library must measure,
            // as it does under every mark (`mapDroppedPinFrame`'s note).
            <View style={styles.mapPin} collapsable={false}>
              <View style={styles.mapDroppedPinFrame} collapsable={false}>
                <DroppedPinDrawing scheme={scheme} />
              </View>
            </View>
          ) : (
            <View style={styles.mapDroppedPinFrameAndroid} collapsable={false}>
              <DroppedPinDrawing scheme={scheme} />
            </View>
          )}
        </Marker>
      )}
    </MapView>
  );
});

/**
 * **Both halves compared, because three kinds share one key space** (M3e): a place key and a
 * catalogue row's id are different vocabularies and a bare string could name a mark of the wrong
 * kind.
 */
function isChosen(mark: MapMark, selected: MapMarkRef | null): boolean {
  return selected !== null && selected.kind === mark.kind && selected.key === mark.key;
}

/**
 * **One mark, and its name when there is room for one** (issue #84).
 *
 * **On iOS the mark is drawn around a fixed 22 pt box** (`mapPin`), centred on it and overflowing
 * it, and the name beside it, outside the box too. That is not a style choice; it is the one
 * layout that was measured to sit true. react-native-maps hands Apple Maps a custom marker whose
 * native view does not take the size of its content: a mark drawn in a 44 pt box sat 11 pt right
 * of and below its coordinate, and a row holding a mark and its name drew tens of points off,
 * by an amount that changed with the name. A fixed 22 pt box with everything centred on it drew
 * every mark on its coordinate, within a pixel, and stays there as the camera moves — found on the
 * simulator by comparing each layout against the old 26 pt discs at the same points. The cost is
 * that only the box answers as the marker: a press on the name, outside the native view's bounds,
 * reaches the map instead, which since #30 hands it to the mark (`markAtPress`, DESIGN.md §0.5).
 *
 * **On Android the row is made symmetric about the mark** by an invisible copy of the name on the
 * far side, and centred by `anchor`: Android draws a custom marker from a bitmap of the view's own
 * bounds, so anything overflowing them would be cut off. Not checked on a device yet.
 */
function MapMarkItem({
  mark,
  chosen,
  side,
  onSelect,
  scheme,
}: {
  mark: MapMark;
  chosen: boolean;
  side: LabelSide | null;
  onSelect: (mark: MapMark) => void;
  scheme: ColorScheme;
}) {
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  const half = markHalfWidth(mark, chosen);
  // How far the name's near edge is from the mark's centre.
  const reach = half + MAP_LABEL_GAP;
  const ios = Platform.OS === 'ios';

  const slot = (
    <View style={ios ? styles.mapPinSlot : styles.mapMarkSlot}>
      {chosen && <View style={styles.mapMarkHalo} />}
      {mark.kind === 'mine' ? (
        <View style={[styles.mapCount, chosen && styles.mapCountChosen]}>
          <Text style={[styles.mapCountLabel, chosen && styles.mapCountLabelChosen]}>{mark.badge}</Text>
        </View>
      ) : mark.kind === 'centers' ? (
        <View style={[styles.mapSquare, mark.dived === true && styles.mapSquareDived, chosen && styles.mapSquareChosen]}>
          <SymbolView
            name={symbolName(CENTERS_GLYPH)}
            size={chosen ? MARK_GLYPH_SIZE_CHOSEN : MARK_GLYPH_SIZE}
            tintColor={mark.dived === true ? theme.surface : theme.fg}
          />
        </View>
      ) : (
        <View style={[styles.mapDot, chosen && styles.mapDotChosen]}>
          <View style={styles.mapDotPip} />
        </View>
      )}
    </View>
  );

  // The name: in a lane beside the box on iOS, in the row on Android; `ghost` is Android's
  // invisible copy on the far side.
  const name = (ghost: boolean) => {
    const onLeft = side === 'left' !== ghost;
    const pill = (
      <View
        style={[
          styles.mapLabel,
          chosen && styles.mapLabelChosen,
          // Android: the pill is in the row, beside the 44 pt slot, and is drawn shifted toward
          // the mark by a relative offset — layout-free, so the row stays symmetric.
          !ios && !ghost && (onLeft ? { right: reach - MAP_MARK_SLOT / 2 } : { left: reach - MAP_MARK_SLOT / 2 }),
          ghost && styles.mapLabelGhost,
        ]}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {!ghost && (
          <View
            style={[
              styles.mapLabelPointer,
              onLeft ? styles.mapLabelPointerLeft : styles.mapLabelPointerRight,
              chosen && styles.mapLabelPointerChosen,
            ]}
          />
        )}
        <Text style={[styles.mapLabelText, chosen && styles.mapLabelTextChosen]} numberOfLines={1}>
          {mark.name}
        </Text>
      </View>
    );
    if (!ios) return pill;
    // An absolutely placed view takes its width from the box it is placed in, which is 22 pt, so
    // the pill gets a lane of its own to size itself in, its far end empty.
    return (
      <View
        style={[
          styles.mapLabelLane,
          onLeft ? styles.mapLabelLaneLeft : null,
          onLeft ? { right: MAP_PIN / 2 + reach } : { left: MAP_PIN / 2 + reach },
        ]}
        pointerEvents="none"
      >
        {pill}
      </View>
    );
  };

  return (
    <Marker
      coordinate={mark.point}
      onPress={() => onSelect(mark)}
      // **The mark's CENTRE is the coordinate** (M3c): on iOS the mark is centred on the 22 pt box
      // Apple Maps centres on the coordinate, and on Android the row is symmetric about the mark,
      // so this anchor at its middle is the mark's middle (this component's note).
      anchor={MARK_ANCHOR}
      // Which mark wins an overlap — see `MARK_Z` above.
      zIndex={MARK_Z[mark.kind]}
      // **`tracksViewChanges` is left at its default `true` on purpose.** Setting it false is the
      // standard cure for hundreds of custom markers, and it also freezes the snapshot: a chosen
      // mark could not grow, and a name could not come or go as the camera settles. Only the marks
      // near the camera are drawn (`drawn` above, issue #113), so the catalogue's thousands never
      // all are. It matters on Android only: Apple Maps ignores the prop.
      accessibilityRole="button"
      accessibilityLabel={mark.label}
    >
      {ios ? (
        // A real view, never flattened (#30), as under the pin: as a layout-only box React Native
        // dropped it and the library measured whichever view painted first — once a mark had been
        // chosen it drew 3 pt up and left of its point, then and after it was let go.
        <View style={styles.mapPin} collapsable={false}>
          {slot}
          {side !== null && name(false)}
        </View>
      ) : (
        <View style={[styles.mapMarkRow, side === 'left' && styles.mapMarkRowLeft]}>
          {side !== null && name(true)}
          {slot}
          {side !== null && name(false)}
        </View>
      )}
    </Marker>
  );
}

/** The figure your sites' filter icon carries — the canvas's, a picture of a count rather than one. */
const MAP_KIND_MINE_FIGURE = '3';

/**
 * **Whether a press lands on the dropped pin's drawing** — its head and point, `MAP_PIN_HEAD` wide
 * and `MAP_PIN_HEIGHT` tall, standing on the pin's spot. Projected as the marks are
 * (`markAtPress`), so the press and the pin share one frame.
 */
function pressOnPin(pressed: MapPoint, pin: MapPoint, region: MapRegion, size: MapSize): boolean {
  if (size.width <= 0 || size.height <= 0) return false;
  const p = projectPoint(pressed, region, size);
  const tip = projectPoint(pin, region, size);
  return Math.abs(p.x - tip.x) <= MAP_PIN_HEAD / 2 && p.y <= tip.y && p.y >= tip.y - MAP_PIN_HEIGHT;
}

/**
 * **Each kind's mark, small, for the filter capsule** (issue #84): the Map's three switches show
 * the mark each one puts on the map, so the control is the legend. A switch that is on draws it in
 * inverted ink (`mapKind…On`), as the capsule draws any glyph that is on. The diver's own mark is
 * the map's count pill itself, with a figure (`MAP_KIND_MINE_FIGURE`), as #84's pick D draws it:
 * a figureless lozenge was built at first, and it read as nothing in particular.
 */
export function MapKindGlyph({ kind, on, scheme }: { kind: MapMarkKind; on: boolean; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  if (kind === 'mine') {
    return (
      <View style={[styles.mapCount, on && styles.mapKindMineOn]}>
        <Text style={[styles.mapCountLabel, on && styles.mapKindMineFigureOn]}>{MAP_KIND_MINE_FIGURE}</Text>
      </View>
    );
  }
  if (kind === 'centers') {
    return (
      <View style={[styles.mapKindSquare, on && styles.mapKindSquareOn]}>
        <SymbolView name={symbolName(CENTERS_GLYPH)} size={11} tintColor={on ? theme.actionFg : theme.fg} />
      </View>
    );
  }
  return (
    <View style={[styles.mapKindDot, on && styles.mapKindDotOn]}>
      <View style={[styles.mapKindPip, on && styles.mapKindPipOn]} />
    </View>
  );
}

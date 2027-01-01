import { useMemo } from 'react';
import { SymbolView } from 'expo-symbols';
import { Image, Text, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';

import { CENTRES_FROM_STEP, halfOverlap, inDrawnArea, stepLadderFor, zoomStep } from '../domain/mapDrawn';
import { type Covered } from '../domain/mapFocus';
import { estimateLabelWidth, placeLabels, projectPoint, type LabelSide, type MapSize } from '../domain/mapLabels';
import { type MapPoint, type MapRegion } from '../domain/mapSites';
import { LARGE_TEXT } from '../theme/largeText';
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
import { symbolName } from './symbolName';

/**
 * **What a map in Ponor draws, apart from the cartography it draws it on** (#26).
 *
 * Until the web app (#26) this was all inside `DiveMap.tsx`, beside `react-native-maps`. The
 * browser now draws a real map too (`DiveMap.web.tsx`, MapLibre), and it must draw the same marks:
 * the same three shapes, the same names placed the same way, the same thinning when zoomed out. A
 * second copy of any of that would be a second set of §0.1 decisions waiting to drift. So the marks
 * and the rules for which are drawn live here, and each platform's file only puts them on its own
 * map. Nothing in this file imports a map library, which is what lets the browser's bundle import
 * it: `react-native-maps` crashes a web bundle at module scope (`DiveMap.web.tsx`'s note).
 *
 * `DiveMap.tsx` and `DiveMap.web.tsx` both re-export what callers use from here, so a caller still
 * imports `./DiveMap` and cannot tell which platform's file it got.
 */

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
    // `inReview`: a place not published yet, drawn hollow with a dashed edge (`mapDotInReview`,
    // `mapSquareInReview`) — only the admin area's map sets it (#56), so it is not a fourth kind
    // and the Map tab's filter does not see it.
    | { kind: 'community'; inReview?: boolean }
    // `dived`: a centre the diver has dived with, filled (`mapSquareDived`) — the centre picker's
    // map draws it (#30); the Map tab never sets it.
    | { kind: 'centers'; dived?: boolean; inReview?: boolean }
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
   * Wired to the end of a movement rather than to every step of it: the latter fires continuously
   * through a gesture, which would be an update per frame of every drag for an answer that is only
   * ever read when a switch is pressed.
   */
  onRegionSettled: (region: MapRegion) => void;
  marks: readonly MapMark[];
  /**
   * The map has started to move: a finger's drag and the glide after it, or a flight the app asked for.
   * `onRegionSettled` follows when it stops. Between the two, where it last settled is not where it is.
   */
  onMoveStart?: () => void;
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
  /** **Whether the centres wait for a closer zoom** (#158, `CENTRES_FROM_STEP`): the Map tab's, while
   * its sites are on. A picker's map shows what it is asked to pick, at any zoom. */
  centresWait?: boolean;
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
  /**
   * Move just enough that a place stands clear of what covers the map's bottom, and not at all when it
   * does (#158, `riseFor`). A verb of its own rather than a region from the screen, because only the
   * map knows how big it is and where the camera rests this moment.
   */
  reveal: (point: MapPoint, covered: Covered) => void;
}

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
 * that is the only thing on iOS that holds. The browser's marks take the same order as a CSS
 * `z-index` (`webZ`). **All below 0, where Apple draws the phone's dot** (`DOT_Z`).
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
export const MARK_Z: Record<MapMarkKind, number> = { community: -3, centers: -2, mine: -1 };

/**
 * **Where the phone's own dot lies: over every mark, under the dropped pin** (#159). On iOS the number is
 * Apple's, not ours: it draws the dot at a layer height of 0 and the app has no say in it, so every mark
 * is below 0 instead. Until #159 the marks were 1 to 3 and covered it, which lost the diver in a town
 * full of centres (#158). Measured on the iOS 27 simulator both ways round, each from a cold start: 1 to
 * 3 hides the dot, −3 to −1 leaves it on top, and a press on the dot still opens the mark beneath it.
 */
export const DOT_Z = 0;

/**
 * **Who gets the room first when the map is zoomed out** (#113, the owner's call): the diver's own
 * places, which are always drawn, then sites, then centres — a diving map leads with where to dive,
 * and centres take the room left between them. Not `MARK_Z`'s order, which still decides which of
 * two marks is drawn on top and `labelPriority`, which still decides whose name is drawn: those say
 * which mark carries more, and this says what a zoomed-out map is for.
 */
const THINNING_ORDER: Record<MapMarkKind, number> = { mine: 0, community: 1, centers: 2 };

/** The dropped pin is above every mark (#30), and above the phone's dot: the diver put it there. */
export const PIN_Z = 4;

/**
 * **The same order in a browser**, where a mark's height is a CSS `z-index` beside MapLibre's canvas, and
 * one below 0 would put it behind the map. Lifted together, so nothing about the order changes, and by
 * no more than it takes: the marks stay at 1 to 3, where they have always been beside MapLibre's own
 * controls (its credit line is at 2).
 */
export function webZ(z: number): number {
  return z + 4;
}

/**
 * How long a refit takes, in milliseconds.
 *
 * **Animated rather than instant, and that is the whole point of using `animateToRegion` over
 * `setRegion`.** A camera that teleports leaves a diver holding a map of somewhere else with no
 * account of how they got there; a camera that flies says *the map moved, and this is where from*.
 * The move is one a diver did not ask for in so many words — they pressed a switch, not a
 * coordinate — so it has to be legible as a move.
 */
export const REFIT_MS = 400;

/**
 * **Which marks are drawn, and which side each name goes** — the half of a map that is about the
 * marks rather than the cartography, worked out the same way on every platform (#26).
 *
 * `camera` is where the camera rests and `size` how big the map is; both change when a gesture
 * comes to rest and when the map is laid out, never per frame. Before the first layout the size
 * is zero and no name is drawn, which is also what a mocked map (no layout at all) shows until a
 * test lays it out. The window stands in for the size until then, for the thinning only: the map
 * runs edge to edge, so it is near enough.
 */
export function useMarkLayout(
  marks: readonly MapMark[],
  selected: MapMarkRef | null,
  camera: MapRegion,
  size: MapSize,
  centresWait = false,
) {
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
    // The centres hold back by themselves, after the ladder: they take the room the sites leave
    // (`THINNING_ORDER`), so leaving them out frees none and changes no other mark.
    const waits = (mark: MapMark) => centresWait && mark.kind === 'centers' && step < CENTRES_FROM_STEP;
    return marks.filter(
      (mark) =>
        isChosen(mark, selected) ||
        (near(mark.point) && !waits(mark) && ladder.drawnAt(`${mark.kind}:${mark.key}`, step)),
    );
  }, [marks, selected, camera, size, window.width, window.height, ladder, centresWait]);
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
  return { drawn, candidates, sides };
}

/**
 * **Both halves compared, because three kinds share one key space** (M3e): a place key and a
 * catalogue row's id are different vocabularies and a bare string could name a mark of the wrong
 * kind.
 */
export function isChosen(mark: MapMark, selected: MapMarkRef | null): boolean {
  return selected !== null && selected.kind === mark.kind && selected.key === mark.key;
}

/**
 * **One mark, and its name when there is room for one** (issue #84) — drawn the same on every
 * map; each platform's file wraps it in whatever its map places on a coordinate.
 *
 * **`box`: the mark is drawn around a fixed 22 pt box** (`mapPin`), centred on it and overflowing
 * it, and the name beside it, outside the box too. On iOS that is not a style choice; it is the one
 * layout that was measured to sit true. react-native-maps hands Apple Maps a custom marker whose
 * native view does not take the size of its content: a mark drawn in a 44 pt box sat 11 pt right
 * of and below its coordinate, and a row holding a mark and its name drew tens of points off,
 * by an amount that changed with the name. A fixed 22 pt box with everything centred on it drew
 * every mark on its coordinate, within a pixel, and stays there as the camera moves — found on the
 * simulator by comparing each layout against the old 26 pt discs at the same points. The cost is
 * that only the box answers as the marker: a press on the name, outside the native view's bounds,
 * reaches the map instead, which since #30 hands it to the mark (`markAtPress`, DESIGN.md §0.5).
 * **The browser draws the same box** (#26): a MapLibre marker is an element centred on its point,
 * and what overflows it is still drawn and still pressed, so the name answers as the mark does.
 *
 * **`row`: on Android the row is made symmetric about the mark** by an invisible copy of the name on
 * the far side, and centred by `anchor`: Android draws a custom marker from a bitmap of the view's own
 * bounds, so anything overflowing them would be cut off. Not checked on a device yet.
 */
export function MarkDrawing({
  mark,
  chosen,
  side,
  scheme,
  frame,
}: {
  mark: MapMark;
  chosen: boolean;
  side: LabelSide | null;
  scheme: ColorScheme;
  frame: 'box' | 'row';
}) {
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  const half = markHalfWidth(mark, chosen);
  // How far the name's near edge is from the mark's centre.
  const reach = half + MAP_LABEL_GAP;
  const box = frame === 'box';

  const slot = (
    <View style={box ? styles.mapPinSlot : styles.mapMarkSlot}>
      {chosen && <View style={styles.mapMarkHalo} />}
      {mark.kind === 'mine' ? (
        <View style={[styles.mapCount, chosen && styles.mapCountChosen]}>
          <Text style={[styles.mapCountLabel, chosen && styles.mapCountLabelChosen]} maxFontSizeMultiplier={LARGE_TEXT}>{mark.badge}</Text>
        </View>
      ) : mark.kind === 'centers' ? (
        <View
          style={[
            styles.mapSquare,
            mark.dived === true && styles.mapSquareDived,
            mark.inReview === true && styles.mapSquareInReview,
            chosen && styles.mapSquareChosen,
          ]}
        >
          <SymbolView
            name={symbolName(CENTERS_GLYPH)}
            size={chosen ? MARK_GLYPH_SIZE_CHOSEN : MARK_GLYPH_SIZE}
            tintColor={mark.dived === true ? theme.surface : theme.fg}
          />
        </View>
      ) : (
        <View style={[styles.mapDot, mark.inReview === true && styles.mapDotInReview, chosen && styles.mapDotChosen]}>
          {mark.inReview !== true && <View style={styles.mapDotPip} />}
        </View>
      )}
    </View>
  );

  // The name: in a lane beside the box, or in the row; `ghost` is the row's invisible copy on the
  // far side.
  const name = (ghost: boolean) => {
    const onLeft = side === 'left' !== ghost;
    const pill = (
      <View
        style={[
          styles.mapLabel,
          chosen && styles.mapLabelChosen,
          // The row: the pill is beside the 44 pt slot, and is drawn shifted toward the mark by a
          // relative offset — layout-free, so the row stays symmetric.
          !box && !ghost && (onLeft ? { right: reach - MAP_MARK_SLOT / 2 } : { left: reach - MAP_MARK_SLOT / 2 }),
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
        <Text style={[styles.mapLabelText, chosen && styles.mapLabelTextChosen]} numberOfLines={1} maxFontSizeMultiplier={LARGE_TEXT}>
          {mark.name}
        </Text>
      </View>
    );
    if (!box) return pill;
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

  return box ? (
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
  );
}

/** Ponor's mark, in your sites' filter icon (`EmptyState.tsx` says why it is a bitmap). */
const MARK: ImageSourcePropType = require('../../assets/images/mark-mono.png');

/**
 * **Whether a press lands on the dropped pin's drawing** — its head and point, `MAP_PIN_HEAD` wide
 * and `MAP_PIN_HEIGHT` tall, standing on the pin's spot. Projected as the marks are
 * (`markAtPress`), so the press and the pin share one frame.
 */
export function pressOnPin(pressed: MapPoint, pin: MapPoint, region: MapRegion, size: MapSize): boolean {
  if (size.width <= 0 || size.height <= 0) return false;
  const p = projectPoint(pressed, region, size);
  const tip = projectPoint(pin, region, size);
  return Math.abs(p.x - tip.x) <= MAP_PIN_HEAD / 2 && p.y <= tip.y && p.y >= tip.y - MAP_PIN_HEIGHT;
}

/**
 * **Each kind's mark, small, for the filter capsule** (issue #84): the Map's three switches show
 * the mark each one puts on the map, so the control is the legend. A switch that is on draws it in
 * inverted ink (`mapKind…On`), as the capsule draws any glyph that is on. The diver's own is the
 * map's pill with Ponor's mark where the map puts the count (#158): an empty lozenge read as nothing in
 * particular, and a figure read as a count of something.
 */
export function MapKindGlyph({ kind, on, scheme }: { kind: MapMarkKind; on: boolean; scheme: ColorScheme }) {
  const styles = makeStyles(scheme);
  const theme = themeFor(scheme);
  if (kind === 'mine') {
    return (
      <View style={[styles.mapCount, on && styles.mapKindMineOn]}>
        <Image source={MARK} style={[styles.mapKindMark, on && styles.mapKindMarkOn]} resizeMode="contain" />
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

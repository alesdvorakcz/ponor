import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import MapView, { Marker } from 'react-native-maps';
import { Platform, PlatformColor, View } from 'react-native';

import { riseFor, type Covered } from '../domain/mapFocus';
import { markAtPress, type LabelSide, type MapSize } from '../domain/mapLabels';
import { settledRegion, type MapPoint, type MapRegion } from '../domain/mapSites';
import { makeStyles, MAP_LABEL_METRICS } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { DroppedPinDrawing } from './DroppedPin';
import {
  isChosen,
  MARK_Z,
  MarkDrawing,
  PIN_Z,
  pressOnPin,
  REFIT_MS,
  useMarkLayout,
  type DiveMapHandle,
  type DiveMapProps,
  type MapMark,
} from './mapMarks';

/**
 * What callers use, re-exported so a caller imports `./DiveMap` on every platform and cannot tell
 * which platform's file it got: the marks, their kinds and the map's contract live in `mapMarks.tsx`
 * since the browser draws a real map too (#26), and `DiveMap.web.tsx` re-exports the same names.
 */
export {
  CENTERS_GLYPH,
  MAP_MARK_KINDS,
  MapKindGlyph,
  markHalfWidth,
  type DiveMapHandle,
  type DiveMapProps,
  type MapMark,
  type MapMarkKind,
  type MapMarkRef,
} from './mapMarks';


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
 * **A tap means the same thing on all three since #158**: it opens the place's sheet, which leads to
 * its page. Until then a catalogue row went straight to its page (M3f).
 */

const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180);

/**
 * **The camera that has a mark clear of its sheet, or null when it is clear already** (#158). The map is
 * asked where the mark is and what lies as far under its own middle as the mark has to rise, so the
 * answer is exact wherever the platform puts that middle: Apple Maps centres on what the safe area
 * leaves (#30). Read off the region it reports, it was not: neither platform's region holds the latitude
 * of the middle, and zoomed out to a continent a mark stayed under its sheet (review of PR #187).
 *
 * **The zoom stays.** Apple's camera is a height in metres, and from one height the map is drawn larger
 * nearer a pole, so the height follows the latitude. Google's has a zoom, which nothing here touches.
 */
async function clearedCamera(view: MapView, point: MapPoint, size: MapSize, covered: Covered) {
  const up = riseFor(await view.pointForCoordinate(point), size, covered);
  if (up === 0) return null;
  const { center, altitude } = await view.getCamera();
  const middle = await view.pointForCoordinate(center);
  const to = await view.coordinateForPoint({ x: middle.x, y: middle.y + up });
  return { center: to, ...(altitude !== undefined && { altitude: (altitude * cosine(to.latitude)) / cosine(center.latitude) }) };
}

/**
 * How long a flight on iOS is given to say it has set off, in milliseconds (`unmoved` below). Long enough
 * for the map's word to reach the app, short of any drag begun after the press. A word that came later
 * still would cost the flight its motion and nothing else: the map would be put where it was going.
 */
const SET_OFF_MS = 100;

/** A mark sits on its coordinate by its middle — see the `anchor` prop below. Hoisted out of
 * the render so the object identity is stable across renders rather than a new one per mark. */
const MARK_ANCHOR = { x: 0.5, y: 0.5 } as const;

export const DiveMap = forwardRef<DiveMapHandle, DiveMapProps>(function DiveMap(
  { scheme, region, onRegionSettled, onMoveStart, marks, selected, onSelect, showsUserLocation, onPressMap, pin, centresWait },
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
  // Whether the map has said where it is, and how many times it was asked to bring a mark out: an
  // answer about a mark pressed before the last one moves nothing.
  const standing = useRef(false);
  const reveals = useRef(0);
  /**
   * **A flight to where the map already stands is followed by an order with no time to it** (#159, found
   * on the simulator). On iOS the library holds back the map's reports while it animates
   * (`ignoreRegionChanges`, RNMapsMapView.mm) and lets them through again when the map says it has moved.
   * Pressed twice, *Show where I am* sends the map where it is: it never moves, never says so, and the
   * report held back is the diver's own next pan, after which the screen still has the map standing on
   * them and the names placed for it. The order with no time is the library's one way to lift that, and it
   * moves nothing. Whether the map set off is what it says itself (`onRegionChangeStart`), not a comparison
   * of two regions, since it fits a region to its own shape. **It says so as it sets off, so the wait is
   * for that and not for the flight** (`SET_OFF_MS`; review of PR #208): waiting the flight out, the start
   * of the diver's own drag passed for the flight's, and their pan was the one that went unreported.
   */
  const unmoved = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setOff = () => {
    if (unmoved.current !== null) clearTimeout(unmoved.current);
    unmoved.current = null;
  };
  useEffect(() => setOff, []);
  useImperativeHandle(
    handle,
    () => {
      const moveTo = (to: MapRegion) => {
        // The names are placed against where the camera is going, at once — the map's own report
        // arrives only when the flight ends (issue #84).
        setCamera(to);
        setOff();
        map.current?.animateToRegion(to, REFIT_MS);
        if (Platform.OS !== 'ios') return;
        unmoved.current = setTimeout(() => {
          unmoved.current = null;
          map.current?.animateToRegion(to, 0);
        }, SET_OFF_MS);
      };
      return {
        moveTo,
        reveal: (point, covered) => {
          const view = map.current;
          if (view === null || !standing.current) return;
          reveals.current += 1;
          const asked = reveals.current;
          void clearedCamera(view, point, size, covered).then(
            (to) => {
              if (to === null || asked !== reveals.current) return;
              setCamera((now) => ({ ...now, ...to.center }));
              view.animateCamera(to, { duration: REFIT_MS });
            },
            // A map that cannot say where the mark is leaves it where it is.
            () => {},
          );
        },
      };
    },
    [size],
  );
  // Which marks are drawn, and which side each name goes (`useMarkLayout`, mapMarks.tsx: #113's
  // thinning and #84's names, the same on the browser's map).
  const { drawn, candidates, sides } = useMarkLayout(marks, selected, camera, size, centresWait);
  return (
    <MapView
      ref={map}
      style={styles.mapSurface}
      initialRegion={region}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      // Where the camera came to rest, handed back to the screen — `…Complete`, so it is one
      // update at the end of a gesture rather than one per frame of it (see the prop's docblock)
      // — and kept here too, because the names beside the marks are placed against it.
      onRegionChangeStart={() => {
        setOff();
        onMoveStart?.();
      }}
      onRegionChangeComplete={(reported) => {
        // Android measures the width across 180° the wrong way round (`settledRegion`), so the
        // region is put right once, here, for the names, the marks drawn and the screen alike.
        const settled = settledRegion(reported);
        standing.current = true;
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
      tintColor={locationDotTint()}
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
 * **The phone's dot is the system's blue on every map** (#159). iOS tints it with what the map inherits,
 * and on the Map tab that is the native tab bar's ink (navigation/tabs.ts): the dot came out as one more
 * monochrome mark among the marks, while the placing page, outside the tabs, had it blue. Named as the
 * system's colour rather than written as one: the dot is the platform's drawing, as the compass is, and
 * §0.1's rule is about the app's.
 *
 * The library types the prop `string` and hands it to the native side as a colour, which takes the
 * system's by name; hence the cast. Android's dot takes no tint.
 */
function locationDotTint(): string | undefined {
  return Platform.OS === 'ios' ? (PlatformColor('systemBlue') as unknown as string) : undefined;
}

/**
 * **One mark on Apple's or Google's map** (issue #84): `MarkDrawing` (mapMarks.tsx) drawn in a
 * `Marker` — around the 22 pt box on iOS and in the symmetric row on Android; that file says why
 * each platform takes the frame it does.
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
  return (
    <Marker
      coordinate={mark.point}
      onPress={() => onSelect(mark)}
      // **The mark's CENTRE is the coordinate** (M3c): on iOS the mark is centred on the 22 pt box
      // Apple Maps centres on the coordinate, and on Android the row is symmetric about the mark,
      // so this anchor at its middle is the mark's middle (this component's note).
      anchor={MARK_ANCHOR}
      // Which mark wins an overlap — see `MARK_Z` (mapMarks.tsx).
      zIndex={MARK_Z[mark.kind]}
      // **`tracksViewChanges` is left at its default `true` on purpose.** Setting it false is the
      // standard cure for hundreds of custom markers, and it also freezes the snapshot: a chosen
      // mark could not grow, and a name could not come or go as the camera settles. Only the marks
      // near the camera are drawn (`drawn` above, issue #113), so the catalogue's thousands never
      // all are. It matters on Android only: Apple Maps ignores the prop.
      accessibilityRole="button"
      accessibilityLabel={mark.label}
    >
      <MarkDrawing mark={mark} chosen={chosen} side={side} scheme={scheme} frame={Platform.OS === 'ios' ? 'box' : 'row'} />
    </Marker>
  );
}

import 'maplibre-gl/dist/maplibre-gl.css';
import { getVersion, Map as MapLibreMap, Marker as MapLibreMarker, setWorkerUrl } from 'maplibre-gl';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Text, View } from 'react-native';

import { riseFor } from '../domain/mapFocus';
import { markAtPress, markMeant, type MapSize } from '../domain/mapLabels';
import { t } from '../i18n';
import { nearestLongitude, normaliseLongitude, settledRegion, type MapPoint, type MapRegion } from '../domain/mapSites';
import { webBase } from '../platform/webBase';
import { MAP_LABEL_METRICS } from '../theme/styles';
import { type ColorScheme } from '../theme/tokens';
import { useStyles } from '../theme/useStyles';
import { DroppedPinDrawing } from './DroppedPin';
import {
  DOT_Z,
  isChosen,
  MARK_Z,
  MarkDrawing,
  PIN_Z,
  pressOnPin,
  REFIT_MS,
  useMarkLayout,
  webZ,
  type DiveMapHandle,
  type DiveMapProps,
  type MapMark,
} from './mapMarks';
import type { DiveMap as NativeDiveMap } from './DiveMap';

/** The same names `DiveMap.tsx` re-exports, so `./DiveMap` answers a caller alike on every platform. */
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
 * **The cartography under the browser's marks** (#26): OpenStreetMap's data as OpenFreeMap serves
 * it, a vector map MapLibre draws, with no key, no account and no request limit. Its *Positron*
 * and *Dark* styles are the two greys of the same map — the browser's twin of the muted Apple map
 * the phone draws under the marks (#84), so the cartography steps back and the marks and their
 * names lead, and the map follows the theme the app resolved, as the phone's does.
 *
 * OpenStreetMap's own tile servers are not an option: their policy forbids app-scale use. Every
 * other free provider asked for a key and capped the requests. OpenFreeMap's promise is *as is*,
 * which is the risk DESIGN.md §10 records: if it goes, these two addresses are what changes.
 *
 * Both answer with `Access-Control-Allow-Origin: *`, which is what lets the page load them at all:
 * the app is cross-origin isolated for wa-sqlite (`public/_headers`), and under
 * `Cross-Origin-Embedder-Policy: require-corp` a cross-origin request that is not CORS is refused.
 */
const BASEMAP: Record<ColorScheme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

/**
 * **MapLibre's worker, from this origin** (#26). MapLibre 6 does its tile work in a module worker
 * it finds beside its own script, through `import.meta.url` — which a Metro bundle does not have.
 * So the worker file is copied into `public/` (`scripts/web/copyMapWorker.mjs`, run after every
 * install) and named here. Served from this origin, it needs no `blob:` in the page's
 * Content-Security-Policy, and it is the same version as the script, because the copy is made from
 * the same installed package. The version stands in the address because the file's name has no hash:
 * a browser that keeps the app to open offline (#142) then keeps each version's worker under its own
 * (`scripts/web/writeAppFiles.mjs` lists it under the same address). That tells them apart in what is
 * kept, not on the server, which reads nothing after the `?`: a page older than the published app gets
 * the published worker while there is a network.
 */
setWorkerUrl(`${webBase()}/maplibre-gl-worker.mjs?v=${getVersion()}`);

/**
 * How long a press on the map waits for a second click, in milliseconds: a double click zooms, and
 * is not two presses. About the time browsers give a double click by default.
 */
const DOUBLE_CLICK_MS = 250;

/** A press that travels further than this, in pixels, is a drag of the map, not a press on a mark. */
const PRESS_SLOP = 4;

/**
 * **The browser's map** (#26) — the same marks as the phone's, on MapLibre instead of Apple's or
 * Google's map.
 *
 * Until #26 this file was a sentence, *"the map is on the phone"*, because `react-native-maps` has
 * no web build: its marker modules call `codegenNativeCommands` at module scope and
 * `react-native-web` exports no such function, so importing it takes the whole bundle down (§9's
 * M2n note). The web app is now a product (DESIGN.md §9), and the admin area (#56) uses it to
 * set a place's position, so the browser draws a real one. **Everything that is not cartography
 * is shared** (`mapMarks.tsx`): which marks are drawn, where their names go, how each is drawn. This
 * file only puts them on MapLibre's map and turns MapLibre's camera into a `MapRegion` and back.
 *
 * ── How the phone's contract maps onto MapLibre ─────────────────────────────────────────────
 *
 *  · **A region is a rectangle of latitude and longitude**, and MapLibre's camera is a centre and a
 *    zoom. The map opens on `region`'s rectangle and `moveTo` flies to one (`fitBounds`, no
 *    padding); the region it reports is the rectangle it shows (`regionOf`). `projectPoint`
 *    (domain/mapLabels.ts) projects in Web Mercator, as MapLibre draws, so a name placed against
 *    that rectangle lands where MapLibre draws its mark.
 *  · **A mark is a MapLibre marker**: an element MapLibre moves with the map, centred on the
 *    point, with `MarkDrawing` rendered into it through a portal — the 22 pt box the phone's iOS
 *    marks use, the name in its lane beside it. `MARK_Z`, lifted by `webZ`, is its `z-index`.
 *  · **The north stays up.** Rotation and pitch are off: a region assumes a north-up map, and the
 *    phone's compass is the platform's own chrome, which a browser has no twin of.
 *  · **A press on the map, on a mark's name or on the pin** is decided as on the phone: a press
 *    on the map is projected and handed to `markAtPress`, so a press on a name picks its mark (the
 *    names are drawn with `pointerEvents="none"`, so the press reaches the map), and one on the
 *    pin's drawing is nothing (`pressOnPin`). A press on a mark's own element picks it directly. A
 *    press on the map waits out a double click, which zooms (`DOUBLE_CLICK_MS`).
 *  · **The diver's position** is MapLibre's own dot, drawn only when the caller says so, and the
 *    caller decides from a read, never an ask (`showsUserLocation`).
 *  · **Points of interest are hidden**, as the phone hides Apple's (`showsPointsOfInterests`).
 */
export const DiveMap = forwardRef<DiveMapHandle, DiveMapProps>(function DiveMap(
  { scheme, region, onRegionSettled, onMoveStart, marks, selected, onSelect, showsUserLocation, onPressMap, pin, centresWait },
  handle,
) {
  const styles = useStyles(scheme);
  const container = useRef<HTMLDivElement | null>(null);
  // State rather than a ref, so the marks render once there is a map to put them on.
  const [map, setMap] = useState<MapLibreMap | null>(null);
  // A browser that cannot draw the map at all — MapLibre needs WebGL 2 — gets a sentence instead.
  const [canDraw] = useState(drawsWebGL2);
  const [camera, setCamera] = useState<MapRegion>(region);
  const [size, setSize] = useState<MapSize>({ width: 0, height: 0 });
  const { drawn, candidates, sides } = useMarkLayout(marks, selected, camera, size, centresWait);

  // Lets go of a press on the map that is waiting out a double click, once there is a map to press.
  const stopWaiting = useRef<() => void>(() => {});

  /**
   * **What the map's own listeners read**, kept current every render. MapLibre's listeners are
   * attached once, when the map is made, and would otherwise read the props of the first render.
   */
  const latest = useRef({ onRegionSettled, onMoveStart, onSelect, onPressMap, pin, drawn, candidates, sides, camera, size });
  useLayoutEffect(() => {
    latest.current = { onRegionSettled, onMoveStart, onSelect, onPressMap, pin, drawn, candidates, sides, camera, size };
  });

  /**
   * **Where the map is being sent, until it gets there** (#159). MapLibre aims a flight at the middle of
   * the map as it is when the flight starts. The Map's *Show where I am* takes a refusal's sentence off
   * the page as it sends the map off, so the map grows under the flight and it landed half that height
   * off the diver. A resize meanwhile aims again (`resize` below).
   */
  const going = useRef<MapRegion | null>(null);

  useImperativeHandle(
    handle,
    () => {
      const moveTo = (to: MapRegion) => {
        // The names are placed against where the camera is going, at once — the map's own report
        // arrives only when the flight ends, as on the phone (issue #84).
        setCamera(to);
        map?.fitBounds(boundsOf(to), { padding: 0, duration: REFIT_MS });
        // After the call, which ends the flight before it; and not for one that is over already, as
        // every flight is where the browser is asked for less motion.
        going.current = map?.isMoving() === true ? to : null;
      };
      return {
        moveTo,
        // **In the map's own pixels**, as the phone's: the region it reports has the middle of its
        // latitudes in it, not the latitude of its middle, and zoomed out to a continent the two are a
        // hundred pixels apart.
        reveal: (point, covered) => {
          if (map === null) return;
          const at = map.project([nearestLongitude(point.longitude, map.getCenter().lng), point.latitude]);
          const up = riseFor(at, latest.current.size, covered);
          if (up > 0) map.panBy([0, up], { duration: REFIT_MS });
        },
      };
    },
    [map],
  );

  // Where the map opened, handed to the caller once — the phone's map does the same, for the
  // reason `DiveMap.tsx` gives: a map rebuilt after the last mark went away is somewhere else.
  const opened = useRef<MapRegion | null>(region);
  useEffect(() => {
    const at = opened.current;
    if (at === null) return;
    opened.current = null;
    onRegionSettled(at);
  }, [onRegionSettled]);

  // The map itself: made once, on the region the screen computed, and removed with the component.
  // `region` and `scheme` are read here only for the opening; later values are `moveTo`'s and the
  // style effect's below.
  useEffect(() => {
    const element = container.current;
    if (element === null) return undefined;
    const made = new MapLibreMap({
      container: element,
      style: BASEMAP[scheme],
      bounds: boundsOf(region),
      fitBoundsOptions: { padding: 0 },
      // OpenStreetMap's credit and OpenFreeMap's, as the style names them, behind MapLibre's ⓘ.
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
    });
    made.touchZoomRotate.disableRotation();
    made.keyboard.disableRotation();
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const settle = () => {
      const now = regionOf(made);
      setCamera(now);
      latest.current.onRegionSettled(now);
    };
    made.on('load', () => {
      measure();
      settle();
    });
    made.on('movestart', () => latest.current.onMoveStart?.());
    let aimingAgain = false;
    made.on('resize', () => {
      measure();
      const to = going.current;
      if (to === null) return;
      aimingAgain = true;
      made.fitBounds(boundsOf(to), { padding: 0, duration: REFIT_MS });
      aimingAgain = false;
    });
    made.on('moveend', () => {
      // The end of a flight that was only aimed again is nowhere the map stands.
      if (aimingAgain) return;
      going.current = null;
      settle();
    });
    made.on('style.load', () => hidePointsOfInterest(made));
    const press = (point: MapPoint) => {
      const now = latest.current;
      if (now.pin != null && pressOnPin(point, now.pin, now.camera, now.size)) return;
      const hit = markAtPress(point, now.candidates, now.sides, now.camera, now.size, MAP_LABEL_METRICS);
      const mark = hit === null ? undefined : now.drawn.find((m) => `${m.kind}:${m.key}` === hit);
      if (mark !== undefined) {
        now.onSelect(mark);
        return;
      }
      now.onPressMap?.(point);
    };
    // **A press waits out a double click**, which zooms in (MapLibre's own) and is not a press: the
    // first click of the two would otherwise drop the picker's pin as the map zoomed. The phone's
    // map waits out a double tap the same way. A second click inside the wait cancels the press.
    let waiting: ReturnType<typeof setTimeout> | null = null;
    const cancelPress = () => {
      if (waiting !== null) clearTimeout(waiting);
      waiting = null;
    };
    made.on('click', (event) => {
      if (waiting !== null) {
        cancelPress();
        return;
      }
      const point = { latitude: event.lngLat.lat, longitude: normaliseLongitude(event.lngLat.lng) };
      waiting = setTimeout(() => {
        waiting = null;
        press(point);
      }, DOUBLE_CLICK_MS);
    });
    made.on('dblclick', cancelPress);
    stopWaiting.current = cancelPress;
    setMap(made);
    return () => {
      cancelPress();
      setMap(null);
      made.remove();
    };
    // Made once: see the comment above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The theme the app resolved, not the browser's own: a later change of scheme swaps the style.
  const styled = useRef(scheme);
  useEffect(() => {
    if (map === null || styled.current === scheme) return;
    styled.current = scheme;
    map.setStyle(BASEMAP[scheme]);
  }, [map, scheme]);

  if (!canDraw) {
    return (
      <View style={styles.centerFill}>
        <Text style={styles.messageText}>{t('map.webUnavailable')}</Text>
        {/* The count declines, and in Czech so does the verb with it — *bylo připnuto* against
            *byla připnuta* — so i18next picks the form rather than a ternary on `=== 1`. */}
        <Text style={styles.messageText}>{t('map.webPlaces', { count: marks.length })}</Text>
      </View>
    );
  }

  // The browser gives a press to the square on top, so two marks close together are told apart here.
  // A press with no place of its own, from a keyboard or a screen reader, is for the mark it named.
  const pressMark = (mark: MapMark, at: MapPoint | null) => {
    // A press on the map just before this one is still waiting out a double click, and would close the
    // sheet this one opens.
    stopWaiting.current();
    const meant = at === null ? null : markMeant(at, candidates, sides, camera, size, MAP_LABEL_METRICS);
    onSelect(drawn.find((m) => `${m.kind}:${m.key}` === meant) ?? mark);
  };

  return (
    <View style={styles.mapSurface}>
      <div ref={container} style={FILL} />
      {map !== null &&
        drawn.map((mark) => (
          <WebMarker
            key={`${mark.kind}:${mark.key}`}
            map={map}
            point={mark.point}
            z={webZ(MARK_Z[mark.kind])}
            label={mark.label}
            onPress={(at) => pressMark(mark, at)}
          >
            <MarkDrawing
              mark={mark}
              chosen={isChosen(mark, selected)}
              side={sides.get(`${mark.kind}:${mark.key}`) ?? null}
              scheme={scheme}
              frame="box"
            />
          </WebMarker>
        ))}
      {map !== null && pin != null && (
        // Above every mark, and neither pressed nor read out: the card says what the pin is.
        <WebMarker map={map} point={pin} z={webZ(PIN_Z)} label={null}>
          <View style={styles.mapPin}>
            <View style={styles.mapDroppedPinFrame}>
              <DroppedPinDrawing scheme={scheme} />
            </View>
          </View>
        </WebMarker>
      )}
      {map !== null && showsUserLocation && <UserPosition map={map} />}
    </View>
  );
});

/** Whether this browser gives a canvas the WebGL 2 MapLibre draws with. Asked once, when the map mounts. */
function drawsWebGL2(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** The map's element fills the surface; MapLibre sizes its canvas from it. */
const FILL = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

/**
 * **A region as the rectangle MapLibre fits**: west-south, east-north. A region of the whole
 * catalogue spans the world, and `regionFor` pads it, so its edges can fall past a pole or wrap
 * the globe: MapLibre refuses a latitude past ±90 outright (the app went blank on it), so the
 * rectangle is held to the latitudes Web Mercator draws, and to one turn of longitude.
 */
function boundsOf(region: MapRegion): [[number, number], [number, number]] {
  const south = Math.max(region.latitude - region.latitudeDelta / 2, -MERCATOR_LIMIT);
  const north = Math.min(region.latitude + region.latitudeDelta / 2, MERCATOR_LIMIT);
  if (region.longitudeDelta >= 360) return [[-180, south], [180, north]];
  return [
    [region.longitude - region.longitudeDelta / 2, south],
    [region.longitude + region.longitudeDelta / 2, north],
  ];
}

/** How far north and south Web Mercator draws, in degrees. */
const MERCATOR_LIMIT = 85.0511;

/** **The rectangle the map shows, as a region** — what the phone's map reports when it settles. */
function regionOf(map: MapLibreMap): MapRegion {
  const bounds = map.getBounds();
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const west = bounds.getWest();
  const east = bounds.getEast();
  return settledRegion({
    latitude: (north + south) / 2,
    longitude: normaliseLongitude((west + east) / 2),
    latitudeDelta: north - south,
    longitudeDelta: Math.min(east - west, 360),
  });
}

/**
 * **OpenStreetMap's points of interest, hidden** — the browser's `showsPointsOfInterests={false}`:
 * a second, denser set of marks in a palette that is not ours, under the marks that are (§0.1).
 * Run each time a style loads, so a change of theme hides them again.
 */
function hidePointsOfInterest(map: MapLibreMap): void {
  for (const layer of map.getStyle().layers) {
    if ('source-layer' in layer && layer['source-layer'] === 'poi') map.setLayoutProperty(layer.id, 'visibility', 'none');
  }
}

/**
 * **One thing on the map at a point**: a MapLibre marker, whose element MapLibre moves with the map
 * and centres on the point, and the React drawing put into that element through a portal.
 *
 * `label` makes it a mark: a button a keyboard reaches and a screen reader names, pressed by a
 * click or by Enter or Space. A press is the mark's, never the map's, so it goes no further; a
 * press that dragged the map is not a press. `onPress` is told where a pointer pressed, and null for a
 * press made without one. Without a label it is the pin or the diver's dot:
 * hidden from assistive technology, and a press on the pin does nothing, as on the phone. The dot lies
 * over the marks (#159), so a press on it goes through to what is under it (`pressThrough`), as it does
 * on the phone too.
 */
function WebMarker({
  map,
  point,
  z,
  label,
  pressThrough = false,
  onPress,
  children,
}: {
  map: MapLibreMap;
  point: MapPoint;
  z: number;
  label: string | null;
  pressThrough?: boolean;
  onPress?: (at: MapPoint | null) => void;
  children: ReactNode;
}) {
  const [element] = useState(() => document.createElement('div'));
  const placed = useRef<MapLibreMarker | null>(null);
  const press = useRef(onPress);
  useLayoutEffect(() => {
    press.current = onPress;
  });

  useLayoutEffect(() => {
    const marker = new MapLibreMarker({ element, anchor: 'center' }).setLngLat([point.longitude, point.latitude]).addTo(map);
    placed.current = marker;
    return () => {
      marker.remove();
      placed.current = null;
    };
    // The point is moved by the effect below rather than by remaking the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, element]);

  useLayoutEffect(() => {
    placed.current?.setLngLat([point.longitude, point.latitude]);
  }, [point.latitude, point.longitude]);

  useLayoutEffect(() => {
    element.style.setProperty('z-index', String(z));
  }, [element, z]);

  useLayoutEffect(() => {
    if (pressThrough) element.style.setProperty('pointer-events', 'none');
    else element.style.removeProperty('pointer-events');
  }, [element, pressThrough]);

  useLayoutEffect(() => {
    if (label === null) {
      element.setAttribute('aria-hidden', 'true');
      element.removeAttribute('role');
      element.removeAttribute('aria-label');
      element.removeAttribute('tabindex');
      element.style.removeProperty('cursor');
    } else {
      element.removeAttribute('aria-hidden');
      element.setAttribute('role', 'button');
      element.setAttribute('aria-label', label);
      element.setAttribute('tabindex', '0');
      element.style.setProperty('cursor', 'pointer');
    }
  }, [element, label]);

  useEffect(() => {
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onClick = (event: MouseEvent) => {
      event.stopPropagation();
      const dragged = down !== null && Math.hypot(event.clientX - down.x, event.clientY - down.y) > PRESS_SLOP;
      down = null;
      if (dragged) return;
      // `detail` counts a pointer's clicks and is 0 for one a screen reader made.
      if (event.detail === 0) return press.current?.(null);
      const box = map.getContainer().getBoundingClientRect();
      const at = map.unproject([event.clientX - box.left, event.clientY - box.top]);
      press.current?.({ latitude: at.lat, longitude: normaliseLongitude(at.lng) });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      press.current?.(null);
    };
    element.addEventListener('pointerdown', onDown);
    element.addEventListener('click', onClick);
    element.addEventListener('keydown', onKey);
    return () => {
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('click', onClick);
      element.removeEventListener('keydown', onKey);
    };
  }, [map, element]);

  return createPortal(children, element);
}

/**
 * **The diver's own position, as MapLibre's own dot** — the browser's blue dot, as the phone's is
 * the platform's: chrome the app does not draw. Watched only while it is shown, and only ever
 * after the caller has read the permission as granted, so this never asks.
 */
function UserPosition({ map }: { map: MapLibreMap }) {
  const [at, setAt] = useState<MapPoint | null>(null);
  useEffect(() => {
    if (!('geolocation' in navigator)) return undefined;
    const watch = navigator.geolocation.watchPosition(
      (position) => setAt({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => setAt(null),
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, []);
  if (at === null) return null;
  return (
    <WebMarker map={map} point={at} z={webZ(DOT_Z)} label={null} pressThrough>
      <div className="maplibregl-user-location-dot" />
    </WebMarker>
  );
}

type Assert<T extends true> = T;

/**
 * **Compile-time proof that the browser's map takes everything the device's map takes.**
 *
 * The same assertion `DateTimeField.web.tsx` carries, for the same reason and with the same
 * exact limits. A caller imports `./DiveMap`, gets whichever file its platform resolves, and
 * must not be able to tell which — so this file growing a narrower contract of its own (its own
 * props interface, a prop it declines to accept) is a `tsc` failure rather than a screen that
 * compiles on one platform and not the other.
 *
 * **What it does not catch:** a prop *added* to `DiveMapProps` that this file ignores. Both files
 * read the same `DiveMapProps`, so a new prop type-checks in both. There is no type that would
 * catch that, and saying so is better than implying otherwise.
 *
 * The import above is `import type`, which Babel erases: TypeScript reads `./DiveMap` as the
 * native file — it does not apply Metro's platform extensions — while the web bundle never
 * resolves the specifier at all and so cannot import itself.
 */
export type WebDiveMapMatchesNative = Assert<
  typeof DiveMap extends typeof NativeDiveMap ? true : false
>;

/**
 * **MapLibre on a site's page** (#181), asked for only in a browser and only once the page stands:
 * `.client` keeps its megabyte out of the Worker, which reads its whole code at each start. The
 * cartography is the app's (`src/components/DiveMap.web.tsx` says why these two styles, and why a
 * worker with an address of our own).
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { NAME_GAP, placeNames } from './placeNames';
import type { Mark, MarkKind, SiteMapData } from './siteMapData';
import { afterSeenFor } from './whileSeen';

const STYLE = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

/** A map that has not drawn by then, in a tab somebody looks at, is not coming. */
const LONGEST_WAIT_MS = 10_000;

/** Zoomed no nearer than this around a lone site, and no farther than this for the sake of a distant neighbour. */
const NEAREST = 10;
const FARTHEST = 6;

/** The part of the map's height kept free above and below the farthest neighbour: the coast around a
 * place says where it is, and a name has somewhere to stand. */
const ROOM = 1 / 4;

/** The dot and the line around it, in pixels: the board's (b181). */
const LOOK: Record<MarkKind, { radius: number; line: number }> = {
  here: { radius: 10, line: 3 },
  confirmed: { radius: 5, line: 1.5 },
  other: { radius: 4, line: 1.4 },
};
/** The later the higher. */
const KINDS: readonly MarkKind[] = ['other', 'confirmed', 'here'];

function nameElement({ properties: { kind, name, path } }: Mark): HTMLElement {
  const element = document.createElement(path === null ? 'span' : 'a');
  element.className = kind === 'here' ? 'map-name map-name-here' : 'map-name';
  element.textContent = name;
  if (path !== null) element.setAttribute('href', path);
  // *Near here* on the page has the same places, for a keyboard and a screen reader too.
  element.setAttribute('aria-hidden', 'true');
  element.tabIndex = -1;
  return element;
}

interface Drawing {
  title: string;
  dark: boolean;
  /** How much of the left side the panel lies over, in pixels. It changes with the window. */
  covered: () => number;
  /** Takes the map away, drawn or not. */
  signal: AbortSignal;
}

/**
 * Draws the map into `element` and answers when it is drawn. It is refused where the browser cannot
 * draw it, where the map's server does not answer, and after ten seconds.
 */
export async function drawSiteMap(element: HTMLElement, { center, reach, marks }: SiteMapData, { title, dark, covered, signal }: Drawing): Promise<void> {
  setWorkerUrl(workerUrl);
  const colours = getComputedStyle(element);
  const colour = (token: string) => colours.getPropertyValue(token).trim();
  const [ink, ground, quiet, behind] = [colour('--fg'), colour('--surface'), colour('--fg-muted'), colour('--bg')];

  const map = new MapLibreMap({
    container: element,
    style: STYLE[dark ? 'dark' : 'light'],
    center,
    zoom: NEAREST,
    // The page is what a wheel and a finger move; two fingers, or Ctrl or ⌘ and the wheel, move the map.
    cooperativeGestures: true,
    attributionControl: { compact: false },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    locale: { 'Map.Title': title },
  });

  const takeAway = () => map.remove();
  signal.addEventListener('abort', takeAway, { once: true });

  let left = 0;
  const frame = () => {
    left = covered();
    map.setPadding({ left, top: 0, right: 0, bottom: 0 });
    const fits = map.cameraForBounds([[center[0] - reach[0], center[1] - reach[1]], [center[0] + reach[0], center[1] + reach[1]]], {
      padding: Math.round(element.clientHeight * ROOM),
      maxZoom: NEAREST,
    });
    map.jumpTo({ center, zoom: Math.max(fits?.zoom ?? NEAREST, FARTHEST) });
  };

  try {
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    frame();

    map.on('style.load', () => {
      for (const layer of map.getStyle().layers) {
        // A second, denser set of marks under ours, in colours that are not ours.
        if ('source-layer' in layer && layer['source-layer'] === 'poi') map.setLayoutProperty(layer.id, 'visibility', 'none');
        // The dark style writes its names in a grey nobody can read.
        else if (dark && layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined) {
          map.setPaintProperty(layer.id, 'text-color', ['interpolate', ['linear'], 0.2, 0, quiet, 1, ink]);
          map.setPaintProperty(layer.id, 'text-halo-color', behind);
          map.setPaintProperty(layer.id, 'text-halo-width', 1.2);
        }
      }
      map.addSource('places', { type: 'geojson', data: marks });
      for (const kind of KINDS) {
        map.addLayer({
          id: `places-${kind}`,
          type: 'circle',
          source: 'places',
          filter: ['==', ['get', 'kind'], kind],
          paint: {
            'circle-radius': LOOK[kind].radius,
            'circle-stroke-width': LOOK[kind].line,
            'circle-color': kind === 'other' ? ground : ink,
            'circle-stroke-color': kind === 'other' ? quiet : ground,
          },
        });
      }
    });

    await new Promise<void>((drawn, failed) => {
      const forget = afterSeenFor(document, LONGEST_WAIT_MS, () => failed(new Error('the map took too long')));
      const settle = (how: () => void) => () => {
        forget();
        how();
      };
      map.once('load', settle(drawn));
      signal.addEventListener('abort', settle(() => failed(signal.reason as Error)), { once: true });
      // Without its style there is no map. A square missing later is a hole in one that stands.
      map.on('error', ({ error }) => {
        if (map.getSource('places') === undefined) settle(() => failed(error))();
      });
    });
    signal.throwIfAborted();
  } catch (error) {
    signal.removeEventListener('abort', takeAway);
    if (!signal.aborted) takeAway();
    throw error;
  }

  const names = marks.features.map((mark) => {
    const written = nameElement(mark);
    const marker = new Marker({ element: written, anchor: 'left' }).setLngLat(mark.geometry.coordinates).addTo(map);
    return { mark, written, marker, radius: LOOK[mark.properties.kind].radius + LOOK[mark.properties.kind].line };
  });
  const place = () => {
    const free = { left, top: 0, right: element.clientWidth, bottom: element.clientHeight };
    const sides = placeNames(
      names.map(({ mark, written, radius }) => ({ ...map.project(mark.geometry.coordinates), radius, width: written.offsetWidth, height: written.offsetHeight })),
      free,
    );
    names.forEach(({ written, marker, radius }, at) => {
      const side = sides[at] ?? null;
      written.classList.toggle('map-name-without-room', side === null);
      marker.setOffset([side === 'left' ? -(radius + NAME_GAP + written.offsetWidth) : radius + NAME_GAP, 0]);
    });
  };
  // A phone turned, or a window made narrower: the free part is elsewhere, and the site with it.
  const arrange = () => {
    // Its page is gone, and the map is about to be told.
    if (!element.isConnected) return;
    if (covered() !== left) frame();
    place();
  };
  arrange();
  map.on('moveend', place);
  map.on('resize', arrange);
}

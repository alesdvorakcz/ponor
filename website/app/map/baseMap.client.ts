/**
 * **MapLibre on the website** (#181), asked for only in a browser and only once the page stands:
 * `.client` keeps its megabyte out of the Worker, which reads its whole code at each start. The
 * cartography is the app's (`src/components/DiveMap.web.tsx` says why these two styles, and why a
 * worker with an address of our own).
 */
import 'maplibre-gl/dist/maplibre-gl.css';

import { Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

import { afterSeenFor } from './whileSeen';

const STYLE = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};

/** A map that has not drawn by then, in a tab somebody looks at, is not coming. */
const LONGEST_WAIT_MS = 10_000;

/** The page's own colours, which the marks and the names on the map are in. */
export interface Inks {
  ink: string;
  ground: string;
  quiet: string;
  behind: string;
}

interface Opening {
  title: string;
  dark: boolean;
  /**
   * Whether the page is what a wheel and a finger move, with two fingers, or Ctrl or ⌘ and the wheel, for
   * the map. Not on a page that is there for its map.
   */
  pageScrolls: boolean;
  /** Keeps where the map was moved to after the `#` of the address, and begins there. */
  hash?: boolean;
  /** Takes the map away, drawn or not. */
  signal: AbortSignal;
  /** Points the camera before anything is drawn. */
  aim: (map: MapLibreMap) => void;
  /** Puts our marks on, once the style is there. Marks go to a source named `places`. */
  dress: (map: MapLibreMap, inks: Inks) => void;
}

/**
 * Opens a map in `element` and answers when it is drawn. It is refused where the browser cannot draw
 * it, where the map's server does not answer, and after ten seconds.
 */
export async function openMap(element: HTMLElement, { title, dark, pageScrolls, hash = false, signal, aim, dress }: Opening): Promise<MapLibreMap> {
  setWorkerUrl(workerUrl);
  const colours = getComputedStyle(element);
  const colour = (token: string) => colours.getPropertyValue(token).trim();
  const inks: Inks = { ink: colour('--fg'), ground: colour('--surface'), quiet: colour('--fg-muted'), behind: colour('--bg') };

  const map = new MapLibreMap({
    container: element,
    style: STYLE[dark ? 'dark' : 'light'],
    cooperativeGestures: pageScrolls,
    hash,
    attributionControl: { compact: false },
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    locale: { 'Map.Title': title },
  });

  const takeAway = () => map.remove();
  signal.addEventListener('abort', takeAway, { once: true });

  try {
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    aim(map);

    map.on('style.load', () => {
      for (const layer of map.getStyle().layers) {
        // A second, denser set of marks under ours, in colours that are not ours.
        if ('source-layer' in layer && layer['source-layer'] === 'poi') map.setLayoutProperty(layer.id, 'visibility', 'none');
        // The dark style writes its names in a grey nobody can read.
        else if (dark && layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined) {
          map.setPaintProperty(layer.id, 'text-color', ['interpolate', ['linear'], 0.2, 0, inks.quiet, 1, inks.ink]);
          map.setPaintProperty(layer.id, 'text-halo-color', inks.behind);
          map.setPaintProperty(layer.id, 'text-halo-width', 1.2);
        }
      }
      dress(map, inks);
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
    return map;
  } catch (error) {
    signal.removeEventListener('abort', takeAway);
    if (!signal.aborted) takeAway();
    throw error;
  }
}

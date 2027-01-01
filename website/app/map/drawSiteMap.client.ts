/** **The map on a site's page** (#181): the site, the places near it, and their names. */
import { type GeoJSONSource, type Map as MapLibreMap, Marker } from 'maplibre-gl';

import { type Inks, openMap } from './baseMap.client';
import { addDived, divedLetters, divedRadius, makeDived } from './divedMarks.client';
import { NAME_GAP, placeNames } from './placeNames';
import type { Mark, MarkKind, SiteMapData } from './siteMapData';

/** Zoomed no nearer than this around a lone site, and no farther than this for the sake of a distant neighbour. */
const NEAREST = 10;
const FARTHEST = 6;

/** The part of the map's height kept free above and below the farthest neighbour: the coast around a
 * place says where it is, and a name has somewhere to stand. */
const ROOM = 1 / 4;

/** The dot and the line around it, in pixels: the board's (b181). */
const LOOK: Record<MarkKind, { radius: number; line: number }> = {
  here: { radius: 10, line: 3 },
  // Not a dot: a square of the page's own (`squareElement`), as a centre is in the app.
  centre: { radius: 13, line: 2.5 },
  confirmed: { radius: 5, line: 1.5 },
  other: { radius: 4, line: 1.4 },
};
/** The later the higher. */
const KINDS: readonly MarkKind[] = ['other', 'confirmed', 'here'];

function nameElement({ properties: { kind, name, path } }: Mark): HTMLElement {
  const element = document.createElement(path === null ? 'span' : 'a');
  element.className = kind === 'here' || kind === 'centre' ? 'map-name map-name-here' : 'map-name';
  element.textContent = name;
  if (path !== null) element.setAttribute('href', path);
  // *Near here* on the page has the same places, for a keyboard and a screen reader too.
  element.setAttribute('aria-hidden', 'true');
  element.tabIndex = -1;
  return element;
}

/** The app's shop in a square (`mapMarks.tsx`). */
function squareElement(): HTMLElement {
  const element = document.createElement('span');
  element.className = 'map-centre';
  element.setAttribute('aria-hidden', 'true');
  element.innerHTML = '<svg viewBox="0 0 13 13"><path d="M1.5 5 2.6 1.5h7.8L11.5 5M1.5 5v6.5h10V5M1.5 5h10M5 11.5V8h3v3.5"/></svg>';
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

export interface DrawnSite {
  /** Says of each place near the page's own how many times somebody has dived there. */
  showDived: (timesAt: (place: { path: string; name: string }) => number) => void;
}

/** Draws the map into `element` and answers when it is drawn; when it is not, `openMap` says why. */
export async function drawSiteMap(element: HTMLElement, { center, reach, marks }: SiteMapData, { title, dark, covered, signal }: Drawing): Promise<DrawnSite> {
  let left = 0;
  let inks: Pick<Inks, 'ink' | 'ground'> = { ink: '', ground: '' };
  const letters = divedLetters();
  const frame = (map: MapLibreMap) => {
    left = covered();
    map.setPadding({ left, top: 0, right: 0, bottom: 0 });
    const fits = map.cameraForBounds([[center[0] - reach[0], center[1] - reach[1]], [center[0] + reach[0], center[1] + reach[1]]], {
      padding: Math.round(element.clientHeight * ROOM),
      maxZoom: NEAREST,
    });
    map.jumpTo({ center, zoom: Math.max(fits?.zoom ?? NEAREST, FARTHEST) });
  };

  const map = await openMap(element, {
    title,
    dark,
    pageScrolls: true,
    signal,
    aim: frame,
    dress: (drawn, { ink, ground, quiet }) => {
      inks = { ink, ground };
      drawn.addSource('places', { type: 'geojson', data: marks });
      for (const kind of KINDS) {
        drawn.addLayer({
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
      // Under the page's own mark: over it, a neighbour's number would read as this place's.
      addDived(drawn, 'places-here');
    },
  });
  await letters;

  for (const { properties, geometry } of marks.features) {
    if (properties.kind === 'centre') new Marker({ element: squareElement() }).setLngLat(geometry.coordinates).addTo(map);
  }
  const names = marks.features.map((mark) => {
    const written = nameElement(mark);
    const marker = new Marker({ element: written, anchor: 'left' }).setLngLat(mark.geometry.coordinates).addTo(map);
    const radius = LOOK[mark.properties.kind].radius + LOOK[mark.properties.kind].line;
    return { mark, written, marker, alone: radius, radius };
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
    if (covered() !== left) frame(map);
    place();
  };
  arrange();
  map.on('moveend', place);
  map.on('resize', arrange);

  return {
    showDived: (timesAt) => {
      // The page's own place says it in the panel, and keeps its mark.
      const times = marks.features.map(({ properties: { path, name } }) => (path === null ? 0 : timesAt({ path, name })));
      makeDived(map, times, inks);
      map.getSource<GeoJSONSource>('places')?.setData({
        ...marks,
        features: marks.features.map((mark, at) => (times[at] ? { ...mark, properties: { ...mark.properties, dived: times[at] } } : mark)),
      });
      // A name stands beside the mark, which is larger now.
      names.forEach((name, at) => (name.radius = Math.max(name.alone, times[at] ? divedRadius(times[at]) : 0)));
      place();
    },
  };
}

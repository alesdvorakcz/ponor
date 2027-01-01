/** **A map of many sites** (#181): beside a region's or a country's list, and the map page's own. */
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';

import { type Inks, openMap } from './baseMap.client';
import { addDived, DIVED, divedLetters, divedSize, makeDived } from './divedMarks.client';
import type { Bounds, ListMark } from './placesMapData';

/** Zoomed no nearer than this for a list with one site, or with all of them in one bay. */
const NEAREST = 10;
/** Kept free around the outermost marks, in pixels. */
const ROOM = 40;
/** How far from a mark's middle it still answers: a mark is some ten pixels, and a finger is not. */
const REACH = { mouse: 12, touch: 24 };

/** As the board has them (b181): small over the whole world, and a site page's size close by. */
const byZoom = (at1: number, at5: number, at7: number, at10: number): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 1, at1, 4.75, at5, 7, at7, 10, at10];

interface Drawing {
  title: string;
  dark: boolean;
  signal: AbortSignal;
  pageScrolls: boolean;
  hash?: boolean;
  /** What is to be seen when the map opens. */
  bounds: Bounds;
  /** Where it was before it was taken away to be drawn anew; it opens there. */
  camera?: Camera | null;
  /** A mark was pressed, by its place among `marks`, or the map beside them. */
  onPress: (at: number | null) => void;
  /** The map was moved, and stands. */
  onRest?: () => void;
  /** The map is being moved: what stands beside a mark goes with it. */
  onMove?: () => void;
}

/** Where a map looks. */
export interface Camera {
  center: [longitude: number, latitude: number];
  zoom: number;
}

export interface DrawnPlaces {
  camera: () => Camera;
  /** Gives the map the focus, for the arrows to move it. */
  focus: () => void;
  /** Draws one mark larger, or none. */
  choose: (at: number | null) => void;
  /**
   * Puts these marks on it instead of those before, and draws the wanted of them. A mark is told by its place among
   * them all, and `dived` says of each how many times somebody has dived there.
   */
  show: (all: readonly ListMark[], wanted: (mark: ListMark) => boolean, dived?: readonly number[] | null) => void;
  /** Where in the element a mark stands now, in pixels. */
  spot: (at: number) => { x: number; y: number } | null;
  /** Moves what is drawn up by so many pixels, for a card that would lie over its mark. */
  lift: (pixels: number) => void;
  /** The marks in view, those left off the map among them. */
  inView: () => number[];
}

/** What answers to a press. */
const PRESSED = ['places-centre', 'places-other', 'places-confirmed', DIVED];

/** A centre's mark as a picture: MapLibre has circles to draw, and no squares. */
function squareImage(sharp: number, fill: string, line: string, side = 12, width = 1.6): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side * sharp;
  const pen = canvas.getContext('2d')!;
  pen.scale(sharp, sharp);
  pen.beginPath();
  // A browser without the first would otherwise end here, and lose the sites with the centres.
  if (typeof pen.roundRect === 'function') pen.roundRect(width / 2, width / 2, side - width, side - width, side / 4);
  else pen.rect(width / 2, width / 2, side - width, side - width);
  pen.fillStyle = fill;
  pen.fill();
  pen.lineWidth = width;
  pen.strokeStyle = line;
  pen.stroke();
  return pen.getImageData(0, 0, side * sharp, side * sharp);
}

/** Squares stand where they are and hide no name of the map's own, as circles do. */
const BESIDE_NAMES = { 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const;

/** The one mark that is drawn larger, when it is a centre (`==`) or when it is a site (`!=`). */
const chosen = (at: number | null, centre: '==' | '!='): FilterSpecification => ['all', ['==', ['get', 'at'], at ?? -1], [centre, ['get', 'kind'], 2]];

const featuresOf = (marks: readonly ListMark[], wanted: (mark: ListMark) => boolean, dived: readonly number[] | null = null) => ({
  type: 'FeatureCollection' as const,
  features: marks.flatMap((mark, at) =>
    wanted(mark) ? [{ type: 'Feature' as const, properties: { at, kind: mark[2], ...(dived?.[at] ? { dived: dived[at] } : {}) }, geometry: { type: 'Point' as const, coordinates: [mark[0], mark[1]] } }] : [],
  ),
});

/** Draws the map into `element` and answers when it is drawn; when it is not, `openMap` says why. */
export async function drawPlacesMap(element: HTMLElement, marks: readonly ListMark[], drawing: Drawing): Promise<DrawnPlaces> {
  const { title, dark, signal, pageScrolls, hash = false, bounds, camera = null, onPress, onRest, onMove } = drawing;
  const aim = (map: MapLibreMap) => {
    if (camera !== null) map.jumpTo(camera);
    else map.fitBounds(bounds, { padding: ROOM, maxZoom: NEAREST, animate: false });
  };

  // As the page has them: the marks that come later are in them too.
  let inks: Pick<Inks, 'ink' | 'ground'> = { ink: '', ground: '' };
  const letters = divedLetters();
  const map = await openMap(element, {
    title,
    dark,
    pageScrolls,
    hash,
    signal,
    aim,
    dress: (drawn, { ink, ground, quiet }) => {
      inks = { ink, ground };
      drawn.addSource('places', { type: 'geojson', data: featuresOf(marks, () => true) });
      const layer = (id: string, filter: FilterSpecification, radius: ExpressionSpecification | number, line: ExpressionSpecification | number, [fill, edge]: [string, string]) =>
        drawn.addLayer({ id, type: 'circle', source: 'places', filter, paint: { 'circle-radius': radius, 'circle-stroke-width': line, 'circle-color': fill, 'circle-stroke-color': edge } });
      // Squares, as in the app, and hollow: no centre is more certain than another. Under the sites, which a map for divers is for.
      // As many points as the screen has: a finer picture made smaller loses whole sides on a screen that has few.
      const pixelRatio = Math.ceil(window.devicePixelRatio);
      drawn.addImage('centre', squareImage(pixelRatio, ground, ink), { pixelRatio });
      drawn.addLayer({
        id: 'places-centre', type: 'symbol', source: 'places', filter: ['==', ['get', 'kind'], 2],
        layout: { 'icon-image': 'centre', ...BESIDE_NAMES, 'icon-size': byZoom(0.6, 0.85, 1.1, 1.3) },
      });
      layer('places-other', ['==', ['get', 'kind'], 0], byZoom(1.7, 2.4, 3.5, 4), byZoom(0.7, 1, 1.4, 1.4), [ground, quiet]);
      layer('places-confirmed', ['==', ['get', 'kind'], 1], byZoom(2.1, 3, 4.4, 5), byZoom(0.7, 1.1, 1.5, 1.5), [ink, ground]);
      layer('places-chosen', chosen(null, '!='), 10, 3, [ink, ground]);
      drawn.addImage('centre-chosen', squareImage(pixelRatio, ink, ground, 25, 2.5), { pixelRatio });
      drawn.addLayer({ id: 'places-chosen-centre', type: 'symbol', source: 'places', filter: chosen(null, '=='), layout: { 'icon-image': 'centre-chosen', ...BESIDE_NAMES } });
      addDived(drawn);
    },
  });
  await letters;

  // The world goes round: of a mark's many places the one nearest to the middle of the map.
  const beside = (longitude: number) => longitude + 360 * Math.round((map.getCenter().lng - longitude) / 360);
  const spot = (at: number) => {
    const mark = marks[at];
    return mark === undefined ? null : map.project([beside(mark[0]), mark[1]]);
  };

  map.on('click', ({ point, originalEvent }) => {
    const reach = 'pointerType' in originalEvent && originalEvent.pointerType !== 'mouse' ? REACH.touch : REACH.mouse;
    const near = map
      .queryRenderedFeatures([[point.x - reach, point.y - reach], [point.x + reach, point.y + reach]], { layers: PRESSED })
      .flatMap(({ properties }) => {
        const at = Number(properties.at);
        const its = spot(at);
        return its === null ? [] : [{ at, away: Math.hypot(its.x - point.x, its.y - point.y) }];
      })
      .sort((a, b) => a.away - b.away)[0];
    onPress(near?.at ?? null);
  });
  // All of them at once: a dot on a square is left while the pointer is still on the square.
  map.on('mouseenter', PRESSED, () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', PRESSED, () => (map.getCanvas().style.cursor = ''));
  if (onMove !== undefined) map.on('move', onMove);
  if (onRest !== undefined) map.on('moveend', onRest);

  return {
    camera: () => {
      const { lng, lat } = map.getCenter();
      return { center: [lng, lat], zoom: map.getZoom() };
    },
    focus: () => map.getCanvas().focus(),
    choose: (at) => {
      map.setFilter('places-chosen', chosen(at, '!='));
      map.setFilter('places-chosen-centre', chosen(at, '=='));
      map.setLayoutProperty(DIVED, 'icon-size', divedSize(at));
    },
    show: (all, wanted, dived = null) => {
      marks = all;
      if (dived !== null) makeDived(map, dived, inks);
      map.getSource<GeoJSONSource>('places')?.setData(featuresOf(marks, wanted, dived));
    },
    spot,
    lift: (pixels) => void map.panBy([0, pixels], { duration: 200 }),
    inView: () => {
      const seen = map.getBounds();
      const [south, north, half] = [seen.getSouth(), seen.getNorth(), (seen.getEast() - seen.getWest()) / 2];
      const middle = map.getCenter().lng;
      return marks.flatMap(([longitude, latitude], at) => (latitude >= south && latitude <= north && Math.abs(beside(longitude) - middle) <= half ? [at] : []));
    },
  };
}

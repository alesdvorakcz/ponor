/**
 * **How many of somebody's own dives were at a place, on a map** (#181, board b181 strip 14, pick 13 A): the
 * app's own mark (`MAP_COUNT` and `markRadius` in its `mapMarks.tsx`), a filled round with the number in it, over
 * the place's dot.
 */
import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';

import type { Inks } from './baseMap.client';

export const DIVED = 'places-dived';
const HIGH = 21;
const LINE = 2;
const LETTERS = '500 11px "IBM Plex Mono"';
/** As the app's, which grows by as much when it is pressed. */
const PRESSED = 1.25;

/** Half of how wide the mark is, in pixels. */
export const divedRadius = (times: number): number => Math.max(HIGH, Math.ceil(14 + 6.7 * String(times).length)) / 2;

function pillImage(times: number, sharp: number, { ink, ground }: Pick<Inks, 'ink' | 'ground'>): ImageData {
  const [wide, middle] = [divedRadius(times) * 2, HIGH / 2];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [wide * sharp, HIGH * sharp];
  const pen = canvas.getContext('2d')!;
  pen.scale(sharp, sharp);
  pen.beginPath();
  pen.arc(middle, middle, middle - LINE / 2, Math.PI / 2, (Math.PI * 3) / 2);
  pen.arc(wide - middle, middle, middle - LINE / 2, -Math.PI / 2, Math.PI / 2);
  pen.closePath();
  pen.fillStyle = ink;
  pen.fill();
  pen.lineWidth = LINE;
  pen.strokeStyle = ground;
  pen.stroke();
  pen.fillStyle = ground;
  pen.font = `${LETTERS}, monospace`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(String(times), wide / 2, middle + 0.5);
  return pen.getImageData(0, 0, wide * sharp, HIGH * sharp);
}

/** The letters of the numbers. A picture made before they are here would keep others. */
export const divedLetters = async (): Promise<void> => {
  await document.fonts?.load(LETTERS).catch(() => {});
};

/** The layer, over whatever is on the map or under the layer `under`. A mark of `places` has one when it has a `dived`, its number. */
export function addDived(map: MapLibreMap, under?: string): void {
  const layer: LayerSpecification = {
    id: DIVED, type: 'symbol', source: 'places', filter: ['has', 'dived'],
    layout: { 'icon-image': ['concat', 'dived-', ['to-string', ['get', 'dived']]], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'dived'] },
  };
  map.addLayer(layer, under);
}

/** Makes the pictures for these numbers that the map has not got yet. */
export function makeDived(map: MapLibreMap, times: readonly number[], inks: Pick<Inks, 'ink' | 'ground'>): void {
  const pixelRatio = Math.ceil(window.devicePixelRatio);
  for (const one of new Set(times)) {
    if (one > 0 && !map.hasImage(`dived-${one}`)) map.addImage(`dived-${one}`, pillImage(one, pixelRatio, inks), { pixelRatio });
  }
}

/** How large each is drawn: the one that was pressed larger. */
export const divedSize = (at: number | null): ExpressionSpecification => ['case', ['==', ['get', 'at'], at ?? -1], PRESSED, 1];

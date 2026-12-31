// Draws the outline of the land for the drawn world (#181), once: node scripts/drawLand.mjs ne_110m_land.geojson
//
// The file is Natural Earth's coarsest outline, in the public domain:
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson
// It is not kept here; what is, is this script's `app/world/land.svg`, in the projection the marks are in.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { halves, unframed, WORLD } from '../app/world/projection.ts';

/** Kept outside the frame, so that a coast that goes on is not closed inside it. */
const BESIDE = 20;
/** The two halves of the map are cut here, and Natural Earth cuts its own at 180. */
const CUT = WORLD.longitude - 180;

function ringPath(ring) {
  const whole = ring.every(([longitude]) => longitude <= CUT + 1) ? 360 : 0;
  const points = [];
  for (const [longitude, latitude] of ring) {
    const [, y] = unframed(0, Math.min(Math.max(latitude, -85), 85));
    // Not round the world point by point: a coast across the cut would be a line across the page.
    const x = WORLD.width / 2 + ((longitude + whole - WORLD.longitude) * WORLD.width) / 360;
    const point = `${halves(Math.min(Math.max(x, -BESIDE), WORLD.width + BESIDE))} ${halves(Math.min(Math.max(y, -BESIDE), WORLD.height + BESIDE))}`;
    if (points.at(-1) !== point) points.push(point);
  }
  const inside = points.some((point) => {
    const [x, y] = point.split(' ').map(Number);
    return x > 0 && x < WORLD.width && y > 0 && y < WORLD.height;
  });
  return inside && new Set(points).size > 2 ? `M${points.slice(0, -1).join('L')}Z` : '';
}

/** @param {{ features: { geometry: { type: string, coordinates: any } }[] }} land */
export function landPath(land) {
  return land.features
    .flatMap(({ geometry }) => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates))
    .flatMap((polygon) => polygon.map(ringPath))
    .join('');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const path = landPath(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  const file = fileURLToPath(new URL('../app/world/land.svg', import.meta.url));
  writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORLD.width} ${WORLD.height}"><path fill-rule="evenodd" d="${path}"/></svg>\n`);
  console.log(`${file}: ${path.length} characters`);
}

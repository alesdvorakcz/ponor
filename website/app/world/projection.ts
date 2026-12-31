/**
 * **The drawn world** (#181, the owner's picks 3 C and 6 B): Mercator, as the map page is, cut in the
 * Bering Strait, from the north of Norway to Cape Horn. The outline of the land is drawn in it once
 * (`scripts/drawLand.mjs`), and the marks each time a page is made.
 */
export const WORLD = { width: 1152, height: 560, longitude: 11, latitude: 17.5 };

const RADIUS = WORLD.width / (2 * Math.PI);
const north = (latitude: number): number => RADIUS * Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));
const TOP = north(WORLD.latitude) + WORLD.height / 2;

/** Where a position is, in the frame's own units, also outside of it. */
export function unframed(longitude: number, latitude: number): [x: number, y: number] {
  const east = ((((longitude - WORLD.longitude + 180) % 360) + 360) % 360) - 180;
  return [WORLD.width / 2 + (east * WORLD.width) / 360, TOP - north(latitude)];
}

export function project(longitude: number, latitude: number): [x: number, y: number] | null {
  const [x, y] = unframed(longitude, latitude);
  return y >= 0 && y <= WORLD.height ? [x, y] : null;
}

/** Half a pixel at the frame's own size, which no eye tells apart. */
export const halves = (length: number): number => Math.round(length * 2) / 2;

/** The marks as one path of points: drawn with round ends, a point is a dot. Many sites of one bay are one. */
export function marksPath(positions: readonly (readonly [longitude: number, latitude: number])[]): string {
  const points = positions.flatMap(([longitude, latitude]) => {
    const at = project(longitude, latitude);
    return at === null ? [] : [`M${halves(at[0])} ${halves(at[1])}h0`];
  });
  return [...new Set(points)].join('');
}

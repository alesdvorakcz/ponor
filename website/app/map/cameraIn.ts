import type { Camera } from './drawPlacesMap.client';

const FARTHEST_ZOOM = 22;

/** Where a map is to open by the `#zoom/latitude/longitude` of an address, or nothing when that is not one. */
export function cameraIn(hash: string): Camera | null {
  const said = /^#(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/.exec(hash);
  if (said === null) return null;
  const [zoom, latitude, longitude] = said.slice(1).map(Number) as [number, number, number];
  // MapLibre refuses a latitude that is not on Earth, and the map with it.
  return zoom <= FARTHEST_ZOOM && Math.abs(latitude) <= 90 ? { center: [longitude, latitude], zoom } : null;
}

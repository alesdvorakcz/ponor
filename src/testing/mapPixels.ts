import * as maps from 'react-native-maps';

import { type MapPoint, type MapRegion } from '../domain/mapSites';

/** What a test says a mocked map's pixels are: where a coordinate is on it, and what lies under a point. */
export interface MapPixels {
  point: (coordinate: MapPoint, camera: MapRegion) => { x: number; y: number };
  coordinate: (point: { x: number; y: number }, camera: MapRegion) => MapPoint;
}

/** The mocked map's pixels (`__mocks__/react-native-maps.js`): none, until a test sets `map`. */
export const mockPixels = (maps as unknown as { __pixels: { map: MapPixels | null } }).__pixels;

/** Whether a flight lands, and says so, inside the call that asked for it, as a browser asked for less motion does. */
export const mockFlights = (maps as unknown as { __flights: { landAtOnce: boolean } }).__flights;

import { useState } from 'react';

import { type MapRegion } from '../domain/mapSites';

/** Where a map stands: at rest on a region, on its way somewhere, or not on the screen yet. */
export type CameraNow = MapRegion | 'moving' | null;

export interface MapCamera {
  /** What `useLocate` compares a press with its answer by. */
  now: () => CameraNow;
  /** Where the map last stood or was last sent, whether or not it has got there. */
  last: () => MapRegion | null;
  /** The map has come to rest there, or is being sent there. */
  at: (region: MapRegion) => void;
  /** It has started to move: a finger's drag and the glide after it, or a flight the app asked for. */
  moving: () => void;
}

/**
 * **Where a map stands, for code that must not repaint when it moves** (#159): `DiveMap`'s two reports,
 * `onMoveStart` and `onRegionSettled`, put together. A map says where it is only once it stops, so
 * without the first a map still gliding from a flick passes for one at rest where the flick began.
 */
export function useMapCamera(): MapCamera {
  const [camera] = useState((): MapCamera => {
    let region: MapRegion | null = null;
    let inMotion = false;
    return {
      now: () => (inMotion ? 'moving' : region),
      last: () => region,
      at: (to) => {
        region = to;
        inMotion = false;
      },
      moving: () => {
        inMotion = true;
      },
    };
  });
  return camera;
}

import { db } from './client';
import { isResolved } from './liveQuery';
import { mapLayersQuery, readMapLayers, setMapLayers } from './settings';
import { useLiveQuery } from './useLiveQuery';

/** Which kinds the diver left on the map on this device (#158): `stored` null when nobody has chosen,
 * or when the read failed. `resolved` false until it has answered, and the map waits for it: opening
 * with everything on and dropping a layer a frame later would be the map changing its mind. */
export function useMapLayers(): { stored: readonly string[] | null; resolved: boolean } {
  const rows = useLiveQuery(mapLayersQuery(db));
  return { stored: readMapLayers(rows.data), resolved: isResolved(rows) };
}

/** Keeps the choice for the next start. A write that fails costs only that: the map already shows it. */
export function saveMapLayers(kinds: readonly string[]): void {
  setMapLayers(db, kinds).catch(() => {});
}

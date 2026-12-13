import { db } from './client';
import { isResolved } from './liveQuery';
import { railFoldedQuery, readRailFolded } from './settings';
import { useLiveQuery } from './useLiveQuery';

/** Whether the rail was left folded on this device (#143); `undefined` until the read has answered, and open when it failed. */
export function useStoredRailFold(): boolean | undefined {
  const rows = useLiveQuery(railFoldedQuery(db));
  return isResolved(rows) ? readRailFolded(rows.data) : undefined;
}

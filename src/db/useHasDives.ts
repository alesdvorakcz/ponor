import { db } from './client';
import { anyDiveQuery } from './dives';
import { isResolved, useCurrentError } from './liveQuery';
import { useLiveQuery } from './useLiveQuery';

/**
 * Whether the logbook holds a dive, live; `undefined` until it has been read, and when it could not
 * be. The rail asks it on every page (#143), so it reads one id and not the logbook (`useDives`).
 */
export function useHasDives(): boolean | undefined {
  const live = useLiveQuery(anyDiveQuery(db));
  const failed = useCurrentError(live) !== undefined;
  return isResolved(live) && !failed ? live.data.length > 0 : undefined;
}

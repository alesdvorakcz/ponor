import { db } from './client';
import { isResolved } from './liveQuery';
import { lastPulledAtQuery, readLastPulledAt } from './syncState';
import { useLiveQuery } from './useLiveQuery';

/** Whether the whole of an account's logbook has come down to this device (#181); `undefined` until the read
 * has answered. A guest's download brings the catalogue alone and is not one (`useCatalogueDownloaded.ts`). */
export function useLogbookDownloaded(): boolean | undefined {
  const rows = useLiveQuery(lastPulledAtQuery(db));
  return isResolved(rows) ? readLastPulledAt(rows.data) !== null : undefined;
}

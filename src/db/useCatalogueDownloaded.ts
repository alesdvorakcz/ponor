import { db } from './client';
import { isResolved } from './liveQuery';
import { downloadFinishedQuery, readDownloadFinished } from './syncState';
import { useLiveQuery } from './useLiveQuery';

/** Whether a whole catalogue has ever come down to this device (#158); `undefined` until the read has answered. */
export function useCatalogueDownloaded(): boolean | undefined {
  const rows = useLiveQuery(downloadFinishedQuery(db));
  return isResolved(rows) ? readDownloadFinished(rows.data) : undefined;
}

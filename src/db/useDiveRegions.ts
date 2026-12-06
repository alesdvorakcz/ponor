import { useMemo } from 'react';

import type { DiveRegion } from '../domain/types';
import { db } from './client';
import { isResolved, useCurrentError } from './liveQuery';
import { liveRegionsQuery } from './regions';
import { useLiveQuery } from './useLiveQuery';

export interface DiveRegionListState {
  /** Every live region this phone holds (`liveRegionsQuery`), unsorted. */
  regions: DiveRegion[];
  /** The same regions by id, for a place's `regionId`. */
  byId: ReadonlyMap<string, DiveRegion>;
  /** Whether the read has answered yet — rows, or a failure (`isResolved`, db/liveQuery.ts). */
  resolved: boolean;
  /** The read's failure, only while it is still what the read last said (`useCurrentError`). */
  error: Error | undefined;
}

/**
 * **The curated region list, live** (#91, #93) — `useDiveSites`' shape for the table every phone pulls
 * and none writes (`db/regions.ts`). The site page names a place's region with it, and the Sites
 * directory's *Region* filter lists them. Screens call it; components take the answer as a prop.
 */
export function useDiveRegions(): DiveRegionListState {
  const rows = useLiveQuery(liveRegionsQuery(db));
  const regions = rows.data;
  const byId = useMemo(() => new Map(regions.map((region) => [region.id, region])), [regions]);
  return { regions, byId, resolved: isResolved(rows), error: useCurrentError(rows) };
}

import { useMemo } from 'react';

import type { OwnVersion } from '../domain/types';
import { db } from './client';
import { isResolved } from './liveQuery';
import { placeVersionRowsQuery, toOwnVersions } from './placeVersions';
import { useLiveQuery } from './useLiveQuery';

export interface OwnVersionsState {
  /** Every live version of the diver's, by the id of the place it is a version of. */
  versions: ReadonlyMap<string, OwnVersion>;
  /**
   * Whether the read has answered — rows, or a failure (`isResolved`, db/liveQuery.ts). Every place
   * hook waits for it beside its own read, so a place is never handed over with the public name for
   * a moment before the diver's own arrives.
   *
   * **A failure answers too, with no versions**: the places then read as public. A place hook keeps
   * its own `error` for its own read, because "couldn't read the catalogue" is the wrong sentence
   * for a catalogue that was read.
   */
  resolved: boolean;
}

/**
 * **The diver's own versions of public places, live** (#55) — the second read of every place hook
 * (`useDiveSites`, `useDiveCenters`, `useDiveSite`, `useDiveCenter`, `usePlaceRow`), which lays it
 * over its rows with `domain/ownVersion.ts` in a memo. Its own hook because `useLiveQuery` reads one
 * plain table, and the overlay is a second table's answer.
 *
 * One read of every version rather than one per place: a diver keeps a handful, and a single map
 * serves a list of thousands as well as a single row. Tombstones are left out by the query
 * (`placeVersionRowsQuery`), so a place whose version was emptied reads as public again.
 *
 * The map is rebuilt only when the read answers anew, so a memo over it holds still between.
 */
export function useOwnVersions(): OwnVersionsState {
  const rows = useLiveQuery(placeVersionRowsQuery(db));
  const versions = useMemo(
    () => new Map(toOwnVersions(rows.data).map((version) => [version.id, version] as const)),
    [rows.data],
  );
  return { versions, resolved: isResolved(rows) };
}

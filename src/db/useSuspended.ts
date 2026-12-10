import { db } from './client';
import { readSuspended, suspendedQuery } from './settings';
import { useLiveQuery } from './useLiveQuery';

/**
 * Whether the server has switched this diver's sharing off (#57), live: what they add or change then
 * stays theirs alone, and the app says so where it would have said a place goes public or to review.
 * False until the first answer arrives, and for a server that does not say (`readSuspended`).
 */
export function useSuspended(): boolean {
  const rows = useLiveQuery(suspendedQuery(db));
  return readSuspended(rows.data);
}

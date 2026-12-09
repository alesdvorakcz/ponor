import { db } from '../db/client';
import { logbookOwnerQuery, readLogbookOwner, type LogbookOwner } from '../db/syncState';
import { useLiveQuery } from '../db/useLiveQuery';

/**
 * **Whose logbook the phone keeps, live** (#115) — the account screen's line under the heading
 * names it while nobody is signed in, and its way out says whose account the rest stays in.
 * `null` is nobody's: a guest's logbook, an empty phone, or a read that has not answered yet, which
 * all say today's line.
 */
export function useLogbookOwner(): LogbookOwner | null {
  const owner = useLiveQuery(logbookOwnerQuery(db));
  return readLogbookOwner(owner.data);
}

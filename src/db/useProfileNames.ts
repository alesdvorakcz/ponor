import { db } from './client';
import { profileNamesQuery, readProfileNames, type ProfileNames } from './settings';
import { useLiveQuery } from './useLiveQuery';

/**
 * Who the diver is to others (#147), live: the username and name `my_standing` last said, and a name given
 * here that has not gone yet. Both null until the first sync brings them.
 */
export function useProfileNames(): ProfileNames {
  const rows = useLiveQuery(profileNamesQuery(db));
  return readProfileNames(rows.data);
}

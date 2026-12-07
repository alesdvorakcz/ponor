import { type PlaceKind } from '../domain/placePicker';
import { type DiveCenter, type DiveSite } from '../domain/types';
import { diveCenterRowQuery, diveSiteRowQuery } from './catalogue';
import { db } from './client';
import { useLiveQuery } from './useLiveQuery';

/**
 * **One site or centre by id, with the one thing `useDiveSite` leaves out: whether the read has
 * answered** (#54, *Edit*). A page that says *not found* must not say it on the renders before
 * the first read returns (§10's "a screen with no answer must not state one"), and `null` alone
 * cannot tell the two apart.
 *
 * `place` is the row only when it answers this id (`useLiveQuery` keeps the last rows until a new
 * query returns). Reads under `pickable`, so a tombstoned or merged row is `null`, resolved.
 */
export function usePlaceRow(kind: PlaceKind, id: string | null): { place: DiveSite | DiveCenter | null; resolved: boolean } {
  const query = kind === 'site' ? diveSiteRowQuery(db, id ?? '') : diveCenterRowQuery(db, id ?? '');
  const rows = useLiveQuery(query, [kind, id]);
  const row = (rows.data as (DiveSite | DiveCenter)[]).at(0);
  return {
    place: row?.id === id ? row : null,
    resolved: rows.updatedAt !== undefined,
  };
}

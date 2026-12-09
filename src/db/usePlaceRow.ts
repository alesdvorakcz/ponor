import { useMemo } from 'react';

import { overlayCenter, overlaySite } from '../domain/ownVersion';
import { type PlaceKind } from '../domain/placePicker';
import { type DiveCenter, type DiveSite } from '../domain/types';
import { diveCenterRowQuery, diveSiteRowQuery } from './catalogue';
import { db } from './client';
import { useLiveQuery } from './useLiveQuery';
import { useOwnVersions } from './useOwnVersions';

/**
 * **One site or centre by id, with the one thing `useDiveSite` leaves out: whether the read has
 * answered** (#54, the gate of *Suggest a correction*). A page that says *not found* must not say it on the renders before
 * the first read returns (§10's "a screen with no answer must not state one"), and `null` alone
 * cannot tell the two apart.
 *
 * **As the diver sees it** (#55): their own version is laid over the row (`overlaySite` /
 * `overlayCenter`), read live beside it (`useOwnVersions`) — so the Suggest page opens on the
 * diver's values. Its one caller is that page's gate (`NewPlaceScreen`): *Edit* opens on the place
 * as held (`usePlaceVersion`'s `publicPlace`), so a version can never be written into the place.
 * `resolved` waits for **both** reads, and `place` stays `null` until then: a page drawn on the row
 * alone would show the public value for a moment.
 *
 * `place` is the row only when it answers this id (`useLiveQuery` keeps the last rows until a new
 * query returns). Reads under `pickable`, so a tombstoned or merged row is `null`, resolved — a
 * version of it lays nothing over nothing. Memoised on the row and its version.
 */
export function usePlaceRow(kind: PlaceKind, id: string | null): { place: DiveSite | DiveCenter | null; resolved: boolean } {
  const query = kind === 'site' ? diveSiteRowQuery(db, id ?? '') : diveCenterRowQuery(db, id ?? '');
  const rows = useLiveQuery(query, [kind, id]);
  const own = useOwnVersions();
  const resolved = rows.updatedAt !== undefined && own.resolved;
  const row = (rows.data as (DiveSite | DiveCenter)[]).at(0);
  const held = row !== undefined && row.id === id && resolved ? row : null;
  const version = held === null ? undefined : own.versions.get(held.id);
  const place = useMemo(() => {
    if (held === null) return null;
    return kind === 'site' ? overlaySite(held as DiveSite, version) : overlayCenter(held as DiveCenter, version);
  }, [kind, held, version]);
  return { place, resolved };
}

import { useMemo } from 'react';

import { fieldStates, type OwnField, type OwnFieldState } from '../domain/ownVersion';
import { type PlaceKind } from '../domain/placePicker';
import { type DiveCenter, type DiveSite, type OwnVersion } from '../domain/types';
import { diveCenterRowQuery, diveSiteRowQuery } from './catalogue';
import { db } from './client';
import { isResolved } from './liveQuery';
import { queuedSuggestionRowsQuery, toQueuedSuggestions } from './suggestionQueue';
import { useLiveQuery } from './useLiveQuery';
import { useOwnVersions } from './useOwnVersions';

export interface PlaceVersionState {
  /** The diver's version of the place, or `null` when they keep none (or the place is not offered). */
  version: OwnVersion | null;
  /**
   * **The place as held** — never the overlay: the public values a version is measured against, what
   * the Suggest page saves against and what *Public version* opens. For the diver's own place (Edit,
   * #54) it is simply their place as stored.
   */
  publicPlace: DiveSite | DiveCenter | null;
  /** Which fields are the diver's, and which of those wait for approval (`fieldStates`). */
  states: ReadonlyMap<OwnField, OwnFieldState>;
  /** Whether every read has answered; until then the other three say nothing. */
  resolved: boolean;
}

const NO_STATES: ReadonlyMap<OwnField, OwnFieldState> = new Map();

/**
 * **A place as held, the diver's version of it, and which of its fields are theirs** (#55) — live, for
 * the Suggest page (its lines under a field, its save, and Edit's place as held — Edit writes the
 * place itself, never a version into it) and the place's page (a line under each field that is the
 * diver's).
 *
 * Three live reads, because `useLiveQuery` reads one plain table: the place by id under `pickable`
 * (the held row, as `usePlaceRow` reads it before laying the version over), the diver's versions
 * (`useOwnVersions`), and the suggestions still queued on the phone — a field the diver suggested
 * waits for approval from the moment it is queued, before any sync marks it.
 *
 * `resolved` waits for all three, and until then nothing is handed over: a line saying *yours* over
 * a place still being read would be stating an answer it has not got (§10). A failed versions or
 * queue read counts as answered with none (`isResolved`), so the place reads as public rather than
 * never; the place's own read waits for rows, as `usePlaceRow`'s does. A place that may not be
 * offered (tombstoned, merged) is `null`, resolved, and a version of it is nobody's line.
 */
export function usePlaceVersion(kind: PlaceKind, id: string | null): PlaceVersionState {
  const query = kind === 'site' ? diveSiteRowQuery(db, id ?? '') : diveCenterRowQuery(db, id ?? '');
  const rows = useLiveQuery(query, [kind, id]);
  const own = useOwnVersions();
  const queue = useLiveQuery(queuedSuggestionRowsQuery(db));
  const resolved = rows.updatedAt !== undefined && own.resolved && isResolved(queue);

  // The row only when it answers this id (`useLiveQuery` keeps the last rows until a new query returns).
  const row = (rows.data as (DiveSite | DiveCenter)[]).at(0);
  const publicPlace = row !== undefined && row.id === id && resolved ? row : null;
  const held = publicPlace === null ? undefined : own.versions.get(publicPlace.id);
  const version = held !== undefined && held.kind === kind ? held : null;
  const queued = useMemo(() => toQueuedSuggestions(queue.data), [queue.data]);
  const states = useMemo(
    () => (publicPlace === null ? NO_STATES : fieldStates(kind, publicPlace, version, queued)),
    [kind, publicPlace, version, queued],
  );
  return { version, publicPlace, states, resolved };
}

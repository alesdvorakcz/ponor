import { useMemo, useState } from 'react';

import { overlaySite } from '../domain/ownVersion';
import { type DiveSite } from '../domain/types';
import { diveSiteRowQuery } from './catalogue';
import { db } from './client';
import { isResolved } from './liveQuery';
import { useLiveQuery } from './useLiveQuery';
import { useOwnVersions } from './useOwnVersions';

/**
 * **One catalogue site, live, by id, as the diver sees it** — for a screen that needs a single row
 * rather than the catalogue (#27's second review, then for a planned dive's *Show on map*; since
 * #39 every dive's card reads its site here). Since #55 the diver's own version is laid over it
 * (`overlaySite`, domain/ownVersion.ts), read live beside the row (`useOwnVersions`), so the card's
 * map and the form's caption follow the diver's own pin and name.
 *
 * Live rather than read at the press, so the decision a press makes is already in hand when it
 * happens: a press that awaited a read left a window in which the diver could go back and the map
 * then open over the wrong page. (It does not make a double tap safe — two quick taps still push
 * twice, as every link in the app does; it only stops the read from widening that window.) One row
 * by id is what the dive detail can afford on every render, where `useDiveSites` — the whole
 * catalogue — is not.
 *
 * `null` for no id, a row this device does not hold (not yet pulled, deleted, merged away, outside
 * the catalogue's own `pickable` filter), a read that has not answered yet — the diver's versions
 * included, since the row without them would be the public one for a moment — and **a row that
 * answers a different id** (#27's third review). `useLiveQuery` keeps its last `data` when its deps
 * change and replaces it only once the new query returns (db/useLiveQuery.ts), so for
 * a moment after a dive's site is edited it still holds the *old* site's row; handing that over
 * would point the map at the place the dive no longer names. A row is this id's answer only if it
 * says so.
 *
 * No `resolved` beside it: the dive detail (its *Show on map* card) and the dive form's *Site* row (no
 * caption) treat "not read yet" and "not there" alike, since each redraws when the row lands. **A
 * caller that decides once must tell them apart**, and reads `useDiveSiteRead` below, which this
 * answers from.
 *
 * `null` reads no row (an id that cannot match), so a caller can pass "no site" without a hook
 * that comes and goes. **Keyed on the id** (`useLiveQuery`'s deps), for the reason
 * `useDiveSamples` records: its deps default to `[]`, so a query rebuilt for a different id would
 * never run and a reused screen would go on holding the first row. The versions read is not keyed:
 * it holds every version, the new id's among them.
 *
 * The answer is memoised on the row and its version, so it holds still between their reads; with
 * no version it is the row exactly as read.
 */
export function useDiveSite(id: string | null): DiveSite | null {
  return useDiveSiteRead(id).site;
}

/**
 * **`useDiveSite`, with whether its answer is in** (#161) — for a screen that acts once on it: the
 * centre picker's map page opens on the dive's site, and opened before the row has landed it would open
 * on the diver instead, or ask where they are; the centre picker's list reads where the diver is only
 * beside a site with no position, and read before the row has landed it would take the fix and ask the
 * server about it for a page that reads nothing. `resolved` is true once the row read has answered or
 * failed **for this id** and the diver's versions have been read; `site` is then the site, or `null`
 * for one that is gone, merged away or never pulled, and the caller moves on.
 *
 * **For this id**, because `useLiveQuery` keeps the previous id's answer, `updatedAt` and all, until the
 * new query returns (the note above): read as an answer, it would say the new id's site is not there. So
 * the hook marks which id was asked when an answer last came in — `updatedAt` or the error changing —
 * and counts the read answered only while that is the id it is asked now. An answer that comes in the very
 * render in which the id changes is the one before's (#267): the read it ended was started for that one. The
 * mark is taken during render, as `useCurrentError` (db/liveQuery.ts) takes its own: React renders again with it before
 * committing anything.
 */
export function useDiveSiteRead(id: string | null): { site: DiveSite | null; resolved: boolean } {
  const rows = useLiveQuery(diveSiteRowQuery(db, id ?? ''), [id]);
  const own = useOwnVersions();
  const [mark, setMark] = useState(() => ({ asked: id, answeredFor: id, at: rows.updatedAt, error: rows.error }));
  const landed = mark.at !== rows.updatedAt || mark.error !== rows.error;
  const answeredFor = landed ? mark.asked : mark.answeredFor;
  if (landed || mark.asked !== id) setMark({ asked: id, answeredFor, at: rows.updatedAt, error: rows.error });
  const row = rows.data.at(0);
  const held = row !== undefined && row.id === id && own.resolved ? row : null;
  const version = held === null ? undefined : own.versions.get(held.id);
  const site = useMemo(() => (held === null ? null : overlaySite(held, version)), [held, version]);
  return { site, resolved: answeredFor === id && isResolved(rows) && own.resolved };
}

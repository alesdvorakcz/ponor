import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMemo } from 'react';

import { countGearUse, type GearUse } from '../domain/gear';
import { type GearItem } from '../domain/types';
import { activeLanguage, useT } from '../i18n';
import { db } from './client';
import { gearItemRowsQuery, gearUseRowsQuery, toGearItems } from './gearItems';
import { isResolved, useCurrentError } from './liveQuery';

export interface GearItemListState {
  /** Every live item, retired ones included, in `compareGear`'s order (`toGearItems`). */
  items: GearItem[];
  /**
   * Whether the read has produced an answer yet — rows, or a failure (`isResolved`,
   * db/liveQuery.ts). The same name and meaning as `useCertifications`' own (§4.1): `[]` alone
   * means "you own no gear yet" and "nothing has been read yet" at once.
   */
  resolved: boolean;
  /**
   * Set when the list could not be read at all, and only while that failure is still what the
   * read last said (`useCurrentError`) — `CertificationListState.error`'s meaning: "couldn't load
   * your gear" and "you have none yet" are different sentences.
   */
  error: Error | undefined;
}

/**
 * The diver's own gear (#58), live: save an item and every screen holding this re-renders with it.
 *
 * `useCertifications` one table over, and its docblock carries the reasons: its own hook so a
 * failed read of the gear list cannot blank anything else, a pipeline of `toGearItems(
 * gearItemRowsQuery(db))` that `db/gearItems.test.ts` exercises against a real database, and the
 * sort memoised on the raw rows as an optimisation rather than a contract.
 *
 * **Screens call this; components take the answer as a prop**, the rule `useUnitSystem` states.
 */
export function useGearItems(): GearItemListState {
  const rows = useLiveQuery(gearItemRowsQuery(db));
  const rowData = rows.data;
  // `compareGear` sorts an unnamed item by its type's *translated* word, so the order is a function
  // of the language too: `useT` subscribes to a switch, and the language is a dependency of the sort.
  useT();
  const language = activeLanguage();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `language` is read through `t()` inside the sort
  const items = useMemo(() => toGearItems(rowData), [rowData, language]);
  // `useCurrentError`, not `rows.error`: `useLiveQuery` never clears its own.
  return { items, resolved: isResolved(rows), error: useCurrentError(rows) };
}

export interface GearUseState {
  /**
   * How often each item id is used over the live dives (`countGearUse`, domain/gear.ts): `dives`
   * counts logged dives, `holders` dives of any status. An id no dive holds has no entry, so a
   * caller reads `use.get(id)?.dives ?? 0`. Keyed by every string a dive's list holds, so an id
   * whose item is gone may be a key here too; nothing looks it up.
   */
  use: Map<string, GearUse>;
  /** Whether the read has answered yet — rows, or a failure (`isResolved`, db/liveQuery.ts). An
   * empty map before it has is "not counted yet", not "never used". */
  resolved: boolean;
  /**
   * Set when the dives could not be counted, and only while that failure is still what the read
   * last said (`useCurrentError`) — `GearItemListState.error`'s meaning. A failed read resolves
   * with an empty map, which reads as Holders 0 for every item, so **a caller offers *Delete
   * item* only on `resolved && error === undefined`**: "could not count" is not "never used".
   */
  error: Error | undefined;
}

/**
 * Every item's use (#58), live: log a dive with an item and every screen holding this re-counts.
 * Settings' *N dives* and the item page's *Used on N dives* and delete rule read it.
 *
 * Its own hook rather than a field on `useGearItems()`, for `useCertifications`' reason: a
 * failed count must not blank the gear list. The pipeline is `countGearUse(gearUseRowsQuery(db))`,
 * memoised on the raw rows as `useGearItems` memoises its sort — an optimisation, not a contract.
 */
export function useGearUse(): GearUseState {
  const rows = useLiveQuery(gearUseRowsQuery(db));
  const rowData = rows.data;
  const use = useMemo(() => countGearUse(rowData), [rowData]);
  // `useCurrentError`, not `rows.error`: `useLiveQuery` never clears its own.
  return { use, resolved: isResolved(rows), error: useCurrentError(rows) };
}

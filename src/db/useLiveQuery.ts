import { is, getTableName } from 'drizzle-orm';
import { SQLiteTable, type AnySQLiteSelect } from 'drizzle-orm/sqlite-core';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { readAll } from './readAll';

/** How often, at most, a live read is read again while its table keeps changing. */
export const LIVE_READ_WINDOW_MS = 100;

const UNWATCHABLE = new Error('useLiveQuery reads a select from one plain table');

type Select = Pick<AnySQLiteSelect, '_' | 'then'>;

/**
 * **Every live read in the app** (#76): the rows of a query, read again when its table changes.
 *
 * Drizzle has a hook of this name, and this one answers in its shape. The difference is how often it
 * reads. SQLite tells the app about every **row** it changes, and drizzle's hook reads the whole list
 * again for each. A catalogue download changes 8,000 rows; on a laptop, reading 3,726 sites 3,726
 * times takes 12 seconds, and a phone is slower, so the app would stand still for that long.
 *
 * So the first change is read **at once** — a dive that was just saved is on screen without a wait —
 * and what follows within `LIVE_READ_WINDOW_MS` is read together, once, at the end of that window. A
 * change is never missed: the window ends with a read whenever anything came inside it.
 *
 * Two smaller things drizzle's hook gets wrong are right here, because both are the same few lines: a
 * read that ends after a newer one does not overwrite it, and one that ends after the screen has gone
 * or moved on to another query is dropped.
 *
 * What is unchanged, and what `isResolved` and `useCurrentError` (`db/liveQuery.ts`) rest on: `data`
 * is `[]` until the first answer; `updatedAt` is set with each answer; `error` is never cleared.
 *
 * `answered` is this hook's own (#267): whether the last answer, rows or a failure, is for the deps asked **now**.
 * After they change, `data` stays the old query's until the new one answers, and the old one's own answer may still
 * come when the page has been drawn for the new deps. Only the read knows which deps it was started for.
 *
 * It reads a select from one plain table, which is what every live read here is, and says so in
 * `error` if handed anything else — it would not know which table to watch.
 *
 * **In a browser it reads in pages** (`readAll.web.ts`, #26): one read there may return at most
 * 1 MiB, and the catalogue is more.
 */
export function useLiveQuery<T extends Select>(
  query: T,
  deps: readonly unknown[] = [],
): { readonly data: Awaited<T>; readonly error: Error | undefined; readonly updatedAt: Date | undefined; readonly answered: boolean } {
  const [data, setData] = useState<unknown>([]);
  const [error, setError] = useState<Error>();
  const [updatedAt, setUpdatedAt] = useState<Date>();
  const [answeredFor, setAnsweredFor] = useState<readonly unknown[] | null>(null);

  const { table } = (query as unknown as { config: { table: unknown } }).config;
  const watched = is(table, SQLiteTable) ? getTableName(table) : null;

  useEffect(() => {
    if (watched === null) return undefined;

    let gone = false;
    let started = 0;
    let shown = 0;
    const read = () => {
      started += 1;
      const turn = started;
      /** Whether this read is still worth showing, and if so, marks it as what is shown. */
      const take = () => {
        if (gone || turn < shown) return false;
        shown = turn;
        return true;
      };
      readAll(query).then(
        (rows) => {
          if (!take()) return;
          setData(rows);
          setUpdatedAt(new Date());
          setAnsweredFor(deps);
        },
        (cause: Error) => {
          if (!take()) return;
          setError(cause);
          setAnsweredFor(deps);
        },
      );
    };

    let window: ReturnType<typeof setTimeout> | null = null;
    let changedInside = false;
    const open = () => {
      window = setTimeout(() => {
        window = null;
        if (!changedInside) return;
        changedInside = false;
        read();
        open();
      }, LIVE_READ_WINDOW_MS);
    };

    read();
    const listener = addDatabaseChangeListener(({ tableName }) => {
      if (tableName !== watched) return;
      if (window !== null) {
        changedInside = true;
        return;
      }
      read();
      open();
    });

    return () => {
      gone = true;
      listener.remove();
      if (window !== null) clearTimeout(window);
    };
    // The caller's deps, as in drizzle's hook: the query is built anew on every render, so it cannot
    // be one of them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const answered = answeredFor !== null && answeredFor.every((dep, at) => Object.is(dep, deps[at]));
  return { data: data as Awaited<T>, error: watched === null ? UNWATCHABLE : error, updatedAt, answered: watched === null || answered };
}

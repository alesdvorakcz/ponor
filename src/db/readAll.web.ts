import { roomBeingMade } from './makeRoom';
import { readInPages } from './pagedRead';
import type { readAll as nativeReadAll } from './readAll';

/** The parts of a drizzle select this reads: its config, its paging, and its synchronous run. */
interface PageableSelect {
  config: { limit?: unknown; offset?: unknown };
  limit(limit: number): unknown;
  offset(offset: number): unknown;
  all(): unknown[];
}

/**
 * **The browser's read of a whole table: in pages under its 1 MiB ceiling** (#26, `pagedRead.ts`
 * says why). Every live read goes through it, and every one-shot list: the duplicate check reads
 * the whole catalogue before a new place is saved, and the export reads every dive and profile.
 *
 * The query is a drizzle select on the synchronous expo-sqlite driver, so `all()` runs it at once.
 * Each page is the query with a `LIMIT` and an `OFFSET` set on it, and the query's own two are put
 * back afterwards, since the caller's builder is read again on the next change. A query that sets
 * its own limit already asks for a short answer, and is read as it is.
 *
 * Asynchronous on the outside, as a phone's read is: the pages are read in the next microtask, so a
 * caller sees the same order of events on both.
 */
export function readAll<T>(query: PromiseLike<T>): Promise<T> {
  const select = query as unknown as PageableSelect;
  // A select with a limit of its own already asks for a short answer: drizzle runs it, synchronously,
  // inside its `then`.
  const read: () => T | PromiseLike<T> =
    select.config.limit !== undefined
      ? () => new Promise<T>((resolve, reject) => query.then(resolve, reject))
      : () => {
          const { limit, offset } = select.config;
          try {
            return readInPages((pageLimit, pageOffset) => {
              select.limit(pageLimit);
              select.offset(pageOffset);
              return select.all();
            }) as T;
          } finally {
            select.config.limit = limit;
            select.config.offset = offset;
          }
        };
  // **Never while room is being made** (#151, the review of PR #164): the worker needs the main thread
  // for it in Safari, so a synchronous read posted then would leave the two waiting on each other for
  // 15 s. The check and the read run in one go, so no call for more room can come between them.
  const attempt = (): T | PromiseLike<T> => {
    const making = roomBeingMade();
    return making === null ? read() : making.then(attempt);
  };
  return Promise.resolve().then(attempt);
}

type Assert<T extends true> = T;

/**
 * Type-level proof that the browser's read is substitutable for the phone's — the same device
 * `WebSessionStoreMatchesNative` (cloud/sessionStore.web.ts) uses. The import above is `import
 * type`: TypeScript reads `./readAll` as the native file, and the web bundle never resolves it.
 */
export type WebReadAllMatchesNative = Assert<typeof readAll extends typeof nativeReadAll ? true : false>;

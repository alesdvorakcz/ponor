import { readInPages } from './pagedRead';
import type { readLive as nativeReadLive } from './readLive';

/** The parts of a drizzle select this reads: its config, its paging, and its synchronous run. */
interface PageableSelect {
  config: { limit?: unknown; offset?: unknown };
  limit(limit: number): unknown;
  offset(offset: number): unknown;
  all(): unknown[];
}

/**
 * **The browser's live read: in pages under its 1 MiB ceiling** (#26, `pagedRead.ts` says why).
 *
 * The query is a drizzle select on the synchronous expo-sqlite driver, so `all()` runs it at once.
 * Each page is the query with a `LIMIT` and an `OFFSET` set on it, and the query's own two are put
 * back afterwards, since the caller's builder is read again on the next change. A query that sets
 * its own limit already asks for a short answer, and is read as it is.
 *
 * Asynchronous on the outside, as a phone's read is: the pages are read in the next microtask, so a
 * caller sees the same order of events on both.
 */
export function readLive<T>(query: PromiseLike<T>): Promise<T> {
  const select = query as unknown as PageableSelect;
  if (select.config.limit !== undefined) return Promise.resolve(query);
  return Promise.resolve().then(() => {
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
  });
}

type Assert<T extends true> = T;

/**
 * Type-level proof that the browser's read is substitutable for the phone's — the same device
 * `WebSessionStoreMatchesNative` (cloud/sessionStore.web.ts) uses. The import above is `import
 * type`: TypeScript reads `./readLive` as the native file, and the web bundle never resolves it.
 */
export type WebReadLiveMatchesNative = Assert<typeof readLive extends typeof nativeReadLive ? true : false>;

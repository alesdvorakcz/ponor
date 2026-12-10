/**
 * **How a live read reads its query** (`useLiveQuery`): on a phone, the query as it is — one read,
 * however long the answer. The browser has a ceiling on how much one read may return and reads in
 * pages instead (`readLive.web.ts`, #26); Jest, like a phone, reads this file.
 */
export function readLive<T>(query: PromiseLike<T>): Promise<T> {
  return Promise.resolve(query);
}

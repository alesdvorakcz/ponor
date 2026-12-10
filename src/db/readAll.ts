/**
 * **How a select that may return a whole table is read** — every live read (`useLiveQuery`) and
 * every one-shot list (`listDives`, `listDiveSites` and the rest). On a phone, the query as it is:
 * one read, however long the answer. The browser has a ceiling on how much one read may return and
 * reads in pages instead (`readAll.web.ts`, #26); Jest, like a phone, reads this file.
 */
export function readAll<T>(query: PromiseLike<T>): Promise<T> {
  return Promise.resolve(query);
}

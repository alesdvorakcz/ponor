/**
 * **A read in pages, each small enough for the browser to hand back** (#26).
 *
 * In a browser `expo-sqlite` is wa-sqlite in a worker, and a synchronous call can return at most
 * 1 MiB (DESIGN.md §9's M1d note). The imported catalogue went past it: 3,722 sites came back as
 * 1.27 MB, the read failed, and the Map, the pickers and the Sites directory had no community place
 * to show. A phone has no such ceiling, so this is the browser's (`readLive.web.ts`).
 *
 * `readPage` reads `limit` rows from `offset`. Pages are read until one comes back short. A page
 * the browser refuses for its size is read again at half the size, and the smaller size is kept
 * for the pages after it — so a table of short rows is read in a few pages and a table of long
 * ones in more, without this file having to know how long a row is. A page of one row that is
 * still refused is a row the browser cannot return at all, and that is thrown as it came.
 *
 * **Every page is read before anything else runs**, because `readPage` is synchronous and so is
 * this: nothing can write between two pages, so the pages are one table, not a table torn by a
 * write that came between them.
 */
export function readInPages<Row>(readPage: (limit: number, offset: number) => Row[], firstPage = PAGE_ROWS): Row[] {
  const rows: Row[] = [];
  let limit = firstPage;
  for (;;) {
    let page: Row[];
    try {
      page = readPage(limit, rows.length);
    } catch (cause) {
      if (limit > 1 && overTheCeiling(cause)) {
        limit = Math.ceil(limit / 2);
        continue;
      }
      throw cause;
    }
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

/** How many rows the first page asks for: a few hundred KB of the catalogue's rows. */
export const PAGE_ROWS = 1000;

/**
 * **Whether the browser refused a result for its size.** expo-sqlite says so in a sentence and
 * nothing else (`expo-sqlite/web/WorkerChannel.ts`: *"The synchronous result is N bytes, which is
 * more than the M bytes that synchronous calls can return on web"*), so the sentence is what is read.
 */
export function overTheCeiling(cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : String(cause);
  return /synchronous result is \d+ bytes/.test(message);
}

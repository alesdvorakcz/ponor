# The catalogue sync survives the size (#76 step 3, second PR) — design

> Agreed with the owner in chat, 2026-12-02 (the approach and the design, resume included). Issue #76's
> comments are the brief. Branch `issue-76-paged-sync`.

## Why

The project holds the first load: 3,726 sites and 4,274 centres. No phone can download it. Measured on
the project and on a throwaway SQLite, 2026-12-02:

| What | Now | Limit |
|---|---|---|
| Server work for one whole download | 2.2–2.4 s | 3 s for a guest, 8 s signed in |
| A guest's download over HTTPS | 3.7–5.7 s, 0.6 MB gzipped (4.4 MB JSON) | — |
| Values bound by one SQLite statement | 100,602 sites · 85,480 centres | 32,766 |
| A mounted list re-reads itself per written row | 12 s (sites) + 15 s (centres) on a laptop | — |

The import's `updated_at` stamps are not one per table: `clock_timestamp()` differs row by row (3,725
distinct among 3,726 sites). But `iso_z` truncates to milliseconds, where up to 9 rows share one.

## Goals

- A fresh install downloads the whole catalogue, signed in and as a guest. Logging works meanwhile.
- A second pull downloads nothing again.
- A download that was interrupted continues where it stopped.
- An ordinary sync stays **one** request.

Not here: a download indicator (no screen changes), a country scope, any change to push.

## What is built

1. **A paged pull (server).** `pull_changes` and `pull_catalogue` take `page_size` and `page_after`. An
   answer holds at most `page_size` rows across all tables, in a fixed order of tables and by
   `(updated_at, id)` within one, plus `next`: an opaque position, or null when nothing is left.
   The position carries what must not change between pages: the watermark the download started from,
   the one it will end with (taken on the **first** page), the caller, and the exact stamp (microseconds)
   and id of the last row sent. A call without `page_size` answers as before, so builds up to 14 see no
   difference.
2. **Batched apply (phone).** Pulled rows are written 100 per statement, and the app gets a turn between
   statements.
3. **Resume (phone).** After each page is written, its position is stored beside the watermark. The next
   cycle asks from there. The final page stores the watermark and clears the position in one statement.
   A position the server refuses is dropped, with the watermark beside it, and the download starts over
   from nothing. A download of more than one page asks once more at its end, for what changed since it began.
4. **One re-read per burst (phone).** Live lists re-read once for many changes: at once on the first,
   then at most once per 100 ms.
5. **Server timeouts stay as they are.** A page of 500 rows is 0.15 s of server work.

## Approaches considered

- **A position across all tables (picked).** One request for an ordinary sync.
- Each table paged on its own: eight requests for every ordinary sync.
- A longer `statement_timeout`: leaves the SQLite and the frozen-screen failures.
- No resume, start over each time: simpler, but on a weak signal it may never finish. The owner picked resume.

## Rules it must keep

- The watermark is recorded only after the last page, and it is the first page's. A row that changes while
  the pages come down is newer than it, so the next pull brings it.
- A row can only move forward in the order, so no page can skip it.
- A position belongs to one caller. Another account's position is refused, or that account's older dives
  would be skipped for ever.
- `forgetLastPulledAt` and any migration that empties `sync_state` drop positions with watermarks.
- A pulled row never overwrites one this phone still owes the server (§7.2), page by page as before.

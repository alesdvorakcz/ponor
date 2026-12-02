# Paged catalogue sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fresh install downloads the imported catalogue (≈ 8,000 places), signed in and as a guest, and resumes an interrupted download.

**Architecture:** Both pull RPCs answer in pages with an opaque position. The phone loops pages, writes each in 100-row batches, stores the position after each page and the first page's watermark after the last. Live reads coalesce bursts of change events.

**Tech Stack:** Postgres (plpgsql), Drizzle + expo-sqlite, better-sqlite3 in Jest, supabase-js.

**Spec:** `docs/superpowers/specs/2026-12-02-paged-sync-design.md`

## Global Constraints

- `PULL_PAGE_SIZE = 500`, `APPLY_BATCH_ROWS = 100`, live re-read window 100 ms.
- RPC signature: `(last_pulled_at timestamptz default null, page_size integer default null, page_after text default null)`; no `page_size` = the whole answer, `next` null.
- Files 1–9 are edited in place; a signature change is `drop function if exists` + create in file 4.
- No `Date` in `src/cloud/sync.ts`; the position and the watermark are stored unread.
- Public repo: no project URLs, keys, artifact links or personal data; no attribution lines. Repo docs never say what is or is not applied.

## Review Focus

1. Another account signs in over a stored position: refused, starts from nothing (Task 1, Task 4).
2. The app is killed between two pages: the next cycle continues, nothing is skipped (Task 4).
3. A row changes, or a push commits, while pages come down: the next pull delivers it (Task 1, Task 4).
4. A diver edits a site while the download is writing it: the edit stays (Task 2).
5. A server that repeats a position, or sends no `next`: the loop ends with an error, no watermark (Task 4).

---

### Task 1: The paged RPCs, proven on Postgres

**Files:** Modify `supabase/migrations/20260902090300_sync_rpcs.sql`, `src/db/syncRpcParity.test.ts`, `src/testing/migrationSql.ts` (`parseReads`). Scratch (gitignored): `.superpowers/sdd/issue-76-paged/pgcheck/` from the kept harness.

**Interfaces — Produces:** the RPC signature above; answer `{ server_time, last_pulled_at, next, changes }`; `next` is text or null; errors: `28000` no session (signed-in pull), `22023` for `page_size < 1`, a position of another caller or an unknown table; `22P02`/`22007` for unreadable text.

- [ ] Parity tests first, red: each read is `select coalesce(jsonb_agg(<render> order by x.updated_at, x.id), '[]'::jsonb), max(x.updated_at) into v_rows, v_last from (select t.* from public.<table> as t where [t.user_id = v_uid and] (t.updated_at, t.id) > (v_at, v_id) order by t.updated_at, t.id limit v_left) as x`; every table resets `v_at`/`v_id` to the floor; `pull_catalogue`'s three blocks equal `pull_changes`'; the watermark returned is the position's when there is one; the position carries `uid` and it is compared; old signatures dropped, new ones granted.
- [ ] Write the SQL; parity green; commit.
- [ ] On throwaway Postgres (`fresh`, and `upgrade` = main's files + seed + the new *Applying* paste, twice): schema equal. Checks, each as `anon` and as `authenticated`: union of pages = unpaged answer for sizes 1, 7, 500 with ties at one stamp; a row updated between pages is delivered; a row committed late is inside the next pull; another user's position → `22023`; `page_size` 0 → `22023`; unknown table → `22023`; garbage → class 22; a guest sees no private table; old call shape answers as before.

### Task 2: Batched apply

**Files:** Create `src/db/batches.ts`, `src/db/batches.test.ts`. Modify `src/db/dirty.ts` (`applyPulledRows`), `src/db/regions.ts` (`applyPulledRegions`), `src/db/dirty.test.ts`.

**Interfaces — Produces:** `APPLY_BATCH_ROWS = 100`; `inBatches<T>(rows: readonly T[], write: (batch: readonly T[]) => Promise<string[]>): Promise<string[]>` — runs batches in order, `setTimeout(0)` between two, none after the last.

- [ ] Tests, red: 3,726 sites through `applyPulledDiveSites` land whole (today: "too many SQL variables"); no statement binds over 32,766 values for any pulled table's column count × 100; a timer fires between batches; 100 rows take one statement and no timer; a site edited locally between two batches keeps its edit; empty input writes nothing.
- [ ] Implement; green; commit.

### Task 3: The position in `sync_state`

**Files:** Modify `src/db/schema.ts`, `src/db/syncState.ts`, `src/db/syncState.test.ts`, `src/db/migrationUpgrade.test.ts`; generate `src/db/migrations/0015_*.sql`.

**Interfaces — Produces:** column `position text`; `getPullPosition(db)`, `getGuestCataloguePosition(db): Promise<string | null>`; `recordPullPosition(db, position: string | null)`, `recordGuestCataloguePosition(...)`; `recordPull`/`recordGuestCataloguePull` clear the position in the same statement.

- [ ] Tests, red: round trip byte for byte; a position is stored with no watermark and leaves the watermark null; recording the watermark clears only its own row's position; the two rows never meet; `forgetLastPulledAt` forgets positions; a blank stored position reads as none.
- [ ] Schema, migration, implement; green; commit.

### Task 4: The paged pull

**Files:** Modify `src/cloud/sync.ts`, `src/testing/fakeSyncServer.ts`, `src/cloud/sync.test.ts`, `src/cloud/syncEngine.test.ts`.

**Interfaces — Consumes:** Tasks 1–3. **Produces:** `PULL_PAGE_SIZE = 500`; `pullChanges`/`pullCatalogue` keep their signatures. `FakeSyncServer` pages as file 4 does (order, position, `uid`, 22023).

- [ ] Tests, red: 1,250 places come in three calls and each lands once; the first call's `page_after` is null, each next is the previous `next`; an ordinary pull is one call; the stored watermark is the first page's; a failure on page 2 keeps page 1's rows and position, no watermark, and the next pull asks for page 2 only; a second pull after a whole download writes nothing; a row changed between pages arrives on the next pull; a stored position refused with class 22 is dropped and the download starts over in the same pull; refused with another code it is kept; a repeated `next`, a missing `next`, a missing watermark throw and record nothing; another account's position starts over; merges are followed after the last page.
- [ ] Implement one loop shared by both pulls; green; commit.

### Task 5: One re-read per burst

**Files:** Create `src/db/useLiveQuery.ts`, `src/db/useLiveQuery.test.ts`. Modify the 14 hooks that import drizzle's, their tests' mock path, `eslint.config.js`.

**Interfaces — Produces:** `useLiveQuery(query, deps?)` with drizzle's result shape `{ data, error, updatedAt }`; `LIVE_READ_WINDOW_MS = 100`.

- [ ] Tests, red (fake listener, fake timers): the first change re-reads at once; 499 more inside 100 ms cost one more read; a change to another table costs none; unmount removes the listener and the timer; a failed read sets `error` and the next success keeps drizzle's behaviour; a deps change reads the new query and drops the old timer; a slow read that ends after a newer one does not overwrite it.
- [ ] Implement, move the imports, lint rule (`no-restricted-imports` of drizzle's hook outside this file); green; commit.

### Task 6: Docs

**Files:** `supabase/README.md` (Applying #76's second paste, the Applied log's two missing runs, the parity section), `DESIGN.md` §4.1, §5, §7, §9, §10, `scripts/catalogue/README.md` if it names the limit, stale comments that say builds cannot download.

- [ ] Write; commit.

### Task 7: Verify and hand over

- [ ] CI's exact steps locally; a fresh reviewer on the whole branch; fixes.
- [ ] Simulator: guest fresh install, signed-in fresh install (the owner signs in), second pull, killed mid-download, logging during the download. The server half must be on the project first: the owner pastes it.
- [ ] Numbers to #76 and the PR; PR "Part of #76".

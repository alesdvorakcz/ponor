# The admin area in the web app (#56) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web-only `/admin` area where the one signed-in admin decides what divers wait on, answers research's notes, edits places and manages divers — every act through the server's existing functions, behind thin admin-only wrappers.

**Architecture:** Server: one new migration file (13) with an `admins` table, a guard, `admin_*` wrappers over #54's and #57's functions, new admin writes and reads, all `security definer` and granted to `authenticated` but refusing anyone not in `admins`; file 12's summary gains a link. Client: `cloud/admin.ts` (typed RPC calls, refusal mapping), a pure URL-state module, hooks, `AdminScreen` (gate + rail + list + item, page E's layout) with panes under `src/components/admin/`, a web-only route, and a Settings section for the admin.

**Tech Stack:** Postgres 16 + PostGIS (Supabase), plpgsql; Expo SDK 58 / expo-router (typed routes) / React Native Web; supabase-js; Jest (jest-expo); the SQL harness `supabase/tests/run.sh` on a throwaway `postgis/postgis:16-3.4` container.

**Spec:** `docs/superpowers/specs/2026-12-11-admin-area-design.md` (approved 2026-12-11). Issue #56's body has the owner's decisions. The canvas board `b56` (*Work in progress*) is the visual target; its words table is the source of the copy — the generator with every string in en + cs is `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-56/canvas/gen56.py` (dict `W`).

## Global Constraints

- One branch `issue-56-admin-area`, one PR whose body says `Closes #56`. Never push or open the PR without the owner's word.
- The repo is public: no account id, no real address, no artifact link, no Supabase URL in code, tests, docs or commits. Test addresses use `example.com` / `example.net` / `example.org`.
- Never sign in or sync against the owner's project before he has pasted *Applying #56*.
- Colour is depth and nothing else (DESIGN.md §0.1): styles from `src/theme/tokens.js` token names in `src/theme/styles.ts`, never literals; the one coloured thing in the area is a site depth in its band colour.
- No server text ever reaches the screen and no `console` call (`src/cloud/auth.ts:26-41`'s rule); refusals are mapped by SQLSTATE `code` before HTTP status.
- i18n: every string in `src/i18n/en.ts` and `cs.ts` under a new top-level `admin` namespace (plus two `settings` keys); same key sets; Czech uses the app's *vy*; counts as `{{count, figure}}` with plural forms; no *online* / *connect* / *připoj-* (the sweep in `src/i18n/index.test.ts`).
- SQL files: `create or replace function public.<name>(` at line start, named arguments, `language plpgsql`, `security definer`, `set search_path = ''`, fully qualified names; `revoke all on function public.f(<types>) from public, anon, authenticated;` in the creating file; grants only `to authenticated`; no `alter table`, no block comments, no digits in dollar tags, no new view, no `do` block; column types only `uuid|text|integer|double precision|jsonb|timestamptz|geography` (no boolean); every table `created_at`/`updated_at timestamptz not null default now()`, RLS on, `revoke all on table … from anon, authenticated`.
- Server error codes: `42501` not the admin; the originals' `P0002` / `55000` / `22023` / `22001` / `42703` pass through unchanged.
- Kinds: the server says `'site'` / `'centre'`, the app's `PlaceKind` (`src/domain/placePicker.ts:57`) says `'site'` / `'center'`; only `cloud/admin.ts` translates.
- Interactive components live under `src/components/admin/` (so `src/theme/pressableParity.test.ts` reads them); every `Pressable` uses `pressedStyle`; a row that opens a page carries `RowMark kind="page"`.
- CI's exact checks before any push: `npm run typecheck && npm run lint && npm test -- --ci`, and `node --test scripts/osm/*.test.mjs scripts/research/*.test.mjs scripts/catalogue/*.test.mjs scripts/web/*.test.mjs`. SQL: `supabase/tests/run.sh fresh` for every test file and `SECTION=56 supabase/tests/run.sh upgrade supabase/tests/admin.sql` (container `ponor-pg56`, port 55456).
- The area is wide only: below `isWide` (900 px, `src/hooks/useWideLayout.ts`) it shows one sentence.

## Review Focus

1. **The session ends or changes while the area is open** (token expiry, sign-out in another tab): an act answered `42501` or `28000` shows the gate's not-the-admin / sign-in page, never a stale pane — Task 8 `AdminScreen.test.tsx` "drops to the gate when a call is refused 42501".
2. **A double press on an act** (Approve, Merge, Suspend, Apply): exactly one RPC call — Task 8 `useAdminAct.test.ts` "runs one act at a time" with `src/testing/doubleTap.ts`.
3. **The item changed elsewhere** (Studio, the creator, another tab): `55000` / `P0002` refetch and say why in the act's words; the item leaves the list when it is gone — Task 9 `PlaceReview.test.tsx` "taken back meanwhile".
4. **Odd data from the server**: a suggestion naming a field the app has no control for, `proposed`/`current` null or not an object, a 2,000-character description, a place with no position, a report whose place is gone (`name` null) — panes render without throwing — Task 6 `admin.test.ts` "parses a ragged queue row" and Task 11 `SuggestionReview.test.tsx` "shows an unknown field as raw text".
5. **Long lists**: 728 unconfirmed notes, ~200 divers, search hits — paged with *Show more* keeping the list and the open item — Task 12 `ResearchList.test.tsx` "pages with Show more" and Task 14 `DiversList.test.tsx` the same.

---

### Task 1: The admin table, the guard, and the grant lists

**Files:**
- Create: `supabase/migrations/20260902091200_admin.sql`
- Create: `supabase/tests/admin.sql`
- Modify: `supabase/tests/run.sh:40-41` (defaults `56`, `ponor-pg56`), `supabase/tests/README.md` (container line, Run lines, the "only the newest section" note), `supabase/tests/function_grants.sql:25-62`
- Modify: `src/db/schemaParity.test.ts` (`POSTGRES_ONLY_TABLES`, `CLOSED_TABLES`, `ACCOUNT_DELETION`), `src/testing/migrationSql.ts` (`UNSYNCED_TABLES`), `src/db/functionGrantsParity.test.ts` (new `ADMIN_CALLABLE` list, `caller_is_admin` on `DIVER_CALLABLE`)

**Interfaces:**
- Produces: table `public.admins (user_id uuid primary key references auth.users (id) on delete cascade, created_at, updated_at)`; `public.require_admin() returns void` (raises `42501` `'admin only'` unless `auth.uid()` is in `admins`; granted to nobody); `public.caller_is_admin() returns boolean` (granted to `authenticated`). `ADMIN_CALLABLE` (TS) and `test.admin_calls()` (SQL) are the lists every later server task appends to.

- [ ] **Step 1: Start the throwaway database** — `docker run -d --name ponor-pg56 -p 55456:5432 -e POSTGRES_PASSWORD=pg postgis/postgis:16-3.4`; run `npm ci` in the worktree.
- [ ] **Step 2: Write the failing SQL cases** in `supabase/tests/admin.sql` (shape of `supabase/tests/moderation.sql:1-30`: own `test` schema, `as_user`/`as_guest`/`as_owner`, `\echo case:` per `do` block):
  - `case: a diver is not the admin` — as a diver, `public.caller_is_admin()` is false; `perform public.require_admin()` raises `42501`.
  - `case: the admin is the admin` — after `insert into public.admins (user_id) values (<a test user>)`, as that user `caller_is_admin()` is true and `require_admin()` returns.
  - `case: a guest cannot ask` — as anon, calling `caller_is_admin()` raises `42501` (no EXECUTE).
  - `case: deleting the admin's account removes the row` — `delete from auth.users` cascades.
  - `case: admins is closed` — as a diver, `select from public.admins` is refused `42501`.
- [ ] **Step 3: Run** `supabase/tests/run.sh fresh supabase/tests/admin.sql` — Expected: FAIL (`function public.caller_is_admin() does not exist`).
- [ ] **Step 4: Write file 13's first part**: the header comment (what the file is, why the admin is a table filled in Studio and never in a file), the table, RLS + revoke, the two functions, their revokes, `grant execute on function public.caller_is_admin() to authenticated;`.
- [ ] **Step 5: Run** the SQL case file — Expected: `PASS`.
- [ ] **Step 6: Register the table and lists**: `admins` in `POSTGRES_ONLY_TABLES` and `CLOSED_TABLES` (reason: "#56: who the admin is, one row per admin account, written in Studio by the owner; read only by `require_admin` and `caller_is_admin` as their owner") and `ACCOUNT_DELETION['admins.user_id'] = { action: 'cascade', … }`; `UNSYNCED_TABLES.admins`; `ADMIN_CALLABLE: string[] = []` in `functionGrantsParity.test.ts` with a docblock, grants to `authenticated` = guest + diver + admin lists; `test.admin_calls()` in `function_grants.sql`, the "every function" loop accepting it for `authenticated`, and the two counts recomputed (`57` + what file 13 creates; `31` + listed).
- [ ] **Step 7: Run** `npx jest src/db --ci` and `supabase/tests/run.sh fresh supabase/tests/function_grants.sql` — Expected: all pass.
- [ ] **Step 8: Commit** — `git commit -m "Admin area (#56): who the admin is, on the server"`

### Task 2: The wrappers over #54's and #57's functions

**Files:**
- Modify: `supabase/migrations/20260902091200_admin.sql`, `supabase/tests/admin.sql`, `src/db/functionGrantsParity.test.ts` (`ADMIN_CALLABLE`), `supabase/tests/function_grants.sql`

**Interfaces:**
- Consumes: `public.require_admin()` (Task 1).
- Produces (each `security definer`, `perform public.require_admin();` first, granted to `authenticated`):
  `admin_approve_place(p_kind text, p_id uuid) returns void` · `admin_reject_place(p_kind text, p_id uuid, p_note text default null) returns void` · `admin_merge_place(p_kind text, p_id uuid, p_into uuid) returns integer` · `admin_apply_place_edit(p_kind text, p_edit_id uuid, p_fields jsonb default null) returns void` · `admin_reject_place_edit(p_kind text, p_edit_id uuid) returns void` · `admin_edit_place(p_kind text, p_id uuid, p_fields jsonb, p_close_note uuid default null) returns void` · `admin_hide_place(p_kind text, p_id uuid, p_close_note uuid default null) returns void` · `admin_unhide_place(p_kind text, p_id uuid) returns void` · `admin_close_report(p_id uuid, p_outcome text) returns void` · `admin_suspend_diver(p_user uuid, p_note text default null) returns jsonb` · `admin_reinstate_diver(p_user uuid) returns void`.

- [ ] **Step 0: Make the parity exception** in `src/db/siteResearchParity.test.ts` ("reads the server-only tables from no function at all"): besides `erase_place`, it allows every function of `20260902091200_admin.sql` whose name starts `admin_`, asserting each is on `ADMIN_CALLABLE` and calls `public.require_admin()` first; its comment says why (#56: research's tables were made for the admin, and only the admin reaches them). Add the file to this task's **Files**.
- [ ] **Step 1: Write the failing SQL cases**:
  - `case: every admin function refuses a diver and a guest` — loop over `test.admin_calls()` by `pg_proc` oid: as a diver, calling each with nulls raises `42501` before anything else; as anon, `has_function_privilege` is false.
  - `case: approve through the wrapper equals approve as the owner` — two pending sites; one approved by `as_owner()` + `approve_place`, one by the admin + `admin_approve_place`; the rows' `status`, `approved_via`, `updated_at is not null` match.
  - `case: codes pass through` — `admin_approve_place('site', <unknown>)` → `P0002`; on a public site → `55000`; `admin_reject_place` with a 501-character note → `22001`; `admin_edit_place` with key `'nope'` → `42703`.
  - `case: the merge takes earlier merges along` — sites A (public), B (public), C merged into B; `admin_merge_place('site', B, A)` returns `1`; C's `merged_into = A`, B's `merged_into = A`, a dive on B now has `site_id = A` and its `site_name` unchanged.
  - `case: p_close_note closes one note, and a wrong note rolls back` — a public site with two open review notes; `admin_edit_place(…, note1)` closes note1 (`status = 'resolved'`), note2 stays open; with a note of another site → `55000` and the place's name unchanged.
  - `case: hide closes its note` — `admin_hide_place('site', id, note)` → site `hidden`, note `resolved`.
- [ ] **Step 2: Run** — Expected: FAIL (functions missing).
- [ ] **Step 3: Implement the eleven wrappers.** `admin_merge_place`: under `require_admin`, for each live place of the same kind with `merged_into = p_id`, `perform public.merge_place(p_kind, that.id, p_into)`, count them, then `perform public.merge_place(p_kind, p_id, p_into)`, return the count. The `p_close_note` pair: after the original succeeds, `update public.dive_site_review_notes as n set status = 'resolved', updated_at = now() where n.id = p_close_note and n.site_id = p_id and n.status = 'open'`; if no row (or `p_kind` is `centre`), raise `55000` so the whole call rolls back.
- [ ] **Step 4: Append the eleven names** to `ADMIN_CALLABLE` and `test.admin_calls()`; recompute the counts.
- [ ] **Step 5: Run** `supabase/tests/run.sh fresh supabase/tests/admin.sql`, `…/function_grants.sql`, `…/review.sql`, `…/moderation.sql` and `npx jest src/db --ci` — Expected: all pass.
- [ ] **Step 6: Commit** — `git commit -m "Admin area (#56): admin_* wrappers over the review and moderation functions"`

### Task 3: The admin's new writes, and research's tables opened to the admin alone

**Files:**
- Modify: `supabase/migrations/20260902091200_admin.sql`, `supabase/tests/admin.sql`, `src/db/functionGrantsParity.test.ts`, `supabase/tests/function_grants.sql`

**Interfaces:**
- Produces: `admin_close_review_note(p_id uuid) returns void` (open → `resolved`; `P0002`, `55000`) · `admin_set_trust(p_user uuid, p_trust text) returns void` (`null`/`always`/`never`, else `22023`; unknown account `P0002`; upserts `contributors`) · `admin_set_diver_note(p_user uuid, p_note text) returns void` (trimmed; blank → null; > 1,000 → `22001`) · `admin_set_trusted_after(p_count integer) returns void` (1–100 else `22023`; updates the lowest `review_settings` row or inserts `id = 1`) · `admin_mark_research(p_site uuid) returns void` / `admin_unmark_research(p_site uuid) returns void` (an open `dive_site_review_notes` row `kind = 'research'`, `note = 'Research first'`, no research stamps; marking a site neither `pending` nor public is `55000`; a second mark is a no-op; unmark resolves the open mark, none open = no-op).

- [ ] **Step 1: Write the failing SQL cases**: close a note twice (`55000` second time); trust `'sometimes'` → `22023`, `'always'` makes `is_trusted` true with no approvals, `null` returns it to the count; note of 1,001 characters → `22001`, `'  '` stores null; threshold `0` → `22023`, `5` read by `is_trusted`; mark a private site → `55000`, mark twice → one open `research` note, unmark → `resolved`; an import-style rerun (`delete … where research_version is not null and status = 'open'`) leaves the mark.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement the six functions**; append them to both lists; recompute counts.
- [ ] **Step 4: Run** the SQL files and `npx jest src/db --ci` — Expected: pass.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): trust, notes, threshold and research marks for the admin"`

### Task 4: The admin's reads

**Files:**
- Modify: `supabase/migrations/20260902091200_admin.sql`, `supabase/tests/admin.sql`, the two grant lists

**Interfaces** (all `returns jsonb`, guarded, granted to `authenticated`; keys snake_case exactly as below — Task 6 maps them):
- `admin_queue()` → array, oldest first (`created_at`, then `item`), of `review_queue`'s columns (`item, kind, place_id, edit_id, name, diver, approvals, rejected_at, rejection_note, nearby, origin, note, proposed, current, created_at, reason, flagged`) plus `diver_email`, `latitude`, `longitude` (the place's), `research_requested_at` (a site in review's open mark, else null), `place_status` (for suggestions and reports, the place's status or null when gone); each `nearby` entry gains `latitude`, `longitude`.
- `admin_research_notes(p_kind text default null, p_country text default null, p_limit integer default 50, p_offset integer default 0)` → `{ total, by_kind: {name, position, conflict, unconfirmed}, by_country: [{country, n}], items: [{id, kind, note, researched_at, site_id, name, country, latitude, longitude}] }` — open notes on sites with `status = 'active'`, `approved_at is not null`, `deleted_at is null`; `kind` is the note's kind for `name`/`position`/`conflict`, and `unconfirmed` for an `identity` note on a site whose `research = 'unclear'`; nothing else is listed. Ordered name · position · conflict · unconfirmed, then `created_at`, then `id`.
- `admin_place(p_kind text, p_id uuid)` → `{ kind, id, fields (sync_site(row)), status, merged_into, merged_into_name, approved_at, approved_via, rejected_at, rejection_note, created_by, creator_email, created_at, dives, open_suggestions, open_reports, nearby, merged_here: [{id, name}], notes: [{id, kind, note, researched_at}] (open, sites only), facts: [{field, value, source, evidence_check, scope, published}] (sites only), research_requested_at }`; `private` or deleted → `P0002`.
- `admin_search_places(p_query text, p_kind text default null, p_statuses text[] default null, p_limit integer default 50)` → `[{kind, id, name, status, country, latitude, longitude, dives, creator_email, merged_into_name}]` over `active`/`pending`/`hidden`/`merged` (never `private`, never deleted), names and other names folded with `public.name_fold`; `p_statuses` null = all four.
- `admin_divers(p_filter text default 'all', p_query text default null, p_limit integer default 50, p_offset integer default 0)` → `{ total, trusted, suspended, threshold, items: [Diver] }`; `admin_diver(p_user uuid)` → `Diver` (`P0002` unknown). `Diver` = `{user_id, email, created_at, approved, in_review, not_added, suggestions, suggestions_applied, suggestions_open, reports, trust, trusted, suspended_at, note}`. Filters `all` · `contributed` · `trusted` · `suspended` (else `22023`); `p_query` matches the address; ordered by address.

- [ ] **Step 1: Write the failing SQL cases** (seed: three divers with `@example.com` addresses, sites in each state, a centre, suggestions of all three origins, a report on a hidden site, review notes of every kind on verified and unclear sites):
  - `admin_queue` lists the pending site, the suggestion and the open report, oldest first, with `diver_email` and nearby positions; a diver calling it gets `42501`.
  - `admin_research_notes` counts `{name:1, position:1, conflict:1, unconfirmed:1}`: the identity note on the verified site and the `research` mark are absent; `p_kind => 'unconfirmed'` returns the unclear site's identity note; `p_country` narrows; `p_limit`/`p_offset` page.
  - `admin_place` on a private site → `P0002`; on a public site with two dives from two divers → `dives = 2`, `facts`/`notes` present; `merged_here` lists the merged place.
  - `admin_search_places('stonc')` finds `Stončica` (folded), never the private one.
  - `admin_divers('trusted')` lists the `always` diver; `email` appears in no answer a non-admin can get (every read refuses `42501`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement the six reads**; check `explain` on `admin_queue` and `admin_research_notes` on the seed is index-led where the catalogue is large (`dive_site_review_notes_site_id_idx`, `dives` by `site_id` — add `create index if not exists` in file 13 only if a read scans `dives` whole).
- [ ] **Step 4: Append the names**; recompute counts; run the SQL files and `npx jest src/db --ci` — Expected: pass.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): what the admin reads"`

### Task 5: The summary's link, and *Applying #56*

**Files:**
- Modify: `supabase/migrations/20260902091100_moderation.sql:846`, `supabase/tests/moderation.sql:1201,1216` (and any fragment assertion that names the line), `supabase/README.md` (intro list, the files table, the order notes, a new `### Applying #56 to a project that already has files 1–12` after #57's, #60's function-list check updated)

**Interfaces:**
- Produces: `admin_summary()`'s last line `Open them at https://ponor.app/admin`; the README section the harness's `SECTION=56` upgrade pastes.

- [ ] **Step 1: Change the two exact-text tests** to expect the new last line; run `supabase/tests/run.sh fresh supabase/tests/moderation.sql` — Expected: FAIL.
- [ ] **Step 2: Change file 12's line**; run again — Expected: PASS.
- [ ] **Step 3: Write *Applying #56*** in the shape of *Applying #57* (`supabase/README.md:1441-1589`): what changes; one ```sql block `begin;` / `-- the whole of migrations/20260902091100_moderation.sql (file 12)` / `-- the whole of migrations/20260902091200_admin.sql (file 13)` / `commit;`; then a second block `begin; insert into public.admins (user_id) select id from auth.users where email = '<your sign-in address>' on conflict do nothing; commit;` with the sentence that the address is typed in Studio and never saved anywhere; checks afterwards as `select …; -- expected: …` blocks: `select count(*) from public.admins` (1), the admin-callable set (`has_function_privilege('authenticated', …)` over `admin_%` = the list), anon has EXECUTE on no `admin_%` function, and `select public.admin_summary() ->> 'text'` ends with the link (or is null when nothing waits); the proof line ("Proven on a throwaway Postgres 16 + PostGIS 3.4 …"). Add `seed_upgrade_56.sql` only if the upgrade's partial-check needs a row.
- [ ] **Step 4: Run** `SECTION=56 supabase/tests/run.sh upgrade supabase/tests/admin.sql` — Expected: `PASS` (pasted twice, no change the second time; upgrade state equals fresh).
- [ ] **Step 5: Run every fresh SQL file** (`own_versions`, `review`, `function_grants`, `moderation`, `admin`) — Expected: all `PASS`.
- [ ] **Step 6: Commit** — `git commit -m "Admin area (#56): the summary links to it, and Applying #56"`

### Task 6: `cloud/admin.ts` — the calls, the shapes, the refusals

**Files:**
- Create: `src/cloud/admin.ts`, `src/cloud/admin.test.ts`

**Interfaces:**
- Consumes: the server functions of Tasks 1–4 (names exactly as there).
- Produces:
  - `export const ADMIN_RPC` — an object of every server name (`isAdmin: 'caller_is_admin'`, `queue: 'admin_queue'`, … one per function).
  - `export type AdminRefusal = 'notAdmin' | 'signedOut' | 'gone' | 'changed' | 'invalid' | 'unreachable'`; `export class AdminCallError extends Error { readonly refusal: AdminRefusal }` (message `"<rpc>: the server refused the call"`, `cause` = the error); `export function refusalOf(error: unknown): AdminRefusal` — by `code`: `42501` notAdmin, `28000` signedOut, `P0002` gone, `55000` changed, `22023`/`22001`/`42703`/`22P02` invalid, `PGRST202` and anything without a SQLSTATE (fetch failure, 5xx) unreachable.
  - Types (camelCase): `QueueItem`, `NearbyPlace`, `ResearchPage` / `ResearchNote` (`kind: 'name' | 'position' | 'conflict' | 'unconfirmed'`), `AdminPlace`, `PlaceHit`, `DiverPage` / `Diver`, `SuspendResult` — fields as Task 4's keys, `kind` as `PlaceKind` (`'centre'` → `'center'`), positions as `MapPoint | null`.
  - Calls, each `(client: SupabaseClient, …)`: `isAdmin(): Promise<boolean>` · `fetchQueue(): Promise<QueueItem[]>` · `fetchResearchNotes({kind, country, limit, offset}): Promise<ResearchPage>` · `fetchPlace(kind, id): Promise<AdminPlace>` · `searchPlaces({query, kind, statuses, limit}): Promise<PlaceHit[]>` · `fetchDivers({filter, query, limit, offset}): Promise<DiverPage>` · `fetchDiver(userId): Promise<Diver>` · `approvePlace(kind, id)` · `rejectPlace(kind, id, note: string | null)` · `mergePlace(kind, id, into): Promise<number>` · `applyEdit(kind, editId, fields: Record<string, unknown> | null)` · `rejectEdit(kind, editId)` · `editPlace(kind, id, fields, closeNote?: string)` · `hidePlace(kind, id, closeNote?: string)` · `unhidePlace(kind, id)` · `closeReport(id, outcome: 'acted' | 'dismissed')` · `suspendDiver(userId, note: string | null): Promise<SuspendResult>` · `reinstateDiver(userId)` · `closeResearchNote(id)` · `setTrust(userId, trust: 'always' | 'never' | null)` · `setDiverNote(userId, note)` · `setTrustedAfter(count)` · `markResearch(siteId)` · `unmarkResearch(siteId)`. Every call throws `AdminCallError` on any failure; parsing is defensive (Review Focus 4): a non-object `proposed`/`current` → `null`, a missing number → `0`, unknown keys ignored.

- [ ] **Step 1: Write the failing tests** with a scripted stub client (`src/cloud/reports.test.ts:28-39` pattern):
  - `it.each([['42501','notAdmin'],['28000','signedOut'],['P0002','gone'],['55000','changed'],['22023','invalid'],['22001','invalid'],['42703','invalid'],['PGRST202','unreachable']])('maps %s to %s')`, plus a thrown `Network request failed` → `unreachable`, plus an error with `code: '55000'` and `status: 500` → `changed`.
  - `sends the server's kind word` — `approvePlace(client, 'center', id)` calls `admin_approve_place` with `{ p_kind: 'centre', p_id: id }`.
  - `parses a ragged queue row` — a row with `proposed: 'x'`, `nearby: null`, `name: null` parses to `proposed: null`, `nearby: []`, `name: null`.
  - `never puts the server's text in the error` — `error.message` does not contain the server's `message`.
- [ ] **Step 2: Run** `npx jest src/cloud/admin.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**; **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): the admin's calls in the app"`

### Task 7: A place in review on the map

**Files:**
- Modify: `src/components/mapMarks.tsx:79-100` (and the code that draws `community` / `centers` marks), `src/theme/styles.ts` (two styles), the marks' existing test file (`src/components/DiveMap.test.tsx` or the one that renders marks)

**Interfaces:**
- Produces: `MapMark` members `{ kind: 'community'; inReview?: boolean }` and `{ kind: 'centers'; dived?: boolean; inReview?: boolean }`; an `inReview` mark draws hollow (`bg` fill) with a dashed `fg` border, the dot's and the square's own sizes (`MAP_DOT`, `MAP_SQUARE`). `MAP_MARK_KINDS` is unchanged.

- [ ] **Step 1: Write the failing test** — `draws a place in review hollow and dashed` for both kinds (style has `borderStyle: 'dashed'` and the `bg` token fill), and `MAP_MARK_KINDS` still equals `['mine', 'community', 'centers']`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (styles `mapDotInReview`, `mapSquareInReview`). **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): a place in review draws hollow on the map"`

### Task 8: The area's shell — route, gate, rail, URL, hooks, words, Settings

**Files:**
- Create: `src/app/admin.tsx` (`<Redirect href="/" />`, with a comment that the phone has no admin area), `src/app/admin.web.tsx` (renders `AdminScreen`), `src/screens/AdminScreen.tsx` + `.test.tsx`, `src/components/admin/AdminRail.tsx`, `src/components/admin/AdminDialog.tsx`, `src/components/admin/AdminLine.tsx` (the one-line state message), `src/domain/adminRoute.ts` + `.test.ts`, `src/hooks/useAdminQuery.ts`, `src/hooks/useAdminAct.ts` + `.test.ts`, `src/hooks/useIsAdmin.ts`, `src/platform/adminArea.ts` (`export const ADMIN_AREA = false`) and `adminArea.web.ts` (`true`)
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts` (new `admin` namespace: `rail.*`, `gate.*`, `refusal.*`, `dialog.*`; `settings.adminSection`, `settings.openAdmin`), `src/theme/styles.ts` (`adminScreen`, `adminRail` width `ADMIN_RAIL_WIDTH = 220` as a new exported constant, `adminRailRow`, `adminRailRowSelected`, `adminList` = the existing `wideListColumn`, `adminItem`, `adminActionBar`, `adminDialogScrim`, `adminDialog`, `adminPill`), `src/screens/SettingsScreen.tsx` (+ test)

**Interfaces:**
- Consumes: `cloud/admin.ts` (Task 6).
- Produces:
  - `type AdminView = 'waiting' | 'research' | 'places' | 'divers'`; `type AdminItemRef = { kind: 'place' | 'suggestion' | 'report'; placeKind: PlaceKind; id: string } | { kind: 'note'; id: string } | { kind: 'diver'; id: string } | { kind: 'place-page'; placeKind: PlaceKind; id: string }`; `parseAdminParams(params: { view?: string | string[]; item?: string | string[] }): { view: AdminView; item: AdminItemRef | null }` and `adminParams(view: AdminView, item: AdminItemRef | null): { view: string; item?: string }` — item strings `place:site:<id>`, `suggestion:center:<id>`, `report:site:<id>`, `note:<id>`, `diver:<id>`, `page:site:<id>`; anything unreadable → `waiting` / `null`.
  - `useAdminQuery<T>(load: (client: SupabaseClient) => Promise<T>, deps: readonly unknown[]): { state: 'loading' | 'ready' | 'failed'; data: T | null; refusal: AdminRefusal | null; reload(): void }`.
  - `useAdminAct(): { run(act: (client: SupabaseClient) => Promise<unknown>): Promise<boolean>; busy: boolean; refusal: AdminRefusal | null }` — one act at a time (a second `run` while busy returns `false` without calling).
  - `useIsAdmin(): boolean` — asks `isAdmin` once per signed-in session when `ADMIN_AREA` and `cloud.configured`; any failure → `false`. Settings draws its *Admin* section right after *Account*, one row with the page mark.
  - `AdminScreen` renders, by gate state: loading; signed out (`admin.gate.signedOut` + *Sign in* → `/account`); not the admin (`admin.gate.notAdmin` *This page is for Ponor’s admin.* + `admin.gate.notAdminText` + *Back to your logbook* → `/`); unreachable (`admin.refusal.unreachable` + *Try again*); narrow (`admin.gate.narrow`); the admin → rail + list slot + item slot, driven by `parseAdminParams(useLocalSearchParams())`, changed with `router.setParams(adminParams(…))`. Any act or read refused `notAdmin` / `signedOut` sends the screen back to the gate.
  - `AdminDialog` props `{ title: string; text: string; children?: ReactNode; confirm: string; onConfirm(): void; onCancel(): void; busy: boolean }`.

- [ ] **Step 1: Write the failing tests**:
  - `adminRoute.test.ts`: round-trips every item kind; `parseAdminParams({ view: 'nope', item: 'x' })` → `{ view: 'waiting', item: null }`; `center` survives the round trip.
  - `useAdminAct.test.ts`: `runs one act at a time` (doubleTap on a button calling `run` → one call), `keeps the refusal of a failed act`.
  - `AdminScreen.test.tsx` (mock `../cloud/supabase` and `../cloud/useAuthSession` as `SettingsScreen.test.tsx:207-211` / `ReportScreen.test.tsx:19` do; mock `useWideLayout`): signed out shows *Sign in*; `isAdmin` false shows the not-the-admin page; `isAdmin` rejecting `unreachable` shows *Try again* and retries; narrow shows the sentence; the admin sees the rail with *Waiting* selected; `drops to the gate when a call is refused 42501` (Review Focus 1); rail press sets `view`. Both languages for the gate texts.
  - `SettingsScreen.test.tsx`: with `ADMIN_AREA` mocked `true` and `isAdmin` true, the *Admin* section and its row (page mark) appear and push `/admin`; with `ADMIN_AREA` false or `isAdmin` false, they do not.
- [ ] **Step 2: Run** `npx jest src/screens/AdminScreen.test.tsx src/domain/adminRoute.test.ts src/hooks/useAdminAct.test.ts src/screens/SettingsScreen.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** (words from the board's table — `W` keys `admin`, `back`, `waiting`, `research`, `places`, `divers`, `na_title`, `na_text`, `off_t`, `tryagain`, `admin_section`, `admin_row` — and new gate sentences in the same voice).
- [ ] **Step 4: Run** the four plus `npx jest src/i18n src/theme --ci` — Expected: PASS.
- [ ] **Step 5: Run** `npx expo customize tsconfig.json && npm run typecheck` — Expected: 0 errors (typed routes know `/admin`).
- [ ] **Step 6: Commit** — `git commit -m "Admin area (#56): the page, who may open it, and the way in from Settings"`

### Task 9: *Waiting* and a place in review

**Files:**
- Create: `src/components/admin/WaitingList.tsx` + test, `src/components/admin/PlaceReview.tsx` + test, `src/components/admin/AdminMap.tsx` (the map card: `DiveMap` with this place as `pin`, nearby as `community`/`centers` marks with `inReview`, region fitted to them), `src/components/admin/MergeChooser.tsx` + test, `src/components/admin/AdminRows.tsx` (field rows, cluster label, pill, kicker)
- Modify: `src/screens/AdminScreen.tsx` (mount them), `en.ts`/`cs.ts` (`admin.waiting.*`, `admin.place.*`, `admin.merge.*`)

**Interfaces:**
- Consumes: `fetchQueue`, `fetchPlace`, `searchPlaces`, `approvePlace`, `rejectPlace`, `mergePlace`, `markResearch`, `unmarkResearch` (Task 6); `useAdminQuery`, `useAdminAct`, `AdminDialog`, `AdminLine` (Task 8); the `inReview` mark (Task 7).
- Produces: `WaitingList({ items: QueueItem[]; filter: 'all' | 'places' | 'suggestions' | 'reports'; onFilter; selected: AdminItemRef | null; onSelect })` (chips with counts; rows: kicker *New site · 3 days*, name, `diverEmail` or *OpenStreetMap*, pills *Listed word* / *Not added before* / *Late edit* / *OpenStreetMap import* / *Marked for research* / the report reason); `MergeChooser({ kind; placeId; nearby: NearbyPlace[]; onMerged(count: number): void; onCancel })` — reused by Task 13.

- [ ] **Step 1: Write the failing tests**: `WaitingList` orders oldest first and filters by chip with the right counts; `PlaceReview` shows the creator's address and record, nearby with state and distance, the place's fields, a past rejection's note; *Approve* calls `approvePlace` then reloads the queue; *Reject…* opens the dialog, counts the note to 500 and sends `null` for a blank note; `taken back meanwhile` — `approvePlace` refused `changed`, the refetched place is `private`, the line reads the board's *Not approved: its creator took it back before you did…* and the item leaves the list (Review Focus 3); *Research first* ↔ *Unmark* for a site, absent for a centre; `MergeChooser` lists only public places as pickable, a place in review greyed with *approve it first*, searches with `searchPlaces({ statuses: ['active'] })`, and its dialog names the count of earlier merges going along.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): Waiting, and a new place in review"`

### Task 10: The place editor and placing a pin

**Files:**
- Create: `src/components/admin/PlaceEditor.tsx` + test, `src/components/admin/PlacingPane.tsx` + test

**Interfaces:**
- Consumes: `SUGGESTIBLE_WIRE_NAMES`, `placeFieldKey`, `fieldsUnlike` (`src/domain/suggestion.ts`); `FormField`, `OptionChips`, `TokenChips` (as `NewPlaceScreen.tsx` uses them for each field); `DiveMap` (`src/components/DiveMap.tsx`).
- Produces: `PlaceEditor({ kind: PlaceKind; values: Record<string, unknown> /* wire names, as sync_site renders */; onSave(changed: Record<string, unknown>): void; onCancel(): void; saveLabel: string; busy: boolean; line?: string })` — one control per suggestible field; country a text field with its name beside it (the browser cannot derive it); position shown as coordinates with *Move the pin* opening `PlacingPane`; only changed wire keys are passed to `onSave` (and never `country` unless the admin changed it). `PlacingPane({ point: MapPoint; nearby: MapMark[]; onUse(point: MapPoint): void; onCancel(): void })` — `DiveMap` with a fixed centred pin, `onRegionSettled` → a coordinate readout, *Use this position*.

- [ ] **Step 1: Write the failing tests**: editing only the description sends `{ description }`; moving the pin sends `{ latitude, longitude }` and no `country`; clearing a field sends it as `null`; a field the app has no control for (an unknown wire name in `values`) is shown as raw text and not sent; `PlacingPane` uses the settled centre.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): editing a place and placing its pin in the browser"`

### Task 11: A suggestion, and a report

**Files:**
- Create: `src/components/admin/SuggestionReview.tsx` + test, `src/components/admin/ReportReview.tsx` + test
- Modify: `src/screens/AdminScreen.tsx`, `en.ts`/`cs.ts` (`admin.suggestion.*`, `admin.report.*`)

**Interfaces:**
- Consumes: `applyEdit`, `rejectEdit`, `editPlace`, `hidePlace`, `closeReport`, `fetchPlace` (Task 6); `PlaceEditor` (Task 10); `AdminDialog`, `useAdminAct` (Task 8).
- Produces: panes mounted for `suggestion:` and `report:` items.

- [ ] **Step 1: Write the failing tests**: *Field · Now · Suggested* rows only for the suggestion's keys, values formatted as the app formats them; `shows an unknown field as raw text` (Review Focus 4); the kicker names each origin (null → *from a diver*, `late edit` → *late edit by its creator* + the board's line, `import` → *from the OpenStreetMap import* + its line, no diver); *Apply* calls `applyEdit(kind, editId, null)`; *Change, then apply* seeds `PlaceEditor` with the suggestion's values and sends the admin's as `fields`; *Reject* calls `rejectEdit`. Report: reason, note, reporter, the place's fields; *Clean the text* → `PlaceEditor` → `editPlace` then `closeReport(id, 'acted')`; *Hide…* dialog text includes *does not erase*, confirm → `hidePlace` (the report closes server-side); *Dismiss* → `closeReport(id, 'dismissed')`; a report whose `placeStatus` is `hidden`/`merged` or null shows only *Close as done*.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): suggestions and reports"`

### Task 12: Research

**Files:**
- Create: `src/components/admin/ResearchList.tsx` + test, `src/components/admin/ResearchNote.tsx` + test
- Modify: `src/screens/AdminScreen.tsx`, `en.ts`/`cs.ts` (`admin.research.*`)

**Interfaces:**
- Consumes: `fetchResearchNotes`, `fetchPlace`, `editPlace` (with `closeNote`), `hidePlace` (with `closeNote`), `closeResearchNote` (Task 6); `PlaceEditor`, `PlacingPane` (Task 10); `countryName` from `src/i18n/countryNames.ts` for the country picker's labels.
- Produces: the *Research* view.

- [ ] **Step 1: Write the failing tests**: chips *Names · Positions · Conflicts · Unconfirmed* with `by_kind` counts in that order; the country picker lists `by_country` and narrows; `pages with Show more` — `offset` grows by `limit`, the list keeps its rows and the open note (Review Focus 5); a note pane shows the note, the site's other open notes (each with *Close*), the identity note as context, facts with source and *quote found*; *Move the pin* → `PlacingPane` → `editPlace(…, { latitude, longitude }, noteId)`; *Edit* saves with `closeNote`; *Hide…* → `hidePlace(…, noteId)`; *Close the note* → `closeResearchNote`; an unconfirmed note reads *It is real · close the note* · *Hide…* · *Edit*; after any of them the note leaves the list.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): research's notes"`

### Task 13: Places

**Files:**
- Create: `src/components/admin/PlacesList.tsx` + test, `src/components/admin/PlacePage.tsx` + test
- Modify: `src/screens/AdminScreen.tsx`, `en.ts`/`cs.ts` (`admin.places.*`)

**Interfaces:**
- Consumes: `searchPlaces`, `fetchPlace`, `editPlace`, `hidePlace`, `unhidePlace` (Task 6); `PlaceEditor` (Task 10); `MergeChooser` (Task 9).

- [ ] **Step 1: Write the failing tests**: search box + *Sites/Centres* + status chips call `searchPlaces` with the right `kind`/`statuses`; a public place shows facts, map, *14 dives point here*-style counts, how and when approved, by whom; *Edit* → `PlaceEditor` → `editPlace`; *Merge into…* → `MergeChooser`; *Hide…* → dialog → `hidePlace`; a hidden place offers *Unhide* · *Edit* and its line; a merged place shows its line and *Open <survivor>* which sets `item` to the survivor's page; an empty search says so.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): finding and editing any place"`

### Task 14: Divers

**Files:**
- Create: `src/components/admin/DiversList.tsx` + test, `src/components/admin/DiverPage.tsx` + test
- Modify: `src/screens/AdminScreen.tsx`, `en.ts`/`cs.ts` (`admin.divers.*`)

**Interfaces:**
- Consumes: `fetchDivers`, `fetchDiver`, `setTrust`, `setDiverNote`, `setTrustedAfter`, `suspendDiver`, `reinstateDiver` (Task 6).

- [ ] **Step 1: Write the failing tests**: the header's stepper calls `setTrustedAfter` (never below 1 or above 100); chips *All · Contributed · Trusted · Suspended* call `fetchDivers` with the filter; `pages with Show more`; a diver page shows the record rows, trust chips (*By count · 2 of 3* selected for `trust: null`), *Always* → `setTrust(id, 'always')`, *By count* → `null`; the note saves on blur through `setDiverNote` and only when changed; *Suspend…* dialog text states the counts it will close and sends the optional note; the result line shows `suspendDiver`'s counts; a suspended diver shows *Reinstate* and its line; a queue row's diver address opens `diver:<id>`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): divers, trust and suspension"`

### Task 15: DESIGN.md, the full checks, and the browser

**Files:**
- Modify: `DESIGN.md` (§0.6 the admin layout; §5 *Admin in v1 is Supabase Studio* rewritten: who the admin is, the wrappers, research's tables reached by the admin alone, the summary link; §5's RPC list; §9 #56 built; §10 one entry per call in the spec's *DESIGN.md* paragraph), `supabase/README.md` (the parity-checks section names `ADMIN_CALLABLE` and the research exception)

- [ ] **Step 1: Write DESIGN.md's changes**; grep the docs for claims the PR made false (`granted to nobody`, `until #56`, `Studio until`, `in Studio's SQL editor`) and correct each.
- [ ] **Step 2: Run CI's exact checks** — `npm run typecheck && npm run lint && npm test -- --ci` and the `node --test` line — Expected: all green.
- [ ] **Step 3: Run every SQL file fresh and `SECTION=56` upgrade** — Expected: `PASS` each; keep the output for the PR body.
- [ ] **Step 4: Web export smoke** — `npm run web:export`, serve with `node scripts/web/serve.mjs dist` (port 8090) through a `.claude/launch.json` entry in the worktree, open `/admin` in the browser pane signed out: the gate's sign-in page shows, no console error; `/admin?view=nope` falls back to *Waiting*'s gate; resize below 900 px shows the narrow sentence. (Signed-in checks wait for the owner's paste — Global Constraints.)
- [ ] **Step 5: Commit** — `git commit -m "Admin area (#56): DESIGN.md and the README"`
- [ ] **Step 6: Hand over** — report to the owner: the paste (*Applying #56*, then his admin line), then the walk-through with him in the browser (the issue's done-whens: a suggestion applied and seen on a phone after its sync, a centre merged and a dive following it, a pin moved from a research note and seen on a phone), and ask before pushing and opening the PR.

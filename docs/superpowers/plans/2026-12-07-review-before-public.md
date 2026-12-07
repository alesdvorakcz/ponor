# New places checked before they go public (#54) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new site or centre stays its creator's until the admin approves it, a diver can keep a place to themselves, a public place takes suggested corrections (queued on the phone), trusted divers skip the review, and the catalogue import files its disagreements as suggestions.

**Architecture:** The review state lives on the place rows (`status` gains `pending`/`private`, plus server-authored `approved_at`, `approved_via`, `rejected_at`, `rejection_note`). A `BEFORE` trigger reads a pushed `status` as the diver's wish and decides the real one, RLS hides what was never public, and the push turns an edit of a public place into a suggestion instead of failing. Admin functions run from Studio. On the phone one module (`placeState`) decides what every page and list says about a place, and suggestions wait in a local queue that the sync cycle sends.

**Tech Stack:** Supabase Postgres (plpgsql, RLS) · Expo + TypeScript · expo-sqlite + Drizzle · i18next (en, cs) · Jest · `node --test` for `scripts/` · a throwaway `postgis/postgis:16-3.4` container for SQL proofs.

**Spec:** `docs/superpowers/specs/2026-12-06-review-before-public-design.md` (approved by the owner 2026-12-07). Read it before any task; this plan says how, the spec says what and why.

## Global Constraints

- **Start after PR #125 merges** (#114, push in parts): it rewrites `sync.ts`, `dirty.ts`, file 4 and the batched flag-clearing this plan builds on. Task 0 rebases.
- **Migration files describe a fresh install.** No `alter table` in `supabase/migrations/` other than RLS forms; upgrades are pasted from `supabase/README.md`'s *Applying #54* (Task 8). No `check (…)`, no enum, no `boolean`: the only column types are `uuid`, `text`, `integer`, `double precision`, `jsonb`, `timestamptz`, `geography` (`schemaParity.test.ts:573`).
- **Two spec names change for that rule:** `approved_by_review boolean` becomes **`approved_via text`** (`'review'` · `'trusted'` · `'import'` · `'existing'`, stored, never checked); `contributors.trusted boolean` becomes **`contributors.trust text`** (`'always'` · `'never'` · null). DESIGN.md §10 records both.
- **Every new table, view and function is revoked from `anon` and `authenticated` by name**, then granted only where the spec says (`my_standing`, `caller_is_trusted`, `sync_hidden_place_ids`, `suggestible_fields`, both suggest functions, `center_edits` select + insert).
- **New server file:** `supabase/migrations/20260902090900_review.sql` (file 10) holds the review tables and the `security definer` functions. Everything else edits files 2–9 in place.
- **Values from the spec:** trusted after **3** approvals (`review_settings.trusted_after_approvals`, default 3) · `reject_place` note **≤ 500** characters · a queued suggestion is dropped on SQLSTATE **`23503`, `22023`, `42703`**, kept on anything else · nearby places in `review_queue` within **2 km** · `rejection_note` cap 500, `approved_via` cap 40.
- **Builds ≤ 16:** they push `status = 'active'`; the server reads any value but `private` as *share*. Never refuse it.
- **Words are copied, never retyped:** site strings from `W` in `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-54/canvas/gen54.py` (en and cs); centre strings from the spec's *Words* table. Keys of options not picked are not copied (the spec lists them). Key names are fixed in the table below.
- **Colour encodes depth only:** no colour literals, styles from `src/theme/styles.ts` tokens; controls monochrome; new styles go to DESIGN.md §0.6.
- **Public repo:** commits and the PR carry no artifact links, Supabase URLs or keys, account ids or real dive data. Branch `issue-54-review-before-public`; PR body `Closes #54`; the owner merges.
- **CI's checks** (run them all before the PR): `npm run typecheck` · `npm run lint` · `npm test -- --ci` · `node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs' 'scripts/catalogue/*.test.mjs'`.

**i18n keys** (en.ts and cs.ts; `gen54` key → app key; `{site|center}` means both variants exist, named after `PlaceKind` (`'site' | 'center'`, `src/domain/placePicker.ts:56`) so code can build the key from the kind; the centre strings come from the spec's table):

| gen54 | app key | gen54 | app key |
|---|---|---|---|
| `required` | `newPlace.required` (changed) | `required_guest` | `newPlace.requiredGuest` (today's text) |
| `guest_head` | `newPlace.guestNote` (changed) | `who` / `who_c` | `newPlace.whoSees.{site\|center}` |
| `everyone` / `only_me` | `newPlace.everyone` / `newPlace.onlyMe` | `cap_everyone` | `newPlace.sharing.{site\|center}.everyone` |
| `cap_trusted` | `…sharing.{site\|center}.trusted` | `cap_only` | `…sharing.{site\|center}.onlyMe` |
| `cap_only_short` | `…sharing.{site\|center}.onlyMeShort` | `cap_needpos` | `newPlace.sharing.needsPosition` |
| `cap_review` / `cap_leave` | `…sharing.{site\|center}.inReview` / `.leaveReview` | `edit_site` / `edit_centre` / `save_changes` | `newPlace.edit.{site\|center}` / `newPlace.saveChanges` |
| `st_review` / `st_only` / `st_no` | `placeState.title.{inReview\|onlyYours\|notAdded}` | `st_review_t(c)` / `st_only_t` / `st_no_t` | `placeState.text.{site\|center}.{inReview\|onlyYours\|notAdded}` |
| `share` | `placeState.share` | `share_needpos` | `placeState.shareNeedsPosition.{site\|center}` |
| `guest_share` | `placeState.guestShare` | `reason_note` | `placeState.ourNote` |
| `edit` / `suggest` | `place.edit` / `place.suggest` | `suggest_head` | `suggest.head.{site\|center}` |
| `note` / `note_r` | `suggest.note` / `suggest.noteHint` | `was` | `suggest.was` (`{{value}}`) |
| `send` / `nothing` | `suggest.send` / `suggest.nothing` | `sent` | `suggest.sent.{site\|center}` |
| `guest_sheet` / `sign_in` | `suggest.guestSheet` / `accountOffer.action` (exists) | `w_review` / `w_only` | `picker.provenance.inReview` / `.onlyYours` |
| `del_b` | `settings.deleteAccountBody` (changed) | | |

## Review Focus

1. **A guest signs in with a legacy place and new ones.** One place made on build ≤ 16 (local `status = 'active'`), two made on this build (`private`), dives at all three: the first push succeeds, the two stay `private`, the legacy one becomes `pending`, every dive keeps its `site_id`. *(Task 3, SQL + fake-server test.)*
2. **One push carrying everything at once.** An edit of a held public site, a new private site, a forged id of someone else's private site, and a tombstone of a held public site: the push succeeds; one `late edit` suggestion; nothing for the tombstone; the forged id is absent from the answer and stays dirty on the phone. *(Task 6.)*
3. **A rejection note never leaves its creator.** After `reject_place(…, note)` then a re-share and `approve_place`, a second diver's `pull_changes` row carries `rejection_note` null. *(Task 7.)*
4. **The creator clears the position of a place in review.** The push answers `private`; the phone writes that answer over its newer row and shows *Only yours*. *(Tasks 3 and 6.)*
5. **The queue meets a place hidden while it waited.** Queue: suggestion on a since-hidden site, then a good one: the first is dropped, the second filed, the cycle succeeds; with no signal both stay, in order, and the cycle fails into back-off. *(Task 14.)*

---

### Task 0: Start from `main` with #125 in

**Files:** none changed.

- [ ] **Step 1:** Confirm PR #125 is merged (`gh pr view 125 --json state` → `MERGED`). If not, stop and say so.
- [ ] **Step 2:** In the worktree: `git fetch origin && git rebase origin/main` (the branch holds only `docs/` commits).
- [ ] **Step 3:** Run CI's checks (Global Constraints). Expected: all pass.
- [ ] **Step 4:** Start the SQL container (the image is already local): `docker run -d --name ponor-pg54 -e POSTGRES_PASSWORD=pg -p 55454:5432 postgis/postgis:16-3.4`. Expected: `docker ps` lists it.

### Task 1: SQL test harness for #54

**Files:**
- Create: `supabase/tests/README.md`, `supabase/tests/shim.sql`, `supabase/tests/run.sh`, `supabase/tests/review.sql`

**Interfaces:**
- Produces: `supabase/tests/run.sh [fresh|upgrade] <test.sql>` — creates database `ponor54_<mode>`, applies `shim.sql`, then every `supabase/migrations/*.sql` in order, each in one transaction with `ON_ERROR_STOP`, then the test file; exit code non-zero on the first failure. In `review.sql`, helpers `test.as_user(uuid)` (sets `request.jwt.claim.sub` and `set role authenticated`), `test.as_guest()` (`set role anon`), `test.as_owner()` (`reset role`).

- [ ] **Step 1:** `shim.sql` = the kept #91 shim (`/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-91/pgcheck/shim.sql`) plus Supabase's default privileges, so revokes are tested for real: `alter default privileges in schema public grant all on tables to anon, authenticated; … grant all on functions to anon, authenticated;`.
- [ ] **Step 2:** Write the first cases in `review.sql`: `fresh install applies` (the run reaching the file is the check) and `default privileges are live` (`create table public.t_probe(); select has_table_privilege('anon','public.t_probe','select')` is true; drop it).
- [ ] **Step 3:** Run `supabase/tests/run.sh fresh supabase/tests/review.sql`. Expected: exit 0.
- [ ] **Step 4:** `README.md`: what the harness is, the `docker run` line from Task 0, that CI does not run it, and that a PR records its run.
- [ ] **Step 5:** Commit `supabase/tests/` — "SQL test harness for #54".

### Task 2: The review columns, on the server and the phone

**Files:**
- Modify: `supabase/migrations/20260902090100_schema.sql` (both place tables; the status vocabulary comment at :161 gains `pending · private`)
- Modify: `supabase/migrations/20260902090700_text_caps.sql` (`cap_site_text`, `cap_center_text`)
- Modify: `src/domain/types.ts:85` (`CATALOGUE_STATUS_VALUES`), `DiveSite`, `DiveCenter`
- Modify: `src/db/schema.ts:375`, `:422`
- Create: `src/db/migrations/0017_review.sql` (+ snapshot, journal, `migrations.js` via `npm run db:generate -- --name review`)
- Modify: `src/db/catalogue.ts:114` (`SERVER_AUTHORED`)
- Modify: `src/domain/catalogueCaps.ts`, `scripts/catalogue/caps.mjs`
- Test: `src/db/schemaParity.test.ts`, `src/db/textCapsParity.test.ts`, `src/db/migrationUpgrade.test.ts`, `scripts/catalogue/caps.test.mjs`, `supabase/tests/review.sql`

**Interfaces:**
- Produces: server columns on `dive_sites` and `dive_centers`: `approved_at timestamptz`, `approved_via text`, `rejected_at timestamptz`, `rejection_note text`. Local columns `rejectedAt: text('rejected_at')`, `rejectionNote: text('rejection_note')`. `CATALOGUE_STATUS_VALUES = ['active', 'merged', 'hidden', 'pending', 'private']`; `PENDING_CATALOGUE_STATUS`, `PRIVATE_CATALOGUE_STATUS` beside `ACTIVE_CATALOGUE_STATUS`. `DiveSite`/`DiveCenter` gain `rejectedAt: string | null; rejectionNote: string | null`, both in `SERVER_AUTHORED`.

- [ ] **Step 1: Write the failing tests.** In `migrationUpgrade.test.ts`, `0017 adds rejected_at and rejection_note and keeps every place` (a 0016 database with one site and one centre upgrades; both columns exist and read null; the rows survive). In `review.sql`, `the place tables have the review columns` (`information_schema.columns` lists the four per table). `schemaParity.test.ts` fails on its own once the server side lands.
- [ ] **Step 2:** Run `npx jest src/db/migrationUpgrade.test.ts src/db/schemaParity.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Columns in file 2's `create table` statements (with a comment: server-authored, written only by file 10's functions and the trigger). Caps: `new.approved_via := left(new.approved_via, 40); new.rejection_note := left(new.rejection_note, 500);` in both trigger functions; the TS and `.mjs` cap tables learn the same numbers. Local schema and the generated migration (header comment, no watermark reset: any row whose `rejected_at` matters gets a new `updated_at` when it is rejected). `POSTGRES_ONLY_COLUMNS` gains `approved_at` and `approved_via` for both tables; `COLUMN_GRANT_TABLES`' reasons name the four.
- [ ] **Step 4:** Run the Jest files above, `npx jest src/db/textCapsParity.test.ts`, `node --test scripts/catalogue/caps.test.mjs` and `supabase/tests/run.sh fresh supabase/tests/review.sql`. Expected: PASS.
- [ ] **Step 5:** Commit — "Review columns on both place tables (#54)".

### Task 3: The server decides a pushed place's status; trusted divers

**Files:**
- Create: `supabase/migrations/20260902090900_review.sql`
- Modify: `supabase/migrations/20260902090200_rls.sql:200`, `:245` (column grants: `status` joins insert and update)
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (both upserts write `status` from the payload)
- Modify: `src/testing/migrationSql.ts` (`UNSYNCED_TABLES` += `contributors`, `review_settings`)
- Modify: `src/testing/fakeSyncServer.ts` (status rule, `trusted` set, `my_standing`)
- Create: `src/domain/reviewStatus.ts`
- Test: create `src/db/reviewParity.test.ts`; modify `src/db/syncRpcParity.test.ts` (`PUSH_WRITES_NEITHER` loses `status`, gains the four review columns; the reason count), `src/db/schemaParity.test.ts` (trigger list :510), `src/domain/reviewStatus.test.ts`, `src/cloud/sync.test.ts`, `supabase/tests/review.sql`

**Interfaces:**
- Produces (SQL, file 10): `public.contributors (user_id uuid primary key references auth.users (id) on delete cascade, trust text, note text, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`; `public.review_settings (id integer primary key default 1, trusted_after_approvals integer not null default 3, updated_at timestamptz not null default now())`; `public.is_trusted(p_user uuid) returns boolean` (definer, granted to nobody; a missing settings row means 3); `public.caller_is_trusted() returns boolean` (definer, granted to `authenticated`); `public.my_standing() returns jsonb` → `{"trusted": bool}` (invoker, granted to `authenticated`); `public.place_review_status() returns trigger` (invoker); triggers `dive_sites_review_status`, `dive_centers_review_status` (`before insert or update … for each row`).
- Produces (TS): `reviewStatusOf(input: { held: { status: string; approvedAt: string | null; rejectedAt: string | null; createdBy: string | null } | null; wish: string | null; trusted: boolean; hasPosition: boolean }): { status: string; approve: boolean } | 'held'` in `src/domain/reviewStatus.ts` — the fake server's copy of the trigger, tested against the same table of cases as `review.sql`.
- Produces (fake server): `server.trusted: Set<string>`; RPC `my_standing`.

- [ ] **Step 1: Write the failing tests.** `review.sql` cases, each pushing through `push_changes` as a user: `pending wish stays pending`, `private wish stays private`, `an old build's active is a share` (→ `pending`), `trusted share is public` (`active`, `approved_at` set, `approved_via = 'trusted'`), `share without a position stays private`, `a rejected place shared again by a trusted diver goes to review`, `removing the position of a place in review makes it private`, `a guest's first push keeps private places private and shares a legacy active one` (Review Focus 1), `the owner's insert passes through` (as owner, `status = 'active'` stays). `reviewStatus.test.ts`: the same cases as a `it.each` table. `reviewParity.test.ts`: every file-10 function has `set search_path = ''`; `contributors` and `review_settings` have RLS on, no policy, no grant; `is_trusted` is granted to nobody; `caller_is_trusted` and `my_standing` to `authenticated` only. `sync.test.ts`: `a trusted diver's new site comes back active` (fake server).
- [ ] **Step 2:** Run them (`npx jest src/db/reviewParity.test.ts src/domain/reviewStatus.test.ts src/cloud/sync.test.ts`; `supabase/tests/run.sh fresh supabase/tests/review.sql`). Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *What decides a pushed place's status*: the trigger returns `new` untouched unless `current_user = 'authenticated'`; it keeps every server-authored column from `old` (or null on insert), then applies the wish rule; trust is `is_trusted` counting places with `approved_at is not null and approved_via = 'review'` across both tables, overridden by `trust`. File 4's upserts list `status` in the insert columns and in `do update set`.
- [ ] **Step 4:** Run the tests from Step 2. Expected: PASS. Run `npx jest src/db` for the parity suite.
- [ ] **Step 5:** Commit — "The server reads a pushed status as a wish; trusted divers (#54)".

### Task 4: Who sees a place

**Files:**
- Modify: `supabase/migrations/20260902090200_rls.sql:209-236`, `:252-274` (select and update policies, both tables)
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql:474`, `:579`, `:735` (status filters)
- Modify: `supabase/migrations/20260902090800_site_research.sql:188` (`site_details`)
- Modify: `src/testing/fakeSyncServer.ts` (pull filters; `seed` stamps `approved_at` with the server clock unless the row says otherwise)
- Test: `src/db/schemaParity.test.ts:685` (pinned guest policy), `src/db/catalogueRpcParity.test.ts:455`, `src/db/siteResearchParity.test.ts`, `src/cloud/sync.test.ts`, `supabase/tests/review.sql`

**Interfaces:**
- Produces: policies `{table}_select_signed_in` `using (approved_at is not null or created_by = (select auth.uid()))`, `{table}_select_guest` `using (approved_at is not null)`, `{table}_update_creator` `using (created_by = (select auth.uid()) and approved_at is null and status in ('pending', 'private')) with check (created_by = (select auth.uid()))`. Search filters `status in ('active', 'pending', 'private')`.

- [ ] **Step 1: Write the failing tests.** `review.sql`: `another diver cannot see a place in review or a private one`, `a guest cannot see one`, `its creator can`, `another diver cannot update it` (0 rows), `the creator cannot update a public place`, `search_sites and similar_sites find a pending place for its creator only`, `site_details returns nothing for someone else's place in review`, `pull_changes and pull_catalogue leave it out`, `a merged or hidden place that was public still reaches everyone`. `sync.test.ts`: `another diver's pull does not bring a place in review` (fake server).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** the policies, filters and the `site_details` visibility check (`exists` on `dive_sites` with the select policy's predicate); update the pinned texts in the parity tests.
- [ ] **Step 4:** Run them and `npx jest src/db`. Expected: PASS.
- [ ] **Step 5:** Commit — "Only its creator sees a place before it is public (#54)".

### Task 5: Suggestions for sites and centres, with the phone's id

**Files:**
- Modify: `supabase/migrations/20260902090400_site_edits.sql` (`site_edits.origin text`; new `center_edits`, its indexes, RLS, grants, two policies)
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql:772-863` (new `suggestible_fields`, `suggest_site_edit`, `suggest_center_edit`; grants block :992)
- Modify: `src/testing/fakeSyncServer.ts` (both suggest RPCs; `server.edits(kind)`)
- Test: `src/db/catalogueRpcParity.test.ts` (function set :227, `COMMUNITY_TABLES` :378, `REFUSED` :928, drop count :596, pinned insert :981, `center_edits` policies and grant), `src/db/schemaParity.test.ts` (`ACCOUNT_DELETION` += `center_edits.suggested_by` set null; `POSTGRES_ONLY_TABLES`), `src/testing/migrationSql.ts` (`UNSYNCED_TABLES` += `center_edits`), `supabase/tests/review.sql`

**Interfaces:**
- Produces: `public.suggestible_fields(p_kind text) returns text[]` (immutable, invoker, granted to `authenticated`; `'site'` → today's 15-key list; `'centre'` → `name, country, latitude, longitude, website, address, phone, email, opening_hours, services, agencies, description`). `public.suggest_site_edit(p_id uuid, p_site_id uuid, p_fields jsonb default '{}'::jsonb, p_note text default null) returns jsonb` and `public.suggest_center_edit(p_id uuid, p_center_id uuid, p_fields jsonb default '{}'::jsonb, p_note text default null) returns jsonb`, both invoker, granted to `authenticated`, answering `{"id": p_id}`. `public.center_edits (id uuid primary key default gen_random_uuid(), center_id uuid not null references public.dive_centers (id), suggested_by uuid default auth.uid() references auth.users (id) on delete set null, fields jsonb not null default '{}'::jsonb, note text, origin text, status text not null default 'open', created_at, updated_at)`.

- [ ] **Step 1: Write the failing tests.** `review.sql`: `a suggestion sent twice with one id is filed once`, `a suggestion on a merged place lands on the survivor`, `a hidden or never-public place refuses with 23503`, `a null latitude refuses with 22023`, `an unknown field refuses with 42703`, `a guest cannot suggest`, `another diver cannot read my suggestion`, and the same five for centres.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *Suggestions for centres*: `drop function if exists public.suggest_site_edit(uuid, jsonb, text)` first; the target is `p_site_id`, or its `merged_into` when its status is `merged` (one hop); require `approved_at is not null and status = 'active' and deleted_at is null` on the target; `insert … on conflict (id) do nothing`. Both functions read their allow-list from `suggestible_fields`, the one copy.
- [ ] **Step 4:** Run them and `npx jest src/db`. Expected: PASS.
- [ ] **Step 5:** Commit — "Suggestions for centres, idempotent by the phone's id (#54)".

### Task 6: A push never fails on a place it may not change

**Files:**
- Modify: `supabase/migrations/20260902090900_review.sql` (`sync_hidden_place_ids`)
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (both place blocks; header comment :285)
- Modify: `src/testing/fakeSyncServer.ts`, `src/testing/migrationSql.ts` (`SYNC_SIDE_EFFECT_TABLES` += `site_edits`, `center_edits`)
- Modify: `src/db/dirty.ts`, `src/cloud/sync.ts` (the push answer)
- Test: `src/db/syncRpcParity.test.ts` (:423, :1080), `src/db/reviewParity.test.ts`, `src/db/dirty.test.ts`, `src/cloud/sync.test.ts`, `supabase/tests/review.sql`

**Interfaces:**
- Consumes: `suggestible_fields(kind)` (Task 5).
- Produces: `public.sync_hidden_place_ids(p_table text, p_ids uuid[]) returns uuid[]` (definer, granted to `authenticated`): the ids that exist but the caller cannot see. `applyPushedRows(db: Db, table: PushableTable, rows: readonly Record<string, unknown>[], cleared: ReadonlySet<string>): Promise<string[]>` in `dirty.ts`: writes each answered row whose id is in `cleared` and whose local row is clean, whatever its `updated_at`.

- [ ] **Step 1: Write the failing tests.** `review.sql`: `a late edit of an approved place files a 'late edit' suggestion with only the changed fields and the push answers the held row`, `an edit of someone else's public place does the same`, `a tombstone or status-only change of a public place files nothing`, `a forged id of someone else's private place is left out and the push succeeds`, and Review Focus 2 as one push. `dirty.test.ts`: `applyPushedRows writes an older answer over a row its push cleared` and `leaves a row edited again during the push`. `sync.test.ts`: `a late edit comes back as the server's row and clears` (fake server) and `the answer for a position removed in review reads private` (Review Focus 4).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *Late edits*. In each place block of `push_changes`, before the upsert: the held public rows (`approved_at is not null or status in ('merged', 'hidden')`) among the pushed ids get one `site_edits`/`center_edits` row each when a suggestible field differs and the pushed row is not a tombstone (`origin = 'late edit'`, `note` null, `suggested_by = v_uid`); they and `sync_hidden_place_ids`' ids leave `incoming` (keep `parseUpserts`' one shape); the held public rows are added to the answer. The client's push answer goes through `applyPushedRows` with the set #125's clearing returned.
- [ ] **Step 4:** Run them and `npx jest src/db src/cloud`. Expected: PASS.
- [ ] **Step 5:** Commit — "An edit of a public place becomes a suggestion, never a failed push (#54)".

### Task 7: Admin functions, erasing, the review queue, account deletion

**Files:**
- Modify: `supabase/migrations/20260902090900_review.sql`
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql:932` (`delete_account`)
- Modify: `src/testing/migrationSql.ts` (the readers learn `create or replace view` if they do not)
- Modify: `src/testing/fakeSyncServer.ts` (`delete_account` B)
- Modify: `src/i18n/en.ts:631`, `src/i18n/cs.ts:538` (`settings.deleteAccountBody` ← `del_b`)
- Test: `src/db/reviewParity.test.ts`, `src/db/catalogueRpcParity.test.ts` (definer list :269), `src/cloud/auth.test.ts`, `supabase/tests/review.sql`

**Interfaces:**
- Produces (all definer, granted to nobody): `approve_place(p_kind text, p_id uuid) returns void`, `reject_place(p_kind text, p_id uuid, p_note text default null) returns void`, `merge_place(p_kind text, p_id uuid, p_into uuid) returns void`, `apply_place_edit(p_kind text, p_edit_id uuid, p_fields jsonb default null) returns void`, `reject_place_edit(p_kind text, p_edit_id uuid) returns void`, `erase_place(p_kind text, p_id uuid) returns void`; `p_kind` is `'site'` or `'centre'`, anything else raises `22023`. View `public.review_queue` `with (security_invoker = true)`, revoked from `anon` and `authenticated`.

- [ ] **Step 1: Write the failing tests.** `review.sql`: `approve stamps approved_at, approved_via = 'review', updated_at and clears the note`, `approve refuses a place without a position or not pending`, `reject keeps the place its creator's with rejected_at and the note`, `reject refuses a note over 500 characters`, `reject erases a place whose creator is gone`, `merge refuses a survivor that is not public`, `apply writes the fields, stamps updated_at and refuses to remove a position`, `reject_place_edit touches no place`, `the third approval makes a diver trusted and trust = 'never' overrides it`, Review Focus 3, `delete_account keeps places in review and erases the other private ones` (their research rows and suspicions go; the row is a tombstone with every fact null), `review_queue lists pending places oldest first with nearby ones within 2 km`, and `a client cannot run any admin function or read the queue`. `auth.test.ts`: the kept-places counts include places in review.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *Admin functions* and *Account deletion (pick B)*; every function stamps `updated_at = now()` on what it changes.
- [ ] **Step 4:** Run them and `npx jest src/db src/cloud`. Expected: PASS.
- [ ] **Step 5:** Commit — "Admin functions for the review, and account deletion keeps places in review (#54)".

### Task 8: *Applying #54*, proven on an upgrade

**Files:**
- Modify: `supabase/README.md` (header index :3, file table :39, new section after *Applying #93*, *Re-running* if it names files)
- Test: `src/db/syncRpcParity.test.ts:1521` (README grants), `supabase/tests/run.sh upgrade`

**Interfaces:**
- Consumes: everything from Tasks 2–7.
- Produces: `### Applying #54 to a project that already has files 1–9`, modelled on *Applying #93*: block 1 columns, `center_edits`, `origin`, the `status` grants; block 2 file 10 whole; block 3 the replaced policies and functions of files 3, 4, 5, 6, 9; block 4 the existing places (the owner's list query first, then the four statements of the spec's *Existing places at the paste*, each stamping `updated_at`); a read-back query; *paste just before the build with #54 reaches TestFlight* (builds ≤ 16 hide the diver's own non-active places); the proof bullets.

- [ ] **Step 1:** Add `upgrade` mode to `run.sh`: apply `git show origin/main:supabase/migrations/<f>` for files 1–9, seed one place of each kind the spec's paste statements sort, then the section's ```sql blocks in order; dump `state.sql` (kept #91 copy) for both modes.
- [ ] **Step 2:** Run `supabase/tests/run.sh upgrade supabase/tests/review.sql`. Expected: FAIL until the section exists.
- [ ] **Step 3:** Write the section; run each block twice to show a second paste changes nothing.
- [ ] **Step 4:** Run both modes; `diff` the two state dumps. Expected: identical; `review.sql` passes on the upgraded database; `npx jest src/db/syncRpcParity.test.ts` passes.
- [ ] **Step 5:** Commit — "Applying #54 (#54)".

### Task 9: The import approves what it adds; the reset learns the review

**Files:**
- Modify: `scripts/catalogue/db.mjs:311` (`insertPlaces`), `:484-509` (`applyReset`), `scripts/catalogue/testing-db.mjs:14` (truncate list += `center_edits`, `contributors`)
- Test: `scripts/catalogue/db.test.mjs`, `scripts/catalogue/reset.test.mjs`

- [ ] **Step 1: Write the failing tests:** `an imported place is approved` (`approved_at` set, `approved_via = 'import'`) and `the reset restores approval and deletes center_edits on imported centres`.
- [ ] **Step 2:** Run `PONOR_TEST_DATABASE_URL=postgres://postgres:pg@localhost:55454/catalogue node --test --test-concurrency=1 scripts/catalogue/db.test.mjs scripts/catalogue/reset.test.mjs` (create the database from the branch's migrations first, as `scripts/catalogue/README.md` says). Expected: FAIL.
- [ ] **Step 3: Implement:** `insertPlaces` writes `approved_at = clock_timestamp(), approved_via = 'import'`; `applyReset` sets `approved_at = coalesce(approved_at, clock_timestamp()), approved_via = coalesce(approved_via, 'import'), rejected_at = null, rejection_note = null` with its restore, and deletes `center_edits` beside `site_edits`.
- [ ] **Step 4:** Run them, then `node --test 'scripts/catalogue/*.test.mjs'`. Expected: PASS.
- [ ] **Step 5:** Commit — "Catalogue import: imported places are approved; the reset learns the review (#54)".

### Task 10: The import files its disagreements as suggestions

**Files:**
- Modify: `scripts/catalogue/fields.mjs` (suggestible lists), `scripts/catalogue/plan.mjs:11-15`, `:102`, `:220-275`, `scripts/catalogue/db.mjs:348` (`applyImport`), `scripts/catalogue/summary.mjs:30-31`, `scripts/catalogue/README.md:87-105`, `:153`, `:188`
- Test: `scripts/catalogue/plan.test.mjs`, `scripts/catalogue/db.test.mjs`, `scripts/catalogue/summary.test.mjs`

**Interfaces:**
- Produces: `SITE_SUGGESTIBLE`, `CENTRE_SUGGESTIBLE` in `fields.mjs` (the import's names: `location` stands for `latitude`/`longitude`; the same sets as `suggestible_fields`, held equal by a test that reads file 6); `plan.suggestions: Array<{ table: 'dive_sites' | 'dive_centers', placeId: string, sourceKey: string, fields: Record<string, unknown> }>` (wire names); `insertSuggestions(run, suggestions)` in `db.mjs`, called inside `applyImport` before the stamps; a `suggestions filed: N` summary line.

- [ ] **Step 1: Write the failing tests** (`plan.test.mjs`): `a both-changed field is filed as a suggestion with the sources' value`, `an OSM change under a research value is filed with OSM's value`, `one suggestion per place holds all its fields`, `a filed field's last value advances, so the next run files nothing`, `a field outside the allow-list is listed and held as before`, `a position goes as latitude and longitude`. `db.test.mjs`: `suggestions go in with the run and a refused run files none`. `summary.test.mjs`: `the report counts suggestions and the list titles say filed`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *The import files its disagreements as suggestions* (`suggested_by` null, `origin = 'import'`, `note` = the source key, `status` `'open'`). Rewrite the comments and README lines that promised #54.
- [ ] **Step 4:** Run `node --test 'scripts/catalogue/*.test.mjs'` with and without `PONOR_TEST_DATABASE_URL`. Expected: PASS.
- [ ] **Step 5:** Commit — "Catalogue import files its disagreements as suggestions (#54)".

### Task 11: The phone's catalogue: sharing, edits, what is offered

**Files:**
- Modify: `src/db/catalogue.ts:80` (`pickable`), `:292`, `:303`, new functions
- Modify: `src/cloud/addToCatalogue.ts:204`, `:252`
- Test: `src/db/catalogue.test.ts`, `src/cloud/addToCatalogue.test.ts`

**Interfaces:**
- Produces: `type PlaceSharing = 'pending' | 'private'`; `createDiveSite(db, input: NewDiveSiteInput, sharing: PlaceSharing): Promise<DiveSite>` and `createDiveCenter(db, input, sharing)`; `updateDiveSite(db, id: string, input: NewDiveSiteInput, sharing: PlaceSharing | null): Promise<DiveSite>` and `updateDiveCenter(…)` (`null` keeps the status); `setPlaceSharing(db, kind: PlaceKind, id: string, sharing: PlaceSharing): Promise<void>`. All of them write through `stampLocalWrite()`. `pickable` = live and `status in ('active', 'pending', 'private')`.

- [ ] **Step 1: Write the failing tests:** `a new site is written with the sharing it was given`, `an edit keeps the status unless sharing is given`, `setPlaceSharing marks the row dirty`, `the picker offers pending and private places and never merged or hidden ones`, `status stays stripped from every other input`.
- [ ] **Step 2:** Run `npx jest src/db/catalogue.test.ts src/cloud/addToCatalogue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `addSite`/`addCenter` take a `sharing` argument; their callers pass `'pending'` until Task 16 wires the chips.
- [ ] **Step 4:** Run them and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit — "The phone writes a place's sharing and edits its own places (#54)".

### Task 12: One module says what a place's state is; the list words

**Files:**
- Create: `src/domain/placeState.ts`
- Modify: `src/domain/placePicker.ts:63`, `:157`
- Modify: `src/format/display.ts:493`, `:672` (`formatSiteFacts`), `:1739` (`formatCenterRow`)
- Modify: `src/screens/DiveSitesScreen.tsx:306`, `src/screens/DiveCentersScreen.tsx`, `src/screens/MapScreen.tsx:892` (pass the viewer)
- Modify: `src/i18n/en.ts:1435`, `src/i18n/cs.ts:1210`
- Test: create `src/domain/placeState.test.ts`; modify `src/domain/placePicker.test.ts`, `src/format/display.test.ts`, `src/screens/DiveSitesScreen.test.tsx`, `src/screens/DiveCentersScreen.test.tsx`

**Interfaces:**
- Produces: `type PlaceState = 'public' | 'inReview' | 'onlyYours' | 'notAdded'`; `isOwnPlace(place: { createdBy: string | null; dirty: boolean }, viewer: { signedIn: boolean; userId: string | null }): boolean`; `placeStateOf(place: { status: string; rejectedAt: string | null; createdBy: string | null; dirty: boolean }, viewer): PlaceState` — not own → `public`; `pending` → `inReview`; `private` with `rejectedAt` → `notAdded`; `private` → `onlyYours`; an own `active` row still dirty (a legacy guest place) → `inReview`; otherwise `public`. `Provenance` gains `'inReview' | 'onlyYours'` (`notAdded` reads `onlyYours`); `phoneOnly` stays for a guest's dirty `active` row.

- [ ] **Step 1: Write the failing tests:** `placeState.test.ts` as an `it.each` table over status × rejected × own × dirty × signed in; `placePicker.test.ts`: `own places in review and private ones read their words, a legacy guest row reads phoneOnly`; `display.test.ts`: `the state word leads a site's and a centre's facts line, before #93's mark`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement**; i18n `picker.provenance.inReview`, `.onlyYours` (en, cs).
- [ ] **Step 4:** Run them and `npx jest src/i18n`. Expected: PASS.
- [ ] **Step 5:** Commit — "Lists say in review and only yours (#54)".

### Task 13: The sync learns the diver's standing

**Files:**
- Modify: `src/cloud/sync.ts:885` (`syncNow`), `src/db/settings.ts`, `src/cloud/localLogbook.ts:221` (`eraseEverything`)
- Create: `src/db/useTrusted.ts`
- Test: `src/cloud/sync.test.ts`, `src/db/settings.test.ts`, `src/cloud/localLogbook.test.ts`

**Interfaces:**
- Consumes: `my_standing` (Task 3, fake server).
- Produces: `STANDING_RPC = 'my_standing'`; `fetchStanding(client: SupabaseClient): Promise<boolean | null>` (null on any failure); in `settings.ts` `trustedQuery(db)`, `readTrusted(rows: unknown[]): boolean` (false when absent or unreadable), `setTrusted(db, trusted: boolean): Promise<void>`, `forgetTrusted(db): Promise<void>`; `useTrusted(): boolean`. `syncNow` order: push → `sendQueuedSuggestions` (Task 14; a no-op until then) → standing → pull.

- [ ] **Step 1: Write the failing tests:** `syncNow stores the standing`, `a failed standing call keeps the last answer and does not fail the cycle`, `no answer yet reads not trusted`, `signing out forgets it`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npx jest src/cloud src/db/settings.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit — "The phone keeps whether its diver is trusted (#54)".

### Task 14: Suggestions wait on the phone and go with the sync

**Files:**
- Modify: `src/db/schema.ts` (new table), `src/testing/migrationSql.ts:129` (`DEVICE_ONLY_TABLES` += `queued_suggestions`)
- Create: `src/db/migrations/0018_suggestion_queue.sql` (generated), `src/db/suggestionQueue.ts`, `src/cloud/suggestions.ts`
- Modify: `src/cloud/sync.ts` (`syncNow`, `countUnsyncedRows` :910), `src/cloud/localLogbook.ts:249` (the gate sends the queue before counting), `:221` (wipe), `src/cloud/usePendingChanges.ts:65`
- Test: create `src/db/suggestionQueue.test.ts`, `src/cloud/suggestions.test.ts`; modify `src/cloud/sync.test.ts`, `src/cloud/localLogbook.test.ts`, `src/cloud/usePendingChanges.test.tsx`, `src/db/migrationUpgrade.test.ts`

**Interfaces:**
- Consumes: both suggest RPCs (Task 5, fake server).
- Produces: table `queuedSuggestions` (`queued_suggestions`: `id` text pk, `kind` text, `placeId` text, `fields` text JSON, `note` text, `createdAt` text). `queueSuggestion(db, s: { kind: PlaceKind; placeId: string; fields: Record<string, unknown>; note: string | null }): Promise<string>` (new UUIDv7 id; announces the write like `stampLocalWrite` so the 10 s debounce fires); `queuedSuggestions(db): Promise<QueuedSuggestion[]>` (oldest first); `dropQueuedSuggestion(db, id)`; `countQueuedSuggestions(db): Promise<number>`; `queuedSuggestionsCountQuery(db)`; `wipeQueuedSuggestions(db)`. `sendQueuedSuggestions(db: Db, client: SupabaseClient): Promise<number>` (`SUGGEST_RPC: Record<PlaceKind, string>` = `suggest_site_edit` / `suggest_center_edit`); `isPermanentRefusal(code: string | undefined): boolean` (true for `23503`, `22023`, `42703`).

- [ ] **Step 1: Write the failing tests:** `a queued suggestion goes with the next sync and leaves the queue`, `a lost answer files it once` (fake server answers, then the client resends the same id), `a retryable failure keeps it, keeps the order and fails the cycle`, `a refusal drops it and the next one still goes` (Review Focus 5), `countUnsyncedRows counts it`, `sign-out refuses while one waits and the gate sends it first`, `the indicator counts it`, `0018 adds the table`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** per the spec's *Suggest a correction*; `usePendingChanges` adds the queue's count to the six tables' (`PENDING_TABLES` stays six; the test says why). The gate (sign-out and *Start over* alike) sends the queue before it counts, so a wipe only ever empties an empty queue: that makes the spec's "*Start over* keeps it" moot, and DESIGN.md says so.
- [ ] **Step 4:** Run `npx jest src/cloud src/db`. Expected: PASS.
- [ ] **Step 5:** Commit — "Suggestions wait on the phone and go with the next sync (#54)".

### Task 15: A confirmation sheet

**Files:**
- Create: `src/components/ConfirmSheet.tsx`, `src/components/ConfirmSheet.test.tsx`
- Modify: `src/theme/styles.ts` (`confirmSheet*` styles from the board: a surface group with a muted mono line over one action, then a separate *Cancel*)

**Interfaces:**
- Produces: `ConfirmSheet({ scheme, visible, line, actionLabel, onAction, onClose }: { scheme: ColorScheme; visible: boolean; line: string; actionLabel: string; onAction: () => void; onClose: () => void })`, a `Modal` like `MapLayersSheet`; the cancel label is the app's existing *Cancel*.

- [ ] **Step 1: Write the failing tests:** `shows the line and the action`, `the action calls onAction then onClose`, `Cancel and the scrim call onClose only`.
- [ ] **Step 2:** Run `npx jest src/components/ConfirmSheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit — "A confirmation sheet (#54)".

### Task 16: New dive site and New dive centre: who sees it

**Files:**
- Create: `src/domain/placeSharing.ts`, `src/domain/placeSharing.test.ts`
- Modify: `src/screens/NewPlaceScreen.tsx` (props, head :580, foot :957), `src/i18n/en.ts:1483`, `src/i18n/cs.ts`
- Test: `src/screens/NewPlaceScreen.test.tsx`

**Interfaces:**
- Consumes: `createDiveSite/Center(…, sharing)` (Task 11), `useTrusted()` (Task 13).
- Produces: `type SharingChoice = 'everyone' | 'onlyMe'`; `sharingLine(input: { kind: PlaceKind; mode: 'new' | 'edit'; state: PlaceState | null; choice: SharingChoice; trusted: boolean; hasPosition: boolean }): { key: TranslationKey; ink: boolean }` — the spec's caption table (new) and Edit's lines (`inReview`, `leaveReview`, `onlyMe`, `onlyMeShort` for `notAdded`, `everyone` never `trusted` for `notAdded`); `canSave(input: { name: string; choice: SharingChoice | null; hasPosition: boolean }): boolean`. `NewPlaceScreen` props become `{ kind: PlaceKind; mode?: 'new' | 'edit' | 'suggest'; id?: string }`.

- [ ] **Step 1: Write the failing tests:** `placeSharing.test.ts` as tables (every row of the spec's caption table; `needsPosition` outranks the rest; `canSave` with and without a position for each choice). `NewPlaceScreen.test.tsx`: `a signed-in diver sees the chips with Everyone chosen`, `Save is quiet with Everyone and no position`, `Only me saves with the name alone`, `a guest sees no chips and the guest head`, `saving writes pending or private`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement**: chips in the form's one-of-two idiom at the foot above Save, the line under them (`newPlaceNoteText`, in `fg` when `ink`), the head notes, the i18n keys of this task (Global Constraints' table).
- [ ] **Step 4:** Run them, `npx jest src/i18n`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit — "New place: who sees it, and a shared place needs its position (#54)".

### Task 17: The place's page: its state, sharing, and the top-row word

**Files:**
- Create: `src/components/place/PlaceStateCard.tsx`, `src/components/place/PlaceStateCard.test.tsx`
- Modify: `src/screens/DiveSiteScreen.tsx:541`, `src/screens/DiveCenterScreen.tsx:310`, `src/theme/styles.ts`, `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/DiveSiteScreen.test.tsx`, `src/screens/DiveCenterScreen.test.tsx`

**Interfaces:**
- Consumes: `placeStateOf` (Task 12), `setPlaceSharing` (Task 11), `useTrusted` (Task 13), `ConfirmSheet` (Task 15).
- Produces: `PlaceStateCard({ scheme, kind, state, hasPosition, rejectionNote, onShare }: { …; state: Exclude<PlaceState, 'public'>; rejectionNote: string | null; onShare: () => void })` — the surface card without #93's outline; *Share with the community* (outlined action, quiet at 0.35 with `shareNeedsPosition` in ink when `hasPosition` is false) only for `onlyYours`; the *Our note* block only for `notAdded` with a note. The top row gets a trailing word in #93's place (`detailTopBar`/`detailAction` styles): *Edit* for an own non-public place → `/site/[id]/edit`; *Suggest a correction* for a public one → `/site/[id]/suggest`, or for a guest a `ConfirmSheet` (`suggest.guestSheet`, `accountOffer.action` → `router.push('/account')`). Sharing: signed in → `ConfirmSheet` with `sharing.everyone` or, for a trusted diver, `sharing.trusted` → `setPlaceSharing(…, 'pending')`; guest → `ConfirmSheet` (`placeState.guestShare`, sign-in).

- [ ] **Step 1: Write the failing tests:** card cases per state (button only for `onlyYours`; quiet without a position; note only for `notAdded` with one); page cases: `own place in review shows the card and Edit`, `a public place shows Suggest a correction`, `pressing Share asks first, then the card reads In review`, `a trusted diver's sheet says it goes public on sync`, `a guest's Share and Suggest open the sign-in sheet`, the same for a centre.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement**, with this task's i18n keys.
- [ ] **Step 4:** Run them, `npx jest src/i18n`, `npm run typecheck`, `npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit — "A place's page says its state and shares from its card (#54)".

### Task 18: Edit

**Files:**
- Create: `src/app/site/[id]/edit.tsx`, `src/app/center/[id]/edit.tsx`
- Modify: `src/screens/NewPlaceScreen.tsx`
- Test: `src/screens/NewPlaceScreen.test.tsx`

**Interfaces:**
- Consumes: `updateDiveSite/Center` (Task 11), `sharingLine` (Task 16).
- Produces: routes rendering `<NewPlaceScreen kind="site" mode="edit" id={id} />` (and `center`).

- [ ] **Step 1: Write the failing tests:** `edit opens filled in, titled Edit dive site, with Cancel and Save changes`, `in review the chips say Everyone with the review line; Only me shows the leave line and saving takes it out`, `a place not added shows Only me with only who sees it, and Everyone sends it to review`, `no near-match offer in edit`, `a guest's edit has no chips`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** (spec's *Edit*); if `NewPlaceScreen.tsx` becomes hard to read, move the fields into `src/components/place/PlaceFields.tsx` in this task.
- [ ] **Step 4:** Run them and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit — "Edit a place while it is yours (#54)".

### Task 19: Suggest a correction

**Files:**
- Create: `src/app/site/[id]/suggest.tsx`, `src/app/center/[id]/suggest.tsx`, `src/domain/suggestion.ts`, `src/domain/suggestion.test.ts`
- Modify: `src/screens/NewPlaceScreen.tsx`, `src/screens/DiveSiteScreen.tsx`, `src/screens/DiveCenterScreen.tsx` (the sent line)
- Test: `src/screens/NewPlaceScreen.test.tsx`, `src/screens/DiveSiteScreen.test.tsx`

**Interfaces:**
- Consumes: `queueSuggestion` (Task 14).
- Produces: `suggestionFields(kind: PlaceKind, original: DiveSite | DiveCenter, edited: NewDiveSiteInput | NewDiveCenterInput): Record<string, unknown>` — only changed fields, under wire names (`latitude`/`longitude`, snake_case); `markSuggestionSent(placeId: string): void` and `takeSuggestionSent(placeId: string): boolean` (one-shot, module level, in `suggestion.ts`).

- [ ] **Step 1: Write the failing tests:** `suggestionFields sends only what changed, under wire names, and never a cleared position`; screen: `the note comes first`, `a changed field shows was …`, `Send is quiet until a field changed or a note is written`, `Send queues the suggestion and closes`, `the place page shows the sent line once`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement** (spec's *Suggest a correction*), with this task's i18n keys; the position block cannot clear a public place's position.
- [ ] **Step 4:** Run them, `npx jest src/i18n`, `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit — "Suggest a correction to a public place (#54)".

### Task 20: DESIGN.md and the READMEs

**Files:**
- Modify: `DESIGN.md` (§0.6, §2.3, §5, §6, §7, §8, §9, §10 as the spec's *DESIGN.md* lists), `scripts/catalogue/README.md` (anything Task 10 left), `supabase/README.md` (file table entry for file 10)

- [ ] **Step 1:** Write each section the spec lists, plus §10 entries for `approved_via`/`trust` replacing the booleans, file 10, `ConfirmSheet`, and the new styles in §0.6.
- [ ] **Step 2:** `grep -n "#54 will\|until #54" DESIGN.md scripts supabase src` → only past-tense mentions remain.
- [ ] **Step 3:** Commit — "DESIGN.md for #54".

### Task 21: Check it all, then the PR

- [ ] **Step 1:** Run CI's checks (Global Constraints), `supabase/tests/run.sh fresh …` and `upgrade …`, and the catalogue tests with `PONOR_TEST_DATABASE_URL`. Expected: all pass; write the counts down.
- [ ] **Step 2:** Rebase on `origin/main`; re-run Step 1 if anything moved.
- [ ] **Step 3:** iPhone simulator, dark and light, en and cs: the spec's *On the iPhone simulator* list. The project has none of the SQL until the owner pastes it after the merge, so the states are set by writing rows into the simulator's SQLite, as earlier issue sessions did; the server half is proven by the SQL runs. Screenshots to the `pr-screenshots` branch.
- [ ] **Step 4:** Open the PR: title "New places are checked before they go public (#54)", body with what changed, the SQL proof runs, the screenshots, *Applying #54* to paste before the build, and `Closes #54`. No links to the canvas.
- [ ] **Step 5:** Stop the container: `docker rm -f ponor-pg54`.
- [ ] **Step 6 (after the owner merges):** he pastes *Applying #54* and a TestFlight build follows; board `b54` moves from *Work in progress* to page B (*Creation and pickers*) and the Reference card back to "none right now"; #22 is ticked.

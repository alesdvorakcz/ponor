# Your own version of a site or centre (#55) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A diver keeps their own values for a public site or centre, visible only to them, and decides on *Suggest a correction* whether to suggest them to everyone; every place they read shows their version, and each field says whether it is theirs, waiting for approval, or matching.

**Architecture:** A private synced table `place_versions` (keyed by owner and the place's id) holds only the fields that are the diver's, plus `waiting` marks the server writes. One pure module (`domain/ownVersion.ts`) lays a version over a place; the catalogue's reads and hooks call it, so every screen downstream reads the diver's version unchanged. The server marks waiting fields when it files a suggestion, clears them when the admin applies or declines, and a trigger folds away any value that comes to equal the public one.

**Tech Stack:** Supabase Postgres (plpgsql, RLS) · Expo + TypeScript · expo-sqlite + Drizzle · i18next (en, cs) · Jest · `node --test` for `scripts/` · the throwaway `postgis/postgis:16-3.4` harness in `supabase/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-09-own-version-design.md` (board approved 2026-12-09; read it before any task — this plan says how, the spec says what and why).

## Global Constraints

- **#115 merges before this PR.** Build on `main` now; Task 15 rebases on #115 and stops if it is not merged. (Spec, *Order of work*.)
- **Migration files describe a fresh install.** No `alter table` in `supabase/migrations/`; upgrades are pasted from `supabase/README.md`'s *Applying #55*. Column types only `uuid`, `text`, `integer`, `double precision`, `jsonb`, `timestamptz`, `geography`; no `check`, enum or `boolean` (`schemaParity.test.ts`).
- **New server file 11:** `supabase/migrations/20260902091000_place_versions.sql` — the table, its RLS, `place_value_equal`, the helpers, and the two triggers. Files 4, 6 and 10 are edited in place (their functions are `create or replace`).
- **Every new table and function is revoked from `anon` and `authenticated` by name**, then: `place_versions` `select, insert, update` to `authenticated`; `place_value_equal` `execute` to `authenticated` (the push runs as the caller). Everything else stays revoked.
- **Values:** primary key `(user_id, id)`; `id` = the place's id; `kind` ∈ `'site' | 'center'` (the phone's `PlaceKind`; the server's own functions say `'centre'` — translate at their call); `fields` `jsonb not null default '{}'` keyed by wire names (`suggestible_fields`' keys, the position as `latitude` + `longitude`); `waiting` `jsonb not null default '{}'` = `{ wire field: suggestion id }`; sets compared without order: `entry`, `site_types`, `services`, `agencies` (wire) / `entry`, `siteTypes`, `services`, `agencies` (row); `alt_names` is ordered. Drizzle migration **0019**. `EXPORT_VERSION` **3 → 4**. SQL container **`ponor-pg55`** on **55455**.
- **The phone never writes `waiting`, and the push never takes it** (spec, Approaches 3).
- **The overlay is for reading, never writing:** the push (`pending…`), the pull, the supplements, the export's own catalogue rows and merge targets read the place as held.
- **Words are copied, never retyped**, from the spec's *Words* table (site) and its centre note; key names are fixed below. The Czech UI uses *vy*.
- **Colour encodes depth only:** no colour literals; new styles from tokens in `src/theme/styles.ts`; controls monochrome.
- **Public repo:** no artifact links, Supabase URLs or keys, account ids or real dive data in commits or the PR. Branch `issue-55-own-version`; PR body `Closes #55`; the owner merges.
- **CI's checks** (all before the PR): `npm run typecheck` · `npm run lint` · `npm test -- --ci` · `node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs' 'scripts/catalogue/*.test.mjs'`.

**i18n keys** (en.ts and cs.ts; `{site|center}` = both variants, built from `PlaceKind`):

| Spec's words row | Key | Note |
|---|---|---|
| Suggest page head | `suggest.head.{site\|center}` | changed; the same sentence for both |
| A guest's form head | `suggest.headGuest` | new |
| The chips' label | `suggest.whoSees` | new |
| Everyone / Only me | `suggest.sharing.{site\|center}.everyone` / `.onlyMe` | new; centre: *the centre stays as it is* / *ostatním centrum zůstane, jak je* |
| Only me's button | `suggest.saveMine` | new |
| Only me, nothing changed | `suggest.nothingMine` | new |
| Sent · Everyone | `suggest.sent.{site\|center}` | changed; the same sentence for both |
| Saved · Only me | `suggest.saved.{site\|center}` | new; centre: *the centre as it was* / *centrum vidí dál tak, jak bylo* |
| — | `suggest.guestSheet` | **removed** |
| Field state | `ownVersion.yours` / `ownVersion.waiting` | new |
| Position | `ownVersion.positionYours` / `ownVersion.positionWaiting` | new |
| Under tiles / an emptied field | `ownVersion.field` (`{{field}} · yours`) / `ownVersion.fieldWaiting` (`{{field}} · yours · waiting for approval`; cs `{{field}} · vaše verze · čeká na schválení`) | new |
| The disclosure | `ownVersion.public` | new |
| Opened | `ownVersion.publicValue` (`public {{value}}`) | new; an empty public value is `—` |
| Position opened | `ownVersion.publicPosition` (`public {{position}} · {{distance}} away`) | new |
| Overwritten | `ownVersion.usePublic` | new |

## Review Focus

1. **Two divers hold a version of the same place.** A's push, pull and *Use the public version* never touch B's row; each pulls only their own; deleting A's account leaves B's. *(Task 1 and Task 2, SQL.)*
2. **A diver queues a suggestion, then changes the same field again with *Only me* before any sync.** The line reads *yours*, not *waiting*, on the phone at once and after the sync: the push drops nothing (there was no mark), the filing does not mark (the value differs). *(Task 3 SQL; Task 8 `fieldStates`.)*
3. **The position as a pair.** *Use the public version* on the position drops both `latitude` and `longitude`; a version left empty becomes a tombstone and is revived under the same id by the next save; a version holding only one of the pair (another client's) is read as no position of the diver's. *(Task 6; Task 8.)*
4. **A value that already equals the public one** (an old server that never folded, or a pull that arrived before the version's): the page says nothing about the field and offers no *Use the public version*; the overlay still returns the same value. *(Task 8; Task 12.)*
5. **A corrupt or foreign version row** (`fields` not an object, a key this build does not know, a `kind` that is neither word): the phone reads the place as public and the logbook still opens; the server stores only allowed keys and never fails the push. *(Task 2 SQL; Task 6 decoder; Task 8 overlay.)*

---

### Task 0: Start, and the SQL container

**Files:** none changed.

- [ ] **Step 1:** In the worktree, `git fetch origin && git rebase origin/main` (the branch holds only `docs/` commits). Note in the ledger whether #115 is merged (`gh pr list --search 115 --state all`); this plan starts either way.
- [ ] **Step 2:** Run CI's checks. Expected: all pass.
- [ ] **Step 3:** `docker run -d --name ponor-pg55 -e POSTGRES_PASSWORD=pg -p 55455:5432 postgis/postgis:16-3.4`. Expected: `docker ps` lists it. Point `supabase/tests/run.sh` at it (`PGPORT=55455`), as its README says.

### Task 1: The table, its rules, and the equality (server file 11)

**Files:**
- Create: `supabase/migrations/20260902091000_place_versions.sql`
- Modify: `supabase/tests/run.sh` (take the *Applying* number as an argument, default the newest), `supabase/tests/README.md`
- Create: `supabase/tests/own_versions.sql`
- Modify: `src/db/schemaParity.test.ts` (`ACCOUNT_DELETION` gains `place_versions.user_id` cascade), `supabase/migrations/20260902090500_catalogue_rpcs.sql` (the FK comment block: add `center_edits.suggested_by`, `contributors.user_id`, `place_versions.user_id`)

**Interfaces:**
- Produces: `public.place_versions (id uuid not null, user_id uuid not null references auth.users on delete cascade, kind text not null, fields jsonb not null default '{}', waiting jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz, primary key (user_id, id))`; indexes `(user_id, updated_at)` and `(id)`.
- Produces: `public.place_value_equal(p_field text, p_a jsonb, p_b jsonb) returns boolean` — immutable; a JSON string trimmed, `''` and JSON `null` and SQL null all equal; arrays of the four set fields compared sorted; `alt_names` and every other array in order; numbers by value.

- [ ] **Step 1: Write the failing SQL cases** in `own_versions.sql` (helpers `test.as_user`, `test.as_guest`, `test.as_owner` as `review.sql` has them): `the table exists with its key` · `a diver reads and writes only their own rows` · `two divers hold versions of one place` (same `id`, two `user_id`s, both stored) · `a guest reads nothing` · `no client deletes` · `place_value_equal`: `('entry','["boat","shore"]','["shore","boat"]')` true; `('alt_names','["a","b"]','["b","a"]')` false; `('description','" x "','"x"')` true; `('description','""','null')` true; `('max_depth_m','18','18.0')` true.
- [ ] **Step 2:** `supabase/tests/run.sh fresh supabase/tests/own_versions.sql`. Expected: FAIL (no table).
- [ ] **Step 3: Implement** file 11's table, indexes, RLS (file 3's `gear_items` block as the pattern), revokes and grants, and `place_value_equal`. `run.sh`: replace the hard-coded `### Applying #54` with `### Applying #${SECTION}`.
- [ ] **Step 4:** Run the SQL file again and `npx jest src/db/schemaParity.test.ts`. Expected: PASS (the parity test fails until the phone's table exists in Task 6 — add the table to its server-only exception for now, naming Task 6, and remove that in Task 6).
- [ ] **Step 5:** Commit — "place_versions on the server (#55)".

### Task 2: The push and the pull carry versions (file 4)

**Files:**
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (`push_changes`: the known-tables list and a block after `gear_items`; `pull_changes`: `v_tables` and a page after `gear_items`)
- Modify: `src/db/syncRpcParity.test.ts` (the held join and conflict target for `place_versions` are `(user_id, id)` — one named exception; the UUIDv7-id check excuses this table)
- Test: `supabase/tests/own_versions.sql`

**Interfaces:**
- Consumes: Task 1's table.
- Produces: `push_changes` accepts key `place_versions`; answers with the stored rows (through `sync_row`); `pull_changes` returns `place_versions` pages for the caller, after `gear_items`.

- [ ] **Step 1: Write the failing SQL cases:** `a pushed version is stored for the caller` · `fields keep only suggestible keys` (push `{"name":"x","status":"active","zzz":1}` for a site → stored `{"name":"x"}`) · `an unknown kind stores no fields` · `waiting is never taken from the push` (push `waiting` `{"name":"<uuid>"}` → stored `{}`) · `a pushed change to a field drops its mark` (held `fields {"name":"a"}`, `waiting {"name":E}`; push `{"name":"b"}` → `waiting {}`; push `{"name":"a"}` again leaves another field's mark alone) · `a version of a place the caller cannot see is stored` · `two divers push the same place id` (both stored; each answer carries only the caller's row) · `the pull pages versions by (updated_at, id) for the caller only` · `a tombstone pushes and pulls`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement** the push block as `gear_items`' with: the held join `held.user_id = v_uid and held.id = (pushed.value->>'id')::uuid`; `on conflict (user_id, id) do update`; `fields` filtered by `suggestible_fields(case kind when 'center' then 'centre' else kind end)` (an unknown kind → `'{}'`); `waiting` = the held row's less every key whose pushed `fields` value is not `place_value_equal` to the held one (`'{}'` for a new row). The pull page as `gear_items`' (`user_id = v_uid`).
- [ ] **Step 4:** Run the SQL file, `npx jest src/db/syncRpcParity.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit — "The push and the pull carry place versions (#55)".

### Task 3: Suggestions mark versions; the review functions clear them; the fold

**Files:**
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql` (`suggest_site_edit`, `suggest_center_edit`)
- Modify: `supabase/migrations/20260902090900_review.sql` (`apply_place_edit`, `reject_place_edit`, `file_late_edit`, `merge_place`)
- Modify: `supabase/migrations/20260902091000_place_versions.sql` (helpers and triggers below)
- Test: `supabase/tests/own_versions.sql`

**Interfaces:**
- Produces (file 11, all `security definer`, revoked from both client roles):
  - `public.mark_version_waiting(p_user uuid, p_place uuid, p_fields jsonb, p_edit uuid) returns void` — for each key of `p_fields` the user's live version holds with a `place_value_equal` value, set `waiting[key] = p_edit`; stamp `updated_at` when anything changed.
  - `public.clear_version_marks(p_user uuid, p_place uuid, p_edit uuid) returns void` — remove every mark whose value is `p_edit`; stamp when changed.
  - `public.write_late_version(p_user uuid, p_kind text, p_place uuid, p_fields jsonb, p_edit uuid) returns void` — upsert the user's version (create, or revive a tombstone), lay `p_fields` over `fields`, mark each with `p_edit`.
  - `public.move_place_versions(p_from uuid, p_into uuid) returns void` — per user: the survivor's version gains every field it lacks, no marks; the merged place's version becomes a tombstone.
  - Trigger function `public.fold_place_versions()` — `after update` on `dive_sites` and `dive_centers`, when a suggestible column or `location` changed: for every live version of `new.id`, drop each field `place_value_equal` to `sync_site(to_jsonb(new), new.location)`'s value and its mark; stamp when changed; tombstone a version left with no field.
  - Trigger function `public.forget_suggestion_marks()` — `after delete` on `site_edits` and `center_edits`: `clear_version_marks(old.suggested_by, old.site_id | old.center_id, old.id)` when `suggested_by` is not null.

- [ ] **Step 1: Write the failing SQL cases:** `a suggestion marks the fields the version holds with that value` (version `{"max_depth_m":18,"name":"x"}`, suggestion `{"max_depth_m":18,"name":"y"}` → `waiting {"max_depth_m":id}` only) · `a suggestion without a version marks nothing` · `apply clears its marks and the fold drops the matching field` (version `{"max_depth_m":18}` waiting; apply → version tombstoned) · `apply with other values clears the mark and keeps the field` (apply `p_fields {"max_depth_m":20}` → `fields {"max_depth_m":18}`, `waiting {}`) · `reject clears its marks only` · `deleting a suggestion clears its marks` (Studio delete; `erase_place` path) · `the fold reaches other divers holding the same value` · `the fold runs on a hand edit and leaves other fields` · `a late edit becomes the creator's version, waiting` (the #54 late-edit setup from `review.sql`: the version holds the late fields, each marked with the new `site_edits.id`; the push still succeeds) · `a merge moves a version to the survivor` (survivor without a version → gets the fields, no marks; with one → keeps its own fields, gains the others; the old version is a tombstone).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** Suggest functions: after the insert, `perform mark_version_waiting(v_uid, p_site_id, p_fields, p_id)` (only when the insert stored a row; a repeat with the same id marks nothing new). `apply_place_edit` / `reject_place_edit`: read `suggested_by` with the row; call `clear_version_marks` before the place update. `file_late_edit`: `insert … returning id into v_edit`, then `write_late_version(v_uid, case p_kind when 'centre' then 'center' else p_kind end, p_place_id, p_fields, v_edit)`. `merge_place`: `perform move_place_versions(p_id, p_into)` after the update. The two triggers in file 11.
- [ ] **Step 4:** Run `own_versions.sql` and `review.sql` (it must still pass whole). Expected: PASS.
- [ ] **Step 5:** Commit — "Suggestions and reviews keep place versions right; matching values fold (#55)".

### Task 4: *Applying #55*, the *Applied* log, proven on an upgrade

**Files:**
- Modify: `supabase/README.md` (intro and file table: file 11; *Applying #55*; *Applied* entries for #93 and #54)
- Modify: `supabase/tests/seed_upgrade.sql` if the upgrade needs a place and a suggestion to exist (it does: a public site with an open suggestion)
- Test: `supabase/tests/run.sh upgrade` with section 55

- [ ] **Step 1:** Write *Applying #55*: one ```` ```sql ```` block, `begin; … commit;`, `-- the whole of migrations/20260902091000_place_versions.sql (file 11)` then files 4, 6 and 10 the same way; the order note (file 11 first: files 4, 6 and 10 call its helpers); *paste it before installing a build with #55* (the push of an unknown table is refused, 42P01); *pasted again changes nothing* with the reason per statement; check queries: the table and its key, `has_table_privilege('anon','public.place_versions','select')` false, the two triggers present.
- [ ] **Step 2:** *Applied*: the owner's report of #93's run (2026-12-06: the paste and the import) and #54's (2026-12-07: all five blocks, checks as expected, no place taken off the list) — exactly as the owner reports them when asked before the PR; leave a `TODO(owner)` line until then and list it in the ledger. No sentence claims what is on the project now.
- [ ] **Step 3:** `SECTION=55 supabase/tests/run.sh upgrade supabase/tests/own_versions.sql`. Expected: PASS; pasted twice, the data snapshot is unchanged; the schema dump equals the fresh run's.
- [ ] **Step 4:** `npx jest src/db/syncRpcParity.test.ts` (it reads every README `sql` block). Expected: PASS.
- [ ] **Step 5:** Commit — "Applying #55, proven on an upgrade".

### Task 5: The catalogue reset clears versions on imported places

**Files:**
- Modify: `scripts/catalogue/db.mjs` (`applyReset`, `countResetRows`)
- Test: `scripts/catalogue/db.test.mjs`

- [ ] **Step 1: Write the failing test** `applyReset tombstones the versions of imported places and stamps them` (a version of an imported site and one of a diver's own place: the first gets `deleted_at` and a new `updated_at`, `fields` `{}`; the second is untouched) and `countResetRows counts them`.
- [ ] **Step 2:** `node --test scripts/catalogue/db.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** in the reset's transaction, beside its deletion of `site_edits` / `center_edits`: `update public.place_versions set fields = '{}', waiting = '{}', deleted_at = now(), updated_at = now() where deleted_at is null and id in (<the imported places>)`. The reset's summary counts them.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit — "The reset clears place versions on imported places (#55)".

### Task 6: The phone's table and its repository

**Files:**
- Modify: `src/db/schema.ts` (`jsonObject<T>()` beside `jsonArray`; `placeVersions` after `gearItems`)
- Create: `src/db/migrations/0019_place_versions.sql` (+ `meta/0019_snapshot.json`, `_journal.json`, `migrations.js` via `npm run db:generate -- --name place_versions`; header comment as `0012_gear_items.sql`'s; no watermark reset — spec, *The window after the paste*)
- Modify: `src/domain/suggestion.ts` (export `PLACE_FIELDS: Record<PlaceKind, readonly (readonly [wire: string, key: string])[]>` and `sameValue(key, a, b)`)
- Create: `src/db/placeVersions.ts`
- Test: `src/db/placeVersions.test.ts`, `src/db/schemaParity.test.ts`, `src/db/migrationUpgrade.test.ts`, `src/db/dirty.test.ts`, `src/db/wipe.test.ts`, `src/db/batches.test.ts`

**Interfaces:**
- Produces: `placeVersions = sqliteTable('place_versions', { id: text PK, kind: text notNull, fields: jsonObject<Record<string, unknown>>('fields') notNull default '{}', waiting: jsonObject<Record<string, string>>('waiting') notNull default '{}', createdAt, updatedAt, deletedAt, dirty: dirtyFlag() })`. `jsonObject` reads anything that is not a JSON object as `{}`.
- Produces in `src/domain/types.ts` (beside `GearItem`, so `domain/` never imports `db/`): `type OwnVersion = { readonly id: string; readonly kind: PlaceKind; readonly fields: Readonly<Record<string, unknown>>; readonly waiting: Readonly<Record<string, string>> }`.
- Produces (`src/db/placeVersions.ts`):
  - `saveOwnChanges(db: Db, kind: PlaceKind, placeId: string, changed: Readonly<Record<string, unknown>>, publicPlace: DiveSite | DiveCenter): Promise<void>` — `changed` by wire names; lays it over `fields`, drops each field `sameValue` to the public one (position by its pair), revives a tombstone, tombstones an empty version, never writes `waiting`; a no-op write does not stamp.
  - `dropOwnField(db: Db, kind: PlaceKind, placeId: string, field: string): Promise<void>` — `field` is a wire name or `'position'` (both halves).
  - `placeVersionRowsQuery(db: Db)` (live, `liveRows`), `toOwnVersions(rows: unknown[]): OwnVersion[]` (drops a row whose `kind` is neither word), `listOwnVersions(db: Db): Promise<OwnVersion[]>`, `getOwnVersion(db: Db, id: string): Promise<OwnVersion | null>`.
  - The sync wrappers, `gearItems.ts`' names with `PlaceVersion`: `pendingPlaceVersions`, `clearPlaceVersionDirtyFlags`, `countPendingPlaceVersions`, `PulledPlaceVersion`, `applyPulledPlaceVersions`, `adoptPlaceVersions`, `tombstoneAllPlaceVersions`, `wipePlaceVersions`.

- [ ] **Step 1: Write the failing tests:** `0019 adds place_versions and keeps every row` (previous tag `0018_suggestion_queue`) · `a corrupt fields value reads as {}` · `saveOwnChanges stores only the changed fields and marks the row dirty` · `a field set back to the public value folds` · `the position goes and folds as a pair` · `the last field dropped makes a tombstone; the next save revives the same id` · `saveOwnChanges never writes waiting` (a pulled row's marks survive a save of another field) · `a save that changes nothing does not stamp` · the sync wrappers against `dirty.ts`' contract. `schemaParity`: the table matches the server's less `user_id`, plus `dirty`; `fields` and `waiting` are named object columns (not sets). `dirty.test.ts`: the write-path and owner census lists gain the new writers. `wipe.test.ts`, `batches.test.ts`: the table counts.
- [ ] **Step 2:** `npx jest src/db/placeVersions.test.ts src/db/schemaParity.test.ts src/db/migrationUpgrade.test.ts src/db/dirty.test.ts src/db/wipe.test.ts src/db/batches.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as `db/gearItems.ts` is written (the write contract, `stampLocalWrite`, `liveRows`); `sameValue` and `PLACE_FIELDS` from `domain/suggestion.ts` decide "the same" and the wire ↔ row names. Remove Task 1's temporary parity exception.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit — "The phone keeps the diver's place versions (#55)".

### Task 7: The sync carries versions

**Files:**
- Modify: `src/cloud/sync.ts` (`SYNCED_TABLES`: after `gearItems`; not in `GUEST_CATALOGUE_TABLES`)
- Modify: `src/cloud/localLogbook.ts` (`eraseEverything`: `wipePlaceVersions`; `adopt`: `adoptPlaceVersions`)
- Modify: `src/cloud/usePendingChanges.ts` (`PENDING_TABLES` and the sum)
- Modify: `src/testing/fakeSyncServer.ts` (the table: owner column, pull order after `gear_items`, account-deletion cascade, the `'{}'` default in `blank()`, **the key `(owner, id)` for this table alone**, `fields` filtered by the suggestible names, `waiting` kept server-side and dropped per changed field, the suggest RPCs marking the caller's version as file 6 does)
- Test: `src/cloud/sync.test.ts`, `src/cloud/localLogbook.test.ts`, `src/cloud/usePendingChanges.test.tsx`, `src/testing/fakeSyncServer.test.ts` (if present)

**Interfaces:**
- Consumes: Task 6's wrappers.

- [ ] **Step 1: Write the failing tests:** the table lists and counts (`toBe(6)` → `7` where they count synced tables) · `a version saved offline pushes, and its answer clears the flag` · `a pulled version replaces a clean local row and never a dirty one` · `waiting comes back from the server after a queued suggestion is sent` (fake server: save with *Everyone*, queue, `syncNow` → the local row's `waiting` holds the suggestion's id) · `start over tombstones versions` · `sign-out erases them and refuses while one is owed` · `a guest's versions are adopted at sign-in and replace the account's version of the same place` (Review Focus 5 of the spec's §7 cost).
- [ ] **Step 2:** `npx jest src/cloud`. Expected: FAIL.
- [ ] **Step 3: Implement.** If #115 has merged and reshaped `localLogbook.ts`, add the lines to its shape.
- [ ] **Step 4:** Run `npx jest src/cloud src/testing`. Expected: PASS.
- [ ] **Step 5:** Commit — "The sync carries place versions (#55)".

### Task 8: One owner of the place as the diver sees it

**Files:**
- Create: `src/domain/ownVersion.ts`
- Test: `src/domain/ownVersion.test.ts`, `src/db/catalogueRpcParity.test.ts` (the tie below)

**Interfaces:**
- Consumes: `OwnVersion` (`domain/types.ts`, Task 6), `PLACE_FIELDS`, `sameValue` (Task 6).
- Produces:
  - `type OwnField = string` — a wire name, or `'position'` for the pair.
  - `type OwnFieldState = 'yours' | 'waiting'`.
  - `overlaySite(site: DiveSite, version: OwnVersion | null | undefined): DiveSite` and `overlayCenter(center: DiveCenter, version: OwnVersion | null | undefined): DiveCenter` — the same row with the version's fields laid over by `PLACE_FIELDS`; the position only as a pair of numbers; a key this build does not know skipped; `null` / `undefined` / another kind's version → the row unchanged (same object).
  - `overlayPlaces<T extends DiveSite | DiveCenter>(kind: PlaceKind, rows: readonly T[], versions: ReadonlyMap<string, OwnVersion>): T[]` — returns the input array itself when no row has a version.
  - `type QueuedFields = { readonly placeId: string; readonly fields: Readonly<Record<string, unknown>> }` — the part of a queued suggestion this reads (`db/suggestionQueue.ts`' `QueuedSuggestion` satisfies it).
  - `fieldStates(kind: PlaceKind, publicPlace: DiveSite | DiveCenter, version: OwnVersion | null, queued: readonly QueuedFields[]): ReadonlyMap<OwnField, OwnFieldState>` — only fields the version holds that differ from the public value; `waiting` when `version.waiting` marks the field (for the position, either half) or a queued suggestion for this place proposes the value the version holds.

- [ ] **Step 1: Write the failing tests:** `a site with no version is returned as is` · `each suggestible field overlays by its row name` (one case per `PLACE_FIELDS` entry, both kinds) · `the position overlays only as a pair` (Review Focus 3) · `an unknown key and a foreign kind are skipped` (Review Focus 5) · `a field equal to the public value has no state` (Review Focus 4: `" Galeb "` vs `"Galeb"`, `["boat","shore"]` vs `["shore","boat"]`) · `a marked field is waiting` · `a queued suggestion of the held value is waiting; of an older value is not` (Review Focus 2) · `overlayPlaces keeps the array when nothing is overlaid`. In `catalogueRpcParity.test.ts`: `place_value_equal's set fields are sameValue's sets` (reads file 11's function text, compares its set list with `SETS`' wire names).
- [ ] **Step 2:** `npx jest src/domain/ownVersion.test.ts src/db/catalogueRpcParity.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pure; no React, no db.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit — "One module lays a diver's version over a place (#55)".

### Task 9: Every read of a place reads the diver's version

**Files:**
- Create: `src/db/useOwnVersions.ts` (live map of the diver's versions)
- Modify: `src/db/useDiveSites.ts`, `src/db/useDiveCenters.ts`, `src/db/useDiveSite.ts`, `src/db/useDiveCenter.ts`, `src/db/usePlaceRow.ts`
- Modify: `src/db/catalogue.ts` (`getDiveSite`, `getDiveCenter`, `listDiveSites`, `listDiveCenters` overlay; the raw `…RowsQuery` / `…RowQuery` builders stay for the hooks and the push)
- Modify: `src/db/exportSource.ts` (its own-catalogue rows read raw: a raw list read beside the overlaid one, `listHeldDiveSites` / `listHeldDiveCenters`)
- Test: `src/db/useDiveSites.test.ts` and siblings, `src/db/catalogue.test.ts`, a new census `src/db/placeReads.test.ts`

**Interfaces:**
- Consumes: Task 6's `placeVersionRowsQuery`, `toOwnVersions`, `listOwnVersions`, `getOwnVersion`; Task 8's overlay.
- Produces: `useOwnVersions(): { versions: ReadonlyMap<string, OwnVersion>; resolved: boolean }`. Each place hook keeps its return shape; `resolved` is true only when both reads have answered. `listHeldDiveSites(db)`, `listHeldDiveCenters(db)` — the rows as held, for the export and anything that must not overlay.

- [ ] **Step 1: Write the failing tests:** each hook and each one-shot read returns the diver's name and position for a place with a version, and the public row once the version is tombstoned; a version written while a hook is mounted re-renders it (the second live read); `resolved` waits for both reads; `pendingDiveSites` still returns the held row (the push never sends a version). The census: no file under `src/screens`, `src/components`, `src/domain`, `src/navigation` or `src/hooks` imports `diveSiteRowsQuery`, `diveSiteRowQuery`, `diveCenterRowsQuery`, `diveCenterRowQuery`, `listHeldDiveSites` or `listHeldDiveCenters`.
- [ ] **Step 2:** `npx jest src/db`. Expected: FAIL.
- [ ] **Step 3: Implement** with a `useMemo` over the two reads in each hook; the one-shot reads read the versions once per call.
- [ ] **Step 4:** `npx jest`. Expected: PASS — the screens' own suites included (they read through the hooks, and a place with no version reads as before).
- [ ] **Step 5:** Commit — "Every place the diver reads is their version (#55)".

### Task 10: The export carries the versions

**Files:**
- Modify: `src/db/exportSource.ts` (`listOwnVersions` in the `Promise.all`), `src/domain/dataExport.ts` (`ExportSource.placeVersions`, the payload, `EXPORT_VERSION = 4` and its docblock)
- Test: `src/db/exportSource.test.ts`, `src/domain/dataExport.test.ts`

- [ ] **Step 1: Write the failing tests:** `the export carries each live version as held, without the dirty flag` and `the export version is 4`; the diver's own catalogue rows in the export are the held rows, not overlaid.
- [ ] **Step 2:** `npx jest src/db/exportSource.test.ts src/domain/dataExport.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit — "The export carries place versions (#55)".

### Task 11: The Suggest page: the choice, a guest's form, what it saves

**Files:**
- Modify: `src/screens/NewPlaceScreen.tsx` (`PlaceGate`: suggest for a guest too; the suggest-mode footer; save)
- Modify: `src/domain/placeSharing.ts` (`suggestLine(kind: PlaceKind, choice: SharingChoice): string` beside `sharingLine` — a sibling, my call recorded in the ledger)
- Modify: `src/domain/suggestion.ts` (`markSuggestionSent(placeId: string, outcome: 'sent' | 'saved')`; `takeSuggestionSent(placeId: string): 'sent' | 'saved' | null`)
- Modify: `src/components/place/PlaceTopWord.tsx` (a guest's *Suggest a correction* pushes `/…/suggest`; its sheet goes), `src/components/place/SuggestionSentLine.tsx` (two sentences)
- Modify: `src/i18n/en.ts`, `src/i18n/cs.ts` (the keys above)
- Test: `src/screens/NewPlaceScreen.test.tsx`, `src/components/place/PlaceTopWord.test.tsx`, `src/components/place/SuggestionSentLine.test.tsx`, `src/domain/suggestion.test.ts`

**Interfaces:**
- Consumes: `saveOwnChanges` (Task 6), `queueSuggestion` (#54), `fieldStates` (Task 8), the overlaid `usePlaceRow` (Task 9).

- [ ] **Step 1: Write the failing tests** (the page opened on a site with a version and a queued suggestion): `a signed-in diver sees Everyone chosen under Who sees your changes, with its line` · `Only me hides the Note and "everyone can read it" and reads Save for me` · `a guest gets the form with no chips, no Note, the guest's head and Save for me` (was: *not found*) · `an unchanged field of the diver's says yours, a changed one says was …` · `Only me saves the version and queues nothing` · `Everyone saves the version and queues only the fields that differ from the public value, with the note` · `Everyone that only sets fields back to public queues nothing and reports saved` · `the button is quiet until a field changed; with Everyone a note alone opens it` · `a guest's Suggest a correction opens the page` · `the sent line says sent or saved`.
- [ ] **Step 2:** `npx jest src/screens/NewPlaceScreen.test.tsx src/components/place src/domain/suggestion.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The chips reuse the create page's `OptionChips` and `SHARING_CHOICES`; the head line under the title is `suggest.head.{kind}` (or `suggest.headGuest`); the state line under an own, unchanged field uses `styles.suggestionWas` and `ownVersion.*` words. Save: `saveOwnChanges(db, kind, place.id, changed, publicPlace)` with `changed` = `suggestionFields(kind, opened, form)`; with *Everyone*, `queueSuggestion` with the subset of `changed` not `sameValue` to `publicPlace` — skipped when that subset is empty and the note is empty; then `markSuggestionSent(place.id, queued ? 'sent' : 'saved')`. `publicPlace` comes from `usePlaceVersion` (Task 12) — if Task 12 is not in yet, read it here with `getDiveSite`'s held twin and move it there in Task 12.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit — "Suggest a correction: Everyone or Only me, and a guest's own version (#55)".

### Task 12: The place's page: a line under each field that is yours

**Files:**
- Create: `src/db/usePlaceVersion.ts`, `src/components/place/OwnVersionLine.tsx`
- Modify: `src/db/suggestionQueue.ts` (`queuedSuggestionRowsQuery(db)` for a live read)
- Modify: `src/screens/DiveSiteScreen.tsx`, `src/screens/DiveCenterScreen.tsx` (lines; the centre's `FactRow` and `LinkRow` gain the `under` slot), `src/components/site/FactRow.tsx` if the line needs more than `under`
- Modify: `src/domain/sitePage.ts` (`OWN_FIELD_ROWS: Record<string, SiteRow | 'description'>` — `site_types`→`siteTypes`, `water_body`→`waterBody`, `entry`→`entry`, `suitable_for`→`suitableFor`, `max_depth_m`→`siteDepth`, `wreck_name`/`wreck_sunk_year`→`wreck`, `alt_names`→`altNames`, `description`→`description`; `withoutOwnRows(rows: readonly SiteRow[], own: ReadonlySet<OwnField>): SiteRow[]`)
- Modify: `src/theme/styles.ts` (`ownVersionLine`, `ownVersionState`, `ownVersionControl`, `ownVersionPublic`, `ownVersionUse` — values in the spec's *Tokens*), `src/i18n/en.ts`, `src/i18n/cs.ts`
- Test: `src/screens/DiveSiteScreen.test.tsx`, `src/screens/DiveCenterScreen.test.tsx`, `src/components/place/OwnVersionLine.test.tsx`, `src/domain/sitePage.test.ts`, `src/db/usePlaceVersion.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 8, 9.
- Produces: `usePlaceVersion(kind: PlaceKind, id: string | null): { version: OwnVersion | null; publicPlace: DiveSite | DiveCenter | null; states: ReadonlyMap<OwnField, OwnFieldState>; resolved: boolean }` (the held row by id under `pickable`, the version, the queued suggestions, all live). `OwnVersionLine` props: `{ label: string; state: OwnFieldState; publicText: string; canUsePublic: boolean; onUsePublic: () => void; scheme }` — a 22 pt row with 48 pt slop, the disclosure toggled in local state.

- [ ] **Step 1: Write the failing tests** (a site with research, a version holding `name`, `description`, the position, `entry`, `max_depth_m` waiting; a centre with `opening_hours` and `phone`): `each field that is the diver's has its line where it is drawn` (name under the name; country under the region line; description under it; position under Show on map; `Entry · yours` under the tiles; inside each fact row) · `Public version opens the public value; the position adds its distance` · `an overwritten field offers Use the public version, a waiting one does not` · `Use the public version drops the field and the line goes` · `a field the diver emptied keeps its named line` · `a field equal to the public value has no line` (Review Focus 4) · `a field that is yours shows no source numbers, no sources give …, no sources' wording, and leaves the section's Sources line` (strip 3b A) · `back from the Suggest page the sent line says sent or saved` · `no line on a place with no version`. `withoutOwnRows` unit cases.
- [ ] **Step 2:** `npx jest src/screens/DiveSiteScreen.test.tsx src/screens/DiveCenterScreen.test.tsx src/components/place src/domain/sitePage.test.ts src/db/usePlaceVersion.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The public value is drawn by the page's own formatter for the field (`format/display.ts`), `—` when empty; the distance is `formatDistance(distanceKm(public, yours))`. The research marks read `withoutOwnRows` and the description's numbers check `states.has('description')`.
- [ ] **Step 4:** Run them, then `npx jest`. Expected: PASS.
- [ ] **Step 5:** Commit — "The place's page says which fields are yours (#55)".

### Task 13: DESIGN.md

**Files:**
- Modify: `DESIGN.md` (§0.6, §4.1, §5, §6, §7, §8, §9, §10 — the spec's *DESIGN.md* list, every *my call* recorded in §10 with its reason)

- [ ] **Step 1:** Write the sections. §7's cost sentence: the count of upserts moves from seven to eight. §4.1: `domain/ownVersion.ts` and `db/placeVersions.ts` rows. §10: one entry per call, and the bend of #54's strip 6 B for *Suggest*.
- [ ] **Step 2:** `npx jest src/testing` (the doc-claim guards, if any read DESIGN.md) and `npm run lint`. Expected: PASS.
- [ ] **Step 3:** Commit — "DESIGN.md: your own version of a place (#55)".

### Task 14: The simulator

**Files:** none in the app; screenshots on `pr-screenshots` (`issue-55/`).

- [ ] **Step 1:** A local dev build on a simulator of its own, Metro on 8083 from the worktree (a gitignored `.claude/launch.json` in the worktree), the dev menu's gear off (`EXDevMenuShowFloatingActionButton -bool NO`). Invented places only.
- [ ] **Step 2:** As a guest (no sync against the project): *Suggest a correction* on a public site → the guest's form; move the pin, add a word to the description, *Save for me*; the page shows the lines; open *Public version* on both; *Use the public version* on the description; the map's mark sits at the diver's pin; the picker's distance follows it. Dark English and light Czech; a centre once.
- [ ] **Step 3:** Fix what the pass shows (each fix with its test), run `npx jest`, commit.
- [ ] **Step 4:** Upload the shots to `pr-screenshots` by git plumbing (one command at a time). Signed-in flows are **not** checked here: a build with #55 cannot sync against an unpasted project. They go to the TestFlight build after the paste.

### Task 15: Check it all, then the PR

- [ ] **Step 1:** `gh pr view` for #115: if it is not merged, stop and say so in the ledger and to the owner (Global Constraints). If merged: `git fetch origin && git rebase origin/main`, resolve `cloud/localLogbook.ts`, DESIGN.md §10, styles and i18n.
- [ ] **Step 2:** Ask the owner which pastes went up since the *Applied* log's last entry; replace Task 4's `TODO(owner)` with his words.
- [ ] **Step 3:** CI's checks; `supabase/tests/run.sh fresh` and `SECTION=55 … upgrade` for `own_versions.sql` and `review.sql`. Expected: all pass.
- [ ] **Step 4:** Push the branch (ask first), open the PR: `Closes #55`, what changed, the screenshots, *Needs your call* (the paste before the build; any ruling made during the build), the SQL runs, what was not checked (signed-in flows).
- [ ] **Step 5:** Copy the SDD ledger to the main checkout's `.superpowers/kept/issue-55/` before the merge.

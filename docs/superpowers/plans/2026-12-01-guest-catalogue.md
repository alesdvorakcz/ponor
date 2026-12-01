# Guests read the community catalogue (#28) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guest (no account) downloads and sees the community sites and centres, read-only, online and offline; signing in pushes only the guest's own places.

**Architecture:** On the server, `anon` gets SELECT on the three catalogue tables, a new `security invoker` `pull_catalogue`, and the three search RPCs without their `28000` refusal (approach A). On the phone, the sync engine runs a catalogue-only pull when nobody is signed in, under a watermark of its own; adoption stops flagging catalogue rows; sign-out still erases everything and the next guest cycle downloads the catalogue again.

**Tech Stack:** Expo + TypeScript, expo-sqlite + Drizzle, Jest (jest-expo) with `src/db/testDb.ts` and `src/testing/fakeSyncServer.ts`, Supabase Postgres SQL files pasted by hand, Docker `postgis/postgis` for the throwaway proof.

**Spec:** `docs/superpowers/specs/2026-12-01-guest-catalogue-design.md` (approved 2026-12-01). Read it first; this plan argues from it.

## Global Constraints

- Worktree `/Users/alesdvorak/Sources/logbook/.claude/worktrees/issue-28-guest-catalogue`, branch `issue-28-guest-catalogue`. Never touch the main checkout (another session works there).
- CI's exact checks, run before calling any task done: `npm run typecheck`, `npm run lint`, `npm test -- --ci`, `node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs'`. Baseline: 186 suites, 4,896 tests green.
- Gate every `git push` on the checks with `&&`, never `;`.
- Repo artifacts (code, comments, DESIGN.md, commits, PR) in English; chat with the owner in Czech.
- Nothing public may carry artifact links, Supabase project URLs or keys, account ids, or real dive data. Never read or print `.env`.
- Docs never claim what is or is not on the owner's project; `supabase/README.md`'s *Applied* log is left alone (the owner logs his paste).
- Theme tokens and i18n only — no colour literals, no inline copy. The i18n sweep in `src/i18n/index.test.ts` (no "online", no "connect…", cs no `připoj-` except `připojení`) must keep passing.
- The anon set, exact: tables `dive_sites`, `dive_centers`, `dive_regions` (SELECT only); functions `pull_catalogue`, `iso_z`, `sync_row`, `sync_site` (file 4) and `search_sites`, `search_centers`, `similar_sites`, `name_fold`, `name_match_floor`, `folded_names`, `alt_names_fold`, `alt_name_similarity`, `best_alt_name` (file 6), plus `site_details` (file 9, unchanged). Nothing else gains `anon`.
- Catalogue size limits (statement timeout, SQLite bound parameters, frozen screen) are #76 step 3's — change none of them here.

## Review Focus

1. **A guest signs in while a guest download is in flight.** Expected: the account's first `pull_changes` still sends `last_pulled_at: null`, and no row that download writes is pushed. → test in Task 3.
2. **A guest launches with no signal.** Expected: outcome `failed`, the retry ladder arms, nothing is written, and the next successful cycle downloads in full. → test in Task 4.
3. **An unreadable keychain.** Expected: treated as a guest — `pull_catalogue` only, never `push_changes`. → test in Task 4.
4. **A guest's dive at a community site that gets merged.** Expected: the guest download repoints the dive to the survivor, as a signed-in pull does. → test in Task 3.
5. **A community row a guest got from live search or *Did you mean*, then sign-in.** Expected: stays clean, never pushed. → test in Task 2.

---

### Task 1: Server — `anon` reads the catalogue (files 3, 4, 6, 9) and the parity tests say so

**Files:**
- Modify: `supabase/migrations/20260902090200_rls.sql` (catalogue sections at ~162–230, header comment ~14)
- Modify: `supabase/migrations/20260902090300_sync_rpcs.sql` (new function after `pull_changes` ~747–818; privileges ~823–842; header ~8, ~81)
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql` (`search_sites` ~403–432, `search_centers` ~538–560, `similar_sites` ~673–704; header ~41–67; privileges ~984–1017)
- Modify: `supabase/migrations/20260902090800_site_research.sql` (comments only: "#28 opens…" → done)
- Test: `src/db/schemaParity.test.ts` (~604–645), `src/db/syncRpcParity.test.ts` (~834–855, ~1135–1167, plus a new describe), `src/db/catalogueRpcParity.test.ts` (~209–316)

**Interfaces:**
- Produces: RPC `pull_catalogue(last_pulled_at timestamptz default null) returns jsonb` → `{ server_time, last_pulled_at, changes: { dive_sites: [...], dive_centers: [...], dive_regions: [...] } }`, rows rendered exactly as `pull_changes` renders them, watermark = `now() - interval '1 minute'` in `iso_z`. Tasks 3 and 6 rely on this name and envelope.

- [ ] **Step 1: Rewrite the parity assertions to the new rule (they fail now)**
  - `schemaParity.test.ts`: replace *"names authenticated on every policy and anon on none"* with: every policy names `to authenticated` **or** is one of exactly three — `dive_sites_select_guest`, `dive_centers_select_guest`, `dive_regions_select_guest` — each `for select to anon using (true)`; no other statement names `anon` except the `revoke … from anon, authenticated` lines and exactly `grant select on table public.dive_sites to anon`, `… dive_centers to anon`, `… dive_regions to anon`. The table-grant count becomes `allTables.length - closed + 3`.
  - `syncRpcParity.test.ts`: *"revokes execute from PUBLIC and grants it to authenticated alone"* becomes: each function has `revoke all on function <sig> from public` and **one** grant line — `to anon, authenticated` for `pull_catalogue`, `iso_z`, `sync_row`, `sync_site`, `to authenticated` for every other; `push_changes` and `pull_changes` never name `anon`. *"reads … the community tables by nobody"* keeps its count of 2 for `pull_changes`.
  - New describe in `syncRpcParity.test.ts`, *"pull_catalogue — a guest's catalogue download (#28)"*: it is `security invoker`, `set search_path = ''`, has no `auth.uid()` and no `28000`; its reads are exactly `dive_sites`, `dive_centers`, `dive_regions`, and **each read's source, `where` and rendering expression equals `pull_changes`' read of the same table** (this test is how "written once" is held — see Step 3); it returns `server_time`, `last_pulled_at` (`v_now - v_overlap`, same `interval '1 minute'`) and `changes`.
  - `catalogueRpcParity.test.ts`: *"grants it to authenticated alone"* → `to anon, authenticated` for `search_sites`, `search_centers`, `similar_sites`, `name_fold`, `name_match_floor`, `folded_names`, `alt_names_fold`, `alt_name_similarity`, `best_alt_name`; `to authenticated` for `suggest_site_edit`, `delete_account`. *"will do nothing at all for a caller with no account"* → only `suggest_site_edit` and `delete_account`; add: `search_sites`, `search_centers`, `similar_sites` contain no `auth.uid()` and no `28000`. Security attributes unchanged (all invoker but `delete_account`).

- [ ] **Step 2: Run them to see them fail**

  Run: `npx jest src/db/schemaParity.test.ts src/db/syncRpcParity.test.ts src/db/catalogueRpcParity.test.ts`
  Expected: FAIL on the new expectations (no guest policies, no `pull_catalogue`, `28000` still present).

- [ ] **Step 3: Change the SQL**
  - File 3: after each catalogue table's signed-in SELECT policy, `grant select on table public.<t> to anon;` and `drop policy if exists <t>_select_guest …; create policy <t>_select_guest on public.<t> for select to anon using (true);` for `dive_sites`, `dive_centers`, `dive_regions`. Separate policies (not a widened one) because #54 will give the two roles different rules. Rewrite the header's "AN ANONYMOUS READER SEES NOTHING" and the catalogue comments to say what is now true and why (#28, the owner's call, approach A, accepted cost).
  - File 4: `create or replace function public.pull_catalogue(last_pulled_at timestamptz default null)` — `language plpgsql volatile security invoker set search_path = ''`, the three catalogue `select … jsonb_agg(…)` blocks copied **verbatim** from `pull_changes` (duplication held identical by Step 1's test rather than a helper, so `pull_changes`' body and its existing parsers stay untouched). Revoke from `public`; `grant execute … to anon, authenticated` for `pull_catalogue`, `iso_z`, `sync_row`, `sync_site`. Comments: why it exists, why no session check, the #60 note (these grants are deliberate).
  - File 6: drop the `v_uid` variable and its `28000` block from `search_sites`, `search_centers`, `similar_sites`; grant the nine functions in Global Constraints `to anon, authenticated`. Correct the header ("WHY EVERYTHING HERE IS `security invoker`…" still holds; the "never `anon`" lines do not).
  - File 9: comment wording only.

- [ ] **Step 4: Run the parity tests to see them pass**

  Run: `npx jest src/db/schemaParity.test.ts src/db/syncRpcParity.test.ts src/db/catalogueRpcParity.test.ts src/db/siteResearchParity.test.ts src/db/textCapsParity.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Server: guests read the catalogue — anon SELECT, pull_catalogue, open search RPCs (#28)"`

---

### Task 2: Sign-in adopts only the guest's own places

**Files:**
- Modify: `src/db/catalogue.ts` (~363–384: remove `adoptDiveSites` / `adoptDiveCenters`; rewrite the wipe docblock ~386–403 that leans on them)
- Modify: `src/cloud/localLogbook.ts` (~3, ~281–290, the adoption doc ~130–145)
- Test: `src/cloud/localLogbook.test.ts` (~133–160), `src/db/dirty.test.ts` (census entries ~693–708), `src/cloud/sync.test.ts`

**Interfaces:**
- Produces: `LocalLogbook.adopt()` unchanged in signature (`() => Promise<number>`), now flagging dives, certifications, gear items and samples only.

- [ ] **Step 1: Write the failing tests**
  - `localLogbook.test.ts`, new: *"leaves the community catalogue clean, so a sign-in pushes only the guest's own places (#28)"* — `applyPulledDiveSites` / `applyPulledDiveCenters` one community row each (clean), `createDiveSite` / `createDiveCenter` one each (the guest's own); `adopt()`; `pendingDiveSites(db)` ids `=== [own site id]`, `pendingDiveCenters(db)` ids `=== [own centre id]`.
  - `sync.test.ts`, new, end to end on the fake server: a guest phone holding a pulled community site and centre plus its own; `adopt()` then `syncNow`; the `push_changes` call's `changes.dive_sites` ids `=== [own]` and `dive_centers` ids `=== [own]`.
  - Review Focus 5, same file: a row written by `searchSites`' path (`applyPulledDiveSites`) before sign-in is not in the push.
  - Update *"flags every row on the device, across every synced table"*: the per-table loop expects `[true]` for the four personal tables and `[false]` for `dive_sites` / `dive_centers` (rows set clean by hand first stay clean); the floor on `SYNCED.length` stays.

- [ ] **Step 2: Run to see them fail** — `npx jest src/cloud/localLogbook.test.ts src/cloud/sync.test.ts -t "#28|own places|flags every row"`. Expected: FAIL (adoption flags the community rows).

- [ ] **Step 3: Implement** — delete the two adopt functions and their calls; remove their entries from `dirty.test.ts`' catalogue-export census; the `localLogbook` docblock says why the catalogue is not adopted (a guest's own places are written dirty and nothing clears that flag without a push, which needs an account; a clean row came from the server).

- [ ] **Step 4: Run to see them pass** — same command, then `npx jest src/db src/cloud`. Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Sign-in adopts only the guest's own sites and centres (#28)"`

---

### Task 3: The guest download — its own watermark and `pullCatalogue`

**Files:**
- Modify: `src/db/syncState.ts` (whole module doc; add the guest row)
- Modify: `src/cloud/sync.ts` (next to `PULL_RPC` ~114 and `pullChanges` ~629)
- Modify: `src/testing/fakeSyncServer.ts` (`call` ~210–230: answer `pull_catalogue`)
- Test: `src/db/syncState.test.ts`, `src/cloud/sync.test.ts`

**Interfaces:**
- Consumes: RPC `pull_catalogue` (Task 1).
- Produces (Task 4 uses them):
  - `src/db/syncState.ts`: `getGuestCatalogueWatermark(db: Db): Promise<string | null>`, `recordGuestCataloguePull(db: Db, serverTimestamp: string): Promise<void>` — the same trim/refuse-empty rules as `recordPull`, keyed by a second row id `'guest_catalogue'`. `getLastPulledAt` / `recordPull` keep reading and writing only the `'sync_state'` row. `forgetLastPulledAt` keeps deleting every row (both watermarks) — its doc says so.
  - `src/cloud/sync.ts`: `export const PULL_CATALOGUE_RPC = 'pull_catalogue'`; `export async function pullCatalogue(db: Db, client: SupabaseClient): Promise<number>` — reads the guest watermark, calls the RPC, applies **only** `dive_sites`, `dive_centers`, `dive_regions` from `changes` (any other key is ignored), runs `followCatalogueMerges`, then records the guest watermark; returns rows written. Throws on failure like `pullChanges` (rows before watermark).
  - Fake server: `pull_catalogue` returns `{ server_time, last_pulled_at, changes }` with the three tables only, same watermark rule as its `pull`.

- [ ] **Step 1: Write the failing tests**
  - `syncState.test.ts`: the two watermarks are independent (recording one leaves the other `null`); `recordGuestCataloguePull('  ')` throws; `forgetLastPulledAt` removes both.
  - `sync.test.ts`, *"pullCatalogue — a guest's download (#28)"*: first call sends `{ last_pulled_at: null }` and writes the server's community sites, centres and regions clean; the second sends the watermark the first returned; `getLastPulledAt(db)` stays `null` throughout; a server answer that also carries `dives` writes no dive; a guest dive whose `site_id` points at a site the download delivers as `merged` into another is repointed to the survivor (Review Focus 4); a refused call leaves rows and the guest watermark untouched.
  - Review Focus 1, deterministic form: one `pullCatalogue` as a guest; then the sign-in's `adopt()`; then a second `pullCatalogue` that lands after it (the in-flight download), with a new community site on the server; then `syncNow` — its `pull_changes` call carries `last_pulled_at: null` and its `push_changes` carries no community row from either download.

- [ ] **Step 2: Run to see them fail** — `npx jest src/db/syncState.test.ts src/cloud/sync.test.ts -t "#28|watermark"`. Expected: FAIL (functions not defined).

- [ ] **Step 3: Implement** — reuse `call`, `readChangeSet`, `fromWireRow` and each table's `apply`; filter by `wireTableName` against the three catalogue tables. Update `syncState.ts`' "exactly one row" text to "one row per watermark, each read by name".

- [ ] **Step 4: Run to see them pass** — same command, then `npx jest src/db src/cloud`. Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Guest catalogue download with a watermark of its own (#28)"`

---

### Task 4: The engine and its triggers — signed out, a cycle downloads the catalogue

**Files:**
- Modify: `src/cloud/syncEngine.ts` (`SyncOutcome` ~97, `cycle` ~182–222, docblocks)
- Modify: `src/cloud/syncTriggers.tsx`
- Modify: `src/screens/DivesScreen.tsx` (~293–304, comment only if the outcome union changes what it says)
- Test: `src/cloud/syncEngine.test.ts` (~94–163), `src/cloud/syncTriggers.test.tsx`

**Interfaces:**
- Consumes: `pullCatalogue` (Task 3).
- Produces: `SyncOutcome` gains `{ readonly kind: 'downloaded'; readonly pulled: number }` — a guest cycle that ran. `skipped` now means only *no backend in this build*. `failed` covers a failed guest download too (and arms the same retry ladder).

- [ ] **Step 1: Write the failing tests**
  - `syncEngine.test.ts`: rewrite the guest refusal — a guest with a pending dive gets `{ kind: 'downloaded', pulled: n }`, and the server saw exactly `['pull_catalogue']` (no `push_changes`, no `pull_changes`). Unreadable session → same (Review Focus 3). No backend → still `skipped`, no call. *"re-reads the session…"*: after the sign-out, the armed save window's cycle calls `pull_catalogue` and never `push_changes`. Offline launch (Review Focus 2): `server.refusal` set → `failed`, retry armed; after `RETRY_FIRST_MS` the retry downloads with `last_pulled_at: null`. Offline sign-out (spec §3.5): a signed-in phone with the catalogue and nothing pending runs `createLocalLogbook(…).wipe()` with the server refusing — the wipe still erases (nothing was owed), no catalogue row and neither watermark remains; the next guest cycle fails, and the retry after `RETRY_FIRST_MS` sends `pull_catalogue` with `last_pulled_at: null` and the community rows are back.
  - `syncTriggers.test.tsx`: resolved and signed out at mount → `stop()` then `request()` once; unresolved → no request; signed in → signed out (sign-out) → `stop()` then `request()`; a local write while signed out arms no `requestAfterSave`; while signed in it still does; foreground return requests in both states.

- [ ] **Step 2: Run to see them fail** — `npx jest src/cloud/syncEngine.test.ts src/cloud/syncTriggers.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement**
  - `cycle`: no client → `skipped`; session read (unreadable → guest); signed in → `syncNow` as today; guest → `pullCatalogue` → `downloaded`; either throwing → `failed`.
  - `useSyncTriggers`: use `resolved` from `useAuthSession`; the session effect does `stop()` and then, if `resolved && userId === null`, `request()`; subscribe `onLocalWrite → requestAfterSave` only while `userId !== null`.
  - Update every docblock in both files that says a guest's cycle does nothing.

- [ ] **Step 4: Run to see them pass** — same command, then `npx jest src/cloud src/screens/DivesScreen.test.tsx`. Expected: PASS.

- [ ] **Step 5: Commit** — `git commit -m "Signed out, a sync cycle downloads the catalogue (#28)"`

---

### Task 5: Copy — the guest empty states go

**Files:**
- Modify: `src/i18n/en.ts` (`map.noSitesGuest` ~1016, `map.noCentresGuest` ~1027, `site.noneGuest` ~1068, `centre.noneGuest` ~1088, and the notes above them ~1019, ~1065), `src/i18n/cs.ts` (~849, ~860, ~899, ~915)
- Modify: `src/screens/MapScreen.tsx` (~756, ~776), `src/screens/DiveSitesScreen.tsx` (~112), `src/screens/DiveCentersScreen.tsx` (~106)
- Test: the screens' tests (`MapScreen.test.tsx`, `DiveSitesScreen.test.tsx`, `DiveCentersScreen.test.tsx`), `src/i18n/index.test.ts`

**Interfaces:** none beyond the keys.

- [ ] **Step 1: Write the failing tests** — in each screen's test, a guest with nothing to show sees exactly the member sentence (spec §3.6 table, en; one cs case per screen).
- [ ] **Step 2: Run to see them fail** — `npx jest src/screens/MapScreen.test.tsx src/screens/DiveSitesScreen.test.tsx src/screens/DiveCentersScreen.test.tsx`. Expected: FAIL (guest sentence shown).
- [ ] **Step 3: Implement** — delete the four `…Guest` keys in both languages; the screens use the remaining key unconditionally (rename `…Member` keys to drop the suffix if nothing else reads it — builder's call, both languages together). Leave `createSiteGuest`, `createCenterGuest`, `newPlace.guestNote` and `accountPerks` as they are. Fix the notes that say "a guest reads no community rows (#28)".
- [ ] **Step 4: Run to see them pass** — same command plus `npx jest src/i18n`. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Guests get the member's empty states — the catalogue reaches them too (#28)"`

---

### Task 6: Prove the SQL on a throwaway Postgres and write *Applying #28*

**Files:**
- Create (gitignored, not committed): `.superpowers/sdd/issue-28/pgcheck/` — copy `apply.sh`, `run.sh`, `shim.sql`, `state.sql` from the main checkout's `/Users/alesdvorak/Sources/logbook/.superpowers/kept/issue-91/pgcheck/`, container renamed `ponor-pg28`; new `applying28.sql`, `access28.sql`.
- Modify: `supabase/README.md` (header list ~3–20, table of files ~28–38 if a description changes, new section *Applying #28 to a project that already has files 1–9* after *Applying #91*)

**Interfaces:**
- Consumes: Task 1's SQL.

- [ ] **Step 1: Build two databases in `postgis/postgis:16-3.4`** — `fresh`: shim + this branch's files 1–9 in order. `upgrade`: shim + `main`'s files 1–9 (`git show ada00b9:<path>`), seeded through `push_changes` with one site and one centre, then `applying28.sql` = `begin;` + Task 1's new file-3 statements + this branch's whole file 4 + whole file 6 + `commit;`. Expected: every file PASS.
- [ ] **Step 2: Compare** — `state.sql` on both (columns, constraints, indexes, function bodies, grants, policies, triggers, RLS flags). Expected: identical.
- [ ] **Step 3: Access as `anon`** (`access28.sql`, `set local role anon`, no JWT sub): `pull_catalogue(null)` returns the seeded site, centre and regions with a watermark; `select count(*)` on the three tables works; `search_sites('…')`, `search_centers('…')`, `similar_sites('…')` answer rows; `insert`/`update` on the catalogue tables → `insufficient_privilege` or RLS refusal; `pull_changes`, `push_changes`, `suggest_site_edit`, `delete_account` → refused; `dives`, `site_edits`, `site_duplicate_suspicions` unreadable. As `authenticated`: `pull_changes` unchanged (same keys and rows as before the paste). Paste `applying28.sql` a second time: changes nothing.
- [ ] **Step 4: Write *Applying #28*** — one `begin … commit` paste (the new file-3 statements, the whole current file 4, the whole current file 6), then install the build; the warning about older builds used signed out (spec §3.1); that the paste can be repeated; one line that it ran on a throwaway Postgres 16 + PostGIS 3.4 on <date> and what was checked. Do not touch *Applied*.
- [ ] **Step 5: Commit** — `git commit -m "supabase/README: Applying #28 (#28)"` (README only).

---

### Task 7: DESIGN.md, the remaining comments, and the full check

**Files:**
- Modify: `DESIGN.md` §5 (M2a's anon paragraph ~550; guest-creates bullet ~574; RPC list and `site_details` note ~597–598), §6 *Local only* (`sync_state`), §7.2, §7.4 (adoption ~634, the wipe's catalogue sentence ~652), §7.5 ("never while signed out"), §8 privacy (what a guest's phone sends, spec §3.7), §10 (one #28 entry: the reversal, approach A and its cost, two watermarks, adoption rule, sign-out (a), size left to #76/3).
- Modify: comments still saying guests read nothing — `grep -rn -i "28000\|a guest .*no community\|until #28\|#28" src supabase` and fix each that is no longer true (`cloud/searchCatalogue.ts` ~38–42, `cloud/similarSites.ts`, `cloud/addToCatalogue.ts`, `db/catalogue.ts`).

- [ ] **Step 1: Edit DESIGN.md and the comments** (text only).
- [ ] **Step 2: Full CI** — `npm run typecheck && npm run lint && npm test -- --ci && node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs'`. Expected: all green; test count above 4,896.
- [ ] **Step 3: Commit** — `git commit -m "DESIGN.md: guests read the catalogue (#28)"`

---

### Task 8: Simulator pass and the PR

- [ ] **Step 1: Simulator, as a guest** — dev build from this worktree (Metro on 8082+, no backend in the worktree, so the download itself is not exercised): the four empty states in en and cs, dark and light; screenshots to the `pr-screenshots` branch as earlier issues did. Say plainly in the PR that the live download needs the owner's paste and a build.
- [ ] **Step 2: Rebase on `main`, re-run the full check, push, open the PR** — title *Guests read the community catalogue (#28)*, body `Closes #28`: what changed, the anon set (for #60), *Applying #28* order (paste, then build), what was proven where, what is left to the owner (paste, build, a guest check on the device), the size note pointing at #76's comment.
- [ ] **Step 3: After merge (owner)** — tick #28 in #22.

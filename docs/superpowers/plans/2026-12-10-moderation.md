# Moderation for what divers publish (#57) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in diver reports a public site or centre from its ⋯ sheet; the admin hides, cleans, closes reports and suspends divers from Studio and hears daily when anything waits; a suspended diver publishes nothing and is told why; a listed word sends a trusted diver's new place to review; Settings shows a support address.

**Architecture:** Server file 12 adds `reports`, `flagged_words`, a `moderation` schema the API does not expose (the trigger's filter and suspension helpers), `report_place`, the admin's new functions, the queue view (moved here) and the daily summary. Files 6 and 10 change in place where suspension and the filter meet existing writes. On the phone, reports wait in a device-only queue as suggestions do but never hold a sync or a sign-out; the standing gains `suspended`; a place page's top row becomes ⋯ over the dive detail's sheet, extracted.

**Tech Stack:** Supabase Postgres (plpgsql, RLS, `pg_cron`, `pg_net`, Vault) · Expo + TypeScript · expo-sqlite + Drizzle · i18next (en, cs) · Jest · the throwaway `postgis/postgis:16-3.4` harness in `supabase/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-10-moderation-design.md` (board b57 approved 2026-12-10, spec approved 2026-12-10). Read it before any task: this plan says how, the spec says what and why. The issue's *Decided (2026-12-10)* holds the owner's words.

## Global Constraints

- **Migration files describe a fresh install.** No `alter table` in `supabase/migrations/`: `contributors.suspended_at` goes into file 10's `create table`, and *Applying #57* adds it with `alter table … add column if not exists`. Column types only `uuid`, `text`, `integer`, `double precision`, `jsonb`, `timestamptz`, `geography`; no `check`, enum or `boolean` (`schemaParity.test.ts`).
- **New server file 12:** `supabase/migrations/20260902091100_moderation.sql`. Files 4 (`sync_rpcs`), 6 (`catalogue_rpcs`) and 10 (`review`) are edited in place; `review_queue` leaves file 10 for file 12 (a view binds its tables when created); `is_trusted` and `my_standing` become `plpgsql` in file 10.
- **Every new function is revoked `from public, anon, authenticated` by name** (#60; `functionGrantsParity.test.ts` holds the rule). Granted to `authenticated`: `public.report_place`; `usage` on schema `moderation`; `execute` on `moderation.caller_suspended()` and `moderation.place_flagged(jsonb)`. Nothing to `anon`. `reports` and `flagged_words`: RLS on, no policy, `revoke all … from anon, authenticated`.
- **Words the server stores:** report `kind` ∈ `site`, `centre`; `reason` ∈ `offensive`, `spam`, `personal`, `other`; `status` ∈ `open`, `acted`, `dismissed`, `closed`. The phone's kind is `site` | `center` — map at the RPC call, as `SUGGEST_RPC` does.
- **Values:** report note trimmed, empty → null, cut to **1,000** characters; one open report per `(reported_by, kind, target_id)`; summary schedule `'ponor-admin-summary'`, `'0 6 * * *'`; Vault secret names `ponor_summary_to`, `ponor_summary_from`, `ponor_mail_api_key`; Resend endpoint `https://api.resend.com/emails`. Phone migration **0021**. SQL container **`ponor-pg57`** on **55457**.
- **Nothing about moderation may fail a sync or a sign-out**, on this build or an older one (spec, anti-goals): a suspended caller's suggestion or report answers `{ "id": p_id }` and files nothing; `sendQueuedReports` never throws; queued reports are not counted by `countUnsyncedRows` or `usePendingChanges`.
- **The support address is one constant**, `SUPPORT_EMAIL = 'support@ponor.app'` in `src/domain/support.ts`; every sentence naming it interpolates `{{address}}`.
- **Words are copied, never retyped**, from the table below (board strip 7 plus the spec); the Czech UI uses *vy*. en.ts and cs.ts gain the same keys in the same task (`src/i18n/index.test.ts`).
- **Colour encodes depth only:** no colour literals; new styles from tokens in `src/theme/styles.ts`; controls monochrome; the quiet state is the app's existing 0.35.
- **Public repo:** no artifact links, Supabase URLs or keys, account ids, real dive data, and **no word list** (the starter list lives in `.superpowers/kept/issue-57/`). Branch `issue-57-moderation`; PR body `Closes #57`; the owner merges.
- **CI's checks** (all before the PR): `npm run typecheck` · `npm run lint` · `npm test -- --ci` · `node --test 'scripts/osm/*.test.mjs' 'scripts/research/*.test.mjs' 'scripts/catalogue/*.test.mjs'`. The SQL harness is not in CI: the PR body records its runs.

**i18n keys** (`{site|center}` = both variants; English · Czech):

| Key | English | Czech |
|---|---|---|
| `place.moreActions` | *More actions* (as `detail.moreActions`) | *Další akce* |
| `report.action.{site\|center}` | Report this site · Report this centre | Nahlásit lokalitu · Nahlásit centrum |
| `report.head` | Only Ponor reads your report, and we look at every one. | Hlášení čte jen Ponor a podíváme se na každé. |
| `report.whatsWrong` | What’s wrong | Co je špatně |
| `report.reason.{offensive\|spam\|personal\|other}` | Offensive · Spam or ads · Personal details · Something else | Urážlivé · Spam nebo reklama · Osobní údaje · Něco jiného |
| `report.factsHint` | The facts are wrong — the pin, the depth? Suggest a correction instead. | Nesedí údaje — špendlík, hloubka? Navrhněte raději opravu. |
| `report.send` | Send report | Odeslat hlášení |
| `report.nothing` | Choose what’s wrong to send it. | Vyberte, co je špatně, ať je co odeslat. |
| `report.needsNote` | Say what it is in the note to send it. | Napište do poznámky, o co jde, ať je co odeslat. |
| `report.off` | Reports are off for your account. If something here is wrong, write to {{address}}. | Hlášení máte vypnutá. Pokud je tu něco špatně, napište na {{address}}. |
| `report.gone` | This place is no longer in the community catalogue, so there is nothing to report. | Toto místo už v komunitním katalogu není, takže není co nahlásit. |
| `report.guestLine` | Reports come from signed-in divers. | Hlásí přihlášení potápěči. |
| `suggest.reported.{site\|center}` | Report sent. Thank you — we’ll look at it. | Hlášení odesláno. Děkujeme — podíváme se na to. |
| `newPlace.sharing.suspended` and `suggest.sharing.suspended` | Sharing is off for your account, so only you see what you add or change. If you think it’s a mistake, write to {{address}}. | Sdílení máte vypnuté, takže co přidáte nebo změníte, vidíte jen vy. Pokud jde podle vás o omyl, napište na {{address}}. |
| `settings.helpSection` | Help | Pomoc |
| `settings.contactUs` | Contact us | Napište nám |
| `settings.helpNote` | Questions, problems, or something in the catalogue that shouldn’t be there. | Dotazy, potíže nebo něco v katalogu, co tam nemá být. |

The report's *Note* reuses `suggest.note` and `suggest.noteHint`; *Cancel* `common.cancel`; the guest's action `accountOffer.action`.

## Review Focus

1. **A new build against a server without *Applying #57*.** `report_place` answers `PGRST202`; the report stays queued, the sync reports success, sign-out and #115's claim are not held, and `my_standing` without `suspended` reads as not suspended. *(Task 7.)*
2. **A suspended diver on an old build** pushes a share and sends a queued suggestion. The push succeeds and the place comes back `private`; the suggestion answers its id and no row is filed; a late edit becomes their version with nothing filed. *(Task 2, SQL.)*
3. **The same report sent twice** — the app killed after the server filed it — and then a second report on the same place with another reason: one row, then that row's reason and note replaced, never two open rows. On the phone, a second report queued for a place replaces the first. *(Task 3, SQL; Task 6.)*
4. **Czech words and false matches.** A listed stem catches its inflected, upper-case and accented forms (`kurv` ↔ *Kurvy*, *kurvě*); a listed word inside another word's middle does not (`cunt` ↔ *Scunthorpe*); a `null`, a number or a malformed `alt_names` in a row is no text, never an error. *(Task 1, SQL.)*
5. **The place goes while a report waits.** Hidden, merged or deleted before the queue sends: a hidden or deleted target answers `23503` and the row is dropped; a merged one lands on the survivor; opened from a stale link, the report page says `report.gone`. *(Task 3, SQL; Task 9.)*

---

### Task 0: Start, and the SQL container

**Files:** none changed.

- [ ] **Step 1:** In the worktree, `git fetch origin && git rebase origin/main` (the branch holds only `docs/` commits; #60's PR #132 is on `main`).
- [ ] **Step 2:** Run CI's checks. Expected: all pass.
- [ ] **Step 3:** `docker run -d --name ponor-pg57 -e POSTGRES_PASSWORD=pg -p 55457:5432 postgis/postgis:16-3.4`; runs below use `SECTION=57 PONOR_PG_CONTAINER=ponor-pg57` (and the port, as `supabase/tests/README.md` says). Expected: `supabase/tests/run.sh fresh supabase/tests/function_grants.sql` passes.

### Task 1: The tables, the `moderation` schema and the filter

**Files:**
- Create: `supabase/migrations/20260902091100_moderation.sql` (header comment as file 10's: what the file holds and why)
- Modify: `supabase/migrations/20260902090900_review.sql` (`contributors` gains `suspended_at timestamptz`)
- Create: `supabase/tests/moderation.sql` (helpers `test.as_user`, `test.as_guest`, `test.as_owner` as in `function_grants.sql`)
- Modify: `src/db/schemaParity.test.ts` (`reports`, `flagged_words` as server-only tables with their reasons; `reports.reported_by` → `set null` in the deletion map), `src/db/functionGrantsParity.test.ts` (read `create … function moderation.` too)

**Interfaces:**
- Produces: `public.reports (id uuid primary key, kind text not null, target_id uuid not null, reported_by uuid references auth.users (id) on delete set null, reason text not null, note text, status text not null default 'open', closed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`; unique index `reports_one_open` on `(reported_by, kind, target_id) where status = 'open'`.
- Produces: `public.flagged_words (word text primary key, lang text, created_at timestamptz not null default now())`, empty.
- Produces: schema `moderation`; `moderation.text_flagged(p_text text) returns boolean`, `moderation.place_flagged(p_row jsonb) returns boolean`, `moderation.caller_suspended() returns boolean` — all `security definer`, `set search_path = ''`, `stable`.

- [ ] **Step 1: Write the failing SQL cases:** `the tables exist and no client reads them` (both roles: `select` refused) · `text_flagged`: with words `kurv`, `cunt` inserted as owner — *Kurvy na molu* true, *kurvě* true, *Scunthorpe* false, `null` false, `''` false · `place_flagged`: flagged through `name`, `alt_names` (`["ok","Kurva"]`), `description`, `wreck_name`, `address`, `opening_hours`, `website`, `email` each; `alt_names` = `"x"` (not an array) and `{"name": 5}` false, no error · `caller_suspended`: false without a `contributors` row, true with `suspended_at` set, false for a guest.
- [ ] **Step 2:** `SECTION=57 PONOR_PG_CONTAINER=ponor-pg57 supabase/tests/run.sh fresh supabase/tests/moderation.sql`. Expected: FAIL (no table).
- [ ] **Step 3: Implement.** Fold a text as `public.name_fold` does (file 6); a word is flagged when its folded form starts a word of the folded text (`(^|[^[:alnum:]])` before it). `place_flagged` reads the eight keys from the jsonb, each string or array of strings, anything else as no text.
- [ ] **Step 4:** Run the fresh case file and `function_grants.sql`; `npx jest src/db/schemaParity src/db/functionGrantsParity`. Expected: PASS.
- [ ] **Step 5: Commit** `Moderation: reports and flagged words tables, the filter and suspension checks (#57)`.

### Task 2: Suspension and the filter where a diver publishes

**Files:**
- Modify: `supabase/migrations/20260902090900_review.sql` (`place_review_status`, `is_trusted` and `my_standing` → `plpgsql`, `file_late_edit`)
- Modify: `supabase/migrations/20260902090500_catalogue_rpcs.sql` (`suggest_site_edit`, `suggest_center_edit`)
- Modify: `supabase/tests/moderation.sql`; `src/db/catalogueRpcParity.test.ts` and `src/db/syncRpcParity.test.ts` where they pin the changed bodies

**Interfaces:**
- Consumes: Task 1's `moderation.*`.
- Produces: `my_standing()` → `{ "trusted": boolean, "suspended": boolean }`; `is_trusted(uuid)` false when suspended.

- [ ] **Step 1: Write the failing cases:** `a suspended diver's share stays private` (push of a new site with a position and `status = 'pending'`; and the same as a direct REST-style insert as `authenticated`) · `a suspended diver's suggestion answers its id and files nothing` (site and centre; no `site_edits` row, no waiting mark) · `a suspended diver's late edit is their version and files nothing` · `my_standing says suspended` (and `trusted: false` with `trust = 'always'`) · `a trusted share with a listed word is pending` and `without one is active` · `a flagged share from a diver who is not trusted is pending as before`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** the wish order of spec §5.2 in `place_review_status`; the suspended branch in both suggest functions before the insert; `file_late_edit` skips the suggestion and calls `write_late_version` with no suggestion to wait on (the builder's choice of how; spec §8).
- [ ] **Step 4:** Run the case file, then `SECTION=55 … run.sh upgrade supabase/tests/own_versions.sql` and `review.sql` (#54's and #55's cases must still pass). Expected: PASS.
- [ ] **Step 5: Commit** `Moderation: a suspended diver publishes nothing, and a listed word sends a trusted share to review (#57)`.

### Task 3: `report_place` and the queue view

**Files:**
- Modify: `supabase/migrations/20260902091100_moderation.sql`; `supabase/migrations/20260902090900_review.sql` (cut `review_queue`, leave a one-line pointer)
- Modify: `supabase/tests/moderation.sql`, `supabase/tests/function_grants.sql` (`report_place` in the diver's list), `src/db/functionGrantsParity.test.ts` (diver list)

**Interfaces:**
- Produces: `public.report_place(p_id uuid, p_kind text, p_target_id uuid, p_reason text, p_note text default null) returns jsonb` → `{ "id": uuid }`; errors `28000`, `22023`, `23503` as spec §5.3.
- Produces: `public.review_queue` with item `'report'` and two appended columns `reason text`, `flagged boolean`.

- [ ] **Step 1: Write the failing cases:** `a diver reports a public site` · `a resend changes nothing` (same id) · `a second report replaces the open one` (new id, new reason: one open row, reason changed, the first id returned) · `a report on a merged place lands on the survivor` · `on a place in review, a hidden one, a deleted one: 23503` · `unknown kind: 22023` · `an unknown reason is stored as other` · `a 1,500-character note is cut to 1,000` · `a guest cannot call it` · `a suspended diver's report answers its id and files nothing` · `the queue shows the report, oldest first, with its reason` · `the queue flags a place in review, a suggestion and a report holding a listed word`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** spec §5.3 and §5.4. Order in the function: session → kind → suspended → target → resend → replace → insert.
- [ ] **Step 4:** Run the case file and `function_grants.sql`; `npx jest src/db/functionGrantsParity`. Expected: PASS.
- [ ] **Step 5: Commit** `Moderation: a diver reports a public place, and the admin's queue shows reports (#57)`.

### Task 4: The admin's functions

**Files:**
- Modify: `supabase/migrations/20260902091100_moderation.sql`; `supabase/migrations/20260902090900_review.sql` (`apply_place_edit` calls `edit_place`'s write; `merge_place` closes reports; `erase_place` deletes them)
- Modify: `scripts/catalogue/db.mjs` `applyReset` (deletes the imported places' `reports` with their `site_edits` and `center_edits`) and `scripts/catalogue/db.test.mjs`
- Modify: `supabase/tests/moderation.sql`, `supabase/tests/function_grants.sql`

**Interfaces:**
- Produces (all `returns jsonb` or `void`, owner-only, `55000` on a wrong state): `hide_place(p_kind text, p_id uuid)`, `unhide_place(p_kind text, p_id uuid)`, `edit_place(p_kind text, p_id uuid, p_fields jsonb)`, `close_report(p_id uuid, p_outcome text)`, `suspend_diver(p_user uuid, p_note text default null) returns jsonb` (`{ places, suggestions, reports }` counts), `reinstate_diver(p_user uuid)`.

- [ ] **Step 1: Write the failing cases:** `hide_place stamps updated_at, closes reports as acted and rejects open suggestions` (#55's waiting marks cleared) · `hide_place refuses a place in review` · `unhide_place` · `edit_place empties a description on an active and on a hidden place` · `edit_place refuses to remove a position` · `apply_place_edit still refuses a hidden place` · `close_report acted / dismissed, not twice` · `suspend_diver rejects the places in review (Not added, no note), the open suggestions, and closes the open reports; public places stay` · `reinstate_diver lets the next share go to review` · `merge_place closes the merged place's reports` · `erase_place deletes them` · `neither client role runs any of them`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** spec §5.5; `suspend_diver` goes through `reject_place` and `reject_place_edit` row by row, so each is exactly a rejection.
- [ ] **Step 4:** Run the case file, `review.sql`, `own_versions.sql`, `function_grants.sql`, and the catalogue reset's tests. Expected: PASS.
- [ ] **Step 5: Commit** `Moderation: hide, clean, close reports and suspend divers, from Studio (#57)`.

### Task 5: The daily summary, *Applying #57*, and the upgrade run

**Files:**
- Modify: `supabase/migrations/20260902091100_moderation.sql` (`admin_summary`, `send_admin_summary`, the guarded schedule)
- Modify: `supabase/README.md` (*Applying #57*; the *Applied* log's owed #55 line: 2026-12-09, the one-transaction paste, four checks true)
- Create: `supabase/tests/seed_upgrade_57.sql` (a trusted diver, a place in review, an open suggestion)
- Modify: `supabase/tests/moderation.sql`, `supabase/tests/function_grants.sql`, `src/db/functionGrantsParity.test.ts`

**Interfaces:**
- Produces: `admin_summary() returns jsonb` (null, or `{ "subject": text, "text": text }`); `send_admin_summary() returns void`.

- [ ] **Step 1: Write the failing cases:** `the summary is null when nothing waits` · `it counts reports, places in review, suggestions and flagged items, and names the oldest wait` · `send_admin_summary without the extension or the secrets sends nothing and raises nothing`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** spec §5.6. The schedule: a `do` block that runs `cron.schedule('ponor-admin-summary', '0 6 * * *', 'select public.send_admin_summary()')` only when `pg_cron` and `pg_net` are in `pg_extension`. *Applying #57*: switch both extensions on (Database → Extensions), add the three Vault secrets (`ponor_summary_to`, `ponor_summary_from`, `ponor_mail_api_key`; until #14's account exists, leave the key out and nothing is sent), paste the `alter table contributors add column if not exists suspended_at timestamptz`, files 6, 10 and 12 whole in one `begin … commit`, then checks (one query each: `report_place` exists and `anon` cannot run it; `moderation` is not among the API's exposed schemas — the owner reads *Settings → API → Exposed schemas* and the README says what he should see; `my_standing` answers both keys; the cron job is listed). The starter word list is a separate paste kept in `.superpowers/kept/issue-57/flagged-words.sql`, reviewed by the owner first.
- [ ] **Step 4:** `fresh` then `SECTION=57 … run.sh upgrade supabase/tests/moderation.sql`. Expected: PASS, both pastes change nothing the second time, schema dumps equal.
- [ ] **Step 5: Commit** `Moderation: a daily summary for the admin, and Applying #57 (#57)`.

### Task 6: The report queue on the phone

**Files:**
- Create: `src/db/migrations/0021_report_queue.sql` + `meta/0021_snapshot.json` + `_journal.json` entry + `migrations.js` line
- Modify: `src/db/schema.ts` (`queuedReports = sqliteTable('queued_reports', …)`), `src/testing/migrationSql.ts` (`DEVICE_ONLY_TABLES`), `src/db/migrationUpgrade.test.ts` (a 0021 case)
- Create: `src/db/reportQueue.ts`, `src/db/reportQueue.test.ts`
- Modify: `src/cloud/claim.ts` (wipe beside `wipeQueuedSuggestions`)

**Interfaces:**
- Produces: `type ReportReason = 'offensive' | 'spam' | 'personal' | 'other'` and `REPORT_REASONS` in `src/domain/report.ts`; `interface QueuedReport { id: string; kind: PlaceKind; placeId: string; reason: ReportReason; note: string | null; createdAt: string }`; `queueReport(db, { kind, placeId, reason, note }): Promise<string>` (replaces a queued report for the same place, keeping one row; calls `announceLocalWrite()`); `queuedReports(db): Promise<QueuedReport[]>` (oldest first; a row whose reason this build does not know reads as `'other'`); `dropQueuedReport(db, id)`; `wipeQueuedReports(db)`.

- [ ] **Step 1: Write the failing tests:** `queues a report` · `a second report for the same place replaces the first` (one row, new reason and note) · `reads oldest first` · `drops one` · `wipes all` · the census and parity suites with the new table; `migrationUpgrade` 0021 on a 0020 database.
- [ ] **Step 2:** `npx jest src/db/reportQueue src/db/schemaParity src/db/syncRpcParity src/db/migrationUpgrade`. Expected: FAIL.
- [ ] **Step 3: Implement** after `suggestionQueue.ts` and 0018's shape.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `Reports wait on the phone until the next sync (#57)`.

### Task 7: Sending reports, and the standing

**Files:**
- Create: `src/cloud/reports.ts`, `src/cloud/reports.test.ts`
- Modify: `src/cloud/sync.ts` (`syncNow`, `fetchStanding`), `src/cloud/localLogbook.ts` (sign-out path), `src/db/settings.ts`, `src/db/useTrusted.ts` (or a sibling `src/db/useSuspended.ts`), `src/cloud/claim.ts` (forget), their tests

**Interfaces:**
- Consumes: Task 6's queue; the server's `report_place`.
- Produces: `REPORT_RPC = 'report_place'`; `sendQueuedReports(db, client): Promise<number>` (never throws); `fetchStanding(client): Promise<{ trusted: boolean; suspended: boolean } | null>`; settings key `'suspended'` with `suspendedQuery`, `readSuspended`, `setSuspended`, `forgetSuspended`; `useSuspended(): boolean`; `useTrusted()` false while suspended.

- [ ] **Step 1: Write the failing tests:** `sends each queued report with the server's kind word` (`center` → `centre`) · `drops a row on 23503, 22023, 42703` · `keeps the queue and resolves on PGRST202, on 28000 and offline` · `syncNow succeeds when report_place is missing` · `fetchStanding reads suspended; absent or not a boolean is false` · `sign-out is not held by a queued report` and `#115's claim is not held by one` · `a suspended diver is not trusted`.
- [ ] **Step 2:** `npx jest src/cloud src/db/settings`. Expected: FAIL.
- [ ] **Step 3: Implement.** `syncNow`: `sendQueuedReports` after `sendQueuedSuggestions`; the standing stores both keys. Sign-out path: `sendQueuedReports` beside `sendQueuedSuggestions`, its outcome not counted.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `Sync: send reports without ever failing a cycle, and learn whether the diver is suspended (#57)`.

### Task 8: ⋯ on a place's page

**Files:**
- Create: `src/components/MoreButton.tsx`, `src/components/ActionsSheet.tsx` (extracted from `DiveDetailScreen.tsx`'s `MoreButton` and `RecordActionsSheet`), with tests
- Modify: `src/screens/DiveDetailScreen.tsx` (uses them), `src/components/place/PlaceTopWord.tsx` (+ test), `src/screens/DiveSiteScreen.tsx`, `src/screens/DiveCenterScreen.tsx`, en.ts, cs.ts

**Interfaces:**
- Produces: `ActionsSheet({ scheme, visible, title, meta, actions, onClose, onDismiss })` with `actions: { key: string; label: string; meta?: string; glyph: PlatformSymbol; onPress: () => void }[]` — the dive detail's look unchanged; `MoreButton({ onPress, disabled, label })`.
- Produces: `PlaceTopWord({ scheme, kind, id, state, name, region, signedIn })`: *Edit* when not public (unchanged); ⋯ when public → `ActionsSheet` titled with the place's name and region: *Suggest a correction* (`pencil` / `edit`) → `/${kind}/${id}/suggest`; `report.action.${kind}` (`flag` / `flag`) → `/${kind}/${id}/report` signed in, or `ConfirmSheet` with `report.guestLine` and `accountOffer.action` → `/account` for a guest.

- [ ] **Step 1: Write the failing tests:** the dive detail's sheet tests still pass against the extracted components · `a public place shows ⋯, not Suggest a correction` · `the sheet offers Suggest a correction and Report this site` (centre: *Report this centre*) · `Report opens the report page signed in` · `a guest's Report opens the sign-in sheet` · `the diver's own place in review shows Edit`.
- [ ] **Step 2:** `npx jest src/components src/screens/DiveDetailScreen src/screens/DiveSiteScreen src/screens/DiveCenterScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.** The sheet pushes `/${kind}/${id}/report`; Task 9 adds the route (tests mock the router, as the existing place-page tests do).
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `Place pages: ⋯ holds Suggest a correction and Report (#57)`.

### Task 9: The report page

**Files:**
- Create: `src/screens/ReportScreen.tsx`, `src/screens/ReportScreen.test.tsx`, `src/app/site/[id]/report.tsx`, `src/app/center/[id]/report.tsx` (thin wrappers, as `suggest.tsx`)
- Modify: `src/domain/suggestion.ts` (`SuggestOutcome` gains `'reported'`), `src/components/place/SuggestionSentLine.tsx` (+ test), en.ts, cs.ts, `src/theme/styles.ts` if a style is new

**Interfaces:**
- Consumes: Task 6's `queueReport`; Task 7's `useSuspended`; `markSuggestionSent(placeId, 'reported')`.
- Produces: `ReportScreen({ kind, id }: { kind: PlaceKind; id: string })`.

- [ ] **Step 1: Write the failing tests:** `shows the place's name and region and the head line` · `Send report is quiet with report.nothing until a reason is chosen` · `Something else needs a note (report.needsNote)` · `sends: queues the report, marks the place, goes back` · `the place's page then says suggest.reported once` · `a place that is not public shows report.gone and only Cancel` · `a suspended diver sees Send report quiet with report.off naming the address` · Czech words render.
- [ ] **Step 2:** `npx jest src/screens/ReportScreen src/components/place`. Expected: FAIL.
- [ ] **Step 3: Implement** spec §6.4 with `OptionChips` (one choice), the Suggest page's note block and save bar.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `The report page (#57)`.

### Task 10: A suspended diver's sharing

**Files:**
- Modify: `src/domain/placeSharing.ts` (+ test), `src/components/OptionChips.tsx` (+ test), `src/screens/NewPlaceScreen.tsx` (+ test), `src/components/place/PlaceStateCard.tsx`, `src/components/place/PlaceStateSection.tsx` (+ tests), en.ts, cs.ts

**Interfaces:**
- Consumes: Task 7's `useSuspended`.
- Produces: `sharingLine({ …, suspended: boolean })` and `suggestLine(kind, choice, suspended)` → `{ key, ink: true }` for `suspended`, ranked first; `OptionChips` prop `quietOptions?: readonly T[]` (drawn at 0.35, not pressable, `accessibilityState.disabled`).

- [ ] **Step 1: Write the failing tests:** `suspended ranks above needsPosition` · `New dive site: Everyone quiet, Only me chosen, the line in ink` · `a form opened on an Everyone wish shows Only me when suspended` · `Edit and Suggest a correction the same` · `the Only-yours card's Share is quiet with the line` · `nothing changes when not suspended` (existing tests).
- [ ] **Step 2:** `npx jest src/domain/placeSharing src/components src/screens/NewPlaceScreen`. Expected: FAIL.
- [ ] **Step 3: Implement** spec §6.6.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `A suspended diver is told why they cannot share (#57)`.

### Task 11: Settings → Help

**Files:**
- Create: `src/domain/support.ts` (`SUPPORT_EMAIL`)
- Modify: `src/screens/SettingsScreen.tsx` (+ test), en.ts, cs.ts

- [ ] **Step 1: Write the failing tests:** `Help sits after Data import and before Delete` · `a guest sees it, last` · `Contact us shows the address and opens a mail to it` (`openContactUrl(mailtoUrl(SUPPORT_EMAIL))`).
- [ ] **Step 2:** `npx jest src/screens/SettingsScreen`. Expected: FAIL.
- [ ] **Step 3: Implement** spec §6.7 with the section and row styles the screen already uses.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `Settings: Help, with the support address (#57)`.

### Task 12: DESIGN.md

**Files:** Modify: `DESIGN.md` (§0.6, §5, §6, §8, §10, as spec §7 lists).

- [ ] **Step 1:** Write the changes; §10 records each owner's call and pick (filter A, suspension B, summary B, built once for #43, Report B, guest A, suspended A) and the departures (Report behind ⋯; a guest's report needs an account; a suspension leaves with a deleted account; hiding does not erase text; reports do not hold sign-out; the sheet is the dive detail's, with a header, where the board drew a plain one).
- [ ] **Step 2:** CI's checks (some suites read DESIGN.md's anchors). Expected: PASS.
- [ ] **Step 3: Commit** `DESIGN: moderation (#57)`.

### Task 13: The starter list, the simulator pass, the PR

**Files:**
- Create (outside the repo's tracked files): `.superpowers/kept/issue-57/flagged-words.sql` in the **main** checkout — English and Czech stems, one `insert … on conflict do nothing` per line, for the owner to review before pasting.

- [ ] **Step 1:** Write the list (insults, slurs and sexual vulgarities; stems so Czech endings are caught; nothing a place name commonly starts with).
- [ ] **Step 2: Simulator pass** (no signed-in sync against the owner's project before the paste): as a guest — ⋯ on a public site and centre, the sign-in sheet, Settings → Help opening Mail; signed out with `suspended` written to the local settings table — the quiet chips and line on New dive site, Edit, Suggest, the Only-yours card; the report page's states. Dark and light, English and Czech. Screenshots to the `pr-screenshots` branch, folder `issue-57/`.
- [ ] **Step 3:** CI's checks; the SQL runs (`fresh` and `upgrade` for `moderation.sql`, `review.sql`, `own_versions.sql`, `function_grants.sql`). Expected: all pass.
- [ ] **Step 4:** Rebase on `origin/main`; push `issue-57-moderation`; open the PR: `Closes #57`, what changed, the SQL runs, the screenshots, *Applying #57* to paste **before** installing the build, what needs the owner (the mailbox, #14's provider key, the word list review).

# #57 · Moderation for what divers publish: report, hide, block, filter, contact

Issue #57 (the owner's, from #31's design, 2026-11-17); the owner's calls and his picks on board **b57**
(canvas *Work in progress*), 2026-12-10, recorded in the issue's *Decided (2026-12-10)*. This document is what
a builder needs on top of the issue and DESIGN.md.

## 1. Intent

Since #31 a site and a centre carry free text one diver types and every other reads — a description, other
names, a wreck's name, an address, opening hours, a website and an email. The store release (#22) needs what
App Store guideline 1.2 and Google Play's user-generated-content policy ask of that: a way to **report** it, a
way to act on reports in good time (**hide** a place or clean its text), a way to **block** an abusive diver, a
**filter** for objectionable text, and published **contact** details. The owner made moderation a release
blocker, not a follow-up.

**And it is built once** (the owner, 2026-12-10): #43's public site ratings, comments and dive reports will need
the same report, filter and suspension. Nothing here is #43, but nothing here may assume that only places are
reported, filtered or published.

## 2. Goals, non-goals, anti-goals

**Goals**
- A signed-in diver reports a public site or centre, from its page, offline or online; the report reaches the
  admin's queue.
- The admin can hide a place, clean its text, close a report, and suspend or reinstate a diver, from Studio (the
  admin area, #56, gets the screens later), and each change reaches the phones on their next sync.
- A suspended diver publishes nothing more — no shared place, suggestion or report — and is told why.
- A text with a listed word never goes public without the admin seeing it.
- The admin hears, once a day, when anything waits.
- A support address is in the app and on the store listing.

**Non-goals**
- #43 (reviews, ratings, profiles) and anything that reads like it.
- The admin's screens (#56).
- Telling a reporter or a suspended diver what the admin decided beyond the suspension line (#54's rule: nobody
  is told the outcome).
- Diver-to-diver blocking: no place shows its author, so there is nobody for one diver to block.
- A guest reporting to the server: a guest writes nothing to the server (§5), and the owner picked the sign-in
  sheet (board strip 3, A).

**Anti-goals** (would make this a failure even if it worked)
- **A diver's sync failing because of moderation.** Suspension, a refused report, a listed word — none may make a
  push or a pull fail, on this build or on any older one.
- **A refusal a diver cannot understand**: the filter refuses nothing, and a suspended diver is told in words.
- **Teaching the list**: nothing tells a diver which word sent their place to review.
- **Reports as suggestions**: a review has no fields to correct, so a report kept in `site_edits` would have to
  move once #43 comes.

## 3. Constraints

- **No server code and no hosting** (§5): SQL, policies and Postgres extensions Supabase ships. The daily mail is
  sent from the database (`pg_cron`, `pg_net`, Supabase Vault).
- **Free tier** (§8): `pg_cron`, `pg_net` and Vault are on it.
- **Old builds keep syncing.** Builds ≤ the current TestFlight build know nothing of reports or suspension; the
  server must stay correct when they push (a share from a suspended diver, a suggestion from one), and must
  answer them in shapes they already handle.
- **One server file per issue**, pasted by the owner after merge (*Applying #57* in `supabase/README.md`); repo
  docs never claim what is applied. The *Applied* log still owes #55's run (2026-12-09, the one-transaction paste,
  four checks true) — written with this issue's supabase/ change.
- **#60 runs in parallel** (worktree `issue-60`, branch `issue-60-anon-function-grants`), about `anon`'s EXECUTE
  on functions. Every new function here revokes by name from `public, anon, authenticated` as file 10 does, and
  this PR rebases on whichever lands first.
- **The SQL harness** (`supabase/tests/run.sh`, a `postgis/postgis` container) has neither `pg_cron` nor
  `pg_net`: what is tested is the function that builds the summary, not the one that posts it, and the schedule
  lives in the paste, guarded.

## 4. Approaches

**Where a report lives.**
- *A · a suggestion with a reason* — the issue's first wording: `site_edits`/`center_edits` gain a `reason`, a
  report is a suggestion with no fields. Smallest change, and the queue already shows suggestions. But a review
  (#43) is not a place and has no fields; its reports would need a second home, and every reader of suggestions
  (apply, decline, #55's waiting marks, the import's suggestions) would have to learn to skip reports.
- *B · a table of its own* — **chosen** (the owner's "build it once", 2026-12-10). `reports` names what is
  reported by kind and id, so `review` is one more kind later. The queue view shows reports beside suggestions.
  The phone side looks the same either way: queued, sent with the next sync.

**The filter** (the owner's pick A of three).
- *A · a listed word sends the text to review* — **chosen.** Since #54 that changes one path only: a trusted
  diver's new place, otherwise public at once. Refuses nothing, needs no screen, and a false match costs a wait.
- *B · refuse at publish* — a new refusal state, and false matches hit innocent divers.
- *C · no list* — a trusted diver's text would reach everyone unseen.

**How the admin hears** (the owner's pick B of three).
- *A · nobody tells him* — free, and timeliness rests on habit.
- *B · one email a day, only when something waits* — **chosen**; covers #54's queue too.
- *C · an email per report* — a wave of reports floods the inbox.

**Where Report is on the page** (board strip 1, the owner's pick **B**): ⋯ in the top row, a sheet with
*Suggest a correction* and *Report this site*. (A, a last row on the page, was recommended; C, inside Suggest,
mixed the two queues.)

**A guest** (board strip 3, the owner's pick **A**): #54's sign-in sheet. (C, sign in or write to us, was
recommended.)

**A suspended diver** (board strip 4, the owner's pick **A**): *Everyone* stays, quiet, with the line under it.

## 5. The server — file 12, `20260902091100_moderation.sql`

New objects go in file 12. A function that already exists is changed **in its own file**, as #55 changed
`suggest_site_edit` in file 6 (one home per function, §4.1), and *Applying #57* pastes those files whole again.
**Trap, and how it is answered** (builder check): a `language sql` function and a view are checked when they are
created, so an older file's cannot name an object file 12 creates — a fresh build runs the files in order. So
**`is_trusted` and `my_standing` become `plpgsql`** in file 10 (late-bound, as the trigger is; `caller_is_trusted`
stays SQL, since it names only `is_trusted`), and **`review_queue` moves whole into file 12**, after the tables it
names; file 10 keeps a one-line comment pointing there. The other files are numbered as DESIGN.md numbers them:
file 4 `sync_rpcs`, file 5 `site_edits`, file 6 `catalogue_rpcs`, file 10 `review`, file 11 `place_versions`.

### 5.1 Tables

- **`reports`** — one row per report:
  `id uuid primary key` (the phone's UUIDv7, so a resend changes nothing) · `kind text not null` (`site`,
  `centre`; `review` later) · `target_id uuid not null` (no foreign key: kinds live in different tables) ·
  `reported_by uuid references auth.users (id) on delete set null` · `reason text not null` (`offensive`, `spam`,
  `personal`, `other`) · `note text` · `status text not null default 'open'` (`open`, `acted`, `dismissed`,
  `closed`) · `closed_at timestamptz` · `created_at`, `updated_at`.
  A partial unique index on `(reported_by, kind, target_id) where status = 'open'`: **one open report per diver
  per thing**. RLS on, no policy, `revoke all … from anon, authenticated`: only `report_place` writes it, only the
  owner reads it. Words stored and checked by the function, not by a constraint (§10's precedent for `trust`).
  On account deletion the report stays with `reported_by` null, as a suggestion does: what it points at is still
  there.
- **`flagged_words`** — the list: `word text primary key`, `lang text`, `created_at`. RLS on, no policy, closed to
  clients; the admin edits it in Studio. **The list is data, not schema** (my call): the migration creates the
  table empty, and the owner pastes a starter list (English and Czech) kept outside the public repo
  (`.superpowers/kept/issue-57/`); tests insert their own words. *(Changed before the merge, the owner's call:
  the list lives in his private repository as one file, pasted whole so the table matches it, and is not
  edited in Studio — DESIGN.md §10.)*
- **`contributors.suspended_at timestamptz`** — added (`add column if not exists`). Null: not suspended. The
  admin's `note` there says why, in his own words.

### 5.2 What a diver's write meets

- **The filter**, `moderation.place_flagged(p_row jsonb)` and `moderation.text_flagged(p_text text)`: a text is
  flagged when, folded as `name_fold` folds names (case and accents off, file 6), a listed word starts one of its
  words. A place is flagged when any of `name`, `alt_names`, `description`, `wreck_name`, `address`,
  `opening_hours`, `website`, `email` is (whichever the row has; a malformed value reads as no text, never an
  error) — and, added in the PR's review, a centre's `phone` and the vocabulary words and set items a phone
  shows as they are when it does not know them. `security definer`, since the list is closed.
- **Suspension**, `moderation.caller_suspended()`: `contributors.suspended_at is not null` for `auth.uid()`.
- **Why a schema of their own.** The trigger runs as the pushing diver, so `authenticated` needs EXECUTE on what
  it calls. In `public` that would put the filter on the API, and a diver could post any text to it and learn the
  list by trying (an anti-goal). Schema **`moderation`** is not one the API exposes (Supabase exposes `public` and
  `graphql_public`; the builder confirms the project's setting and says so in *Applying #57*), so
  `grant usage on schema moderation` and EXECUTE to `authenticated` reach the trigger and nothing else.
- **`place_review_status`** (file 10), the wish read in this order:
  `private` or no position → `private` · **suspended → `private`** · rejected before → `pending` · trusted →
  **flagged → `pending`**, else `active`, approved `trusted` · otherwise `pending`.
  A suspended diver's share therefore stays *Only yours* on every build, and an old build that never heard of
  suspension shows exactly that after its push.
- **`is_trusted`** (file 10) answers false for a suspended diver.
- **`my_standing`** answers `{ "trusted": …, "suspended": … }`.
- **`suggest_site_edit`, `suggest_center_edit`** (file 6): a suspended caller's call **returns `{ "id": p_id }`
  and files nothing** (no waiting marks either). The phone drops the queued row as sent, on any build; nothing is
  refused, so no build's queue stops on it.
- **`file_late_edit`** (file 10): a suspended diver's late edit files no suggestion; it still becomes their own
  version (#55's `write_late_version`), with nothing waiting, so the edit stays on their phone and only theirs.

### 5.3 `report_place` — the diver's one new call

`report_place(p_id uuid, p_kind text, p_target_id uuid, p_reason text, p_note text default null) returns jsonb`,
`security definer`, `set search_path = ''`, granted to `authenticated` alone.
- No session → `28000` (the phone keeps it and retries, as a suggestion).
- `p_kind` not `site`/`centre` → `22023`.
- The target, after a merge's one hop, must be public, `active` and not deleted → else `23503`. (These three are
  the phone's permanent refusals today: the row is dropped.)
- `p_reason` outside the four words → stored as `other`, never refused (a later build may know more reasons).
  `p_note` trimmed, empty as null, cut to 1,000 characters.
- **A suspended caller → `{ "id": p_id }`, nothing filed.**
- A row with `p_id` exists → `{ "id": p_id }`, nothing changed (a resend). Else the caller's open report on the
  same target is **replaced** — its reason, note and `updated_at` — and its id returned; else a new row.

### 5.4 The admin's queue

`review_queue` (moved to file 12, above) gains item **`report`** — kind, target, its name, the reporter (`diver`), `reason`, `note`,
`created_at`, oldest first — and two columns appended at the end (a view only grows at its end): **`reason`** and
**`flagged`** (a place in review: `place_flagged` of the row; a suggestion: of its fields or its note; a report:
of its note). A report on a place that is no longer live shows as such (`current` null).

### 5.5 The admin's new functions — granted to nobody, run in Studio until #56

- **`hide_place(p_kind, p_id)`** — a live `active` place → `hidden`, `updated_at` stamped so every phone drops it
  from map, lists and picker on its next sync (the phone already offers only `active`, `pending`, `private`); its
  open reports close as `acted`, its open suggestions as rejected (through `reject_place_edit`, so #55's waiting
  marks clear). Anything else → `55000`.
- **`unhide_place(p_kind, p_id)`** — `hidden` back to `active`, stamped. A mistaken hide is undone the same way
  it was done.
- **`edit_place(p_kind, p_id, p_fields)`** — the admin's own values onto a live `active` **or `hidden`** place: the
  allow-list, never removing a position, a field may be emptied, `updated_at` stamped. It is `apply_place_edit`'s
  write without a suggestion, and `apply_place_edit` calls it (one write, two doors; `apply_place_edit` itself stays
  `active`-only). How the admin cleans a description.
- **Hiding stops a place being shown; it does not erase its text** (builder check, my call). A hidden row still
  travels in `pull_changes` and `pull_catalogue`, and a guest's REST read reaches it (`approved_at` is set), because
  the phones need the `hidden` status to drop it. So **a report about personal details is answered by cleaning**
  — `edit_place` empties the field, on a hidden place too, and every phone takes the empty value on its next sync —
  and hiding is for a place that should not be on the map at all. §8 says so. Stripping hidden rows' text in the
  pulls (file 4 and its parity test) was weighed and left: cleaning already does it, for the one field that needs it.
- **`close_report(p_id, p_outcome)`** — `acted` or `dismissed`, from `open` only, `closed_at` stamped.
- **`suspend_diver(p_user, p_note default null)`** — `suspended_at = now()`, the note kept if given; then the
  owner's pick B: each of their places in review is rejected (`reject_place`, no note → *Not added*, theirs), each
  open suggestion rejected (`reject_place_edit`), each open report `closed`. Returns the counts.
- **`reinstate_diver(p_user)`** — `suspended_at` null. Nothing comes back: a *Not added* place can be shared again,
  and goes to review.
- **`merge_place`** (file 10) closes the merged place's open reports as `acted`; **`erase_place`** and the catalogue
  reset delete a place's reports with its suggestions.

### 5.6 The daily summary

- **`admin_summary() returns jsonb`** — owner-only, `stable`: null when nothing waits; else `{ subject, text }`
  counting open reports, places in review, open suggestions and how many of them are flagged, and how long the
  oldest has waited. Plain text, English. **Tested.**
- **`send_admin_summary() returns void`** — owner-only: takes `admin_summary()`; null → nothing. Reads the
  recipient, the sender and the provider's key from **Vault** (`vault.decrypted_secrets`, names fixed in the file);
  any missing → nothing sent, no error. Else one `net.http_post` to the provider's HTTP API. **Resend's shape** is
  my call (a free tier above a logbook's needs, and #14 needs a provider anyway); another provider changes this
  one function. Not run by the harness, which has no `pg_net`; it is `plpgsql`, so it is created without it.
- **The schedule**: `cron.schedule('ponor-admin-summary', '0 6 * * *', 'select public.send_admin_summary()')` —
  07:00 in Prague in winter — in file 12 inside a guard that runs it only when `pg_cron` and `pg_net` are
  installed, so the harness skips it and a fresh project that has them gets it. *Applying #57* says how to switch
  the two extensions on and which three Vault secrets to add, and that until #14's provider exists the job runs and
  sends nothing.

### 5.7 Grants

Revoked by name from `public, anon, authenticated` for every new function (#60's rule). Granted to
`authenticated`: `report_place`; `usage` on schema `moderation` and EXECUTE on `caller_suspended` and
`place_flagged` (the trigger's). Everything else is the owner's. `reports` and `flagged_words` closed to both client
roles.

### 5.8 Tests (`supabase/tests/moderation.sql`; `SECTION=57` upgrade)

Report: filed, resent (same id: one row), replaced (second id, same target: one open row, new reason), on a merged
place (lands on the survivor), on a place in review / hidden / deleted (`23503`), unknown kind (`22023`), unknown
reason (`other`), long note (cut). Suspension: a share stays `private` (signed-in push and a direct REST write), a
suggestion files nothing and answers its id, a report files nothing, a late edit keeps the version and files no
suggestion, `my_standing` says so, `suspend_diver` rejects the places in review, the suggestions and closes the
reports, `reinstate_diver` lets a share go to review. Filter: a trusted share with a listed word → `pending`,
without → `active`; case, accents and a Czech ending caught; a word inside another word's middle not; the queue's
`flagged`. Admin: `hide_place` stamps and closes, `unhide_place`, `edit_place` empties a description (on an active and on a
hidden place) and refuses to remove a position, `close_report`. Summary: null on an empty queue, counts otherwise. Grants: neither client role
reads `reports` or `flagged_words` or runs an admin function; `authenticated` runs `report_place` and `anon` does
not. The upgrade run pastes *Applying #57* twice over a #55-state database.

## 6. The phone

### 6.1 Reports wait on the phone, as suggestions do

- **Migration 0021**, a device-only table **`queued_reports`**: `id` (UUIDv7), `kind` (`site`, `center`),
  `place_id`, `reason`, `note`, `created_at` — `queued_suggestions`' shape (0018). Listed in `DEVICE_ONLY_TABLES`
  (`src/testing/migrationSql.ts`), with its `migrationUpgrade` case.
- **`src/db/reportQueue.ts`**: `queueReport`, `queuedReports`, `dropQueuedReport`, `countQueuedReports` and its
  query, `wipeQueuedReports` (called where `wipeQueuedSuggestions` is, `cloud/claim.ts`).
  **One open report per place on the phone too**: queuing a second for the same place replaces the queued one.
- **`src/cloud/reports.ts`**, `sendQueuedReports(db, client)`: `report_place` per row, oldest first; `23503`,
  `22023`, `42703` drop the row; **any other error leaves the queue for the next sync and does not fail the cycle**
  — unlike suggestions, a report has nothing on the phone depending on it, and a server not yet given *Applying
  #57* answers "no such function" (PostgREST `PGRST202`), which must cost nothing. Called in `syncNow` after
  `sendQueuedSuggestions`, and on the sign-out path beside it.
- **Not counted** in `countUnsyncedRows` (the sign-out gate and #115's claim) or in `usePendingChanges` (builder
  check, my call). Those refuse a sign-out or another account's sign-in outright while anything is owed, and a
  report the server cannot take yet (an unpasted project, or an error outside the drop list) would hold them shut
  with every sync looking fine. A report has nothing on the phone depending on it: the sign-out path sends the
  queue first, as it sends suggestions, and what is still queued goes with the session.
- **The kind's word**: the phone says `center`, the server `centre`; `sendQueuedReports` maps it as `SUGGEST_RPC`
  does.

### 6.2 The standing

`fetchStanding` reads `suspended` beside `trusted` (absent or not a boolean → not suspended, so an unpasted server
changes nothing); a settings key **`suspended`** beside `trusted`, `useSuspended()` beside `useTrusted()`,
forgotten where `forgetTrusted` is. A suspended diver is not trusted, whatever the stored `trusted` says.

### 6.3 Where Report is (pick B)

`PlaceTopWord` becomes the top row's right-hand control: **⋯** on a public place, *Edit* on the diver's own place
that is not public (unchanged). ⋯ opens a sheet with *Suggest a correction*, *Report this site* (*…centre*) and
*Cancel*. The dive detail's `MoreButton` and `RecordActionsSheet` are private to `DiveDetailScreen.tsx`; extract
them into `src/components/` and use them on both pages, rather than drawing a second ⋯ and a second sheet.
VoiceOver reads ⋯ as *More*.

### 6.4 The report page

Routes `src/app/site/[id]/report.tsx` and `src/app/center/[id]/report.tsx`, thin wrappers as `suggest.tsx` is, over
a new **`ReportScreen`**: *Cancel*, the title, the place's name and country, the head line; ***What's wrong***
with four `OptionChips` (one choice); the facts line; *Note* (`only Ponor reads it`, optional; required with
*Something else*); the inverted ***Send report*** at the foot, quiet (0.35) with its reason above until it can send.
Send queues the report, marks the place (`markReportSent`, the module-level flag `markSuggestionSent` uses, read by
the thank-you line) and goes back. On the place's page `SuggestionSentLine` shows *Report sent. Thank you — we'll
look at it.* once (it learns a third outcome, `reported`).
Reached for a place that is not public (a link, a race with a hide): the page says nothing can be reported and
offers *Cancel* — the builder words it from §0.6's empty states.

### 6.5 A guest (pick A)

*Report this site* in the ⋯ sheet opens `ConfirmSheet` with *Reports come from signed-in divers.* and *Sign in or
create an account* → `/account`, as `PlaceStateSection` does for sharing.

### 6.6 A suspended diver (pick A)

- The chips — New dive site, New dive centre, Edit, Suggest a correction — keep *Everyone*, **quiet (0.35) and not
  pressable**, *Only me* chosen, and the line **in ink**: `sharingLine` and `suggestLine` learn `suspended`, which
  ranks first, above `needsPosition`. A place form opened on an *Everyone* wish (a share made before the
  suspension reached the phone) shows *Only me*: what the server will keep.
- `PlaceStateCard`'s *Share with the community*: quiet, with the same line, as for a place with no position.
- `ReportScreen`: *Send report* quiet, *Reports are off for your account. If something here is wrong, write to
  support@ponor.app.* above it.
- Nothing else changes: their pages, versions, dives and sync are as before.

### 6.7 Settings: Help

A section **`help`** after *Data import* and before *Delete* (and so, for a guest, last): one row, *Contact us*,
the address as its value in mono, pressing it `openContactUrl(mailtoUrl('support@ponor.app'))`; under it the
caption. The address is one constant (`src/domain/support.ts`), read by every sentence that names it through
interpolation — the words never spell it out.

### 6.8 Words

Board strip 7's table, en and cs, under `report.*`, `settings.help*` and a `suspended` line in `newPlace.sharing`
and `suggest.sharing`; `placeState.guestReport`. The key-parity test (`src/i18n/index.test.ts`) holds the two
files together. A centre's sentences say centre (*Report this centre*, *Nahlásit centrum*).

### 6.9 Checks

Jest: the queue (replace, drop, wipe, not in the sign-out count), `sendQueuedReports` (each refusal code, `PGRST202` leaves the queue
and does not throw, offline), `fetchStanding` (with and without `suspended`), `sharingLine`/`suggestLine`
(suspended first), `ReportScreen` (quiet states, Something else, send, the not-public page), `PlaceTopWord` (⋯
public, Edit own, guest's sheet), Settings' Help row, the census and parity tests. A simulator pass as a guest
and signed in against a local build only where the server is not needed (the owner's project gets the paste after
merge; #54's R22: never sync signed in against an unpasted project).

## 7. Docs

- **DESIGN.md** §0.6 (the ⋯ on a place page, the report page, the quiet *Everyone* with the suspended line, Settings'
  *Help*); §5 (reports, the filter, suspension, the admin's new functions, the daily summary; the moderation
  schema and why); §6 (`reports`, `flagged_words`, `contributors.suspended_at`; `queued_reports` on the phone); §8
  (compliance: report, block, filter, contact are in; the reporter's note is personal data like a suggestion's;
  a hidden place's text still reaches phones and guests until it is cleaned, so personal details are cleaned, not
  hidden; the support address; the summary mail leaves the database through the provider); §10 (each owner's call and pick
  above, and the deliberate departures: Report behind ⋯ where the dive detail already keeps its rare acts; the
  guest's report needs an account; a suspension leaves with a deleted account, and re-registering clears it — the
  admin suspends again); §9's shelf untouched.
- **`supabase/README.md`**: *Applying #57* (files pasted whole, the extensions, the three Vault secrets, the
  starter list paste, checks), and the *Applied* log's owed line for #55's run (2026-12-09).
- **#22**: #57 ticked after merge and paste.

## 8. Left to the builder

- How `write_late_version` is told *nothing waits* for a suspended diver's late edit.
- Exact text of the summary mail; the Vault secret names; Resend's request shape (if #14 picks another provider,
  one function changes).
- The wording of the not-public report page (6.4).
- Whether `edit_place` and `apply_place_edit` share a helper or one calls the other.
- The starter list itself (owner reviews it before pasting).

## 9. Order

The paste can come before or after the build: a new build against an unpasted server keeps its reports queued and
reads no suspension; an old build against a pasted server is held by the trigger and the suggest functions.
**Preferred: paste, then build**, as for #54 and #55.

# The admin area in the web app (#56) — design

Issue #56, with the owner's decisions recorded in its body (*Decided on the design board (2026-12-11)*). The canvas board
`b56` (*Work in progress*, approved 2026-12-11, pick 1 = A) is the visual target: 36 frames at 1280 × 800, dark and light,
English and Czech, and a words table. This document says how it is built.

## Why

Before the release the community catalogue has to be run from somewhere better than Supabase Studio. #54 and #57 put
almost all of the server work in place — twelve admin functions and the `review_queue` view — but nothing in the
database knows who the admin is, so today they run only as the owner, in Studio's SQL editor. The admin area gives them
screens in the web app (`ponor.app/admin`) and lets one signed-in account call them, and it is where research's notes
about imported sites are finally answered.

## Goals

- **Waiting**: one list of what divers are waiting on — places in review, suggestions, reports — oldest first, with chips
  that narrow it by kind; each item opens beside the list with what it needs to be decided, and the actions that decide it.
- **Research**: research's open notes about imported public sites, in four kinds — **names** (41 in the research repo
  today), **positions** (26), **conflicts** between sources (327) and **unconfirmed** (728: the *identity* note of a site
  research left `unclear`, where the admin decides whether the place is real; the owner's pick B, 2026-12-11) — narrowed
  by kind and country. A note opens its site with research's facts and sources, and is answered with the site's own
  actions or closed. Research's *identity* note on any other site (one per researched site, mostly a confirmation: 1,300
  on verified sites) is context on the site's pane, not an item.
- **Places**: find any site or centre the server holds (except a diver's *Only me* places), see it, edit it (the pin
  included, on the browser's map), merge it, hide or unhide it.
- **Divers**: every account by the address it signs in with, its record, its trust (*By count* · *Always* · *Never*),
  the admin's note, suspension and reinstatement; the trust threshold.
- Only the admin can open the area, and the server refuses every admin function to anyone else (tests).
- The morning summary mail links to the area.

## Non-goals

- A phone layout. The area is drawn for a laptop; below the app's wide breakpoint (900 px) it says so in one sentence.
- Working offline, or from the browser's copy of the catalogue. Everything is read from and written to the server.
- Running research. *Research first* marks a place; teaching the research runner (private research repo) to read the marks
  is #148.
- A diver nickname (#147; until then the admin sees the sign-in address).
- Usage statistics, erasing a place (`erase_place` stays Studio-only), editing the word list (it lives in the private
  research repo, #57), more than one admin's audit trail.

## Anti-goals

- Any client role other than the admin reaching an admin function, a diver's address, or research's facts and notes.
- Admin status leaking to phones or into the public repo (no account id, no address in git).
- A second write path beside #54's and #57's functions: every change goes through them, so `updated_at`, versions (#55),
  reports and suggestions stay right exactly as they do from Studio.

## Approaches considered

1. **Where it lives.** (a) **The same Expo app**, an `/admin` route rendered from the same components and tokens, laid out
   like canvas page E (rail, list, detail) — *picked*. (b) A separate web-only admin app with an ordinary table library:
   quicker to build, but against the issue (one codebase) and §0's tokens.
2. **How the server lets the admin in.** (a) **Thin `admin_*` wrappers**, `security definer`, each checking a table of
   admin accounts and calling today's function, which stays as it is — still granted to nobody, still runnable in Studio,
   its tests untouched — *picked*. (b) Grant the twelve functions to `authenticated` and add the check inside each: less
   SQL, but it rewrites tested functions and changes what Studio runs.
3. **How many PRs.** **One** (the project's one issue → one PR rule), built task by task with a review per task — *picked*
   over two or three PRs, which would need new issues and gain nothing.
4. **Waiting as one list or a list per kind** — the owner picked one list (board pick 1, A).

## The server: file 13, `supabase/migrations/20260902091200_admin.sql`

Plus one change to file 12 (the summary's last line). The only new table is `admins`. *Applying #56* in `supabase/README.md` pastes files 12 and 13
whole in one transaction, then the owner adds himself as admin (below). No change to files 1–11.

### Who the admin is

- `public.admins` — `user_id uuid primary key references auth.users (id) on delete cascade`, `created_at`, `updated_at`.
  RLS on, `revoke all … from anon, authenticated`, no policy. Server-only (schemaParity: `POSTGRES_ONLY_TABLES`,
  `CLOSED_TABLES`, an `ACCOUNT_DELETION` entry: cascade). Filled by the owner in Studio, by address, never in a file:
  `insert into public.admins (user_id) select id from auth.users where email = '<address>' on conflict do nothing;`
- `public.require_admin()` — `returns void`, plpgsql, `security definer`, `set search_path = ''`: raises **`42501`**
  (`admin only`) unless `auth.uid()` is in `admins`. Granted to nobody; every `admin_*` function calls it first.
- `public.caller_is_admin()` — `returns boolean`, definer, granted to `authenticated`: answers about the caller only, like
  `caller_is_trusted()`. The web app asks it to show Settings' *Admin* section and to open the area. `my_standing` does
  not change, so a phone never learns who the admin is.

### The wrappers (granted to `authenticated`, each `perform public.require_admin();` first)

Each takes the original's arguments and returns what it returns; the originals' error codes pass through unchanged
(`P0002` not there, `55000` wrong state, `22023` / `22001` / `42703` a value it cannot take).

| Wrapper | Calls | Extra |
|---|---|---|
| `admin_approve_place(p_kind, p_id)` | `approve_place` | |
| `admin_reject_place(p_kind, p_id, p_note)` | `reject_place` | |
| `admin_merge_place(p_kind, p_id, p_into)` | `merge_place` | first merges every place already merged into `p_id` into `p_into` (`merge_place` refuses a place others are merged into, and its one-hop rule stays true), then `p_id`; answers how many it moved |
| `admin_apply_place_edit(p_kind, p_edit_id, p_fields)` | `apply_place_edit` | |
| `admin_reject_place_edit(p_kind, p_edit_id)` | `reject_place_edit` | |
| `admin_edit_place(p_kind, p_id, p_fields, p_close_note uuid default null)` | `edit_place` | closes a research note in the same transaction |
| `admin_hide_place(p_kind, p_id, p_close_note uuid default null)` | `hide_place` | same |
| `admin_unhide_place(p_kind, p_id)` | `unhide_place` | |
| `admin_close_report(p_id, p_outcome)` | `close_report` | |
| `admin_suspend_diver(p_user, p_note)` | `suspend_diver` | returns its `{places, suggestions, reports}` |
| `admin_reinstate_diver(p_user)` | `reinstate_diver` | |

`erase_place` gets no wrapper. `p_close_note` names a `dive_site_review_notes` row of the same site and closes that note
alone (the site's other open notes stay, each with its own *Close*); a note of another site, or one not open, is `55000`
and rolls the edit back.

### New admin writes (granted to `authenticated`, guarded)

- `admin_close_review_note(p_id uuid)` — an open note → `resolved`, `updated_at` stamped (`P0002`, `55000`). The import
  already treats any status but `open` as the admin's and keeps it.
- `admin_set_trust(p_user uuid, p_trust text)` — `null` · `always` · `never` (else `22023`) into `contributors.trust`, the
  row made if there is none (`P0002` for an unknown account).
- `admin_set_diver_note(p_user uuid, p_note text)` — `contributors.note`, trimmed, at most 1,000 (`22001`); blank → null.
- `admin_set_trusted_after(p_count integer)` — `review_settings.trusted_after_approvals`, 1 to 100 (else `22023`), on the
  lowest row or a new row `id = 1`.
- `admin_mark_research(p_site uuid)` / `admin_unmark_research(p_site uuid)` — the mark is **the admin's own review note**:
  an open `dive_site_review_notes` row of kind `research`, with no research stamps (as file 9 says of a note the admin
  writes). Unmarking resolves it. No new table: a table with a foreign key to `dive_sites` would need file 10's
  `erase_place` to delete from it (`reviewParity` checks every such table), while `erase_place` already deletes review
  notes, and an import rerun keeps the admin's notes. Marking a site that is neither in review nor public is `55000`;
  marking twice keeps the first. Nothing reads the mark yet but the admin area; #148 teaches the research runner to.

### Admin reads (granted to `authenticated`, guarded; each returns `jsonb`)

- **`admin_queue()`** — every `review_queue` row, as the view gives it, plus `diver_email` (from `auth.users`, null when
  the account is gone), for a place item its position, `research_requested_at` and each `nearby` entry's position (the
  view's `nearby` has none; the function adds them, the view stays as it is), and for a suggestion the place's `status`. Oldest first
  across items (`created_at`, then `item`). The area reads it whole: the queue is short by design (the morning mail).
- **`admin_research_notes(p_kind text, p_country text, p_limit integer, p_offset integer)`** — open notes on **public**
  sites (`active`, approved, not deleted), with the site's `id`, `name`, `country` and position; `{ total, by_kind: {kind:
  n}, by_country: [{country, n}], items: […] }`. The listed kinds are `name`, `position`, `conflict` and **`unconfirmed`**
  — an `identity` note on a site whose `research` is `unclear`; identity notes on other sites, `region` notes and the
  admin's `research` marks are not listed. Ordered name · position · conflict · unconfirmed, then oldest. `p_kind` /
  `p_country` null = all.
- **`admin_place(p_kind text, p_id uuid)`** — the place as `sync_site` renders it, plus `status`, `merged_into` and the
  survivor's name, `approved_at`, `approved_via`, `rejected_at`, `rejection_note`, `created_by` and its address,
  `created_at`; counts of dives pointing at it, open suggestions and open reports; `nearby` (as the queue computes it);
  for a site its open review notes and research's facts (`field`, `value`, `source`, `evidence_check`, `scope`,
  `published`) and `research_requested_at`; the places merged into it. A `private` place, or a deleted one, is `P0002`: a
  diver's *Only me* places are theirs.
- **`admin_search_places(p_query text, p_kind text, p_statuses text[], p_limit integer)`** — by name and other names,
  folded with `unaccent` like `search_sites`, over `active`, `pending`, `hidden` and `merged`, never `private` or deleted;
  each with kind, status, country, a short line (dives or creator), and position.
- **`admin_divers(p_filter text, p_query text, p_limit integer, p_offset integer)`** and **`admin_diver(p_user uuid)`** —
  each account's `user_id`, address, `created_at`, places approved through review, in review, not added; suggestions
  (all, applied, open); reports sent; `trust`, whether trusted now (`is_trusted`), `suspended_at`, `note`. Filters:
  `all` · `contributed` (any place, suggestion or report) · `trusted` · `suspended`. `admin_divers` also answers the
  totals and the threshold.

### What the parity tests are told

- `functionGrantsParity.test.ts` and `supabase/tests/function_grants.sql`: a third list, **admin-callable**, beside the
  guest and diver lists; the function count and the listed count rise by what file 13 adds.
- `siteResearchParity.test.ts` forbids any function to name `dive_site_facts` or `dive_site_review_notes` except
  `erase_place`: it gains a named exception for file 13's admin functions, with the reason — the tables were made for this
  area, and only the admin reaches them.
- `schemaParity.test.ts` / `migrationSql.ts`: `admins` classified (server-only, closed, deleted with its account).
- `reviewParity.test.ts`: nothing changes in it — its ban on granting the originals still holds, because the wrappers have
  other names, and no new table points at `dive_sites`.

### Applying #56

One `begin; … commit;` block: file 12 whole (the summary line), file 13 whole. Then the one Studio line that makes the
owner the admin, typed with his address. Checks afterwards: `select public.caller_is_admin()` as the owner is false (the
owner is not a signed-in account — expected); the function lists (#60's check) with the new admin-callable set; and the
summary's text ends with the link. Pasted **before the merge**, as #57's was, so the area can be checked against the real
project before it ships.

## The summary mail (file 12)

`admin_summary()`'s last line, *Read them in Studio's SQL editor: select * from public.review_queue;*, becomes *Open them
at https://ponor.app/admin*. Its two exact-text tests in `supabase/tests/moderation.sql` change with it.

## The web app

### Route and gate

- `src/app/admin.web.tsx` renders `AdminScreen`; its required sibling `src/app/admin.tsx` is `<Redirect href="/" />` (a
  phone build has no admin area). Typed routes see `/admin` from the sibling.
- The view and the open item live in the URL: `/admin?view=waiting|research|places|divers&item=<kind>:<id>` (for a diver
  `diver:<id>`), read with `useLocalSearchParams` and written with `router.setParams`, so a reload, the back button and the
  mail's link all land where they should. No view = *Waiting*.
- `/admin` sits behind the root layout's gates like every route (the database, the one-tab Web Lock, migrations): the
  admin area is one more page of the one tab. Accepted cost: the app and the admin area are not open in two tabs at once.
- `AdminScreen` asks `caller_is_admin()` once: signed out → one sentence and *Sign in* (to `/account`); not the admin →
  *This page is for Ponor’s admin.* and the way back; the server unreachable → the sentence and *Try again*; the admin →
  the area. Below 900 px wide (`useWideLayout`) the area shows one sentence instead.

### Layout

Page E's language at a laptop width: a rail (220, new constant), a list (the app's `wideListColumn`, 360), the item in
the rest, each scrolling on its own; the item's actions on a bar at its foot. Words carry every state; colour is depth
alone (§0.1): a site depth in its band colour, nothing else coloured. Marks on list rows are quiet outlined pills
(*Listed word*, *Not added before*, *Late edit*, *OpenStreetMap import*, *Marked for research*, *Trusted*,
*Suspended*). Confirmations (*Merge*, *Reject*, *Hide*, *Suspend*) are a centred dialog on the `sheet` token over the
`scrim`, as the board draws them.

### Files

- `src/screens/AdminScreen.tsx` — the gate, the rail, and which list and item are shown.
- `src/components/admin/*` — the rail, the lists (Waiting, Research, Places, Divers), the item panes (place in review,
  suggestion, report, research note, place, place editor, placing, merge chooser, diver), the dialog. Under
  `src/components` so `pressableParity` reads them at every depth.
- `src/cloud/admin.ts` — the RPC names as constants, one typed function per call taking the client, and the refusal
  mapping below; no server text ever reaches the screen.
- `src/platform/adminArea.ts` / `.web.ts` — `ADMIN_AREA = false` / `true`, so Settings offers the section on the web only.
- `src/hooks/useAdmin*.ts` — fetch on open, refetch after an act; no cache between visits.

### What a refusal says

| Server answer | The admin sees |
|---|---|
| `42501` | the not-the-admin page (the session changed under the area) |
| `P0002` | *It is no longer there.* and the item leaves the list |
| `55000` | the area refetches the item, then says why in the act's own words, from the state it now has: taken back by its creator, already decided, merged meanwhile, *no position* (approve), a survivor that is not public (merge) — never a bare "changed" |
| `22023` / `22001` / `42703` | the field's own line (a note too long, a value the server does not take) |
| network / `5xx` | *Couldn’t reach the server, so nothing changed.* and *Try again* (no *online*/*connect*, per the i18n sweep) |
| `PGRST202` | the same as not reachable: an unpasted server |

PostgREST answers a raised SQLSTATE with an HTTP 4xx or 5xx (`55000` comes back as 500), so `cloud/admin.ts` reads the
error's `code` before anything about the HTTP status.

### Each item, as the board draws it

- **A place in review** — the drawn map (the browser's `DiveMap`): this place as the pin, public neighbours as community
  marks, neighbours in review **hollow and dashed** — a dot for a site, a square for a centre (a new optional `inReview`
  flag on the `community` and `centers` marks in `mapMarks.tsx`, not a fourth kind, so the Map tab's filter does not
  grow); *Within 2 km* with state and
  distance; the place's fields; the creator's address and record; past rejection and its note; *Listed word*.
  *Approve* · *Merge into…* · *Reject…* · *Research first* / *Unmark* (sites only).
  - *Merge into…* lists the nearby **public** places and searches every public place (`admin_search_places` with
    `active`); a place in review is shown but cannot be picked (*approve it first*). The dialog says what happens to its
    dives, how many places merged into it before go with it, and that there is no undo.
  - *Reject…* takes an optional note of at most 500 characters, counted as typed.
- **A suggestion** — *Field · Now · Suggested* for the fields it names (values rendered as the app renders them, via
  `domain/suggestion.ts`'s wire ↔ field mapping), the diver's note, the origin in the kicker (diver · late edit by its
  creator · OpenStreetMap import). *Apply* · *Change, then apply* (the *Suggested* column becomes the same controls the
  place editor uses, seeded with the diver's values; *Apply your values* sends them as `p_fields`) · *Reject*.
- **A report** — reason, note, reporter, the place's fields. *Clean the text* (the place editor in the item, saving calls
  `admin_edit_place` then `admin_close_report(…, 'acted')`) · *Hide…* (dialog: it does not erase the text) · *Dismiss*.
  A report whose place is already hidden or merged: *Close as done* only.
- **A research note** — the note, the site's other open notes, research's identity note as context, research's facts
  with their sources and *quote found*, the map. *Move the pin* (the
  placing pane: the browser map with a fixed centred pin and a coordinate readout; *Use this position* saves through
  `admin_edit_place` with `p_close_note`) · *Edit* (the place editor, saving closes the note) · *Hide…* (closes it too) ·
  *Close the note*. An **unconfirmed** note reads *It is real · close the note* · *Hide…* · *Edit*.
- **A place** — facts, map, what points at it, how it was approved and by whom. *Edit* · *Merge into…* · *Hide…*; hidden:
  *Unhide* · *Edit*; merged: a line naming the survivor and a way to open it.
- **The place editor** — the place's `suggestible_fields` as the phone's field components draw them (`FormField`,
  `OptionChips`, `TokenChips`, tiles), over a plain object keyed by wire names, since `NewPlaceScreen`'s `PlaceForm` is
  tied to the local database; only changed fields are sent (`fieldsUnlike`). **Moving the pin keeps the country**: the
  browser cannot look a country up from a position (`platform/geocode.ts`: `reverseGeocodeAsync` is not implemented on the
  web, so `countryFor` answers null, and the phone's form would then save `country = null`). A pin moved across a border is
  rare; the admin edits the country by hand then. `region_id` is not a suggestible field: a moved site keeps its region
  until the next import recomputes it (accepted).
- **A diver** — the record, trust chips (*By count · n of m* · *Always* · *Never*), the admin's note (saved on leaving the
  field), *Suspend…* (dialog with what it will do and an optional note) / *Reinstate*. The list's header holds the
  threshold stepper.

### Settings

On the web, when `caller_is_admin()` says so, Settings gets an *Admin* section after *Account*, one row, *Open the admin
area*, with the page mark (#5). Asked once per signed-in session; a failure shows nothing.

### Words

A new `admin` namespace in `en.ts` and `cs.ts`, the board's words table as the source, the app's *vy* in Czech, counts
through `{{count, figure}}` and the plural forms the sweep checks. What divers wrote is shown as written.

## Tests

- **SQL** (`supabase/tests/admin.sql`, the harness's `SECTION=56`, fresh and upgrade): a diver and a guest are refused every
  `admin_*` function and `caller_is_admin` answers false for them; the admin passes through to the same result the owner
  gets in Studio; `p_close_note` rolls back with a wrong note; the reads' shapes; addresses only to the admin; *Only me*
  places absent from search and `admin_place`; trust, note, threshold and research marks; the research list's four kinds
  (an identity note on a verified site is not listed, on an unclear one it is); the merge chain; the summary's link line.
- **Jest**: `cloud/admin.ts` against stub clients (each refusal code); every pane with the API mocked, in both languages;
  `AdminScreen`'s gate states; Settings' section on the web flag and not without it; the `inReview` mark.
- **Parity**: the lists and exceptions above.
- **In the browser, after the paste**: the owner signs in on a local export (`scripts/web/serve.mjs`) or on the PR's
  preview, and the issue's done-whens are walked through with him — a suggestion applied and seen on a phone after its
  sync, a centre merged and a dive following it, a pin moved from a research note.

## DESIGN.md

§5 (*Admin in v1 is Supabase Studio* → the admin area; who the admin is; the wrappers; research's notes now reachable by
the admin), §9 (#56 built), §10 (each call above: the admins table, wrappers over grants, one Waiting list, research in
with *Unconfirmed*, identity notes as context, the research mark as the admin's note, the merge chain, the kept country,
addresses to the admin only, the `inReview` flag not a kind, *Only me* out, one tab, the summary link,
`siteResearchParity`'s exception), §0.6 (the admin layout).

## Calls made after the builder check (2026-12-11)

The owner's: **Unconfirmed** (pick B) — the identity notes of `unclear` sites are listed, the rest are context. The
session's: the research mark is the admin's own review note, not a table; `p_close_note` closes one note; a merge takes
the places merged into its place along; moving a pin keeps the country; in-review neighbours get positions and a hollow
dashed square for centres; a `55000` is explained from the item's new state.

## Left to the builder

The exact SQL of the reads (indexes they need, if any — the catalogue is ~8,000 places and ~200 accounts), the hooks'
shape, the panes' component split, test layout, and the words not on the board (errors, empty lists) — in the board's
voice.

## Added after the walk-through (2026-12-12)

The owner walked the built area through and asked for three things, drawn as strips 9–11 of board b56 and approved
(ring pick A). Issue #56's body records them.

- **Waits show something moving.** One `BusyRing` for the whole app (an ink arc over a hairline track, one turn in
  0.9 s, still under *Reduce motion*), used by the area in two ways: a pane or list waiting on its read shows the ring
  beside its own loading words in its middle (`AdminWaiting`), and an act on its way puts the ring before its button's
  word while the pane's other buttons dim (`AdminButton`, the dialogs' confirm included). A refusal stays `AdminLine`
  with *Try again*. The web app's start and the sign-in button use the same ring in a separate issue.
- **Places opens newest first.** Nothing typed lists the latest 100 of the kind chip under the status chips, newest
  on top; the kicker gains the day the place was added; typing searches by name as before. `admin_search_places`
  orders by `created_at` when the query is blank and returns `created_at`; same signature.
- **A diver's page lists what they added.** `admin_diver` returns `places` (the diver's places that are public, in
  review, hidden, merged or not added; never *Only me*, never deleted) and `suggestions` (their site and centre edits,
  with the place and the fields), newest first, each with its total. The page shows five of each and *Show all N*;
  a place opens in *Places*, a waiting suggestion in *Waiting*, a decided one its place, with a history entry so Back
  returns to the diver. Reports stay a number.

Session's rulings: a *not added* place is a diver's own private place again, which `admin_place` does not serve, so
its row does not open (the board drew a chevron on it); an empty list is not drawn, since the record above already
says 0; each list returns at most its newest 200, and *Show all* shows those.

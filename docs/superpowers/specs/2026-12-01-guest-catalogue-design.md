# Guests read the community catalogue (#28) — design

> Agreed with the owner in chat, 2026-12-01. Issue #28 is the brief; this records what was decided
> on top of it and what is left to the builder. Branch `issue-28-guest-catalogue`.
>
> Status: the owner picked approach A, sign-out (a) and the size split (§3.8); the whole document
> pending the owner's OK.

---

## 1. Why

A guest — someone using Ponor without an account — today sees only the places they created
themselves. The community catalogue is closed to them: DESIGN.md §5 (M2a) revoked `anon` on the
catalogue tables, and every catalogue RPC raises `28000` without a session. So a stranger trying the
app meets an empty site picker, and once #76 imports ≈ 8,000 places from OpenStreetMap that empty
picker is the one thing standing between them and the point of the app.

**The owner's call (#28): guests see community sites and centres, read-only.** Creating stays as #19
decided (kept on the phone, published at sign-in). The wall was thin anyway — sign-up is free.

## 2. Goals, non-goals, anti-goals

**Goals**

- A guest's site and centre pickers, the Map tab's community layers and the Dive sites / Dive centres
  directories show community places — online at once, and offline after one download.
- A guest's *New dive site* Save gets the same *Did you mean …?* a signed-in diver gets (owner's
  comment on #28: open `similar_sites` too).
- A guest who signs in pushes only the sites and centres they created — with a test that fails today.

**Non-goals**

- Guests creating anything on the server. A guest's places stay on the phone until sign-in (#19).
- Suggesting corrections, private/pending places, trusted divers — #54, next in track B.
- Researched site detail — `site_details` is already anon-callable (#91); #93 draws the page.
- Closing #60 (anon's default EXECUTE on every function). This work makes its own anon grants
  explicit and names them; #60 revokes the rest.

**Anti-goals** (would make this a failure even if it works)

- **The account's first pull skipping rows.** The guest download must never move the account's
  watermark (§3.3). A watermark that is too new skips rows for ever, silently.
- **A sign-in that pushes community rows as the guest's own creations** (§3.4).
- **A signed-out phone holding anything that came from the account** (§3.5).
- **Logging waiting on the network.** The download is background work; a failure costs the download,
  never a screen (§1 of DESIGN.md).

## 3. What is decided

### 3.1 Server: the catalogue tables are readable by `anon` (approach A, owner's pick)

- **File 3 (`rls.sql`)**: `grant select` to `anon` on `dive_sites`, `dive_centers` and `dive_regions`,
  each with a SELECT policy for `anon` (or the existing signed-in policy widened to
  `to anon, authenticated`; builder's choice). Insert and update stay `authenticated`-only.
  RLS stays the one security model (§5): after #54, the same policy decides what a guest sees.
- **File 4 (`sync_rpcs.sql`)**: a new **`pull_catalogue(last_pulled_at timestamptz default null)`**,
  `security invoker`, executable by `anon` and `authenticated`. It returns the same envelope as
  `pull_changes` — `{ server_time, last_pulled_at, changes }` — with `changes` holding only
  `dive_sites`, `dive_centers` and `dive_regions`, rendered the same way (`sync_site` / `sync_row`),
  with the same one-minute overlap on the watermark. **The catalogue half is written once**, shared by
  `pull_changes` and `pull_catalogue`, so the two cannot drift (how — a helper function or otherwise —
  is the builder's).
- **File 6 (`catalogue_rpcs.sql`)**: `search_sites`, `search_centers` and `similar_sites` lose their
  `28000` refusal and are granted to `anon`. They read only `dive_sites` / `dive_centers`, so the
  policy above decides what they return.
- **Every function those call as the invoker is granted to `anon` by name**: `iso_z`, `sync_row`,
  `sync_site` (file 4); `name_fold`, `name_match_floor`, `folded_names`, `alt_names_fold`,
  `alt_name_similarity`, `best_alt_name` (file 6). On the owner's project `anon` already holds
  EXECUTE on all of them through Supabase's default privileges (#60, confirmed 2026-12-01), but
  that is the leak #60 will close — so the grants this feature needs are written down explicitly,
  and the PR names the set so #60 leaves it alone.
- `push_changes`, `pull_changes`, `suggest_site_edit`, `delete_account` and the review/duplicate
  tables stay closed to guests.
- **Accepted cost** (owner, in choosing A): anyone holding the publishable key can read the catalogue
  tables directly through REST, `created_by` (an opaque account id per place) included — what any
  free account can read today.
- **`supabase/README.md`** gets an *Applying #28* section: one `begin … commit` paste of the new file-3
  statements, the current file 4 and the current file 6, **then the build with #28 is installed**.
  The paste is proven on a throwaway Postgres + PostGIS with Supabase's roles and default privileges
  reproduced, as #31's and #39's were.
- **An older build used as a guest after the paste can wedge itself** (found by the builder check).
  A pre-#28 build calls `search_sites` / `search_centers` whether or not anyone is signed in
  (`cloud/searchCatalogue.ts`) and stores the answers as clean rows; once `anon` gets answers, a guest
  on that build collects community rows, and that build's adoption then flags every one of them at
  sign-in. `push_changes` is one transaction and RLS refuses an update to somebody else's place, so
  every push fails from then on, and sign-out refuses while rows are dirty. **No repair is built**
  (my call): the only builds in use are the owner's TestFlight builds, the server holds test data,
  and build (13) already stops syncing once #58's SQL is on the project, so a new build is owed
  anyway. The README says it plainly: paste, then install the new build, and do not use an older
  build signed out in between; a phone that wedged anyway is fixed by deleting and reinstalling the
  app. (#54's "a late edit becomes a suggestion, never a failed push" removes this class of failure
  for good.) The new build against the old server degrades to today: `pull_catalogue` is missing, so
  the guest download fails quietly and retries.

### 3.2 Client: a guest cycle downloads the catalogue

The sync engine (`cloud/syncEngine.ts`) reads the session at the moment a cycle runs, as today.
**Signed in → the cycle is `syncNow` (push, then `pull_changes`), unchanged. Signed out → the cycle is
a catalogue-only pull** (`pull_catalogue`) with its own watermark (§3.3). No backend in the build →
skipped, as today.

The guest pull reuses the signed-in pull's machinery: `readChangeSet` / `applyChanges` /
`applyPulledRows` write clean rows, and `followCatalogueMerges` runs after it, so a guest's dive that
points at a merged site follows the merge like a signed-in diver's does.

**Triggers for a guest** (builder may adjust, with the reason): app launch, return to the foreground,
and a session ending (the sign-out wipe is followed by a guest cycle — §3.5). **Not** after a local
save: a guest's save has nothing to send, and a catalogue pull ten seconds after every dive is network
use with no purpose. A failed guest cycle uses the same retry ladder as a failed sync, so a first
launch without signal fills in once signal returns.

### 3.3 Two watermarks, and they never meet

The guest download keeps **its own watermark**, separate from the account's. If it shared
`sync_state`'s, a guest who downloaded the catalogue at 10:00 and then signed in would ask
`pull_changes` for "everything since 10:00" — and every dive, card and gear item of that account
older than 10:00 would be skipped, on that device, for ever (the hole §7.4 already warns about).

- `sync_state` gains a second row keyed for the guest catalogue (it is keyed by `id` already; no
  schema migration). `db/syncState.ts` stays the one reader and writer of both, each by name; its
  "exactly one row" wording becomes "one row per watermark".
- **The account's first pull after sign-in is a full pull**, as today. It re-delivers the catalogue
  the guest already holds (idempotent upserts) — small today; at #76's size 3.7 MB as JSON, 0.5 MB
  gzipped, and ≈ 6 MB as JSON once researched descriptions land (DESIGN.md §5). **Accepted**; seeding
  the account's watermark from the guest's is exactly the hole above and is ruled out.
- While signed in, the guest watermark is not read or written.

### 3.4 Sign-in adopts only the guest's own places

§7.4's adoption flags every row of every synced table. On the catalogue tables that is correct today
only because a guest's phone holds nothing but rows it created. With the catalogue downloaded, the
first sign-in would push every community place as this diver's own creation.

**The rule: adoption no longer flags catalogue rows at all.** A place a guest creates is written dirty
(`createDiveSite` / `createDiveCenter`), and nothing clears that flag without a push, which needs an
account — so the guest's own places are already exactly the dirty ones. A clean catalogue row came
from the server (a pull, a live search, a *Did you mean* answer) and must stay clean.
`adoptDiveSites` / `adoptDiveCenters` go (or become no-ops with the reason), and the tests prove: a
guest phone holding a downloaded community site and centre plus one site and one centre of its own
pushes only its own two after sign-in. **This test is written first and fails on `main`.**

### 3.5 Sign-out wipes everything, then the catalogue comes back (owner's pick (a))

The sign-out erase stays as it is: dives, cards, gear, samples, **sites, centres, regions** and
`sync_state` — both watermarks — go. Then a guest cycle downloads the catalogue again from scratch.

**Sign-out can happen without signal** (builder check): with nothing pending the push makes no call,
the gate counts dirty rows only, and the session ends on the phone either way. So the re-download
may fail, and the phone then shows no community places until a guest cycle succeeds — the retry
ladder or the next return to the foreground. The empty states in §3.6 are what a guest sees in that
window, and a test covers an offline sign-out followed by a successful guest cycle.

- **Why not keep the community rows:** once #54 lands, a signed-in diver's phone holds their private
  and in-review places, and a kept catalogue would leave those on a phone someone else may use. One
  rule — a signed-out phone holds nothing that came from the account — needs no exception list.
- Start over and account deletion keep their current behaviour; account deletion also ends in a
  signed-out phone, so it gets the same re-download.

### 3.6 Copy

No screen changes shape: a guest sees the same community rows, marks and pages a signed-in diver
does. Four empty states promised that community places "arrive with an account"; that is no longer
true. **Proposal: a guest gets the member's sentence in all four places**, and the guest variants go:

| Where | en (now for everyone) | cs (now for everyone) |
|---|---|---|
| Map, no community sites in view (`map.noSitesMember`) | No community sites here yet. Sites appear as divers add them and your next sync brings them down. | Zatím tu nejsou žádné komunitní lokality. Lokality přibývají, jak je potápěči přidávají, a další synchronizace je stáhne. |
| Map, no centres in view (`map.noCentresMember`) | No dive centres here yet. Centres appear as divers add them and your next sync brings them down. | Zatím tu nejsou žádná potápěčská centra. Centra přibývají, jak je potápěči přidávají, a další synchronizace je stáhne. |
| Dive sites directory, empty (`site.noneMember`) | No dive sites yet. On a dive, tap “Site” and type a name to find or create one; your next sync brings the community’s. | Zatím žádné potápěčské lokality. U ponoru klepněte na „Lokalita“ a napište název — lokalitu najdete, nebo vytvoříte novou. Další synchronizace stáhne ty komunitní. |
| Dive centres directory, empty (`centre.noneMember`) | No dive centres yet. On a dive, tap “Centre” and type a name to find or create one; your next sync brings the community’s. | Zatím žádná potápěčská centra. U ponoru klepněte na „Centrum“ a napište název — centrum najdete, nebo vytvoříte nové. Další synchronizace stáhne ta komunitní. |

A guest sees these only before the first download lands. That a guest's *own* new place stays on the
phone until sign-in is still said where it is created (*new site · kept on this phone until you sign
in*, *New dive site*'s note) — those stay. Keys are renamed or merged as the builder sees fit; the
i18n sweeps (no "online", no "connect") still pass.

### 3.7 DESIGN.md and comments

- **§5**: M2a's "revokes `anon` on all six tables" paragraph records the reversal for the catalogue
  (the owner's call in #28, approach A and its accepted cost); the guest-creates paragraph's "must
  narrow the adoption first" becomes what was done; the RPC list gains `pull_catalogue`, and
  `site_details` is no longer "the one function `anon` may call".
- **§6** (*Local only*): `sync_state` holds two watermarks.
- **§7.2 / §7.4 / §7.5**: the guest pull, adoption of the catalogue, the wipe's "the catalogue comes
  back", and "never while signed out" becoming "signed out, a cycle only downloads the catalogue".
- **§8** (privacy): a guest's phone now talks to the server, with no session. What it sends: a
  watermark (the download); what the guest types into a site or centre search; the phone's position
  for *Near me*; and a new place's name, other names and pin for *Did you mean …?* before Save.
  None of it is stored by these functions; nothing from the logbook is sent. The wording names
  that, so #15's published privacy terms can follow it.
- **§10**: one entry for #28.
- Code comments that state "a guest reads no community rows" (`cloud/searchCatalogue.ts`,
  `cloud/similarSites.ts`, `db/catalogue.ts`, `cloud/syncEngine.ts`, the i18n notes, the SQL headers
  of files 3, 4, 6) are corrected in the same change.

### 3.8 The catalogue at #76's size — left to #76 step 3 (owner's call, 2026-12-01)

Today's catalogue is small, and everything above works at that size. At #76's ≈ 8,000 places three
limits bite — **on the signed-in full pull as much as on the guest download** (builder check):

1. **The server's statement timeout.** Supabase's default is 3 s for `anon` and 8 s for
   `authenticated`; rendering the whole catalogue into one JSON answer may outrun the first. A
   function cannot raise the limit of the statement it runs in, so the fix is paging the pull or a
   role setting on the project.
2. **SQLite's bound-parameter limit.** `applyPulledRows` (`db/dirty.ts`) writes a whole table in one
   INSERT: ≈ 3,700 sites × ≈ 30 columns is over 100,000 values against SQLite's default ceiling of
   32,766. The full pull would fail outright — `dirty.ts` already notes that a very large catalogue
   should be handed over in batches.
3. **A frozen screen.** The database driver is synchronous under an async surface, so applying the
   whole catalogue in one go blocks the screen, on a guest's first launch as on a signed-in diver's
   first sync.

**Decided: all three belong to #76 step 3** (the import onto a staging project), and a comment on
#76 lists them. That step puts the 8,000 rows where they can be measured, and both pulls need the
same fix. #28 is built and tested at today's size and changes none of the three. (Rejected: taking
the client half — applying in batches, yielding between them — into #28 now.)

## 4. Approaches considered (server)

| | A — tables readable by `anon` (**picked**) | B — tables closed, owner-run functions for guests |
|---|---|---|
| How | SELECT grant + policy for `anon`; `pull_catalogue` and the search RPCs as `security invoker`, granted to `anon` | `pull_catalogue` and guest twins of the search RPCs as `security definer`, explicit column lists (no `created_by`) |
| Size | ≈ 20 lines of SQL, no new definer function | Several new definer functions, each its own review |
| After #54 | one policy decides what a guest sees | each definer function filters private places itself |
| Exposure | tables readable via REST with any filter, `created_by` included | only what the functions return |
| Why not B | the payload is the whole catalogue either way — a script downloads it under B as under A — so B's protection is mostly cosmetic, at the cost of the code §5 treats as exceptions (`delete_account`, `site_details`) | |

Sign-out: **(a)** wipe and re-download (**picked**, §3.5) vs (b) keep the community rows (saves one
download; leaves #54's private places on a signed-out phone).

## 5. Left to the builder

- The exact SQL shape of the shared catalogue half (helper function, or `pull_changes` calling
  `pull_catalogue`'s body), and the policy wording.
- The `sync_state` key name for the guest watermark and the function names in `db/syncState.ts`.
- How `syncEngine` and `syncTriggers` express "signed out → catalogue pull" and "no save trigger for a
  guest" (the engine already reads the session per cycle).
- Test layout: the fake sync server (`src/testing/fakeSyncServer.ts`) learns `pull_catalogue`; parity
  tests (`syncRpcParity`, `catalogueRpcParity`) cover the new function and grants.
- Whether to verify on the simulator as a guest (en/cs, dark/light) — expected: yes, against the fake
  or a local stand-in, since nobody here has the project's credentials.

## 6. Done when (from #28, plus this design)

- A guest's picker shows community sites and centres — online, and offline after one download.
- A guest who signs in pushes only the sites and centres they created; the test fails on `main`.
- The account's first pull after sign-in is a full pull, whatever the guest watermark says (test).
- Sign-out leaves no catalogue row or watermark behind, and the next guest cycle downloads it again
  (test).
- `pull_catalogue`, `search_sites`, `search_centers` and `similar_sites` answer `anon` on the throwaway
  database; `pull_changes` and `push_changes` still refuse it.
- CI's exact checks pass; DESIGN.md §5/§6/§7/§8/§10 and `supabase/README.md` say what was built.

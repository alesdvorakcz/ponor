# Supabase — the Postgres half of Ponor

DESIGN.md §5, §6 and §7 in SQL. Twenty files, applied in order, on the project the owner owns.

The owner runs them on his own project, and [Applied](#applied) below logs each run. M2q's file 7 and the `push_changes` file 4 now holds went up on 2026-09-11, together with
`dive_samples` and `dives.import_device`; what to paste on a project still sitting at files 1–6
is [below](#applying-m2q-to-a-project-that-already-has-files-16). #31's and #39's upgrade went up
on 2026-11-29, as one paste ([Applying #39](#applying-39-to-a-project-that-already-has-files-17)).
\#44 then removes the cylinder presets' table from files 2–4; what to paste is
[Applying #44](#applying-44-to-a-project-that-already-has-files-17) (pasted 2026-11-30).
\#63 adds `dives.features` and `dives.course`; what to paste is
[Applying #63](#applying-63-to-a-project-that-already-has-files-17).
\#59 adds file 8, which cuts community text to its caps; what to paste is
[Applying #59](#applying-59-to-a-project-that-already-has-files-17).
\#58 adds the `gear_items` table and swaps `dives.equipment` for `dives.gear`; what to paste is
[Applying #58](#applying-58-to-a-project-that-already-has-files-17).
\#91 adds the research data structure — four columns on `dive_sites`, the `dive_regions` table, file 9,
and a `push_changes` that changes only the columns a pushed row carries; what to paste is
[Applying #91](#applying-91-to-a-project-that-already-has-files-18).
\#28 lets a guest — a phone with no account — read the community catalogue: `anon` SELECT on the three
catalogue tables, a new `pull_catalogue` in file 4, and file 6's searches answering without a session;
what to paste is [Applying #28](#applying-28-to-a-project-that-already-has-files-19).
\#76's catalogue import adds six server-only columns to file 9's facts and review notes; what to paste
is [Applying #76](#applying-76-to-a-project-that-already-has-files-19), and a project the catalogue
reset may run on is [marked as a test project](#marking-a-project-as-a-test-project). Its second part
makes the two pulls answer in pages; what to paste is
[Applying #76's paged pulls](#applying-76s-paged-pulls-to-a-project-that-already-has-files-19).
\#93 adds `field_sources` to file 9's detail and to `site_details`, and `source` to both catalogue
tables, filled in for the imported places and capped by file 8; what to paste is
[Applying #93](#applying-93-to-a-project-that-already-has-files-19).
\#54 checks a new place before it goes public: four review columns on both catalogue tables,
`center_edits`, file 10, and new rules in files 3, 4, 6, 8 and 9; what to paste, with the places the
project already holds, is [Applying #54](#applying-54-to-a-project-that-already-has-files-19).
\#55 lets a diver keep their own version of a public place without asking anyone: the private
`place_versions` table, file 11, and changes to files 4, 6 and 10 that carry, mark and fold those
versions; what to paste is [Applying #55](#applying-55-to-a-project-that-already-has-files-110).
**Paste it before installing a build that has #55**: that build's push names the table, and a server
without it refuses the whole push (42P01). Builds from before #55 are unaffected after it.
\#60 revokes every function in files 4, 6, 8 and 9 from `anon` and `authenticated` by name, not only
from PUBLIC, which on Supabase had left `anon` seven functions of files 4 and 8 that are not a guest's;
what to paste is [Applying #60](#applying-60-to-a-project-that-already-has-files-111).
\#57 moderates what divers publish: a diver reports a place, the admin hides or cleans it and can
suspend a diver, a word on the admin's list holds a trusted diver's share for review, and every morning
the database mails the admin what waits. It is file 12, the column `contributors.suspended_at`, and
changes to files 6, 10 and 11 that read them; what to switch on and what to paste is
[Applying #57](#applying-57-to-a-project-that-already-has-files-111).
\#56 gives the admin a web area to do the same from: file 13 (the `admins` table, `require_admin`, `caller_is_admin`,
twenty-three `admin_*` functions a signed-in admin calls, and two indexes), and a last line in file 12's morning
summary that links to it; what to paste, and the one line that makes the owner the admin, is
[Applying #56](#applying-56-to-a-project-that-already-has-files-112).
\#14 sends the auth mails from `ponor.app` through a provider with a daily limit: file 14 counts them, tells
a guest's phone yes or no when it asks whether one can still go today, and warns the admin; file 12's morning
summary gains yesterday's count. What to set up, what to paste and in which order is
[Applying #14](#applying-14-to-a-project-that-already-has-files-113). The two mails themselves are
`mail/confirm.html` and `mail/reset.html` here. \#176 asks for a new password as a magic link, so the
second stands under one more template:
[Applying #176](#applying-176-to-a-project-that-already-has-14s-mails).
\#144 lets a card say *Doesn't expire* as a value of its own: the column `certifications.never_expires`, and
a `push_changes` in file 4 that lets a date win over it; what to paste is
[Applying #144](#applying-144-to-a-project-that-already-has-files-114). **Paste it before the merge**: the
web app goes out at the merge, and its pull refuses a card without the column.
\#147 gives every account a username and lets a diver give a name: file 15, `profiles.username`, the closed
`name_flags` in file 12, and changes to files 10, 12 and 13 that read them; what to paste is
[Applying #147](#applying-147-to-a-project-that-already-has-files-114).
\#229 moves the web app to `ponor.app/app`: the address in both mails, in file 12's morning summary and in the
dashboard's two settings; what to paste, after the merge, is
[Applying #229](#applying-229-to-a-project-that-already-has-files-115).
\#181 answers the public website: file 16, five functions that read the catalogue for everybody, one question
per page; what to paste is [Applying #181](#applying-181-to-a-project-that-already-has-files-115).
\#196 gives a dive centre the sites it goes to: `dive_centers.site_ids`, file 17 with the links the list is made
from, and changes to files 8 and 10; what to paste is
[Applying #196](#applying-196-to-a-project-that-already-has-files-116). **Paste it before the merge**: the web
app goes out at the merge, and its pull refuses a centre without the column.
\#267 gives a dive site pictures of its own: file 18, the column `dive_sites.pictures`, and changes to files 10 and 16;
what to paste is [Applying #267](#applying-267-to-a-project-that-already-has-files-117). **Paste it before the merge**,
for the same reason.
\#274 lets the front page of ponor.app show a picture: one more function in file 16; what to paste is
[Applying #274](#applying-274-to-a-project-that-already-has-files-119).
**No one working in this repository has credentials for
the project and none will be added** — see [Keys](#keys-what-may-never-appear-here) below.
So these files are written to be pasted into the **Supabase Studio SQL editor** by hand;
the CLI is supported but not required, and nothing assumes a linked project.

## Applying them

Dashboard → **SQL Editor** → paste one file → Run. In this order:

| # | File | What it does |
|---|---|---|
| 1 | `migrations/20260902090000_extensions.sql` | `postgis`, `pg_trgm` and `unaccent`, all into the `extensions` schema (§5) |
| 2 | `migrations/20260902090100_schema.sql` | The eight tables of §6 (#91's `dive_regions` among them), plus the `updated_at` and GiST indexes §5 and §7 need |
| 3 | `migrations/20260902090200_rls.sql` | Row-Level Security on every table, and every policy |
| 4 | `migrations/20260902090300_sync_rpcs.sql` | `push_changes` and `pull_changes` — §7's whole protocol — and `pull_catalogue`, a guest's catalogue download (#28); both pulls answer in pages when asked (#76); `start_over`, a start over's deletion in the account (#194) |
| 5 | `migrations/20260902090400_site_edits.sql` | The suggestions §5 requires and §6 never listed — `site_edits`, and `center_edits` for a centre (#54) — and their policies |
| 6 | `migrations/20260902090500_catalogue_rpcs.sql` | `name_fold`, the four helpers that fold a site's other names (#31), `search_sites`, `search_centers`, `similar_sites`, `suggestible_fields`, `suggest_site_edit`, `suggest_center_edit`, `delete_account`, and the three trigram indexes |
| 7 | `migrations/20260902090600_site_duplicates.sql` | `site_duplicate_suspicions` — where §5's "flags likely duplicates" puts the flag — and its policies |
| 8 | `migrations/20260902090700_text_caps.sql` | `cap_text_set` and the two triggers that cut `dive_sites` and `dive_centers` text to its caps (#59) |
| 9 | `migrations/20260902090800_site_research.sql` | #91's researched detail: `dive_site_details`, the server-only `catalogue_provenance`, `dive_site_facts` and `dive_site_review_notes`, the region index, and `site_details`, the one door a phone reads a site's detail through |
| 10 | `migrations/20260902090900_review.sql` | #54's review of a new place: `contributors` and `review_settings`, the trust rule, `my_standing`, the trigger that reads a pushed `status` as a wish, `sync_hidden_place_ids` and `file_late_edit` for the push, and the admin's six functions; since #57 the suspension (`contributors.suspended_at`) and the word filter in the trigger, `is_trusted` and `my_standing` |
| 11 | `migrations/20260902091000_place_versions.sql` | #55's own version of a place: `place_versions` and its policies, `place_value_equal` (the phone's comparison, in SQL), the helpers that mark, clear, write and move a version, and the triggers that fold a version away once the public place matches it, keep a version from ever storing the public value, and take a deleted suggestion's marks |
| 12 | `migrations/20260902091100_moderation.sql` | #57's moderation: `reports` and `flagged_words`, the `moderation` schema (the word filter and the suspension check the trigger calls), `report_place`, the admin's six new functions (hide, unhide and clean a place, close a report, suspend and reinstate a diver), and the daily summary with its schedule |
| 13 | `migrations/20260902091200_admin.sql` | #56's admin area: the `admins` table, `require_admin` and `caller_is_admin`, the admin's `admin_*` wrappers over files 10 and 12's functions (granted to `authenticated`, each refusing a caller who is not in `admins` with `42501`), the admin's reads (queue, research notes, a place, search — newest first when nothing is typed — and divers, with a diver's own places and suggestions), and two indexes on `dives` |
| 14 | `migrations/20260902091300_mail.sql` | #14's daily limit of mails: `mail_settings` and `mail_days`, the trigger on `auth.users` that counts each auth mail as it goes, `mail_limit_reached`, the one question a guest asks, and the admin's warning with its schedule |
| 15 | `migrations/20260902091400_names.sql` | #147's username and name: `username_fold` and the unique index over it, the made-up username, the guard that keeps a username from every write but `set_username`, `profiles_flag`, which writes file 12's `name_flags`, the trigger on `auth.users` that gives a new account its profile and the call that gives one to every account without it, `set_username` and `set_name`, and the admin's three acts on a listed name |
| 16 | `migrations/20260902091500_website.sql` | #181's public website: `website_index`, `website_places`, `website_site`, `website_centre`, `website_search` and `website_look` (#274), each run as the caller, open to a guest, and answering with public places alone |
| 17 | `migrations/20260902091600_center_sites.sql` | #196's sites a dive centre goes to: the server-only `center_site_links`, `refresh_center_sites`, which makes a centre's `site_ids` from them, `set_center_site`, the owner's word on one link, and `move_center_site_links`, which a merge calls |
| 18 | `migrations/20260902091700_site_pictures.sql` | #267's pictures of a dive site: the server-only `site_pictures`, `refresh_site_pictures`, which makes a site's `pictures` from them, `set_site_picture`, which takes one off a place or puts it back, and `move_site_pictures`, which a merge calls |
| 19 | `migrations/20260902091800_reviews.sql` | #43's reviews of dive sites and centres: `reviews`, `review_updates` and `diver_blocks`, which no client reads, the two triggers on `dives` that make a site's review from the dive and take it back, and keep a dive's answer against a copy that was never asked, `set_sharing`, a centre's review and an update under either, the averages counted from shared dives, the three reads a guest has too (`place_reviews`, `review_list`, `diver_reviews`), blocking, and `move_reviews`, which a merge calls |
| 20 | `migrations/20260902091900_review_moderation.sql` | #43's second part: `review_queue` (moved here from file 12, since it now lists reviews too), the trigger that answers a deleted review's reports, and the admin's `admin_review`, `admin_hide_review`, `admin_show_review` and `admin_dismiss_review` |

Order matters nineteen times: file 2 uses the PostGIS type file 1 installs, file 3 alters the
tables file 2 creates, file 4's functions read those tables and the PostGIS functions from
file 1, file 5's table references `dive_sites` from file 2, file 6 writes into file 5's
table, calls `public.sync_site` from file 4 and `extensions.unaccent` from file 1, and
indexes two of file 2's tables, and file 7's table references `dive_sites` as well. File 8
puts its triggers on file 2's two community tables and needs nothing from files 3–7. File 9's
tables reference `dive_sites`, its index reads `region_id` (file 2), and `site_details` calls
`public.iso_z` (file 4). File 10 puts its trigger on file 2's two community tables.
File 11's table references only `auth.users`; its triggers go on file 2's two community tables, file
5's two suggestion tables and its own table, and the one on its own table calls `sync_site` (file 4).
File 12's `caller_suspended` names file 10's `contributors.suspended_at`.
File 13's wrappers call file 10's and file 12's functions, its reads name their tables, and its indexes name
`dives`, so it comes after them. File 14's trigger is on Supabase's own `auth.users`, its warning calls file
12's `send_admin_mail`, and file 12's `admin_summary` reads file 14's `mail_days`, each only when it runs.
File 15 indexes `profiles.username` (file 2), puts two triggers on `profiles` and one on `auth.users`, adds a
function to file 12's `moderation` schema, and its last statement writes a profile for every account, which
runs file 12's filter and writes its `name_flags`: so it comes after file 12.
File 16's functions read file 2's catalogue and call `iso_z` (file 4), `name_fold` and `folded_names` (file 6)
and `site_details` (file 9), and Postgres looks those up when it creates them.
File 17's table references file 2's `dive_centers` and `dive_sites`, and its functions write `dive_centers.site_ids`.
File 18's table references `dive_sites`, and its functions write `dive_sites.pictures`, which file 16 reads (file 2 has it).
File 19's `reviews` references file 2's `dives` and its two triggers and an index go on them, its `diver_signature` reads
`profiles` and file 12's `name_flags`, its view reads file 10's `contributors`, and its texts go through file 12's filter.
File 20's `review_queue` view names tables of files 2, 5, 12 and 19 and calls `sync_site` (file 4) and file 10's
`approvals_through_review` when it is created, so it comes last; files 12 and 13 read it only when they run.
Run each one whole — file 2 begins with a `set search_path` that the statements after it rely on.

**File 4 depends on files 6, 7, 10, 11 and 19 at run time, file 6 on files 10, 11 and 12, and file 10 on files 11, 12, 15, 17, 18 and 19: the backward arrows here.**
`push_changes` calls `public.similar_sites` (file 6) and writes into file 7's
`site_duplicate_suspicions`. A `create or replace function` does not resolve those names, so file 4
still applies on its own — but a push before file 7 exists would find the table missing,
which the recheck's `exception` block would swallow into a server-log warning rather than a
failed sync. Since #54 it also calls `suggestible_fields` (file 6) and `sync_hidden_place_ids` (file
10) outside that block, so a push before either exists fails, and `delete_account` (file 6) calls file
10's `erase_place`. Since #55 files 4, 6 and 10 also call file 11's `place_value_equal` and helpers,
so file 11 is pasted first. Since #57 files 6 and 10 call file 12's `moderation` functions, and file
10's `apply_place_edit` writes through its `edit_place` and `merge_place` and `erase_place` answer its
`reports`, so file 10 without file 12 fails every push, at the trigger. Since #147 file 10's `my_standing`
gives an account without a profile one, through file 15's guard. Since #196 its `merge_place` and
`erase_place` move and delete file 17's links, so without file 17 every merge fails, and so does an account's
deletion that has a place nobody else ever saw to erase. Since #43 file 4's `start_over` and file 10's
`merge_place` call file 19, so without it a start over and every merge fail. On a fresh project the numbered
order handles it; on the owner's, see below.

**File 4 in this repository is always the newest one**, today #43's, which pushes what a dive shares and takes
a diver's reviews of centres in `start_over` (#194's); #55's
pushes and pulls a diver's `place_versions` (it still pushes `status` as the creator's wish and turns an edit of a public place
into a suggestion, #54's; its two pulls still answer in pages, #76's; it still reads #91's
`dive_regions`, writes `dive_sites.min_depth_m`, lays each pushed row over the held one, and reads and
writes #58's `gear_items` and `dives.gear`). Each *Applying* section below says "the whole of file 4"
because, when it was written, file 4 was that issue's. So a project several issues behind does not paste
the sections one by one: it pastes what each section it is missing adds besides file 4 — its table
and column statements, its grants (#93's fourth block is file 3's), and file 6 or file 8 where a
section names it — in the sections' order, and then the
current file 4 once, all in one `begin … commit`. Inside one transaction no push runs between a
statement and file 4, so #44's `drop table` may come before it (nothing in file 4 is `begin atomic`,
so no function body pins the table). **Applying #58's and #91's statements, and #54's
blocks 1–3, must be on the project before the current file 4 is**, or every push fails on a table, a
column or a function that does not exist.

### Applying #31 to a project that already has files 1–7

Issue #31 puts fourteen columns into file 2's `dive_sites` and `dive_centers`, and makes a site's
`entry` a set — `jsonb`, NOT NULL, `'[]'` — in place, under its old name. `create table if not
exists` does not alter a table that already exists, so on the owner's project they go in by hand.
**The order is these lines, then file 6, then file 4, then install the build.** The server
refuses a pushed key its table has no column for (`sync_reject_unknown_keys`), so a build that
sends the new columns before they exist fails every sync until they do.

```sql
alter table public.dive_sites
  add column if not exists site_types jsonb not null default '[]'::jsonb,
  add column if not exists suitable_for text,
  add column if not exists alt_names jsonb not null default '[]'::jsonb,
  add column if not exists description text,
  add column if not exists wreck_name text,
  add column if not exists wreck_sunk_year integer,
  add column if not exists altitude_m double precision;
alter table public.dive_centers
  add column if not exists address text,
  add column if not exists phone text,
  add column if not exists email text,
  add column if not exists opening_hours text,
  add column if not exists services jsonb not null default '[]'::jsonb,
  add column if not exists agencies jsonb not null default '[]'::jsonb,
  add column if not exists description text;
alter table public.dive_sites
  alter column entry drop default,
  alter column entry type jsonb using (case when entry is null or entry = '' then '[]'::jsonb else jsonb_build_array(entry) end),
  alter column entry set default '[]'::jsonb,
  alter column entry set not null;
```

**The last statement runs once.** Unlike the `add column if not exists` lines it is not written to
be repeated: it converts the `text` column, each value becoming the one member of its set and a
null or a blank the empty set. **A second run errors and changes nothing** (confirmed on the throwaway): on a column that is
already `jsonb`, `entry = ''` fails when Postgres parses the statement (`''` is not JSON), before
any row is touched.

It wraps every text value as it stands, so a value that already spells a JSON array would be
wrapped again (confirmed on the throwaway) — `["boat"]` becoming a set holding the string `["boat"]`. Only a new build pushing
before these lines ran could have stored one, which the order above forbids. Guarding against it
needs `pg_input_is_valid`, which is Postgres 16's, so the statement is left as written.

**File 6** then brings everything that reads a site's other names: `folded_names`,
`alt_names_fold` and `alt_name_similarity` — one fold for the index and for every reader — the
trigram index `dive_sites_alt_names_fold_trgm_idx`, a `search_sites` that matches an other name as
well as the name, and a `similar_sites` that also takes the new site's other names, `p_alt_names`.
That is a new signature, so the file **drops the old `similar_sites` and creates the new one** (see
[Re-running](#re-running)). **File 6 changed again after that** (the owner's call, 2026-11-17): a
fourth helper, `best_alt_name`, and a `similar_sites` that adds a `matched_name` key to each row —
the other name a match came through, or null — so the create page can ask *Did you mean “Stone
Gate” (also called Kamena vrata)?*. A key in the returned JSON is not a signature change, so this
adds no drop, and `push_changes` reads each row's `id` alone; the order is unchanged — these
lines, then file 6, then file 4. File 6 also replaces `suggest_site_edit`, so a suggestion may
propose every fact a site gained. **File 4** adds `public.sync_json_array` and replaces `push_changes`,
which writes the fourteen columns and a site's `entry` as a set, stores a set that arrives as
anything but an array as `[]`, and hands an arriving site's other names to the recheck
(`p_alt_names => arrived.alt_names`).

**Each step needs the one before it.** File 6's new index is built over `alt_names`, which the
`alter table` lines create. File 4's recheck names `p_alt_names`, which only file 6's
`similar_sites` takes: the other way round, every recheck fails until file 6 lands — swallowed by
its `exception` block into a server-log warning, and every site arriving in that window goes
unflagged. Between file 6 and file 4 the old recheck still works, since it names only arguments
the new function also takes and `p_alt_names` has a default; so does the `similar_sites` call of a
build from before #31. And the build comes last, because before the columns exist the server
refuses its keys.

**Between these lines and file 4, every push from every device fails** (confirmed on the throwaway), whatever build it runs,
and stores nothing until file 4 is applied. The old `push_changes`' `dive_sites` insert puts
`->>'entry'` — text — into a column that is `jsonb` by then, which Postgres rejects when it parses
the statement, and that insert runs on every push, with or without a site in it. It is the safe
direction: a failed push keeps the device's dirty flags (§7), and the window lasts as long as
pasting files 6 and 4 does.

No compatibility with a build from before #31 is kept — its push of a site or centre would
blank that row's new facts, and a site's entry with them — because the project holds test data
only. **A build from before the entry became a set does not keep syncing either**: its device
column for a site's `entry` is still `text`, a list arriving in a pull does not fit it, and the
pull fails on the first site it carries until the new build is installed.
**Applied to the project on 2026-11-29**, by the owner, together with #39's line as the one paste
[Applying #39](#applying-39-to-a-project-that-already-has-files-17) describes. Before that it ran twice on a throwaway Postgres 16 +
PostGIS 3.4 on 2026-11-17 — as a fresh project and by exactly these steps from the files before
#31, and again after a site's entry became a set and gained its altitude (the `alter column`
statement above included) — and passed both times; what that showed, and what it still cannot,
is at the end of [Applied](#applied). **File 6's later change — `best_alt_name` and
`matched_name` — ran a third time on that throwaway (Postgres 16.4 + PostGIS 3.4.3, 2026-11-17)
and passed with no defects, and a fourth time after `similar_sites`' filter was made to read its
scores from `scores` (the SQL as it stands now), with results identical to the third.**

### Applying #39 to a project that already has files 1–7

Issue #39 takes a dive's own GPS point off `dives` — the owner's call of 2026-11-16: a dive's place
is its site, and `dive_sites.location` holds the position. File 2 no longer creates the two columns
and file 4's `push_changes` no longer names them; on a project that already has them they go by
hand:

```sql
alter table public.dives
  drop column if exists latitude,
  drop column if exists longitude;
```

**It goes with #31's lines above — those lines and this one, then file 6, then file 4, then the
build.** Between this line and file 4 the old `push_changes` names two columns that no longer
exist, so every push fails until file 4 lands: the same window #31's `alter column` already opens,
and the safe direction, since a failed push keeps the device's dirty flags (§7). `pull_changes`
needs nothing: it renders a dive with `to_jsonb`, so the pair leaves its answer with the columns.
Nothing else on the server reads them.

**After it, a build from before #39 stops syncing.** It still sends `latitude` and `longitude` with
every dive, and `sync_reject_unknown_keys` refuses a key the table has no column for. That is the
cost #39 accepts: the only build in use is the owner's TestFlight build, so the line and the new
build ship together. A build from #39 on syncs with a project on either side of the line — it sends
neither key, and a pull that still carries them is read column by column off the device's own
schema, which drops the two (`fromWireRow`, `src/cloud/sync.ts`).

`drop column if exists` can be pasted again. It removes whatever pins the project's dives held,
which are test data.

**The simplest way is one paste**: #31's lines, this one, file 6 and file 4, in that order, between
`begin;` and `commit;`. Either all of it lands or none of it does, so the window above never opens,
and a second paste fails at #31's `alter column` and changes nothing. **The owner applied it to
the project this way on 2026-11-29.** Before that, the same paste ran on a throwaway Postgres 16.4 + PostGIS 3.4 on 2026-11-29, over a database
built from the files as the project holds them (`d6c7166`) and seeded through the old
`push_changes` with a pinned dive. It passed, and the upgraded schema matched a fresh build of
these files in every column, constraint, index, function body, grant, policy, trigger and RLS
flag. On it, a dive without the pair, a site with no position and a near-duplicate site all pushed
— the recheck flagged the last, which the project has never shown — and a dive still carrying
`latitude` was refused.

### Applying #44 to a project that already has files 1–7

Issue #44 replaces the named cylinder presets with setups learned from the diver's own dives, so
the `gear_presets` table has no job left. File 2 no longer creates it or its index, file 3 no
longer enables RLS or creates policies for it, and file 4's `push_changes` and `pull_changes` no
longer name it — `push_changes` also drops `gear_presets` from the table allow-list. A project
that already has the table drops it by hand, **after** file 4 has replaced the two functions, so
that nothing still refers to the table when it goes. Its policies and its index go with it.

**The simplest way is one paste**, between `begin;` and `commit;`, in this order:

```sql
begin;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
drop table if exists public.gear_presets;
commit;
```

Either all of it lands or none of it does, so there is no moment at which a push or a pull names a
table that is gone. File 4 comes first for that reason: the other order would leave the old
`push_changes` and `pull_changes` failing on a missing table until file 4 landed. Files 2 and 3
need no re-run — they only ever created what the `drop` removes, and a fresh project simply never
creates it. The project's cylinder presets were the owner's own test data.

**After it, a build from before #44 stops syncing.** It still sends a `gear_presets` key with
every push, and `push_changes` refuses a table it has no entry for (`unknown table`, the allow-list
in file 4). That is the cost #44 accepts: the only build in use is the owner's TestFlight build, so
the line and the new build ship together. A build from #44 on sends no such key, and a pull no
longer returns one.

`drop table if exists` can be pasted again, and so can file 4 (`create or replace`): a second
paste changes nothing.

### Applying #63 to a project that already has files 1–7

\#63 gives a dive two columns: `features`, a set of what the dive was (`jsonb`, NOT NULL, `'[]'`,
as `equipment` then), and `course`, free text. File 2 declared both beside `equipment` and `guide`, and
file 4's `push_changes` writes them. `create table if not exists` does not alter a table that
exists, so a project that already has `dives` adds the columns by hand, in one paste with file 4:

```sql
begin;
alter table public.dives
  add column if not exists features jsonb not null default '[]'::jsonb,
  add column if not exists course text;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
commit;
```

Paste it **before** installing the build that has #63 in it, and paste both halves together, in
the one `begin … commit` above. `sync_reject_unknown_keys` looks at columns only (it reads
`pg_attribute`), so it stops refusing `features` and `course` the moment the `alter` has run,
whether or not the new `push_changes` is there. Each half alone is worse than neither: with only
the `alter`, a #63 build's push is accepted, the old `push_changes` ignores both keys and returns
the canonical row with `'[]'` and null, and the phone clears its dirty flag and writes that row
over its own copy, so the set and the course are lost without a message; with only file 4, every
push from every build fails on a column that does not exist. The new build's pull also throws on
columns the server does not return. A pre-#63 build keeps syncing after the paste, but a dive it
saves resets both columns on the server (its push carries neither key, so they come back `'[]'`
and null). `pull_changes` renders a dive with `to_jsonb` and needs nothing.

`add column if not exists` and `create or replace` can both be pasted again: a second paste
changes nothing.

### Applying #59 to a project that already has files 1–7

\#59 adds file 8: a `BEFORE INSERT OR UPDATE` trigger on `dive_sites` and on `dive_centers` that
cuts every text column to its cap (DESIGN.md §6), and `cap_text_set`, which does the same to a set.
No column changes and `push_changes` does not change, so it can go in **at any time, before or after
any build**: an older build's over-long push is simply stored cut, and the cut row comes back to the
phone in the push's own response.

A new trigger does nothing to the rows already stored, so the paste ends by touching every row that
is over a cap. The trigger cuts it on that update, and the stamp makes every phone pull the cut
version on its next sync. None is expected today; the statements are there so the paste is the whole
job either way.

```sql
begin;
-- the whole of migrations/20260902090700_text_caps.sql (file 8), pasted here
update public.dive_sites set updated_at = now()
 where length(name) > 255 or length(country) > 40 or length(salinity) > 40
    or length(water_body) > 40 or length(suitable_for) > 40
    or length(description) > 2000 or length(wreck_name) > 255
    or public.cap_text_set(alt_names, 10, 255) <> alt_names
    or public.cap_text_set(entry, 20, 40) <> entry
    or public.cap_text_set(site_types, 20, 40) <> site_types;
update public.dive_centers set updated_at = now()
 where length(name) > 255 or length(country) > 40 or length(website) > 255
    or length(address) > 255 or length(phone) > 255 or length(email) > 255
    or length(opening_hours) > 255 or length(description) > 2000
    or public.cap_text_set(services, 20, 40) <> services
    or public.cap_text_set(agencies, 20, 40) <> agencies;
commit;
```

Pasted twice, it changes nothing the second time: `create or replace` replaces the functions and
triggers with themselves, and no row is over a cap any more. This exact block was run on a
throwaway Postgres 16 with files 1–7 and an over-long row (#59's PR): the row was cut and restamped,
a row within the caps was left alone, and a second paste restamped nothing.

### Applying #58 to a project that already has files 1–7

\#58 gives the diver a gear list: a `gear_items` table, one row per thing they own, and a dive's
`gear` column (`jsonb`, NOT NULL, `'[]'`) holding the ids of the items it used. `gear` takes the
place of `dives.equipment`, which is dropped. File 2 declares the table, its index and the new
column, file 3 its RLS block, and file 4's `push_changes` and `pull_changes` carry the table and
write `gear` instead of `equipment` (file 6 changed in comments only). `create table if not exists`
does not alter a table that exists, so on a project that already has `dives` the paste is the
table, its index and its policies (copied from files 2 and 3), the `alter`, and file 4, in one
`begin … commit`:

```sql
begin;
create table if not exists public.gear_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text,
  type text,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists gear_items_user_id_updated_at_idx on public.gear_items (user_id, updated_at);

alter table public.gear_items enable row level security;
revoke all on table public.gear_items from anon, authenticated;
grant select, insert, update on table public.gear_items to authenticated;

drop policy if exists gear_items_select_own on public.gear_items;
create policy gear_items_select_own on public.gear_items
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists gear_items_insert_own on public.gear_items;
create policy gear_items_insert_own on public.gear_items
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists gear_items_update_own on public.gear_items;
create policy gear_items_update_own on public.gear_items
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.dives
  add column if not exists gear jsonb not null default '[]'::jsonb,
  drop column if exists equipment;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
commit;
```

Paste it **before** installing the build that has #58 in it, and paste it whole. Order inside it: the
table and its policies come first so that file 4, which reads and writes `gear_items`, finds it; the
`alter` precedes file 4 so that `push_changes` finds `gear`. Each half alone is worse than neither: with only
file 4, every push fails on a table or column that does not exist; with only the table and the `alter`,
the old `push_changes` still writes `equipment`, a column that is gone, and every push from every build
fails. **After it, a build from before #58 stops syncing.** Its push still sends `equipment`, which
`sync_reject_unknown_keys` refuses (the column no longer exists), and its pull expects that column
back. That is the cost #58 accepts, as #44 did: the only build in use is the owner's TestFlight build, so
the paste and the new build ship together. `drop column` discards what `equipment` held (the Yes/No accessory words, replaced by the
gear list; the owner chose not to convert them); nothing in files 1–8 reads it.

Every statement can be pasted again, so a second paste changes nothing: `create table if not exists` and
`create index if not exists` skip what exists, `enable row level security` and `revoke`/`grant` are
idempotent, each policy is a `drop policy if exists` followed by its `create policy`, `add column if not
exists` and `drop column if exists` skip what is done, and file 4 is `create or replace`.

### Applying #91 to a project that already has files 1–8

\#91 is the shape researched site data lands in (DESIGN.md §6). On the project it is:

- `dive_regions`, a new table every phone pulls and none pushes (file 2), and its RLS block (file 3);
- four columns on `dive_sites`: `region_id`, `min_depth_m`, `research`, `notice`;
- file 9, new: the rich `dive_site_details`, three server-only tables, the region index and
  `site_details`;
- file 8 again, which now also cuts `research` and `notice` to 40 characters;
- file 4 again: `pull_changes` returns `dive_regions`, `push_changes` writes `min_depth_m`, and
  **every upsert changes only the columns the pushed row carries** — the row the server holds,
  with the pushed keys laid over it.

`create table if not exists` does not alter `dive_sites`, so its columns go in by `alter table`, after
file 2 has created the table they reference. One `begin … commit`:

```sql
begin;
-- the whole of migrations/20260902090100_schema.sql (file 2): creates dive_regions; the rest is a no-op
alter table public.dive_sites
  add column if not exists region_id uuid references public.dive_regions (id),
  add column if not exists min_depth_m double precision,
  add column if not exists research text,
  add column if not exists notice text;
-- the whole of migrations/20260902090200_rls.sql (file 3)
-- the whole of migrations/20260902090800_site_research.sql (file 9)
-- the whole of migrations/20260902090700_text_caps.sql (file 8)
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
commit;
```

**Paste it before installing the build that has #91 in it.** That build sends the four new keys,
which `sync_reject_unknown_keys` refuses until the columns exist, and it expects them back from every
pull. Order inside it: file 2 before the `alter`, which references `dive_regions`; the `alter` before
file 9, whose index reads `region_id`, and before file 4, which writes `min_depth_m`.

**A build from before #91 keeps syncing after it**, unlike after #44 or #58. Its pull carries the four
new keys and `dive_regions`, which it ignores (`fromWireRow` drops a key it has no column for, and
`readChangeSet` a table it has no room for). Its push carries none of them, and from this paste on a
key a row does not carry keeps what the server holds. What it dropped reaches the phone when it upgrades:
the device's migration 0014 forgets the pull watermark and re-stamps its clean sites, so the first pull on
the new build is a full one (DESIGN.md §10).

Every statement can be pasted again: files 2, 3, 4, 8 and 9 are each safe to re-run, and `add column
if not exists` skips what exists.

**Proven on a throwaway Postgres 16.4 + PostGIS 3.4** (2026-12-01; #91's PR records the run): files 1–9
as a fresh project, then all nine again; and `origin/main`'s files 1–8 with a seeded site, centre and dive,
then this block, then this block again. The upgraded schema came out identical to the fresh one (columns,
defaults, policies, RLS, table grants, function privileges, indexes, triggers). On it, as a signed-in
diver:

- `min_depth_m` pushed is stored; a push without the key keeps it; a pushed `null` clears it.
- A push without the latitude/longitude pair keeps the pin.
- A dive pushed without `gear` and `features` keeps both; a pushed `[]` clears.
- A centre pushed without its description keeps it, and a profile without `dives_before` keeps that.
- `region_id`, `research` and `notice` sent in a push are ignored, on an update and on a new row, and a
  60-character `notice` written as the owner is cut to 40.
- A near twin still raises a duplicate suspicion on arrival, and a push of somebody else's site is
  still refused by RLS.
- `pull_changes` returns `dive_regions` in the ISO-Z spelling, and `push_changes` refuses it as an
  unknown table.
- As `anon` and as `authenticated`, `site_details` returns the document (12 keys, the six conditions
  nested, timestamps in ISO-Z) and null for an unknown site; all four of file 9's tables refuse both
  roles' reads and writes, and `anon` still can neither pull nor read `dive_regions`.

`has_function_privilege('anon', 'public.site_details(uuid)', 'execute')` is meant to answer **true**:
file 9 grants it by name, because guests read researched detail (#28).

### Applying #28 to a project that already has files 1–9

\#28 lets a guest — a phone with no account — read the community catalogue (DESIGN.md §5). On the
project it is:

- nine statements from file 3, three per table (`grant`, `drop policy if exists`, `create policy`):
  `anon` gets SELECT on `dive_sites`, `dive_centers` and `dive_regions`, each through a policy of its
  own, `<table>_select_guest`;
- file 4 again: a new `pull_catalogue(last_pulled_at)`, the catalogue half of `pull_changes` for a caller
  with no session, and EXECUTE for `anon` on it and the three renderers it calls (`iso_z`, `sync_row`,
  `sync_site`);
- file 6 again: `search_sites`, `search_centers` and `similar_sites` no longer refuse a caller with no
  session, and `anon` gets EXECUTE on them and the six helpers they call.

Nothing else changes for `anon`: no insert or update anywhere, no private table, no review queue, and
`push_changes`, `pull_changes`, `suggest_site_edit` and `delete_account` stay signed-in only. One
`begin … commit`:

```sql
begin;
grant select on table public.dive_sites to anon;
drop policy if exists dive_sites_select_guest on public.dive_sites;
create policy dive_sites_select_guest on public.dive_sites
  for select to anon
  using (true);
grant select on table public.dive_centers to anon;
drop policy if exists dive_centers_select_guest on public.dive_centers;
create policy dive_centers_select_guest on public.dive_centers
  for select to anon
  using (true);
grant select on table public.dive_regions to anon;
drop policy if exists dive_regions_select_guest on public.dive_regions;
create policy dive_regions_select_guest on public.dive_regions
  for select to anon
  using (true);
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
-- the whole of migrations/20260902090500_catalogue_rpcs.sql (file 6)
commit;
```

The nine statements are file 3's own, so pasting the whole of file 3 instead does the same. **Keep the
`drop policy if exists` lines**: without them a second paste fails on a policy that already exists.
**Superseded by [Applying #54](#applying-54-to-a-project-that-already-has-files-19)** for the two place
tables: do not paste this block again once #54's is on the project, since its `using (true)` would show
a guest every place in review and kept private.
**Then install the build that has #28 in it.** Order inside the paste does not matter — nothing in it reads what another
part creates — but the build comes after: before the paste, its guest download finds no
`pull_catalogue`, fails quietly and retries, which is today's behaviour and harmless.

**Do not use an older build signed out once this is pasted.** A build from before #28 calls
`search_sites` and `search_centers` whether or not anybody is signed in, and stores what they answer. After
this paste they answer a guest, so that build's guest collects community places — and its sign-in then
flags every one of them for its first push, because its adoption flags every catalogue row. `push_changes`
is one transaction and RLS refuses an update to a place somebody else created, so every push from that
phone fails from then on, and sign-out refuses while rows are unsent. The build with #28 does not flag
them — but installing it over a wedged phone does not unwedge it, because the flags are already set. The way
out is deleting the app and installing it again, and **that loses whatever never reached the server**, which on a
wedged phone is everything since the sign-in: export the logbook first (Settings → Account & data → export; on a
build before #163, Settings → export). A signed-in older build is unaffected: nothing it calls changed shape.

Every statement can be pasted again: the grants and `create or replace` repeat, and each policy is dropped
by name before it is created.

**Proven on a throwaway Postgres 16 + PostGIS 3.4** (2026-12-01; #28's PR records the run), with
Supabase's roles and schema grants reproduced but **not** its default privileges, so every privilege a
guest uses is shown to come from these files' own grants: files 1–9 as a fresh project; and `main`'s files
1–9 with a seeded site, centre, dive, region, a merged pair and a tombstone, then this block, then this
block twice more. The upgraded schema came out identical to the fresh one (columns, defaults, policies,
RLS, table grants, function privileges, indexes, triggers). On it:

- As `anon`: `pull_catalogue` returns the three tables — merged and tombstoned rows included, sites
  rendered by `sync_site`, an ISO-Z watermark — and nothing past a later watermark; the three tables
  read directly; `search_sites` (by name and near a point), `search_centers` and `similar_sites` answer.
- As `anon`, refused: an insert or update on any catalogue table; `pull_changes`, `push_changes`,
  `suggest_site_edit`, `delete_account`, `sync_json_array`; a read of every other table.
- As `authenticated`: `pull_changes` returns its eight keys and the diver's own dive as before, and its
  catalogue half equals `pull_catalogue`'s; a pushed near twin still raises a duplicate suspicion.

`has_function_privilege('anon', 'public.pull_catalogue(timestamptz, integer, text)', 'execute')` is meant
to answer **true** (`pull_catalogue(timestamptz)` before #76's paged pulls), as are the twelve other functions file 4 and file 6 grant `anon` by name. **#60** revokes the
rest — the EXECUTE the project's default privileges give `anon` on every other function — and leaves
these thirteen and `site_details` alone ([Applying #60](#applying-60-to-a-project-that-already-has-files-111)).

### Applying #76 to a project that already has files 1–9

\#76's import (`scripts/catalogue/`) writes each research result's facts and review notes as they are,
and two of #91's server-only tables lack columns for that. On the project it is six columns, nothing
else:

- `dive_site_facts`: `fact_key` (the result's own id for the fact), `scope` (site or area),
  `published` and `unpublished_because` (#92's check's verdict on the fact);
- `dive_site_review_notes`: `research_version` and `researched_at`, which mark a note as research's
  and say which pass wrote it (a note the admin writes has neither).

`create table if not exists` does not alter a table that already exists, so they go in by `alter table`:

```sql
begin;
alter table public.dive_site_facts
  add column if not exists fact_key text,
  add column if not exists scope text,
  add column if not exists published jsonb,
  add column if not exists unpublished_because text;
alter table public.dive_site_review_notes
  add column if not exists research_version integer,
  add column if not exists researched_at timestamptz;
commit;
```

**No build has to follow it.** Both tables are closed to every client role and no phone reads them,
so nothing a phone pulls or sends changes. Paste it before the first import: the import writes these
columns and fails without them, writing nothing. Pasting it twice changes nothing.

### Applying #76's paged pulls to a project that already has files 1–9

The imported catalogue is thousands of places, and one request for all of them comes close to the 3 s a
guest's request may take on the project. So `pull_changes` and `pull_catalogue` take two more arguments
and answer a page at a time (DESIGN.md §7). On the project it is **file 4 again, whole**, in one
transaction, and nothing else:

```sql
begin;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
commit;
```

The file drops the two old functions by their old signature just before it creates the new ones. **The
drop must stay**: with both versions there, a call with the watermark alone would fit either, and the
API would refuse every sync of every build already installed. No table changes and no row moves.

**Paste it first, then install the build that asks for pages.** In the other order that build's sync
finds no function with those arguments and fails until the paste; nothing is lost, and it tries again by
itself. **Builds from before it keep working.** They send the watermark alone, and without `page_size`
both functions answer with everything at once, as before.

Pasting it twice changes nothing. Once this is on a project, **do not paste a file 4 from before it**:
that would create the old functions beside the new ones, which is the case the drop is there to prevent.
Should it happen, pasting the current file 4 puts it right.

Checked in the same editor: this is meant to answer **two rows, each with 1**:

```sql
select proname, count(*) from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('pull_changes', 'pull_catalogue')
 group by proname;
```

and `has_function_privilege('anon', 'public.pull_catalogue(timestamptz, integer, text)', 'execute')` is
meant to answer **true**. Supabase tells its API about new functions by itself; if a call still answers
`PGRST202` (no such function), run `notify pgrst, 'reload schema';` once.

**Proven on a throwaway Postgres 16 + PostGIS 3.4** (2026-12-02; the PR records the run): files 1–9 as a
fresh project, and `main`'s files 1–9 with rows in them and then this block twice. The upgraded schema
came out identical to the fresh one. On both, as `anon` and as `authenticated`, over rows that share a
timestamp and rows a microsecond apart:

- pages of 1, 2, 7 and 63 rows, of the whole answer, one row less and one row more, and of 500, each
  bring exactly what the whole answer brings, every row once, and the same from a watermark in the middle;
- a row changed while the pages come down arrives changed, and one committed late is in the next pull;
- a page size of 0, a position of another account, of another table or of nothing readable, and a
  guest's position handed to a diver's pull are each refused with a class-22 code;
- a guest still gets the three catalogue tables and nothing else, a diver their own rows and nobody
  else's, and an old build's call answers as it did.

### Applying #93 to a project that already has files 1–9

**Superseded in part by [Applying #54](#applying-54-to-a-project-that-already-has-files-19)**: once #54's
blocks are on the project, do not paste the first, third or fourth block below again. #54's file 9, file 8
and third block replace them, and each of these would undo #54: the first shows anyone the research of a
place that has never been public, the third stops capping #54's two text columns, and the fourth's grants
lack `status`, so every diver's push would fail (42501).

\#93 is the site page (DESIGN.md §0.6). On the project it is four blocks, pasted in this order, and
then the import once. **Run the import before any reset**: a reset first leaves `source` empty on
every imported place until the next import.

- `field_sources` on `dive_site_details`, and `site_details` returning it;
- `source` on `dive_sites` and `dive_centers`, filled in for the places the import made;
- file 8's two cap functions again, which now also cut `source` to 40 characters;
- file 3's grants on `dive_sites` and `dive_centers`, which now give a signed-in diver INSERT and
  UPDATE only on the columns the push writes.

The page reads one more key of the document `site_details` returns: `field_sources`, the numbers of
the sources behind each researched field that is not a text of its own (`current`,
`visibility_min_m`, `suitable_for` …). On the project it is a column and the function:

```sql
begin;
alter table public.dive_site_details
  add column if not exists field_sources jsonb not null default '{}'::jsonb;

create or replace function public.site_details(p_site_id uuid)
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  select jsonb_build_object(
    'site_id', d.site_id,
    'history', d.history,
    'highlights', d.highlights,
    'hazards', d.hazards,
    'conditions', jsonb_build_object(
      'visibility_min_m', d.visibility_min_m,
      'visibility_max_m', d.visibility_max_m,
      'current', d.current,
      'best_months', d.best_months,
      'water_temp_min_c', d.water_temp_min_c,
      'water_temp_max_c', d.water_temp_max_c
    ),
    'variants', d.variants,
    'source_level', d.source_level,
    'notice_text', d.notice_text,
    'sources', d.sources,
    'field_sources', d.field_sources,
    'researched_at', public.iso_z(d.researched_at),
    'research_version', d.research_version,
    'updated_at', public.iso_z(d.updated_at)
  )
    from public.dive_site_details as d
   where d.site_id = p_site_id;
$$;

revoke all on function public.site_details(uuid) from public, anon, authenticated;
grant execute on function public.site_details(uuid) to anon, authenticated;
commit;
```

`create table if not exists` in file 9 does not alter a table that exists, so the column goes in by
`alter table`, before the function that names it. Both statements can be pasted again: `add column if
not exists` skips the column, and `create or replace function` replaces the function with itself.
Existing rows get `{}`, which the page reads as no field naming its sources.

The second block says where a place came from. `source` is a word on both catalogue tables: `osm` for a place
imported from OpenStreetMap, null for a diver's or the admin's own. Like `region_id`, it is the import's
to write and a phone's push never touches it, so the column goes in and the places the import made get
the word:

```sql
begin;
alter table public.dive_sites add column if not exists source text;
alter table public.dive_centers add column if not exists source text;

update public.dive_sites as s set source = 'osm', updated_at = now()
  from public.catalogue_provenance as p
 where p.source = 'osm' and p.place_table = 'dive_sites' and p.place_id = s.id
   and s.source is distinct from 'osm';

update public.dive_centers as s set source = 'osm', updated_at = now()
  from public.catalogue_provenance as p
 where p.source = 'osm' and p.place_table = 'dive_centers' and p.place_id = s.id
   and s.source is distinct from 'osm';
commit;
```

The backfill stamps `updated_at`, so every phone pulls the change once, the whole catalogue through the
paged pulls. Pasted a second time it changes nothing: `add column if not exists` skips the columns, and
the `is distinct from` test leaves a place that already says `osm` unstamped.

The third block caps the word at 40 characters like `research` and `notice`, a change to file 8's two
trigger functions. Paste them **after** the `alter table` lines above, since a function naming
`new.source` fails on a row without the column. `create or replace function` replaces each with
itself on a second paste, and the triggers that call them stay as they are.

```sql
create or replace function public.cap_site_text()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.name := left(new.name, 255);
  new.country := left(new.country, 40);
  new.salinity := left(new.salinity, 40);
  new.water_body := left(new.water_body, 40);
  new.suitable_for := left(new.suitable_for, 40);
  new.description := left(new.description, 2000);
  new.wreck_name := left(new.wreck_name, 255);
  new.research := left(new.research, 40);
  new.notice := left(new.notice, 40);
  new.source := left(new.source, 40);
  new.alt_names := public.cap_text_set(new.alt_names, 10, 255);
  new.entry := public.cap_text_set(new.entry, 20, 40);
  new.site_types := public.cap_text_set(new.site_types, 20, 40);
  return new;
end;
$$;

create or replace function public.cap_center_text()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.name := left(new.name, 255);
  new.country := left(new.country, 40);
  new.website := left(new.website, 255);
  new.address := left(new.address, 255);
  new.phone := left(new.phone, 255);
  new.email := left(new.email, 255);
  new.opening_hours := left(new.opening_hours, 255);
  new.description := left(new.description, 2000);
  new.source := left(new.source, 40);
  new.services := public.cap_text_set(new.services, 20, 40);
  new.agencies := public.cap_text_set(new.agencies, 20, 40);
  return new;
end;
$$;
```

The fourth block is file 3's new grants. File 3 granted INSERT and UPDATE on the whole of both
catalogue tables, so a signed-in diver could write their own place's `source`, `research`, `notice`,
`region_id`, `status` and `merged_into` straight through REST, around the push that leaves them alone.
Now `authenticated` holds INSERT and UPDATE only on the columns `push_changes` writes. Every build
keeps syncing, older ones included, because the push writes exactly those columns; the import and
Studio write as the owner and need no grant. Pasted again it changes nothing: revoking the
table-level privileges takes the column ones with them, and the grants put them back as they were.

```sql
begin;
revoke insert, update on table public.dive_sites from authenticated;
grant
  insert (id, name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          created_by, created_at, updated_at, deleted_at),
  update (name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          updated_at, deleted_at)
  on table public.dive_sites to authenticated;

revoke insert, update on table public.dive_centers from authenticated;
grant
  insert (id, name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, created_by, created_at, updated_at, deleted_at),
  update (name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, updated_at, deleted_at)
  on table public.dive_centers to authenticated;
commit;
```

To read it back after the paste, `select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('dive_sites', 'dive_centers') and grantee in ('anon',
'authenticated');` should return SELECT rows only: the INSERT and UPDATE are column grants now, which
that view does not list.

**A build from before #93 keeps working.** It reads the document through a parser that keeps what it
knows and ignores the rest, so the new key passes by. It also pulls the backfilled places and drops
`source`, for which it has no column; the build with #93 therefore downloads the whole catalogue once
on its first sync (its migration 0016, DESIGN.md §10), so a phone that synced with an older build in
between still gets the word. **Paste before installing the build with #93**: that build pulls and
pushes `source`, so until the paste its sync fails (nothing is lost, and it tries again by itself).

**After the paste, run the import once** (`scripts/catalogue/README.md`). It writes `field_sources` into
every detail row, which until then holds `{}`, and brings back the banned places earlier runs hid. It
needs the columns: a run before the paste stops and writes nothing.

**Proven on a throwaway Postgres 16.4 + PostGIS 3.4** (2026-12-04; the PR records the run): files 1–9 as a
fresh project, then all nine again, which changed nothing; and `main`'s files 1–9 with an imported site
and centre (OpenStreetMap's provenance rows, research's too, and a detail row) and a diver's own site and
centre, then the first three blocks above, each pasted as one query, and all three again. The upgraded schema
came out identical to the fresh one (columns, defaults, policies, RLS, table grants, function privileges,
indexes, triggers, and the text of every function), and the second paste changed no row and no stamp. On
it:

- The imported site and centre say `osm` with a new `updated_at`; the diver's say nothing and keep
  theirs. The detail row holds `{}`.
- A 60-character `source` written as the owner is cut to 40, on a site and on a centre.
- As `anon` and as `authenticated`, `site_details` returns 13 keys, `field_sources` as stored, and null
  for an unknown site. Every site and centre row `pull_catalogue` and `pull_changes` return carries
  `source` (`osm` or null), and the two pulls' catalogue halves are equal.
- A push carrying `source` stores null, on an update and on a new row, for sites and centres. A push of
  the imported site is refused by RLS, and its `osm` stays. `anon` can neither push, nor write `source`,
  nor read `dive_site_details`.
- The catalogue scripts' integration tests pass against both databases. On the upgraded one, places as
  an import from before #93 left them (no `source` in the places or their last values, no
  `field_sources`, a banned place hidden), then the backfill block, then the import: it listed nothing,
  changed no place but the banned one (back to `active`), wrote each detail row's `field_sources` once
  and taught OpenStreetMap's last values `source`. The run after it wrote nothing.

**The fourth block, proven the same way** (2026-12-05, the same Postgres): files 1–9 as a fresh project
and all nine again; `main`'s files 1–9 with the same rows, then the four blocks, each pasted as one
query, and all four again. The grants on both catalogue tables came out identical in all four states
(table and column privileges, and the raw ACLs), and so did the rest of the schema. On `main`'s files,
before the paste, the creator of a site wrote its `research`, `notice`, `status`, `region_id`,
`merged_into` and `created_at` directly, and the creator of a centre its `status` and `merged_into`.
After the paste, on the fresh database and the upgraded one:

- `authenticated` reads every column of both tables and inserts and updates exactly the columns the
  push writes; `anon` reads every column and writes none.
- As the creator, a direct update of a site's `source`, `research`, `notice`, `region_id`, `status`,
  `merged_into`, `id`, `created_at` or `created_by` is refused by the privilege check (42501,
  *permission denied*), and so is an insert naming any of the first six. The same holds for a centre's
  `source`, `status`, `merged_into` and `created_by`. An update of the name and an insert naming none
  of them are allowed, and file 8's caps still cut the name. (#54 changes this for `status`: since
  [Applying #54](#applying-54-to-a-project-that-already-has-files-19) the creator may write it, as the
  push does, and file 10's trigger decides what is stored.)
- A push creating a site and a centre and updating the diver's own, twice, with every server-authored
  key in the payload, stores the facts and leaves those columns as they were.
- `anon` can neither insert nor update a site or a centre.
- The checks in the list above pass again, and so do the catalogue scripts' integration tests.

### Applying #54 to a project that already has files 1–9

\#54 checks a new place before it goes public (DESIGN.md §5). A pushed place's `status` is now its
creator's wish — keep it to me, or share it — and file 10's trigger decides what is stored from it. A
place that has never been public is its creator's alone, to read and to edit; a public one is the
admin's, and a diver's edit of it, its creator's included, becomes a suggestion. On the project it is
five blocks, each pasted as one query, in this order, and three queries to read on the way:

1. four review columns on `dive_sites` and `dive_centers`, and file 8, which caps two of them;
2. `origin` on `site_edits`, and file 5, which creates `center_edits` and takes a diver's INSERT on both;
3. file 10, new, with file 3's grants, which now include `status`;
4. the places the project already holds: a list for the owner to read, then the block that sorts them;
5. file 3's new policies, and files 9, 6 and 4 (it refuses to run before block 4).

**The order is load-bearing.** Each block needs the ones before it:

- Block 1 comes first: file 8, file 10 and blocks 4 and 5 all name the four columns.
- Block 2 before block 3: file 10's `review_queue` is a view, and a view names its tables when it is
  created (`center_edits`, `site_edits.origin`); a function body, by contrast, finds what it calls only
  when it runs.
- **A diver stops writing the suggestion tables directly in block 2**, before the functions that file
  suggestions as their owner arrive: `file_late_edit` in block 3 (file 10), the suggest functions in
  block 5 (file 6). Nothing in between needs the direct write: the old push files no suggestion, and the
  old `suggest_site_edit` is called by no build. So the revoke is file 5's own `revoke all` and `grant
  select`, and the two policies that let a diver insert are dropped beside it.
- Block 3 before block 4: from the trigger on, no push makes a live place `active` without approving
  it, so the list the owner reads in block 4 cannot grow behind his back.
- **Block 4 before block 5, never the other way round.** The new policies show a place to anyone but
  its creator only once its `approved_at` is set, and block 4 sets it without stamping `updated_at`.
  Pasted before block 4, the policies take every place that was public, every imported one included, from
  everyone but its creator: searches and `site_details` leave it out, and a phone that holds it keeps its
  copy (a pull never removes a row) but hears of no change to it. **Block 4 pasted afterwards does not
  mend all of it**: a phone or a guest whose first download falls between the two never receives those
  places, since every later pull asks only for rows changed since the last. So block 5 refuses to run
  until block 4 has: it stops, changing nothing, while no place is approved as `existing` and some
  `active`, `merged` or `hidden` one has no `approved_at`.
- Block 5 last, and in one piece. File 4 calls file 10's `sync_hidden_place_ids` and `file_late_edit`
  and file 6's `suggestible_fields`, and writes `status`; `file_late_edit` writes `center_edits` and
  `site_edits.origin`. A function body finds those only when it runs, so a file 4 pasted ahead of blocks
  2 and 3 fails every diver's push (42883 or 42703). The new policies and the new file 4 need each
  other: under the new policies the old file 4 fails a push that edits a public place, the diver's own
  included (42501). And file 6's searches need the new
  policies: under the old ones they would offer every diver everyone's places in review.

**Paste it before the build with #54 is installed on any phone, as #93's was: just before the build
reaches TestFlight, and install it straight after.** On a project without the paste that build's sync
fails, but only after its push has gone through. The old `push_changes` does not read `status`, so it
stores every place the diver adds as `active`, public at once: ***Only me* is not honoured**, and a
shared place skips the review. Only then does the answer fail to read, because it lacks `rejected_at` and
`rejection_note`, columns the project has only from block 1 on (as #93's build needed `source`); the
phone keeps its rows unsent and pushes them again on every try. So the paste comes first, and no phone
runs the build before it. After the paste, builds ≤ 16 keep syncing, and the server reads their
`active` as a share. But they show only `active` places, so a place their diver adds from then on, or one
block 4 takes off the list, leaves that diver's lists once it comes back `pending` or `private`. It stays on
the phone, and the build with #54 shows it. Such a build also keeps a diver's own edit of a public place
after the push has filed it as a suggestion, and files another with each further edit; the build with #54
takes the server's row back instead. **Run the catalogue import only after the paste**: from #54 on it
writes the review columns and files suggestions into `center_edits`, which exist only from blocks 1 and 2
on.

The first block adds the four columns. Every place starts with them null: approved by nobody yet, never
rejected. They are the server's: file 3 grants a diver INSERT and UPDATE column by column (#93), and none
of the four, and a build ≤ 16 drops keys it has no column for. File 8 then caps `approved_via` at 40
characters and `rejection_note` at 500, after the `alter table`s, since a function naming
`new.approved_via` fails on a row without the column.

```sql
begin;
alter table public.dive_sites
  add column if not exists approved_at timestamptz,
  add column if not exists approved_via text,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_note text;
alter table public.dive_centers
  add column if not exists approved_at timestamptz,
  add column if not exists approved_via text,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_note text;
-- the whole of migrations/20260902090700_text_caps.sql (file 8)
commit;
```

Pasted again it changes nothing: `add column if not exists` skips what exists, and file 8 replaces its
functions and triggers with themselves.

The second block is where suggestions go. `site_edits` gains `origin`: null for a diver's suggestion,
`late edit` when the push turns an edit of a public place into one, `import` from the catalogue import.
File 5 creates `center_edits` beside it, a centre's suggestions with the same shape, the same policy and
the same grant: a diver reads their own. **And no diver writes either table directly any more**: file 5
grants SELECT alone, so its `revoke all` takes back the INSERT it granted before, and the block drops the
two INSERT policies file 5 no longer creates. Through REST a diver could file a suggestion no function
had checked — `origin = 'import'`, `status = 'applied'`, a key off the allow-list, a place hidden from
them; from block 5 on a suggestion arrives only through the suggest functions and the push's
`file_late_edit`, which check it and file it as their owner. File 5's `create table if not exists` does
not alter `site_edits`, so `origin` goes in by hand. A suggestion filed before #54 keeps `origin` null,
as a diver's.

```sql
begin;
alter table public.site_edits add column if not exists origin text;
-- the whole of migrations/20260902090400_site_edits.sql (file 5)
drop policy if exists site_edits_insert_own on public.site_edits;
drop policy if exists center_edits_insert_own on public.center_edits;
commit;
```

Pasted again it changes nothing: `add column if not exists` skips the column, file 5 is written to be
pasted twice, and a policy already dropped is skipped.

The third block is file 10, the review itself: `contributors` and `review_settings` (the admin's, closed to
every client), the trust rule (`is_trusted`: three approvals through review, by default), `my_standing` for
the phone, the trigger that reads a pushed `status` as a wish, `sync_hidden_place_ids` and
`file_late_edit` for the push, the admin's six functions and `review_queue` (file 12's since #57); the
file's header says how each works. With it go file 3's grants on both catalogue tables, which now give a
signed-in diver INSERT and UPDATE on `status`, since block 5's push sends it. **The grant and the trigger go in together**: the
trigger is what makes the grant safe, because it decides the status of every write a diver makes, the
push's and a direct one through REST alike.

```sql
begin;
revoke insert, update on table public.dive_sites from authenticated;
grant
  insert (id, name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          status, created_by, created_at, updated_at, deleted_at),
  update (name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          status, updated_at, deleted_at)
  on table public.dive_sites to authenticated;

revoke insert, update on table public.dive_centers from authenticated;
grant
  insert (id, name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, status, created_by, created_at, updated_at, deleted_at),
  update (name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, status, updated_at, deleted_at)
  on table public.dive_centers to authenticated;
-- the whole of migrations/20260902090900_review.sql (file 10)
commit;
```

From here a push is read as a wish, from every build. A build ≤ 16 sends `active`, which is a share, so a
place it adds goes to review (or stays its diver's, without a position), and so does a place of the
diver's own that it sends an edit of: none has `approved_at` until block 4. **So paste block 4 soon after
this one.** A place that went to review in between waits in the queue; `select
public.approve_place('site', '<id>');` (or `'centre'`) makes it public again, and counts it among its
diver's approvals. Pasted again the block changes nothing, as #93's fourth: revoking the table-level
privileges takes the column ones with them and the grants put them back, and file 10 is written to be
pasted twice.

The fourth block sorts the places the project already holds. Until now every place was public, and none has
`approved_at`, so the new policies would hide them all. It makes:

- every place that is `merged` or `hidden`, and every deleted one, public as it was, so the phones that
  hold it keep hearing of its merge, its hiding or its deletion;
- every `active` place imported from OpenStreetMap (`source = 'osm'`) public;
- every other `active` place with a position (a diver's, or one the admin made in Studio) public, **unless
  the owner takes it off the list**, which sends it to review: it waits in the queue like a new place, its
  creator still sees it as theirs, and nobody else sees it until it is approved;
- every `active` place without a position its creator's alone (`private`): a place nobody can find on a
  map is not offered to everyone, and its creator can share it from its page once it has one.

Each one made public gets `approved_at` = its `created_at` and `approved_via = 'existing'`, which trust does
not count, **and keeps its `updated_at`**. No phone holds either column, and every phone could read the
place all along, so a pull has nothing to bring; file 4's rule that a place which becomes readable later is
stamped then does not apply to these, and a stamp would make every phone download the whole catalogue
again. A place whose status changes, to review or to its creator alone, does get `updated_at = now()`, so
its creator's phone pulls the change. **A place that stops being public stays on the phones that already
hold it**: a pull never tells them. These are test places; accept that, or delete such a place in Studio.

**First read the list** — the places of the third point, each with its creator's email and when it was
made — in the same editor:

```sql
select now() as listed_at, p.kind, p.id, p.name, u.email as creator, p.created_at
  from (select 1) as one
  left join (
    select 'site' as kind, s.id, s.name, s.created_by, s.created_at
      from public.dive_sites as s
     where s.approved_at is null and s.status = 'active' and s.deleted_at is null
       and s.location is not null and s.source is distinct from 'osm'
    union all
    select 'centre', c.id, c.name, c.created_by, c.created_at
      from public.dive_centers as c
     where c.approved_at is null and c.status = 'active' and c.deleted_at is null
       and c.location is not null and c.source is distinct from 'osm'
  ) as p on true
  left join auth.users as u on u.id = p.created_by
 order by p.kind desc, p.created_at;
```

**Then edit the block in two places, and paste it.** ① Copy `listed_at`, the same in every row of the
list, between the quotes. ② Put the `id` of each place you take off the list between the brackets of
`array[]`, each in single quotes, separated by commas; to take none off, leave it as it is. **The block
changes only rows nobody has changed since `listed_at`**, so of the places the list covers it approves
none you have not seen, and a later paste of it changes nothing. It refuses, and changes nothing, when
pasted unedited (the quotes hold no time), with a time later than now, or with an id no site or centre
has.

```sql
begin;
do $$
declare
  -- ① The list's listed_at, between the quotes:
  listed_at constant timestamptz := 'paste listed_at here';
  -- ② The id of each place you take off the list, in single quotes, separated by commas, between the
  --    brackets: array['…', '…']::uuid[]. To take none off, leave it as it is.
  taken_off constant uuid[] := array[]::uuid[];
  missing uuid;
begin
  if listed_at > now() then
    raise exception 'listed_at % is later than now: copy it from the list', listed_at;
  end if;
  select t.id into missing from unnest(taken_off) as t(id)
   where not exists (select 1 from public.dive_sites as s where s.id = t.id)
     and not exists (select 1 from public.dive_centers as c where c.id = t.id)
   limit 1;
  if missing is not null then
    raise exception 'no site or centre has the id %: copy it from the list', missing;
  end if;

  -- Merged, hidden or deleted: public, as it was.
  update public.dive_sites set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at
     and (status in ('merged', 'hidden') or status = 'active' and deleted_at is not null);
  update public.dive_centers set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at
     and (status in ('merged', 'hidden') or status = 'active' and deleted_at is not null);

  -- Imported from OpenStreetMap: public.
  update public.dive_sites set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at and status = 'active' and source = 'osm';
  update public.dive_centers set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at and status = 'active' and source = 'osm';

  -- The list: public, unless taken off it.
  update public.dive_sites set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is not null and source is distinct from 'osm' and id <> all (taken_off);
  update public.dive_centers set approved_at = created_at, approved_via = 'existing'
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is not null and source is distinct from 'osm' and id <> all (taken_off);

  -- Taken off the list: in review.
  update public.dive_sites set status = 'pending', updated_at = now()
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is not null;
  update public.dive_centers set status = 'pending', updated_at = now()
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is not null;

  -- Without a position: its creator's alone.
  update public.dive_sites set status = 'private', updated_at = now()
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is null;
  update public.dive_centers set status = 'private', updated_at = now()
   where approved_at is null and updated_at <= listed_at and status = 'active' and deleted_at is null
     and location is null;
end $$;
commit;
```

**Then check**, in the same editor, before block 5:

```sql
select 'dive_sites' as places, status, approved_via, count(*) from public.dive_sites group by status, approved_via
union all
select 'dive_centers', status, approved_via, count(*) from public.dive_centers group by status, approved_via
 order by 1 desc, 2, 3;
```

It is meant to show `existing` beside every `active`, `merged` and `hidden` row, and nothing beside
`pending` and `private`. An `active`, `merged` or `hidden` row with nothing beside it is a place changed
after the list was read: read the list again and paste the block again with the new `listed_at`. Pasted again with the same one, the
block changes nothing: every row it changed has `approved_at` or is no longer `active`, and its
`updated_at <= listed_at` keeps out every row changed since, so a later paste is no change either.

The fifth block is who sees a place, and everything that reads a place that way:

- file 3's policies on both catalogue tables read `approved_at`: a signed-in diver reads a place that has
  been public, or their own; a guest only the first; and the creator updates their place while it has
  never been public and is `pending` or `private`;
- file 9's `site_details` asks the same question as the SELECT policy, since it runs as its owner, past RLS;
- file 6's searches (`search_sites`, `search_centers`, `similar_sites`) offer a diver their own places in
  review or kept to themselves beside the public ones; `suggestible_fields` is the one list of what a
  suggestion may propose; `suggest_site_edit` takes the phone's id for the suggestion, a new signature, so
  the file drops the old one, which no build calls; `suggest_center_edit` is new; both run as their owner,
  since block 2 took a diver's INSERT; and `delete_account` erases the places nobody else ever saw;
- file 4's push sends `status` as the wish; an edit of a place the diver may not change becomes a `late
  edit` suggestion, filed through block 3's `file_late_edit`, and that place goes back in the answer as the
  server holds it, and a place the diver may not see is left out, so neither fails the push any more.

```sql
begin;
-- Block 4 first: until it has run, these policies would hide every place that was public.
do $$ begin
  if not exists (select 1 from public.dive_sites where approved_via = 'existing')
     and not exists (select 1 from public.dive_centers where approved_via = 'existing')
     and (exists (select 1 from public.dive_sites where approved_at is null and status in ('active', 'merged', 'hidden'))
          or exists (select 1 from public.dive_centers where approved_at is null and status in ('active', 'merged', 'hidden'))) then
    raise exception 'no place is approved as existing yet: paste block 4, the places the project holds, first';
  end if;
end $$;

drop policy if exists dive_sites_select_signed_in on public.dive_sites;
create policy dive_sites_select_signed_in on public.dive_sites
  for select to authenticated
  using (approved_at is not null or created_by = (select auth.uid()));

drop policy if exists dive_sites_select_guest on public.dive_sites;
create policy dive_sites_select_guest on public.dive_sites
  for select to anon
  using (approved_at is not null);

drop policy if exists dive_sites_update_creator on public.dive_sites;
create policy dive_sites_update_creator on public.dive_sites
  for update to authenticated
  using (created_by = (select auth.uid()) and approved_at is null and status in ('pending', 'private'))
  with check (created_by = (select auth.uid()));

drop policy if exists dive_centers_select_signed_in on public.dive_centers;
create policy dive_centers_select_signed_in on public.dive_centers
  for select to authenticated
  using (approved_at is not null or created_by = (select auth.uid()));

drop policy if exists dive_centers_select_guest on public.dive_centers;
create policy dive_centers_select_guest on public.dive_centers
  for select to anon
  using (approved_at is not null);

drop policy if exists dive_centers_update_creator on public.dive_centers;
create policy dive_centers_update_creator on public.dive_centers
  for update to authenticated
  using (created_by = (select auth.uid()) and approved_at is null and status in ('pending', 'private'))
  with check (created_by = (select auth.uid()));
-- the whole of migrations/20260902090800_site_research.sql (file 9)
-- the whole of migrations/20260902090500_catalogue_rpcs.sql (file 6)
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
commit;
```

Pasted again it changes nothing: its first statement only reads, each policy is dropped by name just
before it is created, and the three files are written to be pasted twice. The six policies are file 3's
own, so pasting the whole of file 3 instead of them does the same, but only here, after block 4: file 3
has no such guard.

**Then check**, in the same editor:

```sql
select (select count(*) from pg_policies
         where schemaname = 'public' and tablename in ('dive_sites', 'dive_centers')
           and qual like '%approved_at%') as policies_reading_approval,
       to_regprocedure('public.suggest_site_edit(uuid, jsonb, text)') is null as old_suggest_gone,
       has_column_privilege('authenticated', 'public.dive_sites', 'status', 'update') as status_pushed,
       has_function_privilege('authenticated', 'public.my_standing()', 'execute') as standing_for_divers,
       has_function_privilege('anon', 'public.delete_account()', 'execute') as guests_delete_accounts,
       has_table_privilege('authenticated', 'public.site_edits', 'insert') as suggestions_written_directly;
```

It is meant to answer one row: **6, true, true, true, false, false**. The fifth is new: file 6 now revokes
`delete_account` from `anon` by name, which the project's default privileges had granted (#60). The sixth
says a diver files a suggestion only through the functions, since block 2. Supabase tells its API about
new functions by itself; if a call to `my_standing`, `suggest_site_edit` or `suggest_center_edit` still
answers `PGRST202` (no such function), run `notify pgrst, 'reload schema';` once.

**Proven on a throwaway Postgres 16 + PostGIS 3.4** (2026-12-07; the PR records the run), by
`supabase/tests/run.sh` (its README says how): files 1–10 as a fresh project; and `origin/main`'s files
1–9 with a place of every kind block 4 sorts, sites and centres — merged, hidden, deleted, imported from
OpenStreetMap, a diver's with and without a position, one the admin made, two the run takes off the list,
research on two of them and a suggestion from before #54 — then this section's `sql` blocks as written
here, in order, each pasted twice. Every point below is a step of that script. On it:

- The upgraded schema came out identical to the fresh one: columns, defaults, policies and their
  expressions, RLS, table and column grants and their raw ACLs, function privileges and bodies, views,
  constraints, indexes and triggers. The second paste of every block changed no row, no stamp and nothing
  in the schema.
- Block 4 refused, changing nothing, when pasted unedited, with an id no place has, and with a time later
  than now. Edited as the owner would, it made the merged, hidden, deleted, imported and listed places
  public with `approved_at` their `created_at` and `approved_via = 'existing'`, each keeping its
  `updated_at`; sent the two taken off the list to review (stamped), where `review_queue` lists them; made the two without a position
  their creator's; and left no `active` place unapproved. The two checks answered as described above.
- Another diver and a guest then read the public places and not the four others, in a table read, a pull
  and `site_details`; the creator reads all of theirs, edits the one in review, and a push of their edit
  of a public one files a `late edit` and leaves the place as it was. The suggestion from before #54 is
  still open, its `origin` null.
- `supabase/tests/review.sql`, the whole of #54's server tests, passes on the upgraded database as on the
  fresh one. The whole section pasted once more after it, over its 100 sites (25 in review, 22 kept
  private, and 15 merged, hidden or deleted that were never public), changed nothing: block 4 touches
  only rows nobody has changed since its `listed_at`.
- The order, tried the other way: block 5 pasted after block 3 and before block 4 refused, changing
  nothing. Without its guard, inside a transaction rolled back, it left another diver and a guest none of
  the eight seeded sites, in a read, a search, `site_details` and a first download.
- Between blocks 3 and 4, inside a transaction rolled back, `origin/main`'s push sent a diver's edit of
  their own existing site to review, made a new site `pending` and one without a position `private`, and
  kept a deleted one `active` for block 4's first statement to approve: no live place became public
  unapproved.

### Applying #55 to a project that already has files 1–10

\#55 lets a diver keep their own version of a public place ("Only me"): the place stays as everyone
sees it, and the diver reads their own values over it. On the project it is file 11 (new: the private
`place_versions` table, `place_value_equal`, the helpers and the triggers) and the three files that
call it: file 4's push and pull carry the versions, file 6's suggest functions mark the sender's
version, and file 10's apply, reject, late edit and merge keep versions right. No existing table is
altered, so the whole of it is one `begin … commit`:

```sql
begin;
-- the whole of migrations/20260902091000_place_versions.sql (file 11)
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
-- the whole of migrations/20260902090500_catalogue_rpcs.sql (file 6)
-- the whole of migrations/20260902090900_review.sql (file 10)
commit;
```

**The order is load-bearing, and so is the timing.** File 11 comes first: files 4, 6 and 10 call its
`place_value_equal` and helpers, and a function body finds what it calls only when it runs, so files
pasted without file 11 fail at the first push or suggestion that reaches the call. All four go in one
transaction so that no push runs between them.

**Paste it before installing a build that has #55.** That build's push names `place_versions`, and a
server without the table refuses it (42P01), which fails the whole push, dives included. After the
paste, builds from before #55 are unaffected: they send no versions and keep syncing as they did.

Every statement can be pasted again, so a second paste changes nothing: `create table if not exists`
and `create index if not exists` skip what exists, `enable row level security` and `revoke`/`grant`
are idempotent, each policy is a `drop policy if exists` followed by its `create policy`, the functions
are `create or replace`, and the triggers are `create or replace trigger`. Four checks to run
afterwards, each as its own query:

```sql
select c.relname, c.relrowsecurity as rls,
       (select string_agg(a.attname, ', ' order by k.ord)
          from pg_index i cross join lateral unnest(i.indkey) with ordinality as k(attnum, ord)
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
         where i.indrelid = c.oid and i.indisprimary) as primary_key
  from pg_class c
 where c.oid = 'public.place_versions'::regclass;
-- expected: place_versions, true, "user_id, id"
```

```sql
select has_table_privilege('anon', 'public.place_versions', 'select') as anon_select,
       has_table_privilege('authenticated', 'public.place_versions', 'select') as diver_select,
       has_table_privilege('authenticated', 'public.place_versions', 'delete') as diver_delete,
       has_function_privilege('anon', 'public.place_value_equal(text,jsonb,jsonb)', 'execute') as anon_equal;
-- expected: false, true, false, false
```

```sql
select tgrelid::regclass as on_table, tgname
  from pg_trigger
 where not tgisinternal
   and tgname in ('dive_sites_fold_versions', 'dive_centers_fold_versions',
                  'site_edits_forget_marks', 'center_edits_forget_marks',
                  'place_versions_fold_at_write')
 order by 1, 2;
-- expected: five rows, one per trigger
```

The first three see file 11 alone. The fourth reads the bodies of three functions files 4, 6 and 10
hold, each of which calls file 11 only in its #55 form — so it sees whether those files went up too
(a paste of file 11 alone, or of part of the section, answers false):

```sql
select bool_and(p.prosrc like '%move_late_versions%') filter (where p.proname = 'push_changes') as file_4,
       bool_and(p.prosrc like '%mark_version_waiting%') filter (where p.proname = 'suggest_site_edit') as file_6,
       bool_and(p.prosrc like '%clear_version_marks%') filter (where p.proname = 'apply_place_edit') as file_10
  from pg_proc as p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('push_changes', 'suggest_site_edit', 'apply_place_edit');
-- expected: true, true, true
```

### Applying #60 to a project that already has files 1–11

\#60 closes what `revoke … from public` left open. On Supabase the project's default privileges grant
`anon` and `authenticated` EXECUTE by name on every function created in `public`, and a revoke from
PUBLIC does not take that away. Files 4, 8 and 9, and file 6 but for the four #54 named both roles on,
revoked only from PUBLIC. Most of their functions are a guest's to call anyway, but `anon` — the role the
publishable key inside the app signs in as — could also call seven that are not: file 4's `push_changes`,
`pull_changes`, `sync_json_array` and `sync_reject_unknown_keys`, and file 8's `cap_text_set`,
`cap_site_text` and `cap_center_text`. The owner found it holding EXECUTE on `cap_text_set` (the sixth run
below) and saw a call to `push_changes` with the publishable key reach the function's own check for a
session (2026-12-06). Nothing was exposed — the push and the pull refuse a caller without a session, and
the other five are pure functions or triggers — but the files said they were closed and were not. Each
of the four now revokes every function from `public, anon, authenticated` by name before granting it
back, as files 10 and 11 already did; for file 6's guest functions and file 9's `site_details` only the
form changes. Nothing else changes: no function body, no table, and no grant a diver or a guest relies on.
So the paste is the four files whole, in one transaction:

```sql
begin;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4)
-- the whole of migrations/20260902090500_catalogue_rpcs.sql (file 6)
-- the whole of migrations/20260902090700_text_caps.sql (file 8)
-- the whole of migrations/20260902090800_site_research.sql (file 9)
commit;
```

**One transaction, because a guest's function is revoked and granted back.** Inside it nobody else sees
the moment between the two, so no guest's download or search can fail on it. Builds are unaffected, old
and new: a signed-in diver keeps every function they called, and a guest the fourteen they called. The
two trigger functions of file 8 lose `authenticated`'s EXECUTE too, which nothing used: a trigger needs no
EXECUTE on its function to fire. It can be pasted at any time, and a second paste changes nothing: the
functions are `create or replace` with the bodies the project already holds, and `revoke`/`grant` are
idempotent.

One check afterwards. It lists who may call each function in `public` — a guest, only a signed-in diver,
or no client at all — so a function left open, or a guest's read closed by mistake, shows by name:

```sql
select string_agg(p.proname, ', ' order by p.proname)
         filter (where has_function_privilege('anon', p.oid, 'execute')) as a_guest_calls,
       string_agg(p.proname, ', ' order by p.proname)
         filter (where has_function_privilege('authenticated', p.oid, 'execute')
                   and not has_function_privilege('anon', p.oid, 'execute')) as only_a_diver_calls,
       count(*) filter (where not has_function_privilege('anon', p.oid, 'execute')
                          and not has_function_privilege('authenticated', p.oid, 'execute')) as no_client_calls
  from pg_proc as p
 where p.pronamespace = 'public'::regnamespace;
-- expected, one row:
--   a_guest_calls: alt_name_similarity, alt_names_fold, best_alt_name, folded_names, iso_z, name_fold,
--     name_match_floor, pull_catalogue, search_centers, search_sites, similar_sites, site_details,
--     sync_row, sync_site
--   only_a_diver_calls: caller_is_trusted, cap_text_set, delete_account, file_late_edit,
--     move_late_versions, my_standing, place_value_equal, pull_changes, push_changes,
--     suggest_center_edit, suggest_site_edit, suggestible_fields, sync_hidden_place_ids,
--     sync_json_array, sync_reject_unknown_keys, version_home
--   no_client_calls: 18
```

Run before the paste, it shows what #60 found: the first column also names `cap_center_text`,
`cap_site_text`, `cap_text_set`, `pull_changes`, `push_changes`, `sync_json_array` and
`sync_reject_unknown_keys`, and the third answers 16. After it, a name in the first column beyond those
fourteen, or in the second beyond those sixteen, is a function the files do not grant that role.

**On the owner's project the first column also names `rls_auto_enable`**, before the paste and after
it. No file here creates it: Supabase's documentation gives a function of that name, run by an event
trigger, to turn row-level security on for every new table. A function that returns `event_trigger`
cannot be called directly, so `anon`'s EXECUTE on it opens nothing, and it is left as Supabase made it
(the owner's call, 2026-12-10).

**Proven on a throwaway Postgres 16 + PostGIS 3.4 with Supabase's default privileges reproduced**
(2026-12-09; the PR records the run). `supabase/tests/run.sh` built a project from files 1–11 as `main`
had them, pasted this section twice (the second paste changed nothing), and the check answered as above;
on a project with the section pasted without its four files it answered as before the paste. The schema
afterwards, every function's privileges included, is the one a fresh install of the files gives, and
`supabase/tests/function_grants.sql` then called the functions as a guest and as a diver: refused with
`42501` where the files grant nothing, answered where they grant it, and a diver's push of a site and a
centre with names past their cap stored both cut to 255, file 8's triggers firing for a diver who may no
longer call them.

### Applying #57 to a project that already has files 1–11

\#57 moderates what divers publish. A diver reports a public place that should not be there; the admin
hides it or cleans it and answers the report, and can suspend a diver, after which nothing they share,
suggest or report reaches anyone; a word on the admin's list sends a trusted diver's share to review
instead of public at once; and every morning the database mails the admin what waits. On the project
it is file 12 (new: `reports` and `flagged_words`, the `moderation` schema with the word filter and the
suspension check, `report_place`, `review_queue` — moved here from file 10, now with reports and a
`flagged` column — the admin's six new functions, and the daily summary with its schedule), one new
column, `contributors.suspended_at`, and the three files that read them: file 6's suggest functions
answer a suspended diver's suggestion without filing it; file 10's trigger, trust rule, `my_standing`
and late edit read the suspension and the filter, and its apply, merge and erase reach file 12's
`edit_place` and `reports`; and file 11's `write_late_version` keeps a suspended diver's late edit as
their own version with nothing waiting.

**Before the paste, two things in the dashboard:**

1. *Database → Extensions*: switch on `pg_cron` and `pg_net`. File 12 schedules the summary only when
   both are on. Pasted without them it schedules nothing and everything else works; switched on later,
   they need file 12 pasted again — alone is enough — to schedule it.
2. Vault: three secrets, by these names, which file 12 reads: `ponor_summary_to`, the one address the
   summary goes to; `ponor_summary_from`, the sender, `Ponor <…>` on a domain the mail provider has
   verified; and `ponor_mail_api_key`, the provider's API key — Resend's, since file 12 posts in its
   shape. **The key goes in through the dashboard's Vault page only**, with its form for a new secret,
   never through the SQL editor: the editor keeps what it ran, in its history and its saved snippets,
   so a key written into a statement would stay there in plain text. The two addresses may go in
   either way, the form or one statement each in the SQL editor, as
   `select vault.create_secret('<the value>', 'ponor_summary_to');`. **Until #14's provider account
   exists, leave the key out**: the job runs every morning and sends nothing, and no error shows.

Then the paste, in one transaction:

```sql
begin;
alter table public.contributors add column if not exists suspended_at timestamptz;
-- the whole of migrations/20260902091000_place_versions.sql (file 11)
-- the whole of migrations/20260902090500_catalogue_rpcs.sql (file 6)
-- the whole of migrations/20260902090900_review.sql (file 10)
-- the whole of migrations/20260902091100_moderation.sql (file 12)
commit;
```

**The order is load-bearing, and so is the one transaction.** The column comes first: file 10's
`create table if not exists` does not add it to the table the project holds, and file 12's
`caller_suspended`, a `language sql` function, is checked when it is created and names it. Files 6 and 10
call file 12's functions — the trigger its filter and its suspension check, `apply_place_edit` its
`edit_place` — and a function body finds what it calls only when it runs, so file 10 without file 12
fails every diver's push, at the trigger. In one transaction no push runs between them. The four files
then go in the order a fresh install has them.

**The word list is a separate paste, and not in this repository**: published, it would tell anyone which
words to avoid. File 12 creates `flagged_words` empty, and until the list is pasted the filter flags
nothing. The owner keeps the list, English and Czech, in a private repository, as one file that is the
list: he edits it there and pastes the whole file, after this section. A paste makes `flagged_words`
(`word`, and `lang` for his own reference) hold exactly the file's words — it adds the new ones, deletes
the ones the file no longer holds, and corrects a changed `lang` — so a second paste changes nothing, and a
word listed twice fails the paste and changes nothing. **The list is not edited in Studio**: the next paste
deletes a word added there. A word is a stem: it flags a text in which a word starts with
it, whatever the case and the accents. The filter matches the whole list as one pattern, so a list of
thousands of stems costs a push little. A list far bigger than that (a pattern past 70,000–100,000
characters) is more than Postgres compiles: then every text counts as flagged, so every trusted diver's
new place waits in review, and the database log carries the warning `moderation.texts_flagged: …`. A
word that is only an accent, which folds to nothing, is skipped.

It can go up before or after a build with #57 is installed; paste it first anyway, as for #54 and #55,
so that build's first report reaches the queue. A build with #57 on a project without it keeps its
reports queued on the phone, since nothing answers `report_place` (PGRST202), and reads nobody as
suspended; its sync and its sign-out are not held. Builds from before #57 keep syncing after it: a
suspended diver's push still succeeds and their shares come back *Only yours*, their suggestion is
answered as sent and files nothing, and their late edit stays their own version.

Every statement can be pasted again, so a second paste changes nothing: `add column if not exists`,
`create table if not exists`, `create index if not exists` and `create schema if not exists` skip what
exists, the functions and the view are `create or replace` (the view only grows, at its end),
`enable row level security`, `revoke` and `grant` are idempotent, and `cron.schedule` under a name it has
given before updates that job to the same values.

Five checks afterwards. Four are queries, each run on its own; the first shows that a diver may report
and a guest may not:

```sql
select to_regprocedure('public.report_place(uuid,text,uuid,text,text)') is not null as report_place,
       has_function_privilege('authenticated', to_regprocedure('public.report_place(uuid,text,uuid,text,text)'), 'execute') as diver_reports,
       has_function_privilege('anon', to_regprocedure('public.report_place(uuid,text,uuid,text,text)'), 'execute') as guest_reports;
-- expected: true, true, false
```

Any other answer: the block did not go up whole. Paste it again, in one transaction, and ask again.

The second is file 10's: in the SQL editor nobody is signed in, so it answers for nobody, and it names
both keys only once file 10 went up with file 12. Without file 10 it answers `{"trusted": false}` alone.

```sql
select public.my_standing();
-- expected: {"trusted": false, "suspended": false}
```

With file 10 and without file 12 it fails instead, with an error naming schema `moderation`, and so
does every diver's push, at the trigger. Either way, `{"trusted": false}` alone or that error: paste
the whole block again, in one transaction, and ask again.

The third lists the summary's job:

```sql
select jobname, schedule, command, active
  from cron.job
 where jobname = 'ponor-admin-summary';
-- expected: one row: ponor-admin-summary, 0 6 * * *, select public.send_admin_summary(), true
```

No row: `pg_cron` or `pg_net` was off when file 12 went up; switch it on and paste file 12 again. An
error that `cron.job` does not exist: `pg_cron` is off.

The fourth asks the project what the throwaway below only approximates, Supabase's own default
privileges: a guest does not use schema `moderation`, and a diver does not call the filter, which would
take any text they posted and answer whether the list holds a word of it:

```sql
select has_schema_privilege('anon', 'moderation', 'usage') as guest_uses_moderation,
       has_function_privilege('authenticated', 'moderation.text_flagged(text)', 'execute') as diver_runs_text_flagged,
       has_function_privilege('authenticated', 'moderation.texts_flagged(text[])', 'execute') as diver_runs_texts_flagged;
-- expected: false, false, false
```

Any `true`: paste file 12 again — alone is enough, since it revokes the schema and both functions from
every client role by name — and ask again.

The fifth is not a query. The trigger runs as the pushing diver, so `authenticated` holds EXECUTE on two
functions in schema `moderation`, and the API must not reach that schema, or a diver could post any text
to the filter and learn the list by trying. Open *Settings → API → Exposed schemas*: it lists `public`
and `graphql_public`, and nothing else. **Never add `moderation` there.**

The summary itself: `select public.admin_summary();` shows what the next mail will say — null when
nothing waits, and then no mail goes (since #14 also a text when nothing waits but yesterday's auth mails
reached sixty of the hundred) — and `select public.send_admin_summary();` sends it at once, once
the three secrets are in; `pg_net` keeps the provider's answer in `net._http_response` for a while. The
job runs at 06:00 UTC: 07:00 in Prague in winter, 08:00 in summer. *Applying #60*'s check, run after
this section, names `report_place` among a diver's functions too, and counts 26 that no client calls:
the eight more are the admin's.

**Proven on a throwaway Postgres 16 + PostGIS 3.4 with Supabase's default privileges reproduced**
(2026-12-10; the PR records the run). `supabase/tests/run.sh` built a project from files 1–11 as `main`
had them, with a trusted diver, another diver's site in review and an open suggestion on a public site,
pasted this section twice (the second paste changed nothing), and the queries answered as above, the
third with no row, since the throwaway has neither `pg_cron` nor `pg_net` nor Vault. On a project with
the section pasted without files 11, 6 and 10, `my_standing` answered `{"trusted": false}`. The schema
afterwards is the one a fresh install of the files gives, and `supabase/tests/moderation.sql` then passed
on it: reports, suspension, the filter, the admin's functions, and the summary, built, and sent to
stand-ins for `pg_net` and Vault that record the call instead of making it. What the throwaway cannot
settle is the schedule itself and Resend's answer; the first morning after the key is in settles both.

### Applying #56 to a project that already has files 1–12

\#56 is the admin's web area, and the server half of it is file 13 whole plus one changed line of file 12.
File 13 creates the `admins` table (closed to every client role), `require_admin` (the check each admin
function begins with, called by no client) and `caller_is_admin` (what the area asks once, on opening),
twenty-three `admin_*` functions a signed-in admin calls — the five that act on a place or a suggestion, the
six moderation acts of file 12, the diver, review-note and research-mark acts, and the reads that fill the area's
lists — and two indexes on `dives` (`site_id`, `center_id`) that the contributed counts use. A caller
who is not in `admins` is refused with `42501`, a guest is refused before that, and the originals in
files 10 and 12, which Studio still runs, are not granted to anyone. File 12 changes in one place: the
summary's last line, which said to read the queue in Studio's SQL editor, now says
`Open them at https://ponor.app/app/admin` (`ponor.app/admin` until #229).

Nothing else changes on the project, and nothing is switched on in the dashboard. **The link in the
summary leads nowhere useful until the PR is merged and the web app has deployed** (it deploys from `main`
through `.github/workflows/web.yml`; until then the address answers the app's own page, without
the area), so a morning mail between the paste and the deploy carries a link that does not work yet.
Paste, in one
transaction:

```sql
begin;
-- the whole of migrations/20260902091100_moderation.sql (file 12)
-- the whole of migrations/20260902091200_admin.sql (file 13)
commit;
```

**File 12 whole, because it is one function body**: `admin_summary` is `create or replace`, so pasting the
file again changes that line and nothing else, as the section for #57 said of every statement in it. File
13 is new, so on the project it creates; a second paste changes nothing, since its table and indexes are
`if not exists`, its functions `create or replace`, and `revoke` and `grant` are idempotent.

**File 13 can be pasted again whole after the walk-through's additions** (Places newest first, a diver's two
lists). They replace two reads, `admin_search_places` and `admin_diver`, by `create or replace`; the file's own
*RE-RUNNING* note says "pasting this file twice changes nothing", so the rest is a no-op, and `admins`' rows, the
grants and the indexes stay as they were. Pasting it in the transaction above, or alone, does the same.

**Then the line that makes the owner the admin.** It reads the one account that has the address, so it
is run once the owner has signed in to the app, with the address he signs in with in place of the
placeholder. **The address is typed in Studio and never saved anywhere**: not in this file, not in a
commit, not in a snippet that is shared. The placeholder matches no account, so as written it inserts
nothing.

```sql
begin;
insert into public.admins (user_id)
select id from auth.users where email = '<your sign-in address>'
on conflict do nothing;
commit;
```

A second paste changes nothing (`on conflict do nothing`). Nobody else is made an admin by it, and no
client can write `admins`: the table grants nothing to `anon` or `authenticated`, and RLS is on.

Four checks afterwards, each a query run on its own. The first counts the admins:

```sql
select count(*) as admins from public.admins;
-- expected: 1, once the line above has run with the owner's address; 0 before it
```

0 after it: no account has that address. Sign in to the app once, look at the address under
*Authentication → Users*, and run the line again.

The second names the admin-callable functions, and shows that a guest calls none of them:

```sql
select string_agg(p.proname, ', ' order by p.proname)
         filter (where has_function_privilege('authenticated', p.oid, 'execute')) as a_diver_calls,
       count(*) filter (where has_function_privilege('anon', p.oid, 'execute')) as a_guest_calls
  from pg_proc as p
 where p.pronamespace = 'public'::regnamespace
   and p.proname like 'admin\_%';
-- expected, one row:
--   a_diver_calls: admin_apply_place_edit, admin_approve_place, admin_close_report,
--     admin_close_review_note, admin_diver, admin_divers, admin_edit_place, admin_hide_place,
--     admin_mark_research, admin_merge_place, admin_place, admin_queue, admin_reinstate_diver,
--     admin_reject_place, admin_reject_place_edit, admin_research_notes, admin_search_places,
--     admin_set_diver_note, admin_set_trust, admin_set_trusted_after, admin_suspend_diver,
--     admin_unhide_place, admin_unmark_research
--   a_guest_calls: 0
```

"A diver" because the grant is to `authenticated`; what keeps everyone but the admin out is the check
inside each function, which the area's tests exercise. `admin_summary`, file 12's, is not on the list
and stays callable by no client. Run *Applying #60*'s check after this section: its second column gains
`caller_is_admin` and the third counts 27 that no client calls, 26 plus `require_admin`. The 23 `admin_*`
functions are a signed-in diver's to call and so are in the second column too, by name, which is the
reason this check reads them apart.

The third is the summary's last line; a function in the SQL editor runs as nobody, and
`admin_summary` takes no caller:

```sql
select substring(public.admin_summary() ->> 'text' from '[^\n]*$') as last_line;
-- expected: Open them at https://ponor.app/app/admin
--   (null when nothing waits, and then no mail goes; since #14, when nothing waits but yesterday's
--   auth mails reached sixty, the line is that count: Yesterday 63 of 100 mails went out.)
```

Before the paste it answers `Read them in Studio's SQL editor: select * from public.review_queue;`, which
is how a project that has file 13 and not this line of file 12 shows. The mail itself is unchanged
otherwise, and so are the job and the three secrets.

The fourth is not a query, and **it is done after the deploy, not after the paste**; before it, `/admin`
shows no area and that is not a failed paste. Open the web app at `/admin` signed in as the owner: the area opens on
*Waiting*. Signed in as anyone else it says the account is not the admin's, and signed out it offers
*Sign in*.

**Proven on a throwaway Postgres 16 + PostGIS 3.4 with Supabase's default privileges reproduced**
(2026-12-11; the PR records the run). `supabase/tests/run.sh` built a project from files 1–12 as `main`
had them, with one public site and an open suggestion on it, pasted this section twice (the second
paste changed nothing), and the queries answered as above, the first with 0 since the placeholder
matches no account and the third with the new line. On a project with the section pasted without file 12
the third answered with the old line. The schema afterwards is the one a fresh install of the files
gives, and `supabase/tests/admin.sql` then passed on it, as `moderation.sql` did on a fresh install with the
new line: the admin calls what the area needs, a diver and a guest are refused, and each act leaves what
files 10 and 12 leave when Studio runs them. What the throwaway cannot settle is the area in a browser
against the real project; the owner's own check, the fourth, does.

### Applying #14 to a project that already has files 1–13

\#14 sends the two auth mails, *confirm your email* and *choose a new password*, from `ponor.app` through
Resend instead of Supabase's built-in mailer, and puts the admin's mails (#57's summary, and a new warning)
through the same account. Resend sends a hundred mails a day for nothing and refuses the rest, so file 14
counts them: `mail_days` holds one row per day with a number in it, a trigger on `auth.users` adds one when
the auth server stamps a mail it has sent, `mail_limit_reached` answers a phone yes or no before it offers a
new account or a reset, and a job warns the admin at sixty. File 12 changes in two places: its sender is a
function of its own now, `send_admin_mail`, which the warning uses too, and the morning summary says how many
mails went out yesterday.

Most of this section is not SQL, and **the order matters**. Nine steps:

**1. Resend.** The account, and the domain `ponor.app` in the region *Ireland (eu-west-1)*, with the four DNS
records it gives added at Cloudflare as *DNS only*. Open tracking, click tracking and receiving stay off: click
tracking rewrites the links, and the domain's own mail comes in another way (step 2). The records sit on `send.`,
`rsend.` and `resend._domainkey.`, so they do not touch it.

**2. Cloudflare Email Routing** (*Compute → Email Service → Email Routing*). `support@ponor.app` forwards to the owner:
his address under *Destination addresses*, confirmed by the link Cloudflare mails to it, then a rule *support → Send to
an email*. It needs the root's MX to itself: the earlier mail provider's MX records go first, its SPF text gives way
to `v=spf1 include:_spf.mx.cloudflare.net ~all` (a domain has one SPF record), and *Settings → Add missing records*
adds the rest. It is the sender of every mail below, so a reply goes there, and Settings' *About* page gives the
same address (its *Help* section before #163). It only forwards: an answer to a diver leaves from the owner's own
address. Send it a test mail from another address and see it arrive.

**3. The paste**, in one transaction:

```sql
begin;
-- the whole of migrations/20260902091100_moderation.sql (file 12)
-- the whole of migrations/20260902091300_mail.sql (file 14)
commit;
```

File 12 whole, because what changes are function bodies, all `create or replace`; everything else in it is
already as it says. File 14 is new. Each calls the other only when it runs, and the one transaction means no
morning's job runs between them. A second paste changes nothing: the tables are `if not exists`, the functions and the trigger
`create or replace`, and the schedule updates the job of its own name. **No file writes `mail_settings`**, so a
limit the owner has changed survives a later paste.

Four checks, each a query run on its own. The first shows that both files went up:

```sql
select to_regprocedure('public.send_admin_mail(text,text)') is not null as file_12,
       to_regclass('public.mail_days') is not null as file_14;
-- expected: true, true
```

A `false` names the file that did not: paste the block again, whole.

The second, that a guest may ask the one question and nothing else here:

```sql
select has_function_privilege('anon', 'public.mail_limit_reached(text)', 'execute') as guest_asks,
       has_function_privilege('anon', 'public.send_mail_warning()', 'execute') as guest_warns,
       has_table_privilege('anon', 'public.mail_days', 'select') as guest_reads_days,
       has_table_privilege('anon', 'public.mail_settings', 'select') as guest_reads_settings;
-- expected: true, false, false, false
```

The third, that the count is listening, on a table that is Supabase's and not ours:

```sql
select tgname, tgenabled
  from pg_trigger
 where tgrelid = 'auth.users'::regclass
   and tgname = 'count_auth_mail';
-- expected: one row: count_auth_mail, O
```

The fourth, the two jobs:

```sql
select jobname, schedule, active
  from cron.job
 where jobname in ('ponor-admin-summary', 'ponor-mail-warning')
 order by jobname;
-- expected: ponor-admin-summary, 0 6 * * *, true
--           ponor-mail-warning, */15 * * * *, true
```

*Applying #60*'s check, run after this section, names `mail_limit_reached` among a guest's functions too, and
counts 31 that no client calls.

**4. Redirect URLs** (*Authentication → URL Configuration*): add `ponor://**`, which covers `ponor://?lang=cs`; the
dashboard refuses that address itself (*Please provide a valid URL*: its check takes no `?` straight after the
slashes). A phone that speaks Czech asks for its links to come back there, and the mail reads its language from that
address. **Before a build with
#14 is installed**: an address that is not on the list is not refused, the link goes to the Site URL instead, so
a Czech phone's link would open the web app, which cannot use it. `https://ponor.app/app/?lang=cs` needs no entry,
since an address on the Site URL's own host always passes. To sign in from a laptop's export in Czech, add
`http://localhost:8090/app/?lang=cs` beside the entry without it.

**5. How the two API keys are made.** There are two, each *Sending access* for `ponor.app` alone: one for the auth
mails (step 6), one for the admin's (step 8), so either can be revoked alone. **Each is made at Resend in the step
that uses it, with that step's form already open**: Resend shows a key once, and it goes straight from there into
the form and is written down nowhere else.

**6. SMTP** (*Authentication → Emails → SMTP Settings*): host `smtp.resend.com`, port `465`, user `resend`, a new
key as the password (step 5), sender `support@ponor.app`, name `Ponor`. Then *Rate Limits*: **100** emails an hour.
Supabase puts 30 there when SMTP is switched on, and the app would then say *wait a minute* on a day with mails
to spare.

**7. The templates** (*Authentication → Emails → Templates*), after the merge and the web app's deploy, which
serves their picture: the whole of `mail/confirm.html` into *Confirm sign up*, and the whole of `mail/reset.html`
into *Reset password* and into *Magic link* ([#176](#applying-176-to-a-project-that-already-has-14s-mails)), with
these subjects:

```text
Confirm sign up:  {{ if eq .RedirectTo "ponor://?lang=cs" "https://ponor.app/app/?lang=cs" }}Potvrďte svůj e-mail pro Ponor{{ else }}Confirm your email for Ponor{{ end }}
Reset password:   {{ if eq .RedirectTo "ponor://?lang=cs" "https://ponor.app/app/?lang=cs" }}Nové heslo do Ponoru{{ else }}Choose a new Ponor password{{ end }}
Magic link:       {{ if eq .RedirectTo "ponor://?lang=cs" "https://ponor.app/app/?lang=cs" }}Nové heslo do Ponoru{{ else }}Choose a new Ponor password{{ end }}
```

The editor keeps its own copy: a later change to either file is pasted again.

**8. Vault**, through its form and never the SQL editor, which keeps what it ran: add `ponor_mail_api_key`, the
second key (step 5). The other two secrets have been there since #57, and a name cannot be added twice: open
`ponor_summary_from` and see that it reads `Ponor <support@ponor.app>`, editing it if not, and `ponor_summary_to`,
the address the admin's mails go to. Then a test mail, since the summary itself sends nothing on most quiet days: run
`select public.send_admin_mail('Ponor: a test', 'It works.');`. It answers `true` when the mail was handed over
(`false`: a secret is missing), the newest row of `net._http_response` has the provider's answer (`200`), and the
mail arrives.

**9. Both mails for real**, with an address that has no account yet: a sign-up and a reset, in Czech and in
English, the links opened on the device that asked. Look at them in Apple Mail, in Gmail and in one program on a
computer, in light and in dark: how each draws them is the one thing nothing here could try. Then
`select * from public.mail_days;` counts them.

**A build from before #14** keeps working after all of it: its mails are counted like any other, and come in
English, since it asks for `ponor://`. It does not ask about the limit, so on a used-up day it says the server
can't be reached. **A build with #14 on a project without file 14** gets no answer (PGRST202) and offers the form,
as before. So the paste and the build may come in either order; step 4 may not.

**The paid plan, for the month around the release.** Change it at Resend first. Then lift the limit here, by
running `insert into public.mail_settings (id, day_limit) values (1, null) on conflict (id) do update set
day_limit = excluded.day_limit, updated_at = now();`, and raise the hourly limit of step 6. Until then *New
account* still closes at 90 and *Forgot password?* at 97. Back on the free plan, the same line with `100`.
**Run the line rather than edit the row in Studio's table view**: it also notes when the limit changed, and the next
morning's summary then gives yesterday's count alone instead of measuring it against a limit it was not sent under. A
limit of 10 or less would keep *New account* closed for good.

**Proven on a throwaway Postgres 16 + PostGIS 3.4 with Supabase's default privileges reproduced** (2026-12-13;
the PR records the run). `supabase/tests/run.sh` built a project from files 1–13 as `main` had them, pasted this
section twice (the second paste changed nothing), and the queries answered as above, the fourth with no row,
since the throwaway has no `pg_cron`. On a project with the section pasted without file 12 the first answered
`false, true`. The schema afterwards is the one a fresh install of the files gives, and `supabase/tests/mail.sql`
then passed on it. **The trigger and the mails' language were tried on Supabase's own auth server too**, in a
container (`supabase/gotrue` v2.199.0, with a mail catcher in Resend's place and this directory's two mails and
subjects as its templates), with file 14 pasted by a role that, like the SQL editor's, does not own `auth.users`: each mail was counted once and a repeat again, the
subject and the text followed the redirect, both links came back and signed in, a refused mail left no account
and no count, and with the count broken or locked a sign-up still went through. What neither can settle is
whether the hosted auth server reports a refused mail or sends in the background, where a refused one reads as
sent; nothing here rests on it, because the app asks before it sends.

### Applying #176 to a project that already has #14's mails

\#176 makes a new password's link last. The auth server lets a reset's link go stale five minutes after the press
that asked for the mail, so the app asks for a *magic link* instead, whose five minutes start when the link is
pressed. The mail is the same one, so it has to stand under that template too. No SQL, and two steps, **before the
web app with #176 goes out, which is at the merge**:

**1. The template** (*Authentication → Emails → Templates → Magic link*, *Magic link or OTP* in Supabase's
docs; `https://supabase.com/dashboard/project/_/auth/templates`): the whole of `mail/reset.html` as the
body, and this subject:

```text
Magic link: {{ if eq .RedirectTo "ponor://?lang=cs" "https://ponor.app/app/?lang=cs" }}Nové heslo do Ponoru{{ else }}Choose a new Ponor password{{ end }}
```

*Reset password* stays as it is: builds before #176 ask for it, the phone's until a new one is installed.

**2. One switch to look at** (*Authentication → Sign In / Providers → Email*): the switch that asks for the
current password when a password is changed (*Require current password when changing password* in Supabase's docs),
if the project shows it, is **off**. The server waives it for a reset and not for a magic link, so with
it on the form would refuse every new password.

**Then one for real**: *Forgot password?*, a wait of more than five minutes, the link. It ends on the form for a new
password. How long the link lasts is *Email OTP Expiration* in the same place, an hour unless it was changed.

**Without step 1** nothing breaks: the mail comes as Supabase's own plain *Magic Link* one, in English, and its link
leads to the form all the same.

**Tried on Supabase's own auth server** in a container (`supabase/gotrue` v2.199.0), with this directory's mails as
its templates: the links pressed at once, after six minutes and after fifty-five led to the form and the new password
signed in; without the verifier of the device that asked, the same link signed nobody in; an address with no account
got no mail; and a build from before #176 went on getting its *Reset password* mail.

### Applying #144 to a project that already has files 1–14

\#144 tells a card that does not expire from a card whose expiry nobody entered: before it, both were a
null `expires_on`. File 2 declares `never_expires` (`boolean`, NOT NULL, false) beside it, and file 4's
`push_changes` writes it as `coalesce(incoming.never_expires, false) and incoming.expires_on is null`: never
true beside a date, and where the two arrive together the date wins. `create table if not exists` does not
alter a table that exists, so a project that already has `certifications` adds the column by hand, in one
paste with file 4:

```sql
begin;
alter table public.certifications
  add column if not exists never_expires boolean not null default false;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
commit;
```

**Paste it before the merge.** ponor.app goes out from `main` at the merge, and a build with #144, the web
app first, refuses a pulled card without `never_expires` (`fromWireRow`, src/cloud/sync.ts), so until the
paste its sync fails. Paste both halves together, in the one `begin … commit` above. With only the `alter`,
the old `push_changes` ignores the key and answers with the column's false, so the phone takes that row over
its own and the diver's *Doesn't expire* is lost without a message. With only file 4, every push fails on a
column that does not exist. Every card the project already holds gets false, which reads *Not set*: Ponor
cannot tell which of them do not expire, and guesses none (the owner's call, #144).

**A build from before #144 keeps syncing after the paste.** Its push carries no `never_expires`, and since
#91 a key a push leaves out keeps the held value, so a card it saves keeps its *Doesn't expire*. A date it
writes on such a card wins, and the flag goes. Its pull drops the key, as it drops any column it has no
room for, and it goes on reading an empty date as *Doesn't expire*, as it always did. Its watermark moves
past the cards it pulled that way; the phone's migration 0022 moves the watermark back to 2026-12-15 when
the build with #144 is installed, so one pull brings those cards again with their flag. Not a card that
phone still owes, which its first push sends with `false` (DESIGN.md §10): so install the phone build
with #144 before marking cards on the web, or mark them on the phone.

`add column if not exists` and `create or replace` can both be pasted again: a second paste changes nothing.

One check, a query run on its own:

```sql
select data_type, is_nullable, column_default,
       (select count(*) from public.certifications where never_expires and expires_on is not null) as both_set
  from information_schema.columns
 where table_schema = 'public' and table_name = 'certifications' and column_name = 'never_expires';
-- expected: boolean, NO, false, 0
```

No row means the `alter` did not run: paste the block again, whole.

### Applying #194 to a project that already has files 1–14

\#194 has the server delete the account's logbook in a *Start over*. The phone used to tombstone the rows
it held and push them, so a dive the account held and the phone had not downloaded stayed live, and the
next sync brought it back to a phone that had just said the account was empty. File 4's `start_over()` tombstones every personal
row of the caller's — dives, profiles, cards, gear and their own versions of places — stamped with the
server's clock, and leaves the places they added standing. It adds a function and changes no table, so
the paste is file 4 alone:

```sql
begin;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
commit;
```

**Paste it before the merge.** ponor.app goes out from `main` at the merge, and a build with #194 starts
over through `start_over` alone. Until the paste that call fails, so *Start over* deletes nothing and says
the account could not be reached. Syncing does not need it, and a build from before #194 never calls it.

`create or replace`, `revoke` and `grant` can all be pasted again: a second paste changes nothing.

One check, a query run on its own:

```sql
select to_regprocedure('public.start_over()') is not null as created,
       has_function_privilege('authenticated', to_regprocedure('public.start_over()'), 'execute') as diver,
       has_function_privilege('anon', to_regprocedure('public.start_over()'), 'execute') as guest;
-- expected: true, true, false
```

**false**, with nothing in the other two, means file 4 did not go up: paste the block again, whole.

### Applying #147 to a project that already has files 1–14

\#147 gives every account a username and lets a diver give a name. File 2 declares `username` on
`profiles` and two checks on the shapes of it and the name; file 12 a table, `name_flags`, closed to every
client, which says a word from the admin's list is in a name or a username — the paste creates it first,
because file 15 writes it; file 15 is new: the fold and its unique index, the made-up
username, the guard that keeps a username from every write but `set_username`, the trigger that gives
a new account its row, and the diver's and the admin's functions; it ends by giving every account that
has none a username. File 10's `my_standing` hands the two to the phone, file 12's `review_queue` and
morning summary list a listed word in either, and file 13's admin reads name the diver by them. One
paste:

```sql
begin;
alter table public.profiles
  add column if not exists username text;
create table if not exists public.name_flags (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name_flagged_at timestamptz,
  username_flagged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.name_flags enable row level security;
revoke all on table public.name_flags from anon, authenticated;
-- No build has ever written a name; one a direct call left is tidied, or emptied if it breaks the rule.
update public.profiles
   set display_name = nullif(btrim(regexp_replace(display_name, '\s+', ' ', 'g')), '')
 where display_name is distinct from nullif(btrim(regexp_replace(display_name, '\s+', ' ', 'g')), '');
update public.profiles
   set display_name = null
 where char_length(display_name) > 30 or strpos(display_name, '@') > 0;
alter table public.profiles drop constraint if exists profiles_display_name_shape;
alter table public.profiles add constraint profiles_display_name_shape check (
  display_name is null
  or (char_length(display_name) between 1 and 30 and strpos(display_name, '@') = 0 and display_name = btrim(display_name)));
alter table public.profiles drop constraint if exists profiles_username_shape;
alter table public.profiles add constraint profiles_username_shape check (
  username is null or (char_length(username) between 3 and 20 and username ~ '^[a-z0-9]+([._][a-z0-9]+)*$'));
-- the whole of migrations/20260902091400_names.sql (file 15), pasted here
-- the whole of migrations/20260902090900_review.sql (file 10), pasted here
-- the whole of migrations/20260902091100_moderation.sql (file 12), pasted here
-- the whole of migrations/20260902091200_admin.sql (file 13), pasted here
commit;
```

**Paste it before the merge.** ponor.app goes out from `main` at the merge, and the admin area there
acts on a listed name through file 15's functions; a phone build with #147 saves a username through
`set_username` and sends a name through `set_name`. Until the paste those calls fail: the username page
says the account could not be reached, and a name the diver gave waits on the phone for the next sync.
A build from before #147 keeps syncing after the paste: it never pushes `profiles`, and it ignores the
two new keys `my_standing` answers.

File 15 first, because file 10's `my_standing` makes a missing row through file 15's guard. The two
`update`s touch a name only where it would break the rule, and a second paste finds none; the checks are
dropped and added again, which changes nothing; `create table if not exists`, the RLS statements,
`create or replace`, `create … if not exists`, the
revokes and grants and `give_every_account_a_profile()`, which touches only an account without a
username, can all be pasted again: a second paste changes nothing.

One check, a query run on its own:

```sql
select (select count(*) from auth.users as u left join public.profiles as p on p.id = u.id
         where p.username is null) as without_username,
       pg_get_functiondef('public.my_standing()'::regprocedure) like '%username%' as standing,
       pg_get_viewdef('public.review_queue'::regclass) like '%username_flagged_at%' as queue,
       pg_get_functiondef('public.admin_divers(text, text, integer, integer)'::regprocedure) like '%username%' as divers,
       has_function_privilege('authenticated', 'public.set_username(text)'::regprocedure, 'execute') as diver,
       has_function_privilege('anon', 'public.set_username(text)'::regprocedure, 'execute') as guest,
       to_regprocedure('public.admin_remove_name(uuid, text)') is not null
         and to_regprocedure('public.admin_remove_name(uuid)') is null as acts;
-- expected: 0, true, true, true, true, false, true
```

A **false** in `standing`, `queue` or `divers` means a file after file 15 did not go up: paste the block
again, whole. An error on `set_username` means file 15 did not. **false** in `acts` means file 15 is an
earlier version of this section's, whose *Remove name…* and *New username…* do not take the words the admin
saw: paste file 15 again, in a `begin … commit` of its own.

### Applying #229 to a project that already has files 1–15

\#229 moves the web app from `ponor.app` to `ponor.app/app`. On the project that is three addresses: the one a
mail's link comes back to, the one the mails take their picture from, and the one the admin's morning mail links
to. The tables and the functions a client calls stay as they are. Four steps, **after the merge and the web app's
deploy**, in any order. The published app works before them too, and each says what is different until it is done.

**1. The templates** (*Authentication → Emails → Templates*): the whole of `mail/confirm.html` into *Confirm sign
up*, and the whole of `mail/reset.html` into *Reset password* and into *Magic link*, each with its subject from
[Applying #14](#applying-14-to-a-project-that-already-has-files-113), step 7. Until then a browser that speaks
Czech gets its mails in English, because the address its links come back to is not the one the old templates know.
A phone's mails do not change.

**2. The address the links fall back to** (*Authentication → URL Configuration*): the *Site URL* becomes
`https://ponor.app/app/`. Until then a link whose own address is not on the list lands on `ponor.app`, which leads
on to the app and keeps the code for as long as there is no website there.

**3. Redirect URLs**, in the same place: `https://ponor.app/app/` in place of `https://ponor.app/`. An address on
the Site URL's own host passes without it; the entry is there to be read. The previews'
`https://*.ponor.pages.dev/**` covers `/app/` on each of them. To sign in from a laptop's export:
`http://localhost:8090/app/` in place of `http://localhost:8090/`, and `http://localhost:8090/app/?lang=cs` in
place of the one with `?lang=cs`, if it is there. Until then a link asked for from a laptop's export lands on
`ponor.app`, another origin than the one that asked, and cannot be used there.

**4. The link in the morning mail**, the last line of file 12's `admin_summary`. Until then it says
`ponor.app/admin`, which leads to `ponor.app/app/admin` for as long as there is no website there.

```sql
begin;
-- the whole of migrations/20260902091100_moderation.sql (file 12), pasted here
commit;
```

File 12 whole, as every section before pasted it: everything else in it is already as it says. The check reads the
function itself, since the summary has no text on a morning when nothing waits:

```sql
select pg_get_functiondef('public.admin_summary()'::regprocedure) like '%https://ponor.app/app/admin%' as link;
-- expected: true
```

### Applying #181 to a project that already has files 1–15

\#181 puts a public website at `ponor.app`, and each of its pages asks the server one question. File 16 is new:
five functions that answer with public sites and centres, for a caller with no session. It adds them and changes
nothing that exists, so no build of the app notices, and it can go up at any time **before the website's preview is
opened on this project**. One paste:

```sql
begin;
-- the whole of migrations/20260902091500_website.sql (file 16), pasted here
commit;
```

`create or replace function`, the revokes and the grants can all be pasted again: a second paste changes nothing.

One check, a query run on its own. It counts how many of the five a guest may call, and how many run as their
owner instead of the caller:

```sql
select count(*) filter (where has_function_privilege('anon', to_regprocedure(f), 'execute')) as guest,
       count(*) filter (where (select prosecdef from pg_proc where oid = to_regprocedure(f))) as definer
  from unnest(array['public.website_index()', 'public.website_places(uuid, text)', 'public.website_site(text)',
                    'public.website_centre(text)', 'public.website_search(text)']) as f;
-- expected: 5, 0
```

Fewer than **5** in `guest` means the file did not go up whole: paste the block again.

### Applying #196 to a project that already has files 1–16

\#196 stores which sites a dive centre goes to. The list is on the centre, `dive_centers.site_ids`, and every
phone pulls it with the centre. What it is made from, one row a link with who says so and with what quote, is
file 17's `center_site_links`, which no client can read. File 8 holds the list to 200 ids, and file 10's
`merge_place` and `erase_place` take the links along. `create table if not exists` does not alter a table that
exists, so a project that already has `dive_centers` adds the column by hand, in one paste with the three files:

```sql
begin;
alter table public.dive_centers
  add column if not exists site_ids jsonb not null default '[]'::jsonb;
-- the whole of migrations/20260902090700_text_caps.sql (file 8), pasted here
-- the whole of migrations/20260902090900_review.sql (file 10), pasted here
-- the whole of migrations/20260902091600_center_sites.sql (file 17), pasted here
commit;
```

**Paste it before the merge.** ponor.app goes out from `main` at the merge, and a build with #196, the web app
first, refuses a pulled centre without `site_ids` (`fromWireRow`, src/cloud/sync.ts), so until the paste its
sync fails. Paste it whole, in the one `begin … commit`: file 8 cuts a column that has to be there, and with the
`alter` alone a merge would leave the links behind.

**A build from before #196 keeps syncing after the paste.** Its pull drops the key, as it drops any column it has
no room for, and its push carries none. Every list is empty until the import has loaded the links, so nothing is
missing on a phone before then. The phone's migration 0023 moves its watermark back to 2026-12-31, which
this paste is not before, when a build with #196 is installed, and starts an unfinished download over, so one
pull brings every centre changed since.

The `alter`, `create table if not exists`, `create or replace` and the revokes can all be pasted again: a second
paste changes nothing.

One check, a query run on its own:

```sql
select (select column_default from information_schema.columns
         where table_schema = 'public' and table_name = 'dive_centers' and column_name = 'site_ids') as list,
       to_regclass('public.center_site_links') is not null as links,
       position('move_center_site_links' in pg_get_functiondef('public.merge_place(text, uuid, uuid)'::regprocedure)) > 0 as merge_moves,
       position('site_ids' in pg_get_functiondef('public.cap_center_text()'::regprocedure)) > 0 as capped;
-- expected: '[]'::jsonb, true, true, true
```

A `false`, or nothing under `list`, means the block did not go up whole: paste it again.

**To add a link or take one off** until the admin area can, run
`select public.set_center_site('<centre id>', '<site id>', false);` in the SQL editor: `true` says the centre
goes to the site, `false` that it does not, and no import changes either.

### Applying #181b to a project that already has files 1–17

The second part of #181 gives dive centres pages on the website. File 16's functions say more, and nothing else
changes: `website_centre` the sites a centre goes to (`goes`, from #196's `site_ids`), `website_site` the centres
that go to a site (`centres`, the ten nearest and how many there are), and a centre in `website_places` and
`website_search` what it offers. The website of today reads past what it does not know, so the file can go up
**before the website's preview is opened on this project**. One paste:

```sql
begin;
-- the whole of migrations/20260902091500_website.sql (file 16), pasted here
commit;
```

A second paste changes nothing.

One check, a query run on its own:

```sql
select position('''goes''' in pg_get_functiondef('public.website_centre(text)'::regprocedure)) > 0 as goes,
       position('''nearest''' in pg_get_functiondef('public.website_site(text)'::regprocedure)) > 0 as centres,
       position('c.country, c.services' in pg_get_functiondef('public.website_places(uuid, text)'::regprocedure)) > 0 as listed,
       position('c.country, c.services' in pg_get_functiondef('public.website_search(text)'::regprocedure)) > 0 as found;
-- expected: true, true, true, true
```

### Applying #267 to a project that already has files 1–17

\#267 gives a dive site pictures of its own. The list a page draws is on the site, `dive_sites.pictures`, and
every phone pulls it with the site. What it is made from, one row a picture with its author, its licence and who
says so, is file 18's `site_pictures`, which no client can read. File 10's `merge_place` and `erase_place` take the
pictures along, and file 16's `website_site` answers with them. `create table if not exists` does not alter a table
that exists, so a project that already has `dive_sites` adds the column by hand, in one paste with the three files:

```sql
begin;
alter table public.dive_sites
  add column if not exists pictures jsonb not null default '[]'::jsonb;
-- the whole of migrations/20260902090900_review.sql (file 10), pasted here
-- the whole of migrations/20260902091500_website.sql (file 16), pasted here
-- the whole of migrations/20260902091700_site_pictures.sql (file 18), pasted here
commit;
```

**Paste it before the merge.** ponor.app/app goes out from `main` at the merge, and a build with #267, the web app
first, refuses a pulled site without `pictures` (`fromWireRow`, src/cloud/sync.ts), so until the paste its sync
fails. Paste it whole, in the one `begin … commit`.

**A build from before #267 keeps syncing after the paste.** Its pull drops the key, as it drops any column it has
no room for, and its push carries none. Every list is empty until `scripts/pictures/load.mjs` has written the
pictures, so nothing is missing on a phone before then. The phone's migration 0024 moves its watermark back to
2027-01-02, which this paste is not before, when a build with #267 is installed, and starts an unfinished download
over, so one pull brings every site changed since. The website of today reads past what it does not know.

The `alter`, `create table if not exists`, `create or replace` and the revokes can all be pasted again: a second
paste changes nothing.

One check, a query run on its own:

```sql
select (select column_default from information_schema.columns
         where table_schema = 'public' and table_name = 'dive_sites' and column_name = 'pictures') as list,
       to_regclass('public.site_pictures') is not null as pictures,
       position('move_site_pictures' in pg_get_functiondef('public.merge_place(text, uuid, uuid)'::regprocedure)) > 0 as merge_moves,
       position('f.pictures' in pg_get_functiondef('public.website_site(text)'::regprocedure)) > 0 as website;
-- expected: '[]'::jsonb, true, true, true
```

A `false`, or nothing under `list`, means the block did not go up whole: paste it again.

**To take a picture down** until the admin area can, at its author's request say, run this in the SQL editor. One
picture can stand at several places, a whole lake's at every site of the lake, and this takes it off them all:

```text
select s.name, public.set_site_picture(p.site_id, p.file, false)
  from public.site_pictures as p join public.dive_sites as s on s.id = p.site_id
 where p.file = '<file>.webp';
```

No later run of the loader brings it back. `true` in place of `false` does, for as long as the picture is on the
loader's list. Its two files stay at ponor.app/photos until they are deleted from `website/public/photos/`, which
comes last (`scripts/pictures/README.md`).

### Applying #43 to a project that already has files 1–18

\#43 lets a dive say something to other divers: a review under its diver's name, or anonymous data that only count in
a site's averages. What the dive may give is on the dive (`dives.share`, `review`, `review_skips`), what the diver
chose last and how they sign is on the profile, and the public half is file 19. File 4 pushes the three new columns
and `start_over` takes the reviews of centres, and file 10 tells the phone the choice (`my_standing`) and moves
reviews in a merge. `create table if not exists` does not alter a table that exists, so a project that already has
`dives` and `profiles` adds the columns by hand, in one paste with the three files:

```sql
begin;
alter table public.dives
  add column if not exists share text,
  add column if not exists review text,
  add column if not exists review_skips jsonb not null default '[]'::jsonb;
alter table public.profiles
  add column if not exists share text,
  add column if not exists shows_name boolean not null default true,
  add column if not exists shows_dives boolean not null default true;
-- the whole of migrations/20260902090300_sync_rpcs.sql (file 4), pasted here
-- the whole of migrations/20260902090900_review.sql (file 10), pasted here
-- the whole of migrations/20260902091800_reviews.sql (file 19), pasted here
commit;
```

**Paste it after the merge of its own pull request, and before the merge of the one that reads reviews in the app.**
The app of today neither sends nor shows any of this, so nothing waits for the paste and nothing breaks before it.
Nothing is drawn after it either: no dive shares anything until a build lets a diver choose, and every dive logged
before says nothing (`share` is null), which gives nothing.

**A build from before #43 keeps syncing after the paste.** Its pull drops the new keys of a dive, as it drops any
column it has no room for, and its push leaves the held values as they are (#91), so a dive changed on an old build
keeps its review. Its `my_standing` reads past what it does not know.

The `alter`s, `create table if not exists`, `create or replace` and the revokes can all be pasted again: a second
paste changes nothing.

One check, a query run on its own:

```sql
select (select count(*) from information_schema.columns
         where table_schema = 'public' and (table_name, column_name) in
               (('dives', 'share'), ('dives', 'review'), ('dives', 'review_skips'),
                ('profiles', 'share'), ('profiles', 'shows_name'), ('profiles', 'shows_dives'))) as columns,
       to_regclass('public.reviews') is not null as reviews,
       exists (select 1 from pg_trigger where tgname = 'dive_review' and not tgisinternal) as made_from_dives,
       position('review_skips' in pg_get_functiondef('public.push_changes(jsonb)'::regprocedure)) > 0 as push,
       position('move_reviews' in pg_get_functiondef('public.merge_place(text, uuid, uuid)'::regprocedure)) > 0 as merge_moves,
       has_table_privilege('anon', 'public.reviews', 'select') or has_table_privilege('authenticated', 'public.reviews', 'select') as open_to_clients;
-- expected: 6, true, true, true, true, false
```

Any other answer means the block did not go up whole: paste it again.

### Applying #274 to a project that already has files 1–19

\#274 puts a picture into *Worth a look*, the three places a day on the front page of ponor.app. File 16 gets one
more function, `website_look`, which says for the places that list names where each one is now, should it have been
merged, and which pictures it has. Nothing that exists changes, so no build of the app notices. One paste:

```sql
begin;
-- the whole of migrations/20260902091500_website.sql (file 16), pasted here
commit;
```

**Before the merge or after it.** Until the function is there the front page shows its three places in words alone,
as before, and at most ten minutes after the paste it has the picture. A second paste changes nothing.

One check, a query run on its own:

```sql
select coalesce(has_function_privilege('anon', to_regprocedure('public.website_look(text[])'), 'execute'), false) as guest;
-- expected: true
```

Supabase tells its API about new functions by itself. If the front page is still without a picture ten minutes later,
run `notify pgrst, 'reload schema';` once.

The sixteen pictures that came with #274 are not in this paste: `scripts/pictures/load.mjs --write` gives them to their
places once the website is out (`scripts/pictures/README.md`), and until then the eleven places that had one have it.

### Applying #43b to a project that already has files 1–19

The second part of #43 gives the admin their say over reviews. A diver can report one (file 12's `report_place`
takes `review`), the morning mail counts them, a diver's page in the admin area lists theirs (file 13), an update
can be hidden with a reason of its own, and what its writer says next then waits (file 19, and a column for each), and file 20 is new: the queue, which moves
there from file 12, and the four calls. One paste:

```sql
begin;
alter table public.review_updates
  add column if not exists hidden_reason text;
alter table public.reviews
  add column if not exists watched boolean not null default false;
-- the whole of migrations/20260902091100_moderation.sql (file 12), pasted here
-- the whole of migrations/20260902091200_admin.sql (file 13), pasted here
-- the whole of migrations/20260902091800_reviews.sql (file 19), pasted here
-- the whole of migrations/20260902091900_review_moderation.sql (file 20), pasted here
commit;
```

**Paste it any time after the merge, and before the pull request that lets a diver write reviews is merged.** Until a
diver can write one, none waits and none can be reported. The admin area of today leaves out an item it does not
know, and the new one shows no review until the paste. A second paste changes nothing.

One check, a query run on its own:

```sql
select position('''review''' in pg_get_functiondef('public.report_place(uuid, text, uuid, text, text)'::regprocedure)) > 0 as reported,
       position('reviews_total' in pg_get_functiondef('public.admin_diver(uuid)'::regprocedure)) > 0 as listed,
       position('hidden_reason' in pg_get_functiondef('public.review_json(public.reviews, boolean)'::regprocedure)) > 0
         and position('u.hidden_reason' in pg_get_functiondef('public.review_json(public.reviews, boolean)'::regprocedure)) > 0 as told,
       position('review_updates' in pg_get_viewdef('public.review_queue'::regclass)) > 0 as queued,
       to_regprocedure('public.admin_hide_review(uuid, text, text, uuid, jsonb)') is not null as hidden;
-- expected: true, true, true, true, true
```

### Marking a project as a test project

The catalogue reset (`scripts/catalogue/reset.mjs`) puts every imported place back to what its
sources said and clears the test state hung on it (`scripts/catalogue/README.md`). It is for a project
whose catalogue may be wrecked on purpose — before the release, the one project — and it refuses to run
anywhere else. **What it asks is the project itself**: it runs only where this table exists and holds a
row. No migration file creates it, so a project set up from files 1–9 is never marked by accident.

```sql
begin;
create table if not exists public.ponor_test_project (marked_at timestamptz not null default now());
insert into public.ponor_test_project default values;
alter table public.ponor_test_project enable row level security;
revoke all on table public.ponor_test_project from anon, authenticated;
commit;
```

Closed like file 9's server tables: no client role can read or write it. **Unmark the project before
the release** — the reset must never run on a catalogue real divers use — with one statement:

```sql
drop table public.ponor_test_project;
```

<a id="applying-m2q-to-a-project-that-already-has-files-16"></a>
**Applying M2q to a project that already has files 1–6 is file 7 and then file 4, in that
order, and nothing else.** File 7 creates `site_duplicate_suspicions`, its two indexes and its
policies; file 4 replaces `push_changes` with the one that reruns §5's fuzzy check when a site
*arrives* and records what it finds in that table. **File 7 first**: the other order leaves a
window in which a push looks for a table that does not exist yet — harmless, because the
recheck is inside an `exception` block and the push still succeeds, but every site created in
that window goes unflagged and only a server-log warning says so. No table is dropped, no row
moves, and nothing else in files 1–3, 5 or 6 changes. File 6's only edit is a comment: the
paragraph saying push does *not* call `similar_sites`, which M2q made false.

**Applying M2j to a project that already has files 1–6 is files 1 and 6, in that order, and
nothing else.** File 1 adds `unaccent` (`create extension if not exists`, a no-op for the
other two); file 6 creates `name_fold`, drops the two raw-name trigram indexes and builds
the folded pair, and replaces the search functions. No table is dropped and no row moves.
File 2 changed too — its two trigram index lines moved into file 6 — but re-running it is
not required and would do nothing either way.

With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.
The filenames are already in the CLI's `<timestamp>_name.sql` form and sort into that order.

### Re-running

Every statement is `create … if not exists`, `enable row level security` (idempotent), a
`drop policy if exists` immediately followed by its `create policy`, a `create or replace
function`, a `create or replace trigger` (files 8, 10, 14 and 15 among them), a `create or replace view` (file 12), the
schedule of file 12's summary — `cron.schedule` under a name it has given before updates that job —
or, twice each in files 4, 6 and 15, a `drop function if exists` of a signature that no longer
exists after the first paste. **Pasting any file a second time is a no-op and cannot half-apply.**

The one thing `create or replace function` cannot do is change a **signature**: it refuses a
new argument name or type. When an argument is added, the migration has to `drop function` the old
signature and create the new one in the same file, which is atomic in a single transaction. **#31
did it first**, to give `similar_sites` the new site's other names: file 6 drops
`similar_sites(text, double precision, double precision, double precision, uuid, integer)`
immediately before it creates the version with `p_alt_names`, and grants and revokes only the new one
(`catalogueRpcParity` pins all three). **#76 did it the same way** for the two pulls' `page_size` and
`page_after` in file 4 (`syncRpcParity` pins it), and **#54** for `suggest_site_edit`'s `p_id`, the
phone's id for a suggestion, in file 6 (`catalogueRpcParity` pins it). The country scope `pull_changes`
is shaped for is the likely next one.

The one thing to know, because it is the opposite of what "idempotent" suggests: `create
table if not exists` does **not** alter a table that already exists. If you edit file 2
after applying it, re-running changes nothing. On a throwaway project, `drop table`
every one this directory creates and start over. On a project with real dives in it, edit the file in place
(as #31, #39, #44, #63, #58 and #54 did) and put the `alter table` only in the README's *Applying* paste, never in a
file: the parity readers refuse an `alter table` that is not RLS. Add the column to `src/db/schema.ts` in the
same commit, or the parity test below goes red, which is what it is for.

**On `dive_sites`/`dive_centers`, a column the push writes also needs its `grant insert (…), update (…)
… to authenticated` in file 3 and in the issue's *Applying* paste, ahead of file 4** (#93). Since #93 a
new column on those two tables inherits no INSERT or UPDATE, and Postgres checks every column an upsert
names when the statement starts, even with no rows to write. So a file 4 on the project without that
grant fails every diver's push, from every build (42501). `syncRpcParity` holds both file 3's grants
and the grant statements in this README's `sql` blocks to the push's two column lists.

## What is deliberately not here

- **Anything that signs a user in.** Auth providers, redirect URLs, the SMTP form: the
  owner's, by his own division of labour. The two mails' templates are here since #14
  (`mail/`), and pasting them is his. All six of §5's RPCs now exist (files 4 and 6);
  none of them can be reached without a session, so nothing in this directory works until
  that half is configured.
- **`similar_centers`, the fuzzy duplicate check for a dive *centre*.** M2j built
  `search_centers`, so §2.3's "typing a site **or center** … live search adds anything newer
  when online" is now answered for both. Its dedupe twin is not: §5 asks for the near-match
  warning about a *site* — "before saving a new entry, a fuzzy check suggests near-matches"
  — and says nothing about centres, so building one would be inventing a requirement rather
  than meeting one. It is about forty lines when §5 asks for it, and `create or replace
  function` adds a function freely, so waiting costs nothing.
- **`dive_photos` and `dive_samples`.** §6 calls these *reserved* — named in the plan so
  nothing migrates painfully later, not built now. No table is created for either, and
  §0.4's rule that no profile curve is drawn without a real sample series is untouched by
  their absence. (`import_source` / `import_id` are the third item on that reserved list
  and are the exception: they are *columns on `dives`*, `src/db/schema.ts` has shipped
  them since M1, and leaving them out here would make the local schema unsyncable.)
- **A position on `dives`.** A dive's place is its site since #39, so `dives` has no
  coordinates at all — the position is `dive_sites.location`. (Until then the device held a
  dive's own pair, and this bullet explained why no PostGIS point was composed from it.)

## The two RLS decisions worth a second look

Both are the owner's to overturn; they are recorded here because a default nobody chose is
how a security model rots.

**An anonymous reader sees the community catalogue and nothing else** (#28). `anon` — the role the
publishable key in the shipped app authenticates as — has every privilege revoked on every table, and
gets back SELECT on `dive_sites`, `dive_centers` and `dive_regions` alone, each through a policy of its
own. M2a had kept the catalogue from `anon` too, reading §5's "readable by everyone" as every *user*, on
the asymmetry that opening later is two statements while closing after a scrape is impossible. #28 made
that opening (the owner's call, 2026-12-01): a guest trying the app sees the community's sites and
centres rather than an empty picker, and the wall was thin anyway — sign-up is free. The accepted cost:
anyone holding the publishable key reads those three tables through REST, `created_by` (an opaque account
id per place) included, which is what any free account reads already. The guest policies are separate
from the signed-in ones because #54 gave the two roles different rules: a guest reads a place once it is
public (`approved_at` set) and no other, and a signed-in diver their own never-public places as well.

**The creator may edit their own place until it is public; after that only the admin does** (#54). §5
said "the creator and the admin edit its facts, everyone else taps *suggest a correction*", which
`suggest_site_edit` and `suggest_center_edit` (file 6) route into `site_edits` and `center_edits` (file
5). #54 narrowed the first half: a place is its creator's alone while it has never been public (in
review, kept to themselves or turned down), and once it is public its creator suggests like anyone else;
a pushed edit of it becomes a suggestion (`late edit`). The admin half needs no policy and no `is_admin`
column: §5 makes Supabase Studio the v1 admin, and Studio connects as the table owner, which bypasses
RLS. That is also why RLS is enabled but **not** `force`d — forcing it would lock the admin out of the
merge queue that §5 hands them. What the creator may write is the place's facts and their wish for it,
and no more: since #93 file 3 grants INSERT and UPDATE on both catalogue tables column by column, the
columns `push_changes` writes, so `merged_into`, `region_id`, `research`, `notice`, `source` and #54's
four review columns stay the admin's and the import's even through REST. `status` is granted since #54,
and file 10's trigger decides what is stored from it.

**A duplicate suspicion is readable by the creator of the site that arrived, and by nobody
else** (M2q). §5 gives the one-tap merge to "the creator", so that is the audience; the creator
of the *candidate* is not told that somebody else's row may be a copy of theirs, which is the
same line `site_edits` draws and for the same reason (§9 defers moderation surfaces as a class).
The policy asks `dive_sites.created_by` rather than a column of its own, so a departed diver's
suspicions become the admin's along with their sites. There is no client UPDATE and no DELETE:
resolving one means writing `status`/`merged_into` on a community row, which no client may push,
so both halves belong to the merge RPC that does not exist yet. The two statements that would
open the dismissal half alone are written out at the bottom of file 7.

**A suggestion is readable by its author and by nobody else** (M2c, and the one §6 never
specified because it never listed the table). Not by the site's creator, although §5 gives
them the site's facts: a suggestion carries free text from an identified diver, and routing
that to another diver is a moderation surface, which §9 defers as a class. The admin reads
the queue in Studio, as the owner, which needs no policy, or in the web app's area through `admin_queue` (#56). The author's own read is granted
because §8 promises an export of what a diver has written and because it exposes nobody
else — which is why M2a's ratchet argument for `anon` does not reach it. There is no client
UPDATE at all, so a suggestion cannot be withdrawn in v1; the two statements that would
change that are written out at the bottom of file 5. Since #54 there is no client INSERT
either: a suggestion arrives only through the suggest functions (file 6) and the push's
`file_late_edit` (file 10), which check it and file it as their owner, so nothing a diver
sends through REST lands in the queue unchecked.

## Keys: what may never appear here

`.env` (gitignored) holds the project URL and the **anon / publishable** key, and nothing
else. `.env.example` says why, at length.

**This repository is public.** The `service_role` key and the direct database connection
string bypass RLS entirely — every dive of every user — and must never be written into a
file, a comment, a commit message or a report in this tree, not temporarily and not as an
example. If one is ever committed, deleting the line does not fix it: git keeps it.
Rotate the key in the dashboard.

**The catalogue import and reset (#76) do use a connection string**, which the owner keeps in an
env file outside this tree and hands to Node with `--env-file` (`scripts/catalogue/README.md`). The
scripts never print it or anything in it.

## What file 4 assumes about the client

`push_changes` and `pull_changes` are §7 in Postgres, and three of their rules are contracts on
whatever calls them rather than on the SQL:

- **`last_pulled_at` is whatever the last response said**, never a value the phone computed.
  The response deliberately hands back a watermark a minute EARLIER than the server clock, so
  a push that was still committing when the pull ran is re-read next time instead of being
  skipped forever. Re-reading costs nothing: the client upserts by comparing `updated_at`.
- **A download is finished when `next` is null, and not before** (#76). While it is text, the phone
  sends it back unread as `page_after` for the next page, and records `last_pulled_at` only after the
  last one. `page_size` counts rows of all tables together. A position the server refuses with a class-22
  code is dropped with the watermark beside it, and the download starts over from nothing.
- **A community row the diver may not change does not fail the push** (#54). RLS refuses an
  update to a place that is public, or somebody else's, by raising, and §7's push is one
  transaction, so before #54 such a dirty row froze that device's sync. Now the push sorts those
  rows out before its upsert: an edit of a place the diver may not change is filed as a `late edit`
  suggestion and the place comes back in the answer as the server holds it, which the client
  writes over its own copy whatever the clocks say; a place the diver may not see is left out of
  the answer and stays dirty. A client still marks a community row dirty only for its own edits.

**A push now also reruns §5's duplicate check, and a diver never sees it happen** (M2q). When a
pushed site is one this server has not held before, `push_changes` asks `similar_sites` about it
and writes what it finds into `site_duplicate_suspicions`. Three consequences for a client
author. It never refuses or alters a row: a site that looks like a duplicate is stored exactly as
pushed and comes back in the response like any other. It adds nothing to the response, so nothing
about parsing a push changes. And if the recheck fails for any reason at all, the push still
succeeds — the failure is a warning in the project's logs and nowhere else, which is where to
look if flags stop appearing.

`push_changes` also **raises** on a table or a column it does not recognise rather than
dropping it. That is deliberate: a field silently discarded would have the client clear its
dirty flag and lose the value permanently, while a refused push costs a diver nothing (§7:
sync failures never block logging) and tells the owner a migration is missing.

**A set that arrives as anything but an array is stored as `[]`, not refused** (#31). The
catalogue sets — `site_types`, `alt_names`, `services`, `agencies`, and a site's `entry` — are NOT
NULL, and the community tables are read key by key out of the payload, so nothing else would stand
between another client's JSON `null` and that constraint; `public.sync_json_array` does. The
paragraph above is about a column, which a migration fixes; this is one malformed value, which no
migration would, and refusing it would refuse that diver's whole push every time it was retried.

## What file 6 assumes about the client

- **A search result is a catalogue row, not a search artefact.** `search_sites` and
  `similar_sites` render rows with the same `public.sync_site` that `pull_changes` uses, so
  they merge into the device's copy by `id` with the client's existing writer and no second
  code path (§2.3: live search *supplements* the offline catalogue). But a search returns a
  filtered subset, so **a client must never advance `last_pulled_at` on the strength of one**
  — that watermark comes from a pull and from nothing else (§7.3).
- **`similar_sites` is called twice in a site's life**, and the second call must pass
  `p_exclude_id`. Before saving, there is nothing to exclude; after a site created offline has
  been pushed, the site itself is now in the catalogue and would come back as its own best
  duplicate. **The second caller is `push_changes` itself** (M2q) — this bullet used to say it
  was not, on the grounds that there was no column to write a flag into, and file 7 is now that
  somewhere. The client calls this function once, before saving; the server calls it again on
  arrival, which is the only moment either side can tell a new site from a re-push.
- **A site's other names go with its name, raw, and the answer is rows, not reasons** (#31).
  `similar_sites` takes `p_alt_names`, a JSON list: the other names Save will write, which the
  device has already cleaned (`cleanAltNames` — trimmed, no blank, no repeat, none that folds to
  the name) but not folded, for the reason the next bullet but one gives. `folded_names` folds them
  here, as `name_fold` folds the name: a list keeps its strings and skips anything else in it,
  and a value that is not a list is no names. The check runs both ways — the name against
  existing names and other names, the other names against existing names — and never other name
  against other name. `search_sites` matches an other name as it matches a name. Neither
  function says *which* of a row's names matched, or whether the match is the same name, another
  name or a near one: that is the client's to work out from the row it gets back (`twinRelation`
  for the duplicate check, `alsoCalled` for search, both in `src/domain/`), and a duplicate
  check's near match on another name is one it cannot word (DESIGN.md §10 leaves that open for
  the owner).
- **A short query gets nothing back, by design.** Trigram similarity is near zero for two or
  three characters against a longer name. The device's own history and catalogue copy are §2.3's
  first answer; this one stays quiet until the query means something.
- **The client does NOT pre-fold a query before sending it** (M2j). `public.name_fold` runs on
  both sides of every name comparison inside these functions, so a caller passes the diver's
  raw text — `p_query` is trimmed, NFC-normalised, unaccented and lowercased on arrival. A
  client that folded first would be folding twice, harmlessly today and wrongly the day the two
  folds differ, and `domain/search.ts` already records that they DO differ: JavaScript strips
  combining marks and Postgres applies `unaccent`'s rule table, which also rewrites `ø`, `ß`,
  `æ` and `ł`. Where the two disagree, the on-device answer and the online supplement disagree,
  and §2.3 shows both — so the merged list is the union, which is the failure mode to prefer.
- **A suggestion goes with the phone's own id, and its refusal says whether to send it again** (#54).
  `suggest_site_edit` and `suggest_center_edit` take `p_id`, the UUIDv7 the phone made when the diver
  pressed *Send*, insert `on conflict (id) do nothing` and answer that id, so a suggestion whose answer
  was lost is sent again and filed once. Three SQLSTATEs refuse the same call for ever, and a client drops
  the suggestion on them: `23503` (no public place to suggest on), `22023` (bad fields, nothing to send,
  or a cleared position) and `42703` (a field a suggestion may not propose). Anything else — `28000`
  with no user, a timeout, `PGRST202` before the paste — is worth sending again, and the phone stops its
  cycle there, so while a suggestion waits, a suggest function missing from the project holds every
  pull until it is pasted (DESIGN.md §7); an empty queue makes no call.
- **`delete_account` does not sign anybody out.** A JWT is stateless and stays valid until it
  expires, so the client signs out immediately after the call returns — and wipes the local
  database, for the reason §7.4 already gives for sign-out. It returns how many sites and
  centres the diver is leaving behind, so the confirmation screen can say so.

### The one statement worth testing on a throwaway account first

`delete_account` deletes a row from `auth.users`, which is owned by `supabase_auth_admin`.
That is why it was the first `security definer` function in this directory — and whether the
role that ran file 6 may delete from that table is a fact about the project, not about this
SQL. If it raises `permission denied for table users`, the function exists but §8's App Store
requirement is unmet, and finding that out from a reviewer would be an expensive way to learn
it. Sign up a throwaway account, call `select public.delete_account();` as that user, and
check that the diver's rows are gone, that any place they shared (public, or still in review) is
still there with `created_by` null, and that one they kept to themselves is a tombstone with every
fact cleared (#54).

### Deleting an account for somebody who cannot sign in

The website's *Contact* page promises it to whoever writes from the account's address (#15). **Never delete
the row of `auth.users` by hand**: the places only that diver saw would stay, with everything in them, and
*Privacy* says that they are erased. `delete_account` does all of it, so it is called as that diver.

1. **Answer the mail first, and go on only when they write back.** A sender's address can be forged; an
   answer to it reaches only whoever has the mailbox.
2. In the SQL editor, with the address in the third line:

```sql
begin;
select set_config('request.jwt.claim.sub', id::text, true) from auth.users
 where email = lower('the-address@example.com');
select public.delete_account();
commit;
```

It answers `deleted: true` with the number of places that stay in the catalogue. An address with no account
stops it with *no authenticated user*, and nothing is changed.

## The parity checks

`src/db/schemaParity.test.ts` reads the migration files above and `src/db/schema.ts` and
fails when they disagree about the columns of `dives` or `certifications`, in either
direction. It exists because §6 opens by claiming the two schemas are the same, and that
claim was previously checked by nobody.

`src/db/syncRpcParity.test.ts` does the same for file 4 against file 2: every column
`push_changes` writes must exist in the schema, every schema column must be written (bar a
short exception list with a reason each), and the guarantees §7 depends on that nothing else
could see — the ISO-Z timestamp spelling, `created_at` never restamped, `updated_at` never the
client's, tombstones never filtered out, `ST_MakePoint` given longitude before latitude — are
asserted by name. Both readers share `src/testing/migrationSql.ts`, and since #31 both accept a
`drop function`: it says nothing about a column or a function's body, so it is skipped, and kept
among the statements for `catalogueRpcParity` to check which signature it drops and where.

Since #76 it also holds both pulls to their pages: each table read in the order `(updated_at, id)` past one
bound, with the largest id beside the watermark; the bound set back to the watermark after each table;
one row count across all tables; `next` only on a full page; another account's position, a position
of nothing and a page of no rows refused; and the old signature dropped just before the new one is created.

`src/db/textCapsParity.test.ts` holds file 8 to `src/domain/catalogueCaps.ts`, where the create
page reads its caps: each trigger cuts exactly the columns the module caps, at exactly its numbers,
every `text` and `jsonb` column of the two tables is capped or named as exempt with a reason
(`status`, the admin's), the functions assign nothing else, and only `cap_text_set` is granted.
`schemaParity` refuses any trigger but these two.

`src/db/siteResearchParity.test.ts` holds file 9 to what makes a `security definer` function safe to
grant to `anon`: `site_details` takes one argument and reads one table by it, names every key it
returns (every column of `dive_site_details` but `created_at`, the six conditions nested) instead of
`to_jsonb(row)`, spells its timestamps through `iso_z`, and is the only function or grant in the file.
The four tables are closed — RLS on, everything revoked, no policy and no grant in any file — and no
function anywhere names the three server-only ones. `syncRpcParity` holds every upsert in file 4 to
#91's overlay of the pushed keys on the held row, and `pull_changes` to the region list.

\#56 gave `siteResearchParity` one named exception. Research's facts and notes were made for the admin, so
the rule that no function but `erase_place` may name `dive_site_facts` or `dive_site_review_notes` now admits
file 13's `admin_*` functions (`20260902091200_admin.sql`), on the condition the test checks for each: its body
calls `public.require_admin()` first, and it is granted to `authenticated` and nobody else. The list of those
functions is `ADMIN_CALLABLE` in `functionGrantsParity.test.ts`, mirrored by `test.admin_calls()` in
`supabase/tests/function_grants.sql`; a function file 13 adds belongs on both, and the first test that sees it
missing from one fails. The tables stay closed — RLS on, everything revoked, no policy — and `schemaParity`
holds `admins` to the same shape (`POSTGRES_ONLY_TABLES`, `CLOSED_TABLES`, and an account-deletion entry: its
rows go with the account).

\#93 adds one check, and the ones above learned its two columns. The check is in `syncRpcParity`: on
`dive_sites` and `dive_centers`, file 3 grants a signed-in diver SELECT on the whole table and INSERT
and UPDATE column by column, and the INSERT columns are exactly the ones `push_changes` inserts, the
UPDATE columns exactly the ones it updates. None of the columns it leaves unwritten is granted, so a
column added to the push without its grant fails, and so does one granted without being pushed. It
finds a grant on either table with or without the TABLE keyword, to any role, in every file. And the
grant statements in this README's `sql` blocks, the pastes, must between them grant every column the
push inserts and updates, and none it leaves, so an *Applying* section that forgets the grant fails too.
`schemaParity` counts the column grant among the table grants and refuses a table-level INSERT or
UPDATE beside it. `siteResearchParity` holds
`field_sources` to a NOT NULL `jsonb` column that `site_details` names in its document. `source`, on
both catalogue tables, is among the columns `syncRpcParity` lets `push_changes` leave unwritten,
each with its reason, as #91's words are; `textCapsParity` holds its 40-character cap on both tables
to `catalogueCaps.ts`; `catalogueRpcParity` lists it among the columns `suggest_site_edit` does not
propose; and `schemaParity` holds it to `src/db/schema.ts` like every column of a synced table.

`src/db/syncRpcParity.test.ts` also covers M2q's recheck, and those assertions are the ones
worth knowing about, because every one of them fails in silence on a server nobody here can
reach: that the arrival question is asked *before* the upsert makes its answer "none"; that the
conflict clause is `do nothing`, so a dismissed suspicion is never reopened; that the similarity
rule is asked of `similar_sites` and not re-implemented in push; that the one `exception` block
covers the recheck and no upsert; and that the table takes no part in §7's protocol although
§7's own RPC writes it. Since #31 it also pins that the recheck hands `similar_sites` the arriving
site's other names (`p_alt_names => arrived.alt_names`), and that each of the catalogue sets — a
site's `entry` among them — is written through `sync_json_array`, which is `immutable` and not
`strict`. Its key reader takes `payload->'key'` as well as `payload->>'key'`, since the sets are
read with `->` and a reader that knew only `->>` would have let the column sweep pass over them.

`src/db/catalogueRpcParity.test.ts` does it for file 6 against files 2 and 5, and is weighted
towards the three failures there that are silent: that `delete_account` writes exactly once
and what it writes is the auth user (so no community row can be destroyed, which cannot be
undone); that every table's `auth.users` reference is classified cascade-or-severed
deliberately, since that classification — not a list in the RPC — is what decides what an
account deletion takes; and that no catalogue read is `security definer`, which is how a
table with RLS quietly becomes public. The three that are — `delete_account`, and since #54 the
two suggest functions — are pinned to what keeps them inside file 3: every read of the first
scoped to the caller, and the other two looking a place up only where the SELECT policy would
let them. It also pins what a suggestion may propose, against `dive_sites`' own columns in both
directions.

M2j added a fourth silent failure to that list, and it is the one with no wrong answer
attached: **the accent fold and the trigram indexes must be the same expression.** A fold the
query applies and the index does not raises nothing, returns the right rows, and turns every
search into a sequential scan over the whole catalogue — invisible at ten sites. So the
expected index expression is derived from what the functions actually compare rather than
written out beside them, and the value side of every comparison is swept exhaustively (three
folded references per function, floored), because a fold applied to the query alone is the
half that would ship.

#31 carries both of those to a site's other names, and adds two of its own. **One fold for the
list**: every read of `s.alt_names` in `search_sites` and `similar_sites` goes through
`alt_names_fold` or `alt_name_similarity`, both of those through `folded_names` — or, in
`similar_sites` alone and only for the rows it hands back, `best_alt_name`, which has to return the
name as written and so reads the list itself, held phrase for phrase to `folded_names`' guards and
fold. Of the four, only those two call `name_fold`; the new index's expression is derived from
the very one the `%>` pre-filter applies; and `similar_sites` makes six folded references where the searches
make three, since it asks again about the proposed other names. **The operators are counted
apart** — four `%` and two `%>`, each written the long way. **The word-similarity cut-off is set
from the floor** in both functions, once, after their guards and before the query that reads it.
**The signature change** is one `drop function if exists` of the old `similar_sites`, immediately
before the new one is created, with no grant or revoke left naming it. The four helpers are
`immutable` and `parallel safe`, and `suggest_site_edit` allows every fact #31 gave a site.
**`matched_name` is decided off the rank's own scores**: `similar_sites` writes its three scores
once, in `scores`, and its filter, its rank and its answer all read them there, so none of them
can drift from the others (each filter arm keeps its trigram operator, which is what reaches the
index). It ranks by their best, and reports an other name only when that score beats both of
the site's own-name scores outright, as a key beside `sync_site`'s rendering — never a column of
`dive_sites`, and never looked up inside the ranking CTE.

`src/db/schemaParity.test.ts` also asserts the guarantees the SQL text carries that a column
comparison cannot see: no serial or identity anywhere (ids are the client's UUIDv7), no trigger
stamping `created_at` or `updated_at`, no enum or CHECK on a vocabulary column (§10: an unknown
value is stored and flagged, never rejected), every JSON-array column (`tanks`, `gear`, `features`,
`series`, #31's four catalogue sets and a site's `entry`) NOT NULL with a `'[]'` default — and
every `jsonb` column of a synced table one of them, so another set cannot arrive nullable by being
left off the list — RLS enabled on all seven tables of file 2, and no client role granted DELETE.

`src/db/functionGrantsParity.test.ts` holds every file, a file added later included, to who may call its
functions (#60): every function a file creates is revoked in that file from `public, anon, authenticated`
by name, no revoke on a function names fewer roles, in a file or in this README's `sql` blocks, and the
only functions granted to `anon`, across all the files, are a guest's fifteen — file 4's download and
the three functions it renders rows with, file 6's three catalogue reads and their six helpers, file
9's `site_details`, and file 14's `mail_limit_reached` — and to `authenticated` those, a diver's eighteen (`caller_is_admin` among them) and, since #56, the admin's twenty-three
`admin_*` functions (`ADMIN_CALLABLE`: a function granted to `authenticated` and missing from it fails the exact grant
set, as one granted to `anon` and missing from the guest's list does). A paste grants nothing off those
lists, and nothing, in a file or a paste, grants in bulk, as a default or on a routine or procedure. A
second reader counts each file's `create function` lines, all of them in `public`, so a function the
first reader missed fails too. Each file's own suite still pins its grants. That the revokes take EXECUTE away, with
Supabase's default privileges in place, is `supabase/tests/function_grants.sql`'s to show.

**What neither proves:** that this SQL runs. **Nothing in this repository can establish that**
— the readers are strict on purpose (they throw on anything they have not been taught rather
than skipping it), but a reader is not a server. That gap was closed from outside, by the owner
pasting the files in; see [Applied](#applied). Anything written here after that date is
unproven again until he says otherwise, and the honest default for a new file is that it has
never run.

<a id="applied"></a>
### Applied

**This section is a log of runs that happened, never a list of what is still to paste.** The owner
pastes an *Applying* block after its PR merges, when no PR is open to record it, so a line saying
"not on the project yet" turns false the day it is pasted and nobody is there to change it. A run
is logged here when a later change to this directory learns of it from the owner. Every *Applying*
block is safe to paste twice, so when in doubt whether one went up, paste it again — unless a later
section says it supersedes that block (#54 supersedes #28's and three of #93's). The runs
follow in the order they happened, oldest first.

**All seven, in two runs.** Files 1–6 went up 2026-09-02 to 09-04; M2q's `push_changes`, the
whole of file 7, `dive_samples` and `dives.import_device` followed on 2026-09-11 (M3o and M3p).
What held that second set before it ran — and what still holds anything written here after
2026-09-11 — is the parity checks and a libpg_query grammar pass (all seven files, plus every `language
sql` body and 24 SQL fragments lifted out of the plpgsql ones, all parsing; the checker re-proved
on this task's own SQL by breaking the recheck's parentheses, its conflict clause, file 7's
column list and its composite key, each of which it caught). Two things it demonstrably cannot
see, found by mutation and therefore worth writing down: a FROM subquery missing its alias, and
`p_exclude_id = arrived.id` written with a bare `=` instead of `=>` — both parse and both fail
at parse analysis on the server, so both are pinned by name in `syncRpcParity.test.ts` instead.

All six files ran clean on the owner's project (2026-09-02 to 09-04). What that established
beyond "the grammar is valid" — each of these was explicitly unprovable from here:

- **The whole of §7's protocol, end to end.** Two dives logged with no account were adopted on
  sign-in and pushed; a third went up on the debounce; sign-out pushed, counted what was still
  owed, found nothing and erased the device; signing back in pulled all three home. The ISO
  timestamp spelling, the server clock, the dirty flags and the watermark all held.
- **`delete_account` may delete from `auth.users`** — the privilege question §8's App Store
  requirement rests on, and the one thing here that could have needed a different mechanism.
- **The `extensions` schema resolves** under an empty `search_path`: `similarity`, `st_dwithin`
  and `unaccent` all reachable, which is what every function in files 4 and 6 depends on.
- **The folded trigram index is used**, confirmed by `explain analyze` rather than assumed —
  the one failure in M2j with no error attached, since an unused index returns correct answers
  by scanning every row.
- **`name_fold` folds both sides to a score of 1** for `Divoká Šárka` against `Divoka Sarka`,
  which scored below the 0.3 floor and returned nothing before.

**The second run, 2026-09-11 (M3o and M3p).** Section 0's `alter table … add column import_device`
— the one statement no file here can carry, because `create table if not exists` does not alter a
table that already exists — then files 2, 3, 7 and 4, pasted as a single script so a failure
anywhere left nothing half-applied. What that established, none of it provable from this
repository:

- **`push_changes` really does write `import_device`.** This is the load-bearing one, and it is
  proven by the absence of an error rather than by a value: the column is enumerated in three
  places in file 4, a push is one transaction, and `sync_reject_unknown_keys` raises `42703` on a
  key the server does not have. Three dives adopted on sign-in came back with their dirty flags
  cleared, so the server accepted every column they carried.
- **`dive_samples` is a synced table like any other** — it exists, its RLS insert policy admits
  the owner, and both halves of §7's protocol carry it.
- **A profile survives `jsonb` and comes back a profile.** A device holding two imported dives
  pushed, then signed out (which erases it) and signed back in. Both series returned identical to
  the byte, 222 and 249 samples, `null` pressures intact — compared as canonical JSON, so a
  re-serialised number could not have hidden a difference. The M3o entry in DESIGN.md §10 records
  that specifying this column as `text` would have emptied it silently on the first push; this is
  the other half of that entry, which is that `jsonb` does not.
- **`import_device` round-trips**, with `import_source` and `import_id` beside it, so a
  re-import still dedupes against a dive that has been to the server and back.
- The same sign-in pulled 17 dives down, six of them tombstones, which is §7 declining to filter
  a tombstone out of a pull.

**What that run did not establish, and the distinction matters: file 7's recheck has still never
fired.** It runs only when a site the server has not held before *arrives* in a push, and none
did. A missing table there is swallowed by the recheck's own `exception` block into a server-log
warning, so a push succeeding is not evidence about it either way. Push a new site to settle it.

All seven files have been through **libpg_query** — the real PostgreSQL grammar — including
the plpgsql bodies and every SQL fragment inside them, and all six parse. Re-run for M2j, with
the checker itself checked: a broken `name_fold` body, a broken `search_centers` CTE and a
broken index expression were each introduced deliberately and each was caught. That was run from a
scratchpad and adds no dependency to this repository, so it is not part of `npm test`; it also
proves nothing beyond grammar. It cannot see a column that does not exist, a table that does
not exist, a latitude handed to `ST_MakePoint` where a longitude belongs, or a
`delete from public.dive_sites` in the one function that must never contain one — which is the
list the two RPC parity checks exist to cover.

Four things in file 6 are unprovable from here in particular and are marked where they occur:
the privilege on `auth.users` above; whether `extensions.st_dwithin` resolves its own `&&`
operator under an empty `search_path` (PostGIS 3 qualifies it internally, so it should — if it
raises `operator does not exist`, the fix is `set search_path = extensions` on the three
functions that call it); whether the planner really uses the folded trigram indexes, which is
a claim about SQL-function inlining rather than about this text and is settled by one `explain`
(M2j; the fallback if it does not is that searches are correct and slow, not wrong); and that
the `%` operator's cut-off is the session GUC
`pg_trgm.similarity_threshold`, which `public.name_match_floor()` is written to equal. If that
GUC is ever raised on this project, both search functions quietly return less, and the remedy
is `alter role authenticated set pg_trgm.similarity_threshold = 0.3;`.

**The third run, 2026-11-29 (#31 and #39).** #31's `alter table` lines, #39's `drop column`, file 6
and file 4, pasted by the owner as one transaction, after the throwaway run that
[Applying #39](#applying-39-to-a-project-that-already-has-files-17) describes. What it has not
established yet: a push and a pull from a build with #39 in it, and file 7's recheck firing on
the project — the first new site that arrives near another one settles the second.

**Before it, #31's SQL had run twice** on a throwaway Postgres 16 +
PostGIS 3.4 with a small stand-in for Supabase's `auth` schema and roles (2026-11-17): first with
the files as they were before a site's `entry` became a set, then again after the set and
`altitude_m`. Each time as a fresh project, re-applied over itself, and by the upgrade path in
[Applying #31](#applying-31-to-a-project-that-already-has-files-17) from the files as they were
before #31; every step passed, with no defects. File 6 then changed — `best_alt_name` and
`similar_sites`' `matched_name` — and a third run on the same kind of throwaway (Postgres 16.4 +
PostGIS 3.4.3, 2026-11-17) covered it, as a fresh project and by the owner's upgrade path, again
with no defects: `matched_name` names the other name a match came through and is null when the
match came through the site's own name or tied; `best_alt_name` trims and returns the first-listed
name on a tie; the arrival recheck still writes suspicions with no warning; and on 20,008
synthetic sites `similar_sites` still plans as a BitmapOr over the three trigram arms, at the
same speed as before. A fourth run, after the review made `similar_sites`' filter read its three
scores from `scores` instead of writing them out again, repeated the third on a fresh container:
every result identical to it (the same rows, the same `matched_name`s), the same BitmapOr plans
with no sequential scan of `dive_sites`, and the same timings. None of the four runs was on the
project itself. That settled two things this list
used to call unprovable:

- **pg_trgm takes up the cut-off `set_config` gives it.** `search_sites` and `similar_sites` set
  `pg_trgm.word_similarity_threshold` from the floor as they run, and in a session where pg_trgm
  had not loaded yet the setting read 0.3 inside the call and its default of 0.6 after it. It
  matters: a query scoring 0.571 by word similarity against an other name (`stoen gate` against
  *Stone Gate*) is found only because of it. Were a project ever to behave otherwise, the remedy
  is the same shape as the one above:
  `alter role authenticated set pg_trgm.word_similarity_threshold = 0.3;`.
- **The planner uses the indexes for other names.** Over 20,000 synthetic sites, with
  `auto_explain` showing the plans inside the plpgsql bodies, `search_sites` ran as a `BitmapOr`
  over the name and other-names trigram indexes, and `similar_sites` as a `BitmapOr` over all
  three arms — the third, a site's name against each proposed other name (`% any`), included.

What a throwaway cannot settle, and still stands:

- **What the push recheck costs once the catalogue is big.** `push_changes` asks `similar_sites`
  once per arriving site, all inside the one push — cheap at today's size, unmeasured at the size
  an OpenStreetMap import would make it, and largest for a push that carries many new sites at
  once, as a guest's first sign-in can. (On the throwaway's 20,000 sites, under emulation, one
  `similar_sites` call with an other name took about 140 ms: a figure about that machine, not
  the project.) If a `statement_timeout` cuts the push short, Postgres raises `query_canceled`,
  which the recheck's `when others` does **not** catch, so the whole push fails rather than the
  recheck alone being skipped. **Measured on the project on 2026-12-06** (#114), with 3,735 sites
  in the catalogue and each push rolled back: 50 arriving sites took 1.1 s, 100 took 3.4 s and
  200 took 10.7 s, past the 8 s a signed-in call may take. Since #114 a push carries at most 50
  sites a call (DESIGN.md §7.1).
- **That the project behaves as the throwaway did.** Anything that is Supabase's rather than
  Postgres's — its own `auth` schema and roles, settings made on the project — is proven only by
  applying the files there.

**The fourth and fifth runs, 2026-11-30 (#44) and 2026-12-01 (#63).** [Applying #44](#applying-44-to-a-project-that-already-has-files-17)
and [Applying #63](#applying-63-to-a-project-that-already-has-files-17), each pasted by the owner
after its PR merged.

**The sixth run, 2026-12-01 (#59).** [Applying #59](#applying-59-to-a-project-that-already-has-files-17),
pasted by the owner before its PR merged, then checked in the same editor: both triggers
(`dive_sites_text_caps`, `dive_centers_text_caps`) exist, and `cap_text_set('["ab", 12, null]', 10, 1)`
answers `["a", "1"]`. `has_function_privilege('anon', 'public.cap_text_set(jsonb,integer,integer)',
'execute')` answered **true**: the project's default privileges grant `anon` EXECUTE by name, as
#60 suspected, so `revoke … from public` does not take it away. That is the first answer to #60's
check on the project itself.

**The seventh run, 2026-12-01 (#58).** [Applying #58](#applying-58-to-a-project-that-already-has-files-17),
pasted by the owner before its PR merged: the `gear_items` table, its index and policies, `dives.gear` in
place of `dives.equipment`, and file 4. From here a build from before #58 does not sync; the build that has
#58 follows the merge.

**The eighth run, 2026-12-01 (#91).** [Applying #91](#applying-91-to-a-project-that-already-has-files-18),
pasted by the owner before its PR merged, as one script expanded from the block: file 2 (creating
`dive_regions`), the four `dive_sites` columns, files 3, 9, 8 and 4. A build from before #91 keeps syncing
after it; the build that has #91 follows the merge, and its first pull is a full one (device migration 0014).

**The ninth run, 2026-12-02 (#28).** [Applying #28](#applying-28-to-a-project-that-already-has-files-19),
pasted by the owner before its PR merged, as one script: file 3's nine guest statements, file 4 and file 6.
Checked in the same editor: `has_function_privilege('anon', 'public.pull_catalogue(timestamptz)', 'execute')`
**true**, `has_table_privilege('anon', 'public.dive_sites', 'select')` **true**, the same for `insert`
**false**, and three `*_select_guest` policies. From here a build from before #28 must not be used signed out
(see the section); the build that has #28 follows the merge.

**The tenth run, 2026-12-02 (#76).** [Applying #76](#applying-76-to-a-project-that-already-has-files-19),
pasted by the owner: the six server-only columns of file 9's facts and review notes. The project was also
[marked as a test project](#marking-a-project-as-a-test-project). The first import of the catalogue
followed the same day.

**The eleventh run, 2026-12-02 (#76).**
[Applying #76's paged pulls](#applying-76s-paged-pulls-to-a-project-that-already-has-files-19), pasted by
the owner. Checked over HTTPS with the public key, as a guest: 17 pages brought 8,000 rows, each once; the
next pull brought none; a call without `page_size` still brought all 8,000; a position of nothing readable
and a page of no rows were refused with `22P02` and `22023`. Then in a simulator, as a guest and signed in
(DESIGN.md §10).

**The twelfth run, 2026-12-06 (#93).** [Applying #93](#applying-93-to-a-project-that-already-has-files-19),
pasted by the owner, then the import run: the researched texts, their sources and the marks for the places.

**The thirteenth run, 2026-12-07 (#54).** [Applying #54](#applying-54-to-a-project-that-already-has-files-19),
all five blocks pasted by the owner, block 4 before block 5. The checks answered as the section says: after
block 4, `existing` beside every `active`, `merged` and `hidden` place; after block 5, **6, true, true, true,
false, false**. No place was taken off the list in block 4.

**The fourteenth run, 2026-12-09 (#55).** [Applying #55](#applying-55-to-a-project-that-already-has-files-110),
pasted by the owner after its PR merged: files 11, 4, 6 and 10 in one transaction. All four checks answered as
the section says.

**The fifteenth run, 2026-12-10 (#60).** [Applying #60](#applying-60-to-a-project-that-already-has-files-111),
pasted by the owner before its PR merged, as one script built from the PR's files. The check ran before and
after it. Before, the first column named the fourteen, the seven #60 is about and `rls_auto_enable`, and the
third answered **16**. After, it named the fourteen and `rls_auto_enable`, the second the sixteen, and the
third answered **18**: as the section says, `rls_auto_enable` aside (it explains why). From here `anon` holds
EXECUTE on no function of these files that is not a guest's.

**The sixteenth run, 2026-12-10 (#57).** [Applying #57](#applying-57-to-a-project-that-already-has-files-111),
pasted by the owner before its PR merged, as one script built from the PR's files: the `alter`, then files 11,
6, 10 and 12 in one transaction. Before it he switched on `pg_cron` and `pg_net` and set up Vault in the
dashboard. All five checks answered as the section says — the first **true, true, false**, the second both keys,
the third the summary's job, the fourth **false, false, false**, and *Exposed schemas* lists `public` and
`graphql_public` alone. Then the word list from his private repository, pasted whole.

**The seventeenth run, 2026-12-12 (#56).** [Applying #56](#applying-56-to-a-project-that-already-has-files-112),
pasted by the owner before its PR merged, as one script built from the PR's files: files 12 and 13 in one
transaction, then the line that makes him the admin. The checks answered as the section says: **1** admin, the
23 `admin_*` names with no guest call, and **null** for the summary's last line. Null means nothing waited, so
the summary had no text, and that check could not show the new line.

**The eighteenth run, 2026-12-12 (#56).** File 13 pasted again whole by the owner before its PR merged, after
the walk-through's additions ([Applying #56](#applying-56-to-a-project-that-already-has-files-112), *File 13 can
be pasted again whole*). It replaced `admin_search_places` and `admin_diver`, the same signatures. The check
that both functions are the new ones (`admin_search_places`' body names `created_at`, `admin_diver`'s names
`edits_total`) answered **true** for both.

**The nineteenth run, 2026-12-12 (#56).** File 13 pasted again whole by the owner before its PR merged, after
the code review ([Applying #56](#applying-56-to-a-project-that-already-has-files-112), *File 13 can be pasted
again whole*). It replaced `admin_divers`, the same signature, so that *Contributed* leaves deleted places out.
The check that the function is the new one (its body counts shared places only where `deleted_at is null`)
answered **true**.

**The twentieth run, 2026-12-13 (#14).** [Applying #14](#applying-14-to-a-project-that-already-has-files-113),
pasted by the owner before its PR merged: files 12 and 14 in one transaction, with the section's other steps
around it. The checks answered as the section says.

**#176's template, 2026-12-13.** Not a numbered run, because it is no SQL:
[Applying #176](#applying-176-to-a-project-that-already-has-14s-mails)'s *Magic link* template, pasted by the
owner after its PR merged, with the switch for the current password off. A reset on ponor.app then worked for him.

**The twenty-first run, 2026-12-15 (#144).** [Applying #144](#applying-144-to-a-project-that-already-has-files-114),
pasted by the owner before its PR merged: the `alter` and file 4 in one transaction, built from the PR's
branch. The check answered as the section says: **boolean, NO, false, 0**.

**The twenty-second run, 2026-12-18 (#194).** [Applying #194](#applying-194-to-a-project-that-already-has-files-114),
pasted by the owner before its PR merged: file 4 in one transaction, built from the PR's branch. The check
answered as the section says: **true, true, false**.

**The twenty-third run, 2026-12-22 (#147).** [Applying #147](#applying-147-to-a-project-that-already-has-files-114),
pasted by the owner before its PR merged: the `alter`s, `name_flags` and files 15, 10, 12 and 13 in one
transaction, built from the PR's branch. The check answered as the section then said: **0, true, true, true,
true, false**.

**The twenty-fourth run, 2026-12-22 (#147).** File 15 alone, in a transaction of its own, pasted by the owner
before the PR merged: its second review gave two of the admin's functions the words he was shown. The check, by
then with its seventh answer, said as the section says: **0, true, true, true, true, false, true**.

**The twenty-fifth run, 2026-12-29 (#229).** [Applying #229](#applying-229-to-a-project-that-already-has-files-115),
done by the owner after its PR merged and the app stood at `/app`: the templates, the Site URL and the Redirect
URLs in the dashboard, and file 12 alone in a transaction of its own. The check answered as the section says:
**true**. A reset asked for in Czech at ponor.app then came in Czech, and its link came back to `/app`.

**The twenty-sixth run, 2026-12-29 (#181).** [Applying #181](#applying-181-to-a-project-that-already-has-files-115),
pasted by the owner before its PR was opened: file 16 in one transaction, built from the PR's branch. The check
answered as the section says: **5, 0**.

**The twenty-seventh run, 2026-12-31 (#196).** [Applying #196](#applying-196-to-a-project-that-already-has-files-116),
pasted by the owner before its PR merged: the `alter` and files 8, 10 and 17 in one transaction, built from the
PR's branch. The check answered as the section says: **'[]'::jsonb, true, true, true**.

**The twenty-eighth run, 2026-12-31 (#181).** [Applying #181b](#applying-181b-to-a-project-that-already-has-files-117),
pasted by the owner before its PR was opened: file 16 in one transaction, built from the PR's branch. The check
answered as the section says: **true, true, true, true**.

**The twenty-ninth run, 2027-01-02 (#267).** [Applying #267](#applying-267-to-a-project-that-already-has-files-117),
pasted by the owner; the loader wrote the first pictures after it.

**The thirtieth run, 2027-01-02 (#274).** [Applying #274](#applying-274-to-a-project-that-already-has-files-119),
pasted by the owner before its PR merged: file 16 in one transaction, built from the PR's branch. The check answered
as the section says: **true**.

**The thirty-first run, 2027-01-02 (#43).** [Applying #43](#applying-43-to-a-project-that-already-has-files-118),
pasted by the owner after its PR merged: the `alter`s and files 4, 10 and 19 in one transaction, built from `main`.
The check answered as the section says: **6, true, true, true, true, false**.

**The thirty-second run, 2027-01-02 (#43).** [Applying #43b](#applying-43b-to-a-project-that-already-has-files-119),
pasted by the owner after its PR merged: the two `alter`s and files 12, 13, 19 and 20 in one transaction, built from
`main`. The check answered as the section says: **true, true, true, true, true**.

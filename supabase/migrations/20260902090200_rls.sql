-- Ponor · M2a · 3 of 3 — Row-Level Security
--
-- DESIGN.md §5 does not call RLS a feature; it calls it *the security model*: "dives are
-- readable and writable only by their owner; sites and centers are readable by everyone",
-- and §8 repeats "RLS on every table". So this file is written out explicitly rather than
-- left to a project-creation toggle nobody can read back from here — whatever was picked
-- in the dashboard, running this makes the SQL the authority.
--
-- Every statement is safe to re-run: `enable row level security` is idempotent, and each
-- policy is dropped by name before it is created.
--
-- Four decisions are taken here rather than assumed, each with its reasoning:
--
-- 1. AN ANONYMOUS READER SEES THE CATALOGUE AND NOTHING ELSE (#28). `anon` — the role the
--    publishable key authenticates as, and that key ships inside a downloadable app — has
--    every privilege revoked on every table, and is granted back exactly one thing: SELECT on
--    the community catalogue (`dive_sites`, `dive_centers`, `dive_regions`), each through a
--    policy of its own, `<table>_select_guest`. Nothing else: no insert, no update, no private
--    table, no review queue.
--    M2a read §5's "readable by everyone" as every *user* rather than every *stranger*, and
--    revoked `anon` everywhere on the asymmetry that opening later is two statements while
--    closing after a scrape is impossible. #28 reversed it for the catalogue (the owner's
--    call, 2026-12-01): a guest — someone trying the app without an account — sees the
--    community's sites and centres, read-only, because an empty site picker is what a
--    stranger would otherwise meet, and the wall was thin anyway: sign-up is free, and every
--    signed-in diver already reads all of it. Accepted with it: anyone holding the publishable
--    key reads these three tables directly through REST, `created_by` (an opaque account id
--    per place) included — what any free account reads today.
--    The guest policies are separate from the signed-in ones on purpose: #54 gives the two
--    roles different rules (a place in review is its creator's alone, and a guest is nobody's
--    creator), and one policy per role is where that difference lives. Since #54 a guest reads
--    a place once it is public (`approved_at` set), and every region.

-- 2. A CREATOR MAY EDIT THE SITE THEY CREATED UNTIL IT IS PUBLIC; NOBODY ELSE MAY. §5 said "the
--    creator and the admin edit its facts, everyone else taps *suggest a correction*", and
--    `suggest_site_edit` (file 6) is what the everyone-else half routes through, landing a
--    suggestion in `public.site_edits` (file 5) rather than an UPDATE. #54 narrowed the first
--    half: once a place is public the creator suggests too, and only the admin edits it.
--
-- 3. NOTHING IS EVER HARD-DELETED, AND THAT IS ENFORCED TWICE. §5 says community rows are
--    never hard-deleted and §7 says deletion propagates as a tombstone, so `deleted_at`
--    is an UPDATE and DELETE has no legitimate client caller anywhere in this schema.
--    There is therefore no `for delete` policy on any table (RLS denies what no policy
--    permits) *and* the DELETE privilege is revoked from both client roles. Two
--    independent guards, because this one is unrecoverable when it fails.
--
-- 4. A SIGNED-IN DIVER WRITES ONLY THE COLUMNS THE PUSH WRITES (#93). `push_changes` (file 4)
--    runs as the caller, so `authenticated` must hold INSERT and UPDATE on what it writes — and on
--    the two community tables those are granted column by column, exactly the push's two lists,
--    not on the whole table. A table-level grant let a creator write their own place's
--    server-authored columns straight through REST, around the push that leaves them alone:
--    `source`, `pictures`, `research`, `notice`, `region_id`, `status` and `merged_into`. Those are the
--    import's and the admin's, who write as the owner and need no grant. Postgres refuses a
--    client statement naming any other column (42501). A column added to either of the push's
--    lists needs its grant here too, and src/db/syncRpcParity.test.ts fails until it has one —
--    and in the issue's *Applying* paste, ahead of file 4, or every diver's push fails (42501).
--
-- RLS is deliberately NOT forced (`force row level security`). §5 makes Supabase Studio
-- the v1 admin, and Studio connects as the table owner, which bypasses RLS — that is the
-- admin model. It is why the merge queue needs no `is_admin` column and no admin policy:
-- setting `status = 'merged'` is something a human does in Studio, not something the app
-- can be tricked into.

-- ─── profiles — one row, the diver's own ─────────────────────────────────────────────
-- Read, create and edit your own profile. `id` IS the auth user id, so the check is the
-- identity itself. No delete: an account is removed by §5's `delete_account` RPC (file 6),
-- which is `security definer` and deletes one row from `auth.users` — this table then goes
-- by the cascade below, not by a client DELETE.

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ─── dives — private, §5's "only by their owner" ─────────────────────────────────────
-- The `with check` on UPDATE is not redundant with the `using`: `using` decides which
-- rows you may touch, `with check` decides what they may become, and without it a diver
-- could hand one of their dives to another `user_id` — writing into an account whose
-- owner never consented and cannot see it arrive.

alter table public.dives enable row level security;
revoke all on table public.dives from anon, authenticated;
grant select, insert, update on table public.dives to authenticated;

drop policy if exists dives_select_own on public.dives;
create policy dives_select_own on public.dives
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists dives_insert_own on public.dives;
create policy dives_insert_own on public.dives
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists dives_update_own on public.dives;
create policy dives_update_own on public.dives
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── certifications — private, identical model to dives ──────────────────────────────

alter table public.certifications enable row level security;
revoke all on table public.certifications from anon, authenticated;
grant select, insert, update on table public.certifications to authenticated;

drop policy if exists certifications_select_own on public.certifications;
create policy certifications_select_own on public.certifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists certifications_insert_own on public.certifications;
create policy certifications_insert_own on public.certifications
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists certifications_update_own on public.certifications;
create policy certifications_update_own on public.certifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── gear_items — private, identical model to dives (#58) ───────────────────────────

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

-- ─── dive_samples — private, identical model to dives ────────────────────────────────

alter table public.dive_samples enable row level security;
revoke all on table public.dive_samples from anon, authenticated;
grant select, insert, update on table public.dive_samples to authenticated;

drop policy if exists dive_samples_select_own on public.dive_samples;
create policy dive_samples_select_own on public.dive_samples
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists dive_samples_insert_own on public.dive_samples;
create policy dive_samples_insert_own on public.dive_samples
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists dive_samples_update_own on public.dive_samples;
create policy dive_samples_update_own on public.dive_samples
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── dive_sites — community ──────────────────────────────────────────────────────────
-- SELECT: a place that has never been public is its creator's alone (#54) — in review
-- (`pending`), kept to themselves or turned down (`private`). Once it is public (`approved_at`
-- set) every signed-in reader sees it, and goes on seeing it when it is later `merged`,
-- `hidden` or tombstoned: §7's pull has to deliver a merge and a deletion for the client to act
-- on, and a policy that hid them would leave every device holding the row forever. That is why
-- the rule reads `approved_at` and not `status`. Which of those rows a diver is *shown* is the
-- client's question, not the database's. `push_changes`, `pull_changes`, `pull_catalogue` and the
-- searches run as the caller and follow this; `site_details` (file 9) and `sync_hidden_place_ids`
-- (file 10, which tells the push what it hides) run as their owner and ask it themselves.
--
-- INSERT is open to any signed-in user (§5) but pins `created_by` to the inserter, so
-- nobody can file a site under someone else's name — which matters because that column
-- is what the UPDATE policy trusts.
--
-- INSERT and UPDATE reach only the columns `push_changes` writes (decision 4): its insert list,
-- `created_by` and the three stamps included, and its `do update set` list, which leaves out what
-- a row is born with and keeps (`id`, `created_at`, `created_by`). File 8's caps trigger assigns
-- `new.research`, `new.notice` and `new.source` on every write, the diver's push included, and
-- needs no grant on them: Postgres checks the columns a statement names, not what a BEFORE trigger
-- assigns. The same holds for file 10's review trigger and the review columns it stamps.
--
-- `status` is granted since #54 because the push carries the creator's wish in it (keep the place to
-- me, or share it). What is stored is file 10's trigger's answer, on this grant's every write, the
-- push's and a direct one through REST alike, so the grant cannot make a place public.

alter table public.dive_sites enable row level security;
revoke all on table public.dive_sites from anon, authenticated;
grant select on table public.dive_sites to authenticated;
grant
  insert (id, name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          status, created_by, created_at, updated_at, deleted_at),
  update (name, country, location, salinity, water_body, entry, max_depth_m, altitude_m,
          site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year, min_depth_m,
          status, updated_at, deleted_at)
  on table public.dive_sites to authenticated;

drop policy if exists dive_sites_select_signed_in on public.dive_sites;
create policy dive_sites_select_signed_in on public.dive_sites
  for select to authenticated
  using (approved_at is not null or created_by = (select auth.uid()));

-- A guest reads it too (#28) — SELECT only, through a policy of its own (decision 1 above): every
-- place that has been public, for the reason above. A guest's download (`pull_catalogue`, file 4)
-- has to deliver a merge and a deletion as much as a signed-in pull does, or a guest's dive would
-- keep pointing at a duplicate an admin merged away. A guest is nobody's creator, and a guest's
-- own places stay on the phone until the first sign-in pushes them (#54).
grant select on table public.dive_sites to anon;

drop policy if exists dive_sites_select_guest on public.dive_sites;
create policy dive_sites_select_guest on public.dive_sites
  for select to anon
  using (approved_at is not null);

drop policy if exists dive_sites_insert_own on public.dive_sites;
create policy dive_sites_insert_own on public.dive_sites
  for insert to authenticated
  with check (created_by = (select auth.uid()));

-- UPDATE: the creator, while the place is theirs alone (#54) — never public, and `pending` or
-- `private`. A public place is locked, for its creator too and after they are trusted: a
-- correction to it is a suggestion like anyone's, and only the admin, who writes as the owner,
-- changes it. A `merged` or `hidden` place is the admin's whether or not it was ever public.
-- The `with check` half stops a creator handing their site to somebody else — or, more
-- usefully, stops them clearing `created_by` to null and locking themselves out.
drop policy if exists dive_sites_update_creator on public.dive_sites;
create policy dive_sites_update_creator on public.dive_sites
  for update to authenticated
  using (created_by = (select auth.uid()) and approved_at is null and status in ('pending', 'private'))
  with check (created_by = (select auth.uid()));

-- ─── dive_centers — community, identical model to dive_sites ─────────────────────────
-- Column grants too, the push's two lists for centres, so `source`, `site_ids`, `merged_into` and the review
-- columns stay the import's and the admin's (decision 4), and `status` is file 10's trigger's.

alter table public.dive_centers enable row level security;
revoke all on table public.dive_centers from anon, authenticated;
grant select on table public.dive_centers to authenticated;
grant
  insert (id, name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, status, created_by, created_at, updated_at, deleted_at),
  update (name, country, location, website, address, phone, email, opening_hours, services,
          agencies, description, status, updated_at, deleted_at)
  on table public.dive_centers to authenticated;

drop policy if exists dive_centers_select_signed_in on public.dive_centers;
create policy dive_centers_select_signed_in on public.dive_centers
  for select to authenticated
  using (approved_at is not null or created_by = (select auth.uid()));

-- A guest reads it too (#28) — SELECT only, through a policy of its own (decision 1 above), and
-- a centre once it has been public, as a site (#54).
grant select on table public.dive_centers to anon;

drop policy if exists dive_centers_select_guest on public.dive_centers;
create policy dive_centers_select_guest on public.dive_centers
  for select to anon
  using (approved_at is not null);

drop policy if exists dive_centers_insert_own on public.dive_centers;
create policy dive_centers_insert_own on public.dive_centers
  for insert to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists dive_centers_update_creator on public.dive_centers;
create policy dive_centers_update_creator on public.dive_centers
  for update to authenticated
  using (created_by = (select auth.uid()) and approved_at is null and status in ('pending', 'private'))
  with check (created_by = (select auth.uid()));

-- ─── dive_regions — community, read-only to every client (#91) ───────────────────────
--
-- Every signed-in diver reads the whole list, as they read the catalogue, through `pull_changes`.
-- No client writes it — the research import and the admin do, as the owner — so `select` is the
-- only grant and there is no insert or update policy. A guest reads it with the catalogue (#28),
-- because a site's region is part of what a guest is shown.

alter table public.dive_regions enable row level security;
revoke all on table public.dive_regions from anon, authenticated;
grant select on table public.dive_regions to authenticated;

drop policy if exists dive_regions_select_signed_in on public.dive_regions;
create policy dive_regions_select_signed_in on public.dive_regions
  for select to authenticated
  using (true);

-- A guest reads it too (#28) — SELECT only, through a policy of its own (decision 1 above).
grant select on table public.dive_regions to anon;

drop policy if exists dive_regions_select_guest on public.dive_regions;
create policy dive_regions_select_guest on public.dive_regions
  for select to anon
  using (true);

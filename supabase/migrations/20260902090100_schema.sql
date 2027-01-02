-- Ponor · M2a · 2 of 3 — the tables of DESIGN.md §6 (dive_samples added by the dive-import task,
-- gear_items by #58)
--
-- §6 opens with "the same schema lives in SQLite (Drizzle) and Postgres". That sentence
-- is a claim about two hand-maintained files, which is §4.1's defining defect waiting to
-- happen, so it is checked: `src/db/schemaParity.test.ts` reads THIS FILE and
-- `src/db/schema.ts` and fails on drift in either direction. If you add a column below,
-- add it there too or that test goes red — which is the entire point of it.
--
-- Everything here is `create ... if not exists`, so the file is safe to re-run. Note the
-- flip side, stated because a half-applied schema is a bad first experience with a
-- database nobody can inspect from a laptop: `if not exists` does NOT alter a table that
-- already exists. Editing this file after applying it changes nothing on re-run — on a
-- throwaway project drop the tables and start over, on a real one write a new migration.
--
-- The one line below that depends on the session `search_path` is the GiST index on
-- `dive_sites.location`: its default operator class lives in `extensions`. The `set` on
-- the next line covers it, and Supabase's roles already point there anyway. The PostGIS
-- and pg_trgm names used in column and index definitions are schema-qualified outright,
-- so they do not depend on it at all.

set search_path = public, extensions;

-- ─────────────────────────────────────────────────────────────────────────────────────
-- Conventions that hold for every table below, each of them a rule from §6 rather than
-- a house style:
--
-- IDS ARE CLIENT-GENERATED UUIDv7 (§6), because offline creation must never need
-- re-mapping. So: `uuid` columns with `default gen_random_uuid()` as a *fallback* for a
-- row inserted server-side, and nothing anywhere that overwrites an id the client chose.
-- There is no serial, no identity and no id-rewriting trigger in this schema, and the
-- parity test asserts that rather than trusting this paragraph.
--
-- EVERY COLUMN IS NULLABLE except the ones §6 exempts — a diver who surfaces knowing
-- only that they dived today must still be able to save (§1). The exceptions are
-- `id`, `user_id`, `date`, the two timestamps, and the columns whose empty value already
-- means "not recorded": `tanks`, #58's `gear` and #63's `features` (`'[]'`, §6's stated one exception),
-- `series`, and #31's catalogue sets `site_types`, `alt_names`, `services` and `agencies`
-- (`'[]'` likewise), `dives.status` (`'logged'`), and the community
-- `status` (`'active'`). Each of those mirrors a NOT NULL that `src/db/schema.ts` already
-- has, which is what "the same schema" means.
--
-- CALENDAR DATES AND CLOCK TIMES ARE `text`, NOT `date`/`time`, and this is the one
-- place the Postgres column type is chosen against the obvious answer. Two reasons, both
-- load-bearing. (1) `domain/datetime.ts` is the single owner of a `YYYY-MM-DD` /`HH:MM`
-- string and its write boundary deliberately "canonicalises what it can and stores the
-- rest unchanged", because §1 says logging a dive is never blocked — so a device really
-- can hold `date = 'sometime in June'`, and §7 pushes rows in transactional calls, so
-- a `date` column would reject that row, fail its call and stop the diver's push there,
-- permanently. (2) `time` would round-trip `'09:30'` back as `'09:30:00'`, a different
-- string than the one the client wrote, silently changing the stored shape of every
-- timed dive that has been through the server.
--
-- TIMESTAMPS ARE `timestamptz`, and the asymmetry with the line above is deliberate.
-- `created_at`/`updated_at` are written by `new Date().toISOString()` alone (db/dives.ts
-- is the only writer), which cannot produce a malformed value the way a diver's typing
-- can — so the §1 argument does not reach them, and a real timestamp type is what lets
-- `push_changes` restamp with `now()` (§7) and §5's Studio usage views count dives per
-- week without casting. It leaves one obligation on the next task: PostgREST renders
-- `timestamptz` as `...+00:00` while the client writes `...Z`, and §7's client-side
-- "upsert by comparing updated_at" is a string comparison, so the RPCs must return these
-- columns in the client's own ISO-Z spelling.
--
-- CLOSED VOCABULARIES ARE PLAIN `text` WITH NO CHECK CONSTRAINT AND NO ENUM. §10 rules
-- that a value from a client this build does not know is "stored and flagged, not
-- rejected" — it is already how the app treats `entry`, `weather`, `rating` and the 0-3
-- scales, and §10 spells out the sync case it exists for. A Postgres enum makes that
-- impossible without a migration deployed *before* the client that sends the new value,
-- and a CHECK turns a widened scale from a newer build into a rejected push. The
-- vocabularies live in `src/domain/types.ts` and are enforced where a diver can see the
-- result, not here. This is the same ruling that already keeps `rating` and the
-- condition scales CHECK-free in SQLite.
-- ─────────────────────────────────────────────────────────────────────────────────────

-- One row per dive; private to its owner. Mirrors `dives` in src/db/schema.ts column for
-- column, plus `user_id`, which exists only here because a device has exactly one diver.
--
-- `site_id` and `center_id` carry NO foreign key, deliberately. §6 stores a `site_name`
-- snapshot beside each precisely so a reference that does not resolve costs nothing, and
-- §7 pushes a dive before the sites created offline, in a later call when a push goes up
-- in parts (#114) — an FK would let a missing or not-yet-inserted community row reject
-- the diver's own dive. It would also
-- make Postgres disagree with SQLite about what a valid row is, which is the drift the
-- parity test exists to catch.
--
-- No position of its own (issue #39, the owner's call of 2026-11-16): a dive's place is its
-- site, and `dive_sites.location` is where the position lives. `latitude`/`longitude` were
-- here until then; a project created before #39 drops them by the line in supabase/README.md.
--
-- There is deliberately no `dive_number`: numbers are computed from chronology plus the
-- `dives_before` offset (§2.5). Do not add one.
--
-- **What the dive gives others** (#43): `share` is `review`, `anonymous` or `nothing`, and null for a dive
-- nobody was asked about, which gives nothing; `review` is the words of its review, and `review_skips` the
-- facts the diver left out of it, by column name. The row itself stays private: file 19's trigger copies
-- what a review may say into `reviews`, and file 19's averages count the rest without naming anybody.
create table if not exists public.dives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'logged',
  date text not null,
  time_in text,
  manual_order integer,
  duration_min integer,
  title text,
  notes text,
  rating integer,
  site_id uuid,
  site_name text,
  center_id uuid,
  center_name text,
  entry text,
  salinity text,
  water_body text,
  max_depth_m double precision,
  avg_depth_m double precision,
  water_temp_c double precision,
  air_temp_c double precision,
  visibility text,
  visibility_m double precision,
  waves integer,
  current integer,
  surge integer,
  weather text,
  tanks jsonb not null default '[]'::jsonb,
  suit text,
  suit_thickness_mm double precision,
  gear jsonb not null default '[]'::jsonb,
  features jsonb not null default '[]'::jsonb,
  weights_kg double precision,
  weights_feel text,
  buddy text,
  guide text,
  course text,
  import_source text,
  import_id text,
  import_device text,
  share text,
  review text,
  review_skips jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- The curated list of dive regions (#91): *Bali*, *Red Sea*, *Istria*. Every phone pulls all of
-- it, for the *country · region* line on a place and the region filter, so it sits beside the
-- catalogue it describes and before `dive_sites`, whose `region_id` references it.
--
-- `name` is English, as the researched text is; `countries` are the codes `dive_sites.country`
-- holds, every country the region spans (a set, `'[]'` when unrecorded, as the catalogue's
-- sets are). The import and the admin write it and no phone does: `push_changes` does not take
-- it at all. **So nothing stamps `updated_at` here but its writer**: an edit made in Studio sets
-- `updated_at = now()` in the same update, or no phone ever pulls it (§6 gives the stamp to its
-- writer, never to a trigger). A region is retired with `deleted_at`, never deleted, once no place
-- points at it. No cap trigger here, unlike file 8's on `dive_sites`: its writers are the import and
-- the admin by hand, and a phone reads `countries` through `wordsOf` (DESIGN.md §10).
create table if not exists public.dive_regions (
  id uuid primary key default gen_random_uuid(),
  name text,
  countries jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Community dive sites. Server-authoritative, and the one place a dive site's position lives:
-- the PostGIS `location` §6 gives it (since #39 a dive keeps no pair of its own).
--
-- `status` is active·merged·hidden·pending·private (§6; #54 added the last two) and `merged_into` names the survivor: §5's whole
-- repair model is an admin setting those two, never a delete. Rows are never hard-deleted
-- here, so the self-reference is safe and worth having.
--
-- `entry` is a set — every way in the site offers, shore and boat both — where a dive's `entry`
-- is the one way it used and stays `text` (#31, §6). It keeps its singular name so every reader
-- and `suggest_site_edit`'s list keep their key (§10).
--
-- #91's four research columns (DESIGN.md §6): `region_id` (the curated region), `min_depth_m`
-- (the shallowest depth, pairing with `max_depth_m`), `research` (verified · unclear · null, not
-- researched yet) and `notice` (sensitive · prohibited · null). All nullable, words stored and never
-- checked (§10). **`region_id`, `research` and `notice` are written by the research import and the
-- admin, never by a phone**: `push_changes` leaves them out as it leaves out `merged_into`, and whoever
-- writes one stamps `updated_at = now()` in the same update so every phone pulls it.
--
-- #93's `source` (on this table and `dive_centers`): `osm` for a place imported from OpenStreetMap,
-- null for a diver's or the admin's own place. A word, never checked (§10). Like `region_id`, it is
-- the import's to write and never a phone's: `push_changes` leaves it out, and whoever writes it
-- stamps `updated_at = now()` in the same update so every phone pulls it.
--
-- `pictures` (#267) are the place's own pictures as its page draws them, a list of objects. File 18 renders it
-- from `site_pictures`, which stays on the server: like `source` it is never a phone's to write, and
-- `push_changes` leaves it out.
--
-- `created_by` is this table's ownership column — it is what RLS keys on, and what makes
-- "the creator edits its facts, everyone else suggests a correction" (§5) enforceable. It
-- defaults to `auth.uid()` so a client need not send it, and it is nullable on purpose:
-- `on delete set null` is what lets a site outlive the account that created it, which
-- §5's "history never breaks" requires and a NOT NULL column could not express.
create table if not exists public.dive_sites (
  id uuid primary key default gen_random_uuid(),
  name text,
  country text,
  location extensions.geography(Point, 4326),
  salinity text,
  water_body text,
  entry jsonb not null default '[]'::jsonb,
  max_depth_m double precision,
  altitude_m double precision,
  site_types jsonb not null default '[]'::jsonb,
  suitable_for text,
  alt_names jsonb not null default '[]'::jsonb,
  description text,
  wreck_name text,
  wreck_sunk_year integer,
  region_id uuid references public.dive_regions (id),
  min_depth_m double precision,
  research text,
  notice text,
  source text,
  pictures jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  status text not null default 'active',
  merged_into uuid references public.dive_sites (id),
  -- #54, server-authored: written only by the review functions (file 10) and the status trigger,
  -- never granted to a client role. `approved_via` is 'review' · 'trusted' · 'import' · 'existing',
  -- stored and never checked; `rejection_note` is the admin's words, shown to the creator alone.
  approved_at timestamptz,
  approved_via text,
  rejected_at timestamptz,
  rejection_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Community dive centers. Same model as sites, same ownership and merge rules.
--
-- `merged_into` is here although §6's field list for this table omits it: §5's community
-- paragraph covers "a site or center" in one sentence, and a `status` that can read
-- `merged` with nowhere to point is a state that cannot be repaired. Reported for §6.
--
-- `site_ids` (#196) are the sites the centre goes to, a set of `dive_sites` ids as `dives.gear` is one
-- of gear items. File 17 renders it from `center_site_links`, which stays on the server: like `source` it
-- is never a phone's to write, and `push_changes` leaves it out. No foreign key
-- holds a member, so whoever reads the set skips an id it does not know.
create table if not exists public.dive_centers (
  id uuid primary key default gen_random_uuid(),
  name text,
  country text,
  location extensions.geography(Point, 4326),
  website text,
  address text,
  phone text,
  email text,
  opening_hours text,
  services jsonb not null default '[]'::jsonb,
  agencies jsonb not null default '[]'::jsonb,
  site_ids jsonb not null default '[]'::jsonb,
  description text,
  source text,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  status text not null default 'active',
  merged_into uuid references public.dive_centers (id),
  -- #54, server-authored: written only by the review functions (file 10) and the status trigger,
  -- never granted to a client role. `approved_via` is 'review' · 'trusted' · 'import' · 'existing',
  -- stored and never checked; `rejection_note` is the admin's words, shown to the creator alone.
  approved_at timestamptz,
  approved_via text,
  rejected_at timestamptz,
  rejection_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- The certification wallet (§6), private. Manual entry — no agency exposes a public API.
-- Card photos join with v1.1 photos, so there is no path column here yet.
--
-- `issued_on`/`expires_on` are `text` for the reason the header block gives for
-- `dives.date`: every calendar date in this app is a `YYYY-MM-DD` string owned by
-- `domain/datetime.ts`, and one column type for all of them is one rule.
--
-- `never_expires` is *Doesn't expire* (#144), a value the diver sets, apart from an `expires_on`
-- nobody entered. Never true beside a date: `push_changes` (file 4) lets the date win.
--
-- No local counterpart exists yet — this table lands with M3's wallet screen. It is
-- created now because §6 specifies it and a table is cheap; the parity test knows it as
-- a Postgres-only table with that reason attached.
create table if not exists public.certifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  agency text,
  course text,
  card_number text,
  issued_on text,
  expires_on text,
  never_expires boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- The diver's own gear (#58), private: one row per thing they own, which a dive names by id in
-- its `gear` list. Mirrors `gear_items` in src/db/schema.ts column for column, plus `user_id`,
-- in certifications' shape above. Every column but the id, the owner and the stamps is nullable
-- (§6): an item may arrive from another device with any subset.
--
-- `type` is plain `text`, a word from `GEAR_TYPE_VALUES` (src/domain/types.ts) or one this build
-- does not know, under the header's no-enum, no-CHECK rule; the app draws an unknown one as
-- "other".
--
-- `retired_at` is a moment the device writes with its own clock, so `timestamptz`, as the header
-- block says of every timestamp. `sync_row` re-spells only the three sync stamps, because §7
-- compares those as strings; nothing compares this one, so a pulled value may read `+00:00`
-- where the device wrote `Z`, the same instant either way.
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

-- A dive's depth profile (import spec §3), private. One row per dive, and `id` IS the dive's
-- id — there is exactly one series per dive, so this is a 1:1 extension rather than a child
-- collection, with no join key and no unique index. Mirrors `dive_samples` in src/db/schema.ts
-- column for column, plus `user_id`, which every private table here carries for `dives.user_id`'s
-- own reason above: a device holds one diver's logbook, so ownership is the server's alone.
--
-- `series` is `jsonb`, the same as `tanks` and `gear` above and for the same reason: it is
-- the same JSON array of `[t, depth, temp, bar]` tuples the device decodes from its own column
-- of the same name (`seriesJson`, src/db/schema.ts), and `sync_row`'s generic `to_jsonb(row)` —
-- used for every synced table's push echo and every pull, this table included — hands a `jsonb`
-- column back as that same array, matching the device's decoded representation exactly. `text`
-- was tried first and does not: `to_jsonb` treats a `text` column as opaque and JSON-string-quotes
-- whatever it holds, so the device's own generic wire mapping would double-encode that string on
-- write, and the next read's `Array.isArray` guard would degrade it to `[]` — silently emptying a
-- dive's profile the moment it is first pushed. Nothing here queries into the array either way,
-- so `jsonb` costs nothing and `text` was simply wrong.
create table if not exists public.dive_samples (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  series jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- One row per account (§6). `id` IS the auth user's id rather than a separate key with a
-- `user_id` beside it: a profile is the user, and two ids would be two answers to the
-- same question. That is also why it carries no `default gen_random_uuid()` — an invented
-- id here would be a profile belonging to nobody.
--
-- `dives_before` is the offset §2.5's numbering starts from; the local `settings` table
-- holds the device's copy and syncs it here.
--
-- **Who the diver is to others** (#147): `username`, which every account has — file 15 makes one
-- up when the account is made, and only file 15's `set_username` changes it — and `display_name`,
-- a name the diver may give. The two checks hold the shapes §6 states; the username's uniqueness is
-- file 15's index, since it compares a fold. Whether a word on the admin's list is in either is not
-- here but in file 12's `name_flags`, which no client reads.
--
-- **What others are told** (#43): `share` is the diver's last choice of what a dive gives (`dives.share`),
-- null until they have made one, `shows_name` whether the name stands beside the username, and
-- `shows_dives` whether their page says how many dives they have. File 19's `set_sharing` writes them.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  dives_before integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  username text,
  share text,
  shows_name boolean not null default true,
  shows_dives boolean not null default true,
  constraint profiles_display_name_shape check (
    display_name is null
    or (char_length(display_name) between 1 and 30 and strpos(display_name, '@') = 0 and display_name = btrim(display_name))),
  constraint profiles_username_shape check (
    username is null or (char_length(username) between 3 and 20 and username ~ '^[a-z0-9]+([._][a-z0-9]+)*$'))
);

-- ─────────────────────────────────────────────────────────────────────────────────────
-- Indexes. Two jobs only, both named by DESIGN.md.
--
-- The `(owner, updated_at)` indexes are what makes §7's delta pull a range scan instead
-- of a table scan: `pull_changes(last_pulled_at)` asks each table for one user's rows
-- changed since a watermark, and that is exactly this key.
--
-- The GiST indexes are half of §5's "the map and the dedupe are features of the
-- database, not app code" — `search_sites` and `similar_sites` are file 6's RPCs, and
-- without these they would be sequential scans over the whole catalogue. The trigram
-- half of that sentence is in file 6 now; see the note beside the GiST pair below.
-- ─────────────────────────────────────────────────────────────────────────────────────

create index if not exists dives_user_id_updated_at_idx on public.dives (user_id, updated_at);
create index if not exists certifications_user_id_updated_at_idx on public.certifications (user_id, updated_at);
create index if not exists gear_items_user_id_updated_at_idx on public.gear_items (user_id, updated_at);
create index if not exists dive_samples_user_id_updated_at_idx on public.dive_samples (user_id, updated_at);

create index if not exists dive_sites_updated_at_idx on public.dive_sites (updated_at);
create index if not exists dive_centers_updated_at_idx on public.dive_centers (updated_at);
create index if not exists dive_regions_updated_at_idx on public.dive_regions (updated_at);

-- **The two trigram indexes are in file 6, not here, and that is a consequence of M2j
-- rather than a filing accident.** They index `public.name_fold(name)` — the accent fold
-- §10 requires — because an index over the raw name cannot serve a query that folds, and
-- a fold the query applies and the index does not is a sequential scan over the whole
-- catalogue. `name_fold` is a function, functions come after tables, and an index cannot
-- reference one that does not exist yet; so both moved to sit directly beneath it. File 6
-- also drops the raw-name indexes this file used to create, for a project that already
-- has them.

create index if not exists dive_sites_location_idx on public.dive_sites using gist (location);
create index if not exists dive_centers_location_idx on public.dive_centers using gist (location);

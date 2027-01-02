-- Ponor · M2b · 4 of 4 — the two sync RPCs of DESIGN.md §7
--
-- §7 is four sentences and a protocol. This file is the protocol:
--
--   push_changes(changes)          dirty rows go up in transactional calls, one per part of a
--                                  push (#114); RLS validates
--                                  ownership; the server stamps updated_at; canonical rows
--                                  come back and the client clears its flags.
--   pull_changes(last_pulled_at)   the user's changed rows plus the compact community
--                                  catalogue, with the next watermark from the SERVER clock.
--   pull_catalogue(last_pulled_at) the compact community catalogue alone, for a GUEST — a
--                                  phone with no account (#28) — under the same rules.
--   start_over()                   §7.4's start over on the server: every personal row of the
--                                  caller's becomes a tombstone (#194).
--
-- Both pulls answer in pages when asked for one (`page_size`, `page_after`, #76).
--
-- **None of this has ever been run against Postgres.** Nobody working in this repository has
-- credentials for the project and none will be added (supabase/README.md, "Keys"). What is
-- checked offline is the grammar (libpg_query) and the agreement between these functions and
-- the schema in file 2 (src/db/syncRpcParity.test.ts). Neither is a server.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- THE FIVE RULES THIS FILE EXISTS TO GET RIGHT. Every one of them fails SILENTLY — nothing
-- raises, a diver just quietly ends up with the wrong data on one of their devices.
--
-- 1. TIMESTAMPS GO OUT IN THE CLIENT'S OWN ISO-Z SPELLING. §7: "the client upserts by
--    comparing updated_at", and that comparison is a STRING comparison on a SQLite `text`
--    column written by `new Date().toISOString()`. PostgREST would render a `timestamptz` as
--    `2026-09-02 09:00:00+00`, which sorts differently from `2026-09-02T09:00:00.000Z` — so
--    last-write-wins would compare two spellings of one instant and the wrong device would
--    win. `public.iso_z` is the ONE place that spelling is written down, and
--    `public.sync_row` is the one place a row is rendered for the wire; every table in both
--    RPCs goes through them.
--
-- 2. created_at IS PRESERVED, NEVER REGENERATED (§6). §2.5 uses it as the ordering tier for
--    same-day dives with neither a time nor a hand-set order, so a push that restamps it
--    silently reorders a diver's day. It therefore appears in every INSERT column list (a
--    new row keeps the value the device wrote) and in NO `do update set` clause at all — the
--    first insert fixes it and no later push can move it.
--
-- 3. updated_at IS THE SERVER'S, ALWAYS (§6, §7). The client's value is advisory and never
--    survives: every insert and every update writes `v_now`, the transaction clock. There is
--    no trigger doing this — §6 gives the stamp to push_changes and a trigger would be a
--    second owner for one rule (§4.1), one this function could not override.
--
-- 4. TOMBSTONES ARE ROWS, NOT ABSENCES. A `deleted_at` row is something the other device has
--    to be TOLD about, so no query in this file filters on `deleted_at`. A `where deleted_at
--    is null` anywhere below would mean a delete on one device never reaches the other, and
--    would look exactly like "there was nothing to send".
--
-- 5. A PUSHED ROW CHANGES ONLY THE COLUMNS IT CARRIES (#91). A build from before a column was
--    added does not send it, and an upsert that sets every column it lists would store the
--    missing key as null — every old phone blanking the new column on every edit. So each
--    upsert's `incoming` set is the row the server HOLDS with the pushed keys laid over it
--    (`held || pushed`): a missing key carries the held value into `excluded`, and `do update
--    set col = excluded.col` writes it back unchanged. A key sent as `null` is still a key and
--    still clears. `held` is read under the caller's RLS, so a row the caller cannot see is
--    no row, and the upsert meets the same UPDATE policy it always did — except on the two place
--    tables, where #54 leaves such a row out before the upsert (below). The rest of each upsert
--    — lists, casts, the clock — is untouched. `held` is read without a lock: two pushes of one row
--    at the same moment (one diver's two phones) can each write back the other's older value for a
--    key it did not send. Before rule 5 that race wrote a null instead; `for update` cannot reach
--    the nullable side of the outer join, and §7 already calls the case last-push-wins.
-- ─────────────────────────────────────────────────────────────────────────────────────────
--
-- ONE TRANSACTION, BY CONSTRUCTION. §7 says each push call is one transaction and has no
-- repair for a partial one — the client would clear flags for rows the server never took.
-- A Postgres function body runs inside its caller's transaction, and PostgREST wraps one
-- request in one transaction, so this is free PROVIDED no subtransaction can swallow the
-- failure of a row the client is about to be told was stored. An `exception when others
-- then` around an upsert would roll back its own block, carry on, and return a success the
-- client would believe — so no upsert in this file is inside one.
--
-- **There is exactly one `exception` block and it is around §5's duplicate recheck** (M2q),
-- which is the mirror of that rule rather than a hole in it: the recheck writes into
-- `public.site_duplicate_suspicions`, a table the response never mentions and the client
-- never sees, so swallowing its failure loses a flag and nothing else — while letting it
-- escape would take the diver's whole logbook down for a *suspicion*. §5 names the backstop
-- for a missing flag ("admin merge") and §1 and §7 both put a sync failure above a
-- convenience. The block is confined to that one statement and its handler re-raises
-- nothing; a `raise warning` puts it in the server log, where the owner can see it and the
-- client cannot.
--
-- SECURITY INVOKER, DELIBERATELY. §7 says "RLS validates ownership", so these run as the
-- caller and every policy in file 3 applies to every statement below. `security definer`
-- would make ownership this file's problem instead of the database's — one missed `where
-- user_id =` and a diver reads somebody else's logbook. Nothing here needs it. Execute is
-- revoked from PUBLIC, `anon` and `authenticated` by name and granted back to `authenticated` —
-- and, since #28, to `anon` for `pull_catalogue` and the three renderers it calls as the invoker
-- (`iso_z`, `sync_row`, `sync_site`), because file 3 now lets a guest read the catalogue and
-- nothing else. Push and the signed-in pull stay `authenticated` only. (Why by name: see the
-- privileges at the end of this file.)
--
-- `set search_path = ''` on every function, with `public.`, `auth.` and `extensions.` names
-- spelled out. Unqualified names below are `pg_catalog` built-ins, which Postgres searches
-- implicitly even when the path is empty, so there is nowhere for a shadowing function to be
-- planted.
--
-- RE-RUNNING: every statement is `create or replace` / `revoke` / `grant`, so pasting this
-- file again is a no-op. The one thing it cannot do is change a function's SIGNATURE —
-- `create or replace` refuses a new argument name or type. If an argument is ever added
-- (see the country-scope note on `pull_changes`), that migration needs `drop function` first.


-- ─── iso_z — the one place the client's timestamp spelling is written ─────────────────────
--
-- `new Date().toISOString()` and nothing else. `MS` is milliseconds, zero-padded to three,
-- which is what JavaScript emits; it TRUNCATES Postgres' microseconds, and truncating
-- downwards is the safe direction for a watermark (a row is re-sent, never skipped).
--
-- `stable`, not `immutable`: `to_char(timestamp, text)` is itself stable.
create or replace function public.iso_z(ts timestamptz)
  returns text
  language sql
  stable
  strict
  parallel safe
  security invoker
  set search_path = ''
as $$
  select to_char(ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;


-- ─── sync_row — the one place a synced row is rendered for the wire ───────────────────────
--
-- Takes `to_jsonb(row)` and re-spells the three sync timestamps. Taking the WHOLE row rather
-- than a column list is the point: a column added to a table in a later migration is carried
-- by both RPCs with no edit here, so a field cannot go missing from the payload — which is
-- the failure that loses data while failing nothing. The columns are named on the way IN
-- (push's insert lists) and that list is what src/db/syncRpcParity.test.ts ties to the
-- schema.
--
-- The round-trip through text is exact: `to_jsonb` renders a `timestamptz` as ISO 8601
-- regardless of DateStyle, and parsing that back loses nothing.
create or replace function public.sync_row(row_json jsonb)
  returns jsonb
  language sql
  stable
  strict
  parallel safe
  security invoker
  set search_path = ''
as $$
  select row_json || jsonb_build_object(
    'created_at', public.iso_z((row_json->>'created_at')::timestamptz),
    'updated_at', public.iso_z((row_json->>'updated_at')::timestamptz),
    'deleted_at', public.iso_z((row_json->>'deleted_at')::timestamptz)
  );
$$;


-- ─── sync_site — the one place a PostGIS point becomes the pair SQLite can hold ───────────
--
-- §6: "SQLite has no point type, so a dive's optional exact position is two nullable columns
-- on the device. Postgres composes them into a PostGIS point — the sync payload carries the
-- pair, and the server owns the geometry." `dive_sites` and `dive_centers` are where that
-- lands, because they are the tables that actually have the point. Handing the client
-- `location` as PostGIS renders it would send WKB hex, which no device can read.
--
-- ST_X is LONGITUDE and ST_Y is LATITUDE, the mirror of the ST_MakePoint(long, lat) in
-- push_changes. Swapping either pair puts every site in the wrong hemisphere and raises
-- nothing at all, so both halves are asserted in src/db/syncRpcParity.test.ts.
--
-- Emphatically NOT `strict`: a site with no pin has a null `location`, and a strict function
-- would return null for the entire row rather than a row with two null coordinates — i.e.
-- every unpinned site would vanish from the catalogue.
--
-- #54's approval stamps stay on the server: every pull, guest download, push answer and search
-- renders a place here, and `approved_via` would tell every phone which divers are trusted (a
-- creator's `trusted`). No phone has a column for either (`fromWireRow` drops a key it has none
-- for, and requires neither). `rejected_at` and `rejection_note` still go, because the creator's
-- phone needs them; only a place that is not public has them, as the approval clears both.
create or replace function public.sync_site(row_json jsonb, geo extensions.geography)
  returns jsonb
  language sql
  stable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select (public.sync_row(row_json) - array['location', 'approved_at', 'approved_via']) || jsonb_build_object(
    'latitude', extensions.st_y(geo::extensions.geometry),
    'longitude', extensions.st_x(geo::extensions.geometry)
  );
$$;


-- ─── sync_json_array — a catalogue set arrives as an array or as `[]` ─────────────────────
--
-- Issue #31's sets (`site_types`, `alt_names`, `services`, `agencies`, and a site's `entry`) are
-- NOT NULL `'[]'` columns (§6), and push_changes reads the community tables key by key, so nothing
-- fills that default in: another client's JSON `null`, or a string where a list belongs, would
-- refuse the diver's whole push. Anything that is not an array is stored as `[]` instead.
--
-- Emphatically NOT `strict`, for `sync_site`'s reason one function up: a strict function
-- answers a null with null, which is the one input this exists to turn into `[]`.
create or replace function public.sync_json_array(p_value jsonb)
  returns jsonb
  language sql
  immutable
  parallel safe
  security invoker
  set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end;
$$;


-- ─── sync_reject_unknown_keys — a newer client's new field must not vanish ────────────────
--
-- `jsonb_populate_record` ignores a key it has no column for, silently. That is the good
-- behaviour for a value (§10: a vocabulary value this build does not know is stored and
-- flagged, not rejected) and the wrong one for a COLUMN: a device running a build whose
-- schema migration has not been applied here would push a field, be told the push succeeded,
-- clear its dirty flag, and lose that field forever.
--
-- So an unrecognised key raises. It costs the diver their sync until the migration lands —
-- which §7 and §10 both say is survivable, since a sync failure never blocks logging — and
-- it costs them nothing permanent. `p_extra` names keys that are legitimately not columns:
-- the latitude/longitude pair the community tables carry instead of their PostGIS point.
create or replace function public.sync_reject_unknown_keys(p_table text, p_rows jsonb, p_extra text[] default '{}')
  returns void
  language plpgsql
  stable
  security invoker
  set search_path = ''
as $$
declare
  v_unknown text;
begin
  select string_agg(distinct keys.key, ', ' order by keys.key)
    into v_unknown
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as rows_(value),
         jsonb_object_keys(rows_.value) as keys(key)
   where keys.key <> all (p_extra)
     and not exists (
       select 1
         from pg_catalog.pg_attribute a
        where a.attrelid = ('public.' || p_table)::regclass
          and a.attnum > 0
          and not a.attisdropped
          and a.attname = keys.key
     );

  if v_unknown is not null then
    raise exception 'push_changes: public.% has no column %', p_table, v_unknown
      using errcode = '42703';
  end if;
end;
$$;


-- ─── push_changes ────────────────────────────────────────────────────────────────────────
--
-- `changes` is `{ "<table>": [ row, … ], … }` — the same shape both RPCs return, so the
-- client has ONE writer for canonical rows instead of one per direction (§4.1).
--
-- WHAT THE CLIENT DOES NOT GET TO DECIDE, and why each one is taken off it:
--   · user_id / created_by / profiles.id  — always `auth.uid()`. This is also the whole of
--     §7.4's guest→account migration: local rows carry no user_id column at all
--     (src/db/schema.ts), so "local rows get the new user_id and push" is a client-side
--     re-flagging of every row, and push needs no case for it. A stale or forged owner in
--     the payload cannot do anything, because the payload's is never read.
--   · updated_at — always `v_now` (rule 3 above).
--   · created_at — the payload's on insert, untouchable afterwards (rule 2).
--   · dive_sites.region_id / research / notice (#91) — the research import and the admin set a
--     place's region, verdict and notice. The rule below (a column changes only when the row
--     carries its key) protects a column from a build that does not know it, not from one that
--     does: a diver's unsent edit of their own site holds the null the phone had before research
--     ran, and would overwrite what research set. So push leaves all three alone.
--   · dive_sites.source and dive_centers.source (#93) — where an imported place came from (`osm`).
--     The import writes it; a phone never does, for the reason above, so push leaves it alone.
--   · dive_sites.pictures (#267) — the place's pictures, which file 18 makes from its own table. Left
--     alone for the same reason.
--   · dive_centers.site_ids (#196) — the sites the centre goes to, which file 17 makes from its own
--     table. A phone sends the list it holds with the rest of the row, and push leaves it alone.
--   · dive_sites.merged_into and dive_centers.merged_into — §5 makes the merge queue the ADMIN's,
--     worked in Studio: "an admin setting status to merged with merged_into pointing at the
--     survivor". A device holding a stale catalogue copy must not be able to undo that by pushing
--     an unrelated edit to the same site, which is what whole-row last-write-wins would otherwise
--     do. §7's LWW is about one diver's own devices disagreeing; this column has a third author.
--   · the review columns (#54) — `approved_at`, `approved_via`, `rejected_at`, `rejection_note`
--     are the admin's and file 10's trigger's.
--   · dive_sites.status and dive_centers.status ARE pushed since #54, and are not what is stored:
--     the pushed value is the creator's WISH (keep it to me, or share it), and file 10's trigger
--     decides the status from it, the diver's standing and the row the server holds. It keeps a
--     public, merged or hidden place's status as the server holds it, so the admin's merge stands.
--   Since #93 the grants enforce this list on the two community tables as well as the push's
--   leaving it out: file 3 gives `authenticated` INSERT and UPDATE there only on the columns the
--   two upserts below write, so a direct write of `source`, `research`, `notice`, `region_id`,
--   `merged_into` or a review column through REST is refused (42501), and a direct write of
--   `status` meets the same trigger as the push. A column added to either upsert
--   needs its grant in file 3 too, and src/db/syncRpcParity.test.ts fails until it has one.
--   **On `dive_sites`/`dive_centers`, a column the push writes also needs its `grant insert (…),
--   update (…) … to authenticated` in the issue's *Applying* paste, ahead of file 4.** A new column
--   inherits no INSERT or UPDATE, and Postgres checks every column an upsert names when the
--   statement starts, even with no rows to write — so a file 4 on the project without that grant
--   fails every diver's push, from every build (42501). syncRpcParity also holds supabase/README.md's
--   grant statements to both upserts.
--
-- ONE OBLIGATION THIS PUTS ON THE CLIENT, because the schema enforces it by raising rather than
-- by ignoring, and a push call is one transaction — so it failing takes the diver's whole sync
-- down until the row stops being dirty:
--   · A dive with no `date` cannot be pushed. The column is NOT NULL in both schemas (§6),
--     so this is the same rule the device already enforces, arriving one layer down.
--
-- A PLACE THE PUSH MAY NOT CHANGE IS NEVER A FAILED PUSH (#54). `dive_sites`/`dive_centers` are
-- updatable only by their creator, and only until the place is public (file 3). An `on conflict do
-- update` on any other place is refused by the UPDATE policy, which raises, so one such row in a
-- payload used to fail the whole push. So each place block sorts its rows before the upsert, and
-- only what the policy lets through reaches it: the creator's own place, never public, `pending` or
-- `private`.
--   · A place HELD — public (`approved_at` set) or with any other status (`merged`, `hidden`, or an
--     `active` the owner set by hand without approving it): the complement of the policy's own-row
--     clause — is not written. The suggestible fields the push changes in it become one `late edit`
--     suggestion, unless the row is a tombstone, filed by file 10's `file_late_edit` as its owner,
--     since no client role writes the suggestion tables (file 5); and the held row goes back in the
--     answer, so the phone clears its flag and takes the server's copy. Its creator's edit and
--     anyone else's alike: a public place takes corrections as suggestions (§5).
--     A position the row clears is left out of the suggestion, as `suggest_site_edit` refuses one:
--     a suggestion may move a public place but never remove its position.
--   · A place the pusher may not see (someone else's that has never been public; in practice a
--     forged id) is left out and filed nowhere. It is not in the answer, so it stays dirty on the
--     phone, as any row the server did not take (§7). `sync_hidden_place_ids` (file 10) names them,
--     because RLS hides them from this function.
--
-- WHAT IT DELIBERATELY DOES NOT DO: it does not decide whether a row really changed. §6 gives
-- that rule to the client ("a write changing nothing must not advance updated_at") and
-- db/dives.ts already owns it; a second opinion here would be §4.1's defect.
-- It also returns no watermark: a client that stored one from a push would skip everything
-- ELSE that changed in the same window. Watermarks come from pull_changes alone (§7.3).
--
-- AND WHAT IT NOW DOES, WHICH IS §5's SECOND LOOK AT A SITE CREATED OFFLINE (M2q). "When a
-- site created offline is pushed, the server reruns the fuzzy check and flags likely
-- duplicates for a one-tap merge by the creator." Three things about it are rules rather than
-- implementation, and each is asserted in src/db/syncRpcParity.test.ts:
--
--   · IT RUNS ON ARRIVAL, NOT ON EVERY PUSH. `v_arriving` is collected BEFORE the dive_sites
--     upsert and holds the payload ids this server does not already have — the only moment
--     "arrives" is answerable, and a fact only the server has: a client cannot tell a first
--     push from a retry, or from a second device pushing the same site. Move that select
--     below the upsert and it answers the empty set for ever, silently.
--   · IT ASKS `public.similar_sites` AND DECIDES NOTHING ITSELF. What counts as a duplicate
--     is one rule with one owner (file 6, `name_match_floor` and the fold underneath it);
--     a `similarity(...) >= 0.3` written here would be the second implementation §4.1 is
--     about, drifting in the one direction nobody can observe. `p_exclude_id` is why that
--     function took the argument from its first version: the site is in the catalogue by the
--     time this runs, and would come back as its own best duplicate. Since #31 it hands over
--     the site's other names too (`p_alt_names`), so the recheck asks the pre-save check's
--     question both ways — and still decides nothing about them itself.
--   · IT CANNOT BLOCK THE PUSH. Not by care — by the `exception` block described above, plus
--     `on conflict … do nothing`, which is what keeps a dismissed suspicion dismissed when
--     a pair is ever proposed twice.
--
-- It writes into `public.site_duplicate_suspicions` (file 7) and touches no `dive_sites` row,
-- which is deliberate: a server-side write that advanced `updated_at` on the row the client
-- has just pushed is a change that client pulls straight back (§7.2), on every site anyone
-- ever creates.
create or replace function public.push_changes(changes jsonb)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_changes jsonb := coalesce(changes, '{}'::jsonb);
  v_out jsonb := '{}'::jsonb;
  v_rows jsonb;
  v_unknown text;
  -- The sites this push is the ARRIVAL of, filled in below and read after the upsert. Not a
  -- convenience: after the insert every pushed site exists, so this question has exactly one
  -- moment in which it can be asked.
  v_arriving uuid[] := '{}'::uuid[];
  -- Per place table, the pushed rows the upsert leaves alone (#54): the places held, which go
  -- back in the answer as the server holds them, and the ones the caller may not see, which do
  -- not.
  v_held uuid[];
  v_hidden uuid[];
  -- …and the late edits of the places held, `{id, fields}` each, which file_late_edit files.
  v_late jsonb;
  -- The ids of the versions this push carries (#55), read twice: by the move past a merge, and for
  -- the answer when something moved.
  v_version_ids uuid[];
begin
  if v_uid is null then
    raise exception 'push_changes: no authenticated user' using errcode = '28000';
  end if;

  -- A table this server has never heard of is the same failure as an unknown column, one
  -- level up, and it is refused for the same reason: silently dropping it would have the
  -- client clear flags for rows that were never stored.
  select string_agg(distinct keys.key, ', ' order by keys.key)
    into v_unknown
    from jsonb_object_keys(v_changes) as keys(key)
   where keys.key not in ('dives', 'certifications', 'gear_items', 'place_versions', 'dive_samples', 'profiles', 'dive_sites', 'dive_centers');
  if v_unknown is not null then
    raise exception 'push_changes: unknown table %', v_unknown using errcode = '42P01';
  end if;

  -- ── dives ──────────────────────────────────────────────────────────────────────────────
  perform public.sync_reject_unknown_keys('dives', v_changes->'dives');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'dives', '[]'::jsonb)) as pushed(value)
      left join public.dives as held on held.id = (pushed.value->>'id')::uuid
      cross join lateral jsonb_populate_record(null::public.dives, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  upserted as (
    insert into public.dives as t (
      id, user_id, status, date, time_in, manual_order, duration_min, title, notes, rating,
      site_id, site_name, center_id, center_name, entry, salinity, water_body,
      max_depth_m, avg_depth_m, water_temp_c, air_temp_c,
      visibility, visibility_m, waves, current, surge, weather, tanks,
      suit, suit_thickness_mm, gear, features, weights_kg, weights_feel, buddy, guide, course,
      import_source, import_id, import_device, share, review, review_skips, created_at, updated_at, deleted_at
    )
    select
      incoming.id, v_uid, coalesce(incoming.status, 'logged'), incoming.date, incoming.time_in,
      incoming.manual_order, incoming.duration_min, incoming.title, incoming.notes, incoming.rating,
      incoming.site_id, incoming.site_name, incoming.center_id, incoming.center_name,
      incoming.entry, incoming.salinity, incoming.water_body,
      incoming.max_depth_m, incoming.avg_depth_m,
      incoming.water_temp_c, incoming.air_temp_c, incoming.visibility, incoming.visibility_m,
      incoming.waves, incoming.current, incoming.surge, incoming.weather,
      coalesce(incoming.tanks, '[]'::jsonb), incoming.suit, incoming.suit_thickness_mm,
      coalesce(incoming.gear, '[]'::jsonb), coalesce(incoming.features, '[]'::jsonb),
      incoming.weights_kg, incoming.weights_feel,
      incoming.buddy, incoming.guide, incoming.course, incoming.import_source, incoming.import_id,
      incoming.import_device, incoming.share, incoming.review, coalesce(incoming.review_skips, '[]'::jsonb),
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (id) do update set
      status = excluded.status, date = excluded.date, time_in = excluded.time_in,
      manual_order = excluded.manual_order, duration_min = excluded.duration_min,
      title = excluded.title, notes = excluded.notes, rating = excluded.rating,
      site_id = excluded.site_id, site_name = excluded.site_name,
      center_id = excluded.center_id, center_name = excluded.center_name,
      entry = excluded.entry, salinity = excluded.salinity, water_body = excluded.water_body,
      max_depth_m = excluded.max_depth_m, avg_depth_m = excluded.avg_depth_m,
      water_temp_c = excluded.water_temp_c, air_temp_c = excluded.air_temp_c,
      visibility = excluded.visibility, visibility_m = excluded.visibility_m,
      waves = excluded.waves, current = excluded.current, surge = excluded.surge,
      weather = excluded.weather, tanks = excluded.tanks, suit = excluded.suit,
      suit_thickness_mm = excluded.suit_thickness_mm, gear = excluded.gear,
      features = excluded.features,
      weights_kg = excluded.weights_kg, weights_feel = excluded.weights_feel,
      buddy = excluded.buddy, guide = excluded.guide, course = excluded.course,
      import_source = excluded.import_source, import_id = excluded.import_id,
      import_device = excluded.import_device,
      share = excluded.share, review = excluded.review, review_skips = excluded.review_skips,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;
  v_out := v_out || jsonb_build_object('dives', v_rows);

  -- ── certifications ─────────────────────────────────────────────────────────────────────
  perform public.sync_reject_unknown_keys('certifications', v_changes->'certifications');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'certifications', '[]'::jsonb)) as pushed(value)
      left join public.certifications as held on held.id = (pushed.value->>'id')::uuid
      cross join lateral jsonb_populate_record(null::public.certifications, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  -- `never_expires` (#144) is never true beside a date, and the date wins: a build from before #144
  -- sends dates and no flag, so a date it writes onto a card that does not expire has to clear the
  -- flag, and a push that leaves the flag out keeps the held one (the merge above).
  upserted as (
    insert into public.certifications as t (
      id, user_id, agency, course, card_number, issued_on, expires_on, never_expires,
      created_at, updated_at, deleted_at
    )
    select
      incoming.id, v_uid, incoming.agency, incoming.course, incoming.card_number,
      incoming.issued_on, incoming.expires_on,
      coalesce(incoming.never_expires, false) and incoming.expires_on is null,
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (id) do update set
      agency = excluded.agency, course = excluded.course, card_number = excluded.card_number,
      issued_on = excluded.issued_on, expires_on = excluded.expires_on,
      never_expires = excluded.never_expires,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;
  v_out := v_out || jsonb_build_object('certifications', v_rows);

  -- ── gear_items ─────────────────────────────────────────────────────────────────────────
  -- The diver's own gear (#58), in certifications' shape: name, type and retired_at are the
  -- diver's to write; the owner and the clock are the server's, as everywhere in this function.
  perform public.sync_reject_unknown_keys('gear_items', v_changes->'gear_items');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'gear_items', '[]'::jsonb)) as pushed(value)
      left join public.gear_items as held on held.id = (pushed.value->>'id')::uuid
      cross join lateral jsonb_populate_record(null::public.gear_items, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  upserted as (
    insert into public.gear_items as t (
      id, user_id, name, type, retired_at,
      created_at, updated_at, deleted_at
    )
    select
      incoming.id, v_uid, incoming.name, incoming.type, incoming.retired_at,
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (id) do update set
      name = excluded.name, type = excluded.type, retired_at = excluded.retired_at,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;
  v_out := v_out || jsonb_build_object('gear_items', v_rows);

  -- ── place_versions ─────────────────────────────────────────────────────────────────────
  -- A diver's own version of a public site or centre (#55), private as gear_items is, but keyed
  -- by (user_id, id) where `id` is the PLACE's id: the held row is found by who and which place.
  -- It sits before the place tables because the late edits of a pushed place (file 10) write
  -- versions too, and those must land after the ones pushed here.
  --   fields   only the keys the kind may suggest (`suggestible_fields`; 'center' is the phone's
  --            word, the server's functions say 'centre'); an unknown kind stores none.
  --   waiting  never taken from the push. It is the held row's, less every key whose pushed
  --            value is no longer the held one (the diver changed it, so its suggestion no longer
  --            speaks for it); a new row has none.
  -- A `fields` that is not an object (an array, a scalar) is stored as `{}`, and a held `waiting`
  -- that is not one is read as none: a version never fails a push. What is stored never holds a
  -- field equal to the public place's — file 11's trigger drops it as the row is written — so the
  -- answer carries the row as stored back to the phone.
  perform public.sync_reject_unknown_keys('place_versions', v_changes->'place_versions');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'place_versions', '[]'::jsonb)) as pushed(value)
      left join public.place_versions as held on held.user_id = v_uid and held.id = (pushed.value->>'id')::uuid
      cross join lateral jsonb_populate_record(null::public.place_versions, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  upserted as (
    insert into public.place_versions as t (
      id, user_id, kind, fields, waiting, created_at, updated_at, deleted_at
    )
    select
      incoming.id, v_uid, incoming.kind,
      coalesce((
        select jsonb_object_agg(f.key, f.value)
          from jsonb_each(case when jsonb_typeof(incoming.fields) = 'object' then incoming.fields else '{}'::jsonb end) as f
         where f.key = any (case incoming.kind
                 when 'site' then public.suggestible_fields('site')
                 when 'center' then public.suggestible_fields('centre')
                 else '{}'::text[] end)
      ), '{}'::jsonb),
      coalesce((
        select jsonb_object_agg(w.key, w.value)
          from public.place_versions as h,
               jsonb_each(case when jsonb_typeof(h.waiting) = 'object' then h.waiting else '{}'::jsonb end) as w
         where h.user_id = v_uid and h.id = incoming.id
           and public.place_value_equal(w.key, h.fields -> w.key, (case when jsonb_typeof(incoming.fields) = 'object' then incoming.fields else '{}'::jsonb end) -> w.key)
      ), '{}'::jsonb),
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (user_id, id) do update set
      kind = excluded.kind, fields = excluded.fields, waiting = excluded.waiting,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;

  -- A version of a place merged away (#55): the phone saved it before the merge reached it, so it
  -- went to the merged place, where no reader looks. File 11's `move_late_versions` lays it over
  -- the diver's version of the survivor and makes the merged place's a tombstone again; the answer
  -- is then read again, so the phone takes the tombstone and, if it pushed the survivor's version
  -- beside it, that row as it now stands. The survivor's own row reaches the phone with the pull.
  select coalesce(array_agg((pushed.value->>'id')::uuid), '{}'::uuid[]) into v_version_ids
    from jsonb_array_elements(coalesce(v_changes->'place_versions', '[]'::jsonb)) as pushed(value);
  if public.move_late_versions(v_version_ids) > 0 then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(t))), '[]'::jsonb) into v_rows
      from public.place_versions as t
     where t.user_id = v_uid and t.id = any (v_version_ids);
  end if;
  v_out := v_out || jsonb_build_object('place_versions', v_rows);

  -- ── dive_samples ───────────────────────────────────────────────────────────────────────
  -- A dive's depth profile (import spec §3), private and immutable: nothing in the app EDITS
  -- a profile, so the only conflict this upsert ever resolves is a re-import of the same file,
  -- whose content is identical. `id` IS the dive's own id (src/db/schema.ts) rather than a
  -- fresh one, which is why this column carries no `gen_random_uuid()` fallback in file 2.
  --
  -- `series` is `jsonb` (file 2's own comment on the table records why, in full) so it needs no
  -- special-casing here: `jsonb_populate_record` below folds the incoming JSON array straight
  -- into the column, and `sync_row`'s generic `to_jsonb(row)` on the way back out hands it back
  -- as that same array — exactly the round trip `tanks`/`gear` already get above, and
  -- `coalesce(incoming.series, '[]'::jsonb)` matches their own null-guard rather than a bare
  -- `'[]'` text literal, which would no longer be this column's type.
  perform public.sync_reject_unknown_keys('dive_samples', v_changes->'dive_samples');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'dive_samples', '[]'::jsonb)) as pushed(value)
      left join public.dive_samples as held on held.id = (pushed.value->>'id')::uuid
      cross join lateral jsonb_populate_record(null::public.dive_samples, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  upserted as (
    insert into public.dive_samples as t (
      id, user_id, series, created_at, updated_at, deleted_at
    )
    select
      incoming.id, v_uid, coalesce(incoming.series, '[]'::jsonb),
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (id) do update set
      series = excluded.series,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;
  v_out := v_out || jsonb_build_object('dive_samples', v_rows);

  -- ── profiles ───────────────────────────────────────────────────────────────────────────
  -- `id` IS the auth user id (§6), so it is both the conflict key and the ownership column:
  -- the payload's id is not read at all and a diver can only ever write their own row.
  perform public.sync_reject_unknown_keys('profiles', v_changes->'profiles');

  with incoming as (
    select merged.*
      from jsonb_array_elements(coalesce(v_changes->'profiles', '[]'::jsonb)) as pushed(value)
      left join public.profiles as held on held.id = v_uid
      cross join lateral jsonb_populate_record(null::public.profiles, coalesce(to_jsonb(held), '{}'::jsonb) || pushed.value) as merged
  ),
  upserted as (
    insert into public.profiles as t (
      id, display_name, dives_before, created_at, updated_at, deleted_at
    )
    select
      v_uid, incoming.display_name, incoming.dives_before,
      coalesce(incoming.created_at, v_now), v_now, incoming.deleted_at
    from incoming
    on conflict (id) do update set
      display_name = excluded.display_name, dives_before = excluded.dives_before,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_row(to_jsonb(u))), '[]'::jsonb) into v_rows from upserted as u;
  v_out := v_out || jsonb_build_object('profiles', v_rows);

  -- ── dive_sites ─────────────────────────────────────────────────────────────────────────
  -- The two community tables are read key by key out of the payload rather than through
  -- `jsonb_populate_record`, because their point is one PostGIS `location` where SQLite
  -- holds a latitude/longitude pair (§6) — there is no composite mapping that could do it.
  -- The payload is rule 5's: the held row as `sync_site` renders it, pair included, with the
  -- pushed keys laid over it, so a site pushed without a key keeps what the server held.
  --
  -- ST_MakePoint takes (X, Y) = (LONGITUDE, LATITUDE). Getting that pair backwards is the
  -- classic silent PostGIS bug — every dive site quietly lands in the wrong hemisphere and
  -- nothing errors — so the order is asserted in src/db/syncRpcParity.test.ts, here and in
  -- the ST_X/ST_Y that take it apart again in pull_changes.
  perform public.sync_reject_unknown_keys('dive_sites', v_changes->'dive_sites', array['latitude', 'longitude']);

  -- WHICH OF THESE SITES IS ARRIVING, ASKED BEFORE THE UPSERT MAKES THE ANSWER "NONE" (M2q).
  -- §5's recheck is about a site created offline and *pushed*, so the trigger is the row
  -- reaching this server for the first time — not an edit to it, and not a dive pushed beside
  -- it. A payload id the catalogue does not hold yet is exactly that, and it is a fact only
  -- the server can establish: a client cannot tell its first push from a retry whose response
  -- was lost, nor from a second device of the same diver pushing the same row.
  --
  -- Reading `public.dive_sites` here is under file 3's SELECT policy, which shows a signed-in
  -- reader every place that has been public — so a public site somebody ELSE created is
  -- correctly not arriving. One they have never made public is invisible and looks new here,
  -- but the upsert leaves it out (#54, below) and the recheck reads the table under the same
  -- policy, so nothing is flagged for it. Duplicate ids inside one payload collapse below,
  -- because the recheck reads the table rather than the payload.
  select coalesce(array_agg(distinct pushed.id), '{}'::uuid[])
    into v_arriving
    from (
      select (value->>'id')::uuid as id
        from jsonb_array_elements(coalesce(v_changes->'dive_sites', '[]'::jsonb))
    ) as pushed
   where pushed.id is not null
     and not exists (select 1 from public.dive_sites as held where held.id = pushed.id);

  -- THE ROWS THIS PUSH MAY NOT CHANGE (#54; the header says why). Held is the UPDATE policy's
  -- own-row clause turned round (file 3), so no row this function can see is refused by that
  -- policy. A site held files the suggestible fields the push changes in it as one `late edit`,
  -- unless the row is a tombstone: only the keys the row carries (a key it leaves out keeps the
  -- held value, rule 5), and not a position it clears, compared with the held row as `sync_site`
  -- renders it, so a site's pair is compared as the pair. The diff is against the server's copy,
  -- so it can propose back a value the server changed since the phone's copy (a description
  -- research wrote at approval); the admin applies what makes sense. `suggestible_fields` is
  -- file 6's one allow-list, as for a diver's own suggestion.
  with sent as (
    select (pushed.value->>'id')::uuid as id, pushed.value
      from jsonb_array_elements(coalesce(v_changes->'dive_sites', '[]'::jsonb)) as pushed(value)
  ),
  held as (
    select s.id, sent.value->>'deleted_at' is not null as tombstone,
           (select jsonb_object_agg(f.key, sent.value->f.key)
              from unnest(public.suggestible_fields('site')) as f(key)
             where sent.value ? f.key
               and not (f.key in ('latitude', 'longitude') and jsonb_typeof(sent.value->f.key) = 'null')
               and sent.value->f.key is distinct from public.sync_site(to_jsonb(s), s.location)->f.key) as fields
      from sent
      join public.dive_sites as s on s.id = sent.id
     where s.approved_at is not null or s.status not in ('pending', 'private')
  )
  select coalesce(array_agg(held.id), '{}'::uuid[]),
         public.sync_hidden_place_ids('dive_sites', array(select sent.id from sent)),
         coalesce(jsonb_agg(jsonb_build_object('id', held.id, 'fields', held.fields))
                    filter (where held.fields is not null and not held.tombstone), '[]'::jsonb)
    into v_held, v_hidden, v_late
    from held;

  -- One call per late edit. No client role writes the suggestion tables (file 5, the owner's call
  -- of 2026-12-07), so file 10's `file_late_edit` files each as its owner, under this diver.
  perform public.file_late_edit('site', (late.value->>'id')::uuid, late.value->'fields')
     from jsonb_array_elements(v_late) as late(value);

  -- A SHARE COUNTS ON A REJECTED PLACE ONLY FROM A PHONE THAT HAS SEEN THE REJECTION (#54, found
  -- in PR #127's review). A phone pushes before it pulls, so an edit made offline while the admin
  -- turned the place down still carries the `pending` the phone last knew — a stale share, which
  -- file 10's trigger would read as sharing the place again: back in review, its note never seen.
  -- The pushed row carries the `rejected_at` the phone holds (it is pulled, so it is on the wire,
  -- and never written: file 3 grants it to no client). Unless it is the held one, the place stays
  -- `private` and the trigger sees no share. The phone stores the value `to_jsonb` gave it, to the
  -- microsecond, so the two compare as instants; a phone that holds none (a build ≤ 16 among
  -- them) has seen no rejection.
  with incoming as (
    select coalesce(public.sync_site(to_jsonb(held), held.location), '{}'::jsonb) || pushed.value
           || case when held.status = 'private' and held.rejected_at is not null
                        and (pushed.value->>'rejected_at')::timestamptz is distinct from held.rejected_at
                   then '{"status": "private"}'::jsonb else '{}'::jsonb end as payload
      from jsonb_array_elements(coalesce(v_changes->'dive_sites', '[]'::jsonb)) as pushed(value)
      left join public.dive_sites as held on held.id = (pushed.value->>'id')::uuid
     where (pushed.value->>'id')::uuid <> all (v_held || v_hidden)
  ),
  upserted as (
    insert into public.dive_sites as t (
      id, name, country, location, salinity, water_body, entry, max_depth_m,
      altitude_m, site_types, suitable_for, alt_names, description, wreck_name, wreck_sunk_year,
      min_depth_m, status, created_by, created_at, updated_at, deleted_at
    )
    select
      (incoming.payload->>'id')::uuid, incoming.payload->>'name', incoming.payload->>'country',
      case
        when incoming.payload->>'latitude' is not null and incoming.payload->>'longitude' is not null
        then extensions.st_setsrid(extensions.st_makepoint(
               (incoming.payload->>'longitude')::double precision,
               (incoming.payload->>'latitude')::double precision), 4326)::extensions.geography
      end,
      incoming.payload->>'salinity', incoming.payload->>'water_body', public.sync_json_array(incoming.payload->'entry'),
      (incoming.payload->>'max_depth_m')::double precision,
      (incoming.payload->>'altitude_m')::double precision,
      public.sync_json_array(incoming.payload->'site_types'), incoming.payload->>'suitable_for',
      public.sync_json_array(incoming.payload->'alt_names'), incoming.payload->>'description',
      incoming.payload->>'wreck_name', (incoming.payload->>'wreck_sunk_year')::integer,
      (incoming.payload->>'min_depth_m')::double precision, incoming.payload->>'status',
      v_uid, coalesce((incoming.payload->>'created_at')::timestamptz, v_now), v_now,
      (incoming.payload->>'deleted_at')::timestamptz
    from incoming
    on conflict (id) do update set
      name = excluded.name, country = excluded.country, location = excluded.location,
      salinity = excluded.salinity, water_body = excluded.water_body, entry = excluded.entry,
      max_depth_m = excluded.max_depth_m, altitude_m = excluded.altitude_m,
      site_types = excluded.site_types, suitable_for = excluded.suitable_for,
      alt_names = excluded.alt_names, description = excluded.description,
      wreck_name = excluded.wreck_name, wreck_sunk_year = excluded.wreck_sunk_year,
      min_depth_m = excluded.min_depth_m, status = excluded.status,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_site(to_jsonb(u), u.location)), '[]'::jsonb) into v_rows from upserted as u;
  -- The sites held go back as the server holds them (#54): the phone clears their flags and
  -- writes them over its own copy, whatever the clocks say.
  select v_rows || coalesce(jsonb_agg(public.sync_site(to_jsonb(h), h.location)), '[]'::jsonb)
    into v_rows
    from public.dive_sites as h
   where h.id = any (v_held);
  v_out := v_out || jsonb_build_object('dive_sites', v_rows);

  -- ── §5's second look at a site created offline (M2q) ───────────────────────────────────
  -- "When a site created offline is pushed, the server reruns the fuzzy check and flags
  -- likely duplicates for a one-tap merge by the creator — admin merge is the backstop."
  --
  -- IT NEVER REFUSES A ROW. The site is already inserted above and is not read again by
  -- anything here; a suspicion is written *beside* it. §2.3 makes the same point one layer up
  -- — "a near-match is a suggestion and never a refusal", because two real sites can carry
  -- similar names and the diver is standing at one of them — and §7's push is how a device
  -- empties its dirty flags, which §1 puts above every convenience in this file.
  --
  -- IT CAN ASK A QUESTION THE DIVER HAS ALREADY ANSWERED, and that is the accepted cost of
  -- the server being the one to ask. §2.3's pre-save check may have offered the same near-match
  -- and had "add it anyway" pressed; this rerun cannot know that, because the only evidence is
  -- a gesture on a phone. The alternative is a flag the client suppresses — a client claim
  -- about a server rule, and a rule that would then be enforced by whichever build the diver
  -- happens to be running. So the suspicion is recorded, and the diver dismisses it once: the
  -- third state exists exactly so that answering it a second time is final.
  --
  -- THE `exception` BLOCK IS THE MECHANISM FOR THAT, not a tidy-up. Everything inside it is
  -- optional; nothing inside it is reported to the client. Widen it by one statement and it
  -- starts swallowing a failure the client would be told was a success — the header block
  -- says which side of that line each thing is on, and syncRpcParity asserts it.
  --
  -- The empty-name guard is not decoration either: `similar_sites` RAISES on a name that folds
  -- to nothing, and one nameless site in a push would otherwise take the whole statement — and
  -- therefore every other arriving site's flags — into the handler with it.
  if array_length(v_arriving, 1) is not null then
    begin
      with arrived as materialized (
        select s.id, s.name, s.alt_names, s.location
          from public.dive_sites as s
         where s.id = any (v_arriving)
           and s.deleted_at is null
           and nullif(public.name_fold(s.name), '') is not null
      )
      insert into public.site_duplicate_suspicions (site_id, candidate_id, created_at, updated_at)
      select arrived.id, (candidate.value->>'id')::uuid, v_now, v_now
        from arrived
        cross join lateral jsonb_array_elements(
          public.similar_sites(
            p_name => arrived.name,
            p_alt_names => arrived.alt_names,
            p_latitude => extensions.st_y(arrived.location::extensions.geometry),
            p_longitude => extensions.st_x(arrived.location::extensions.geometry),
            p_exclude_id => arrived.id
          )
        ) as candidate(value)
       where candidate.value->>'id' is not null
      -- **The line that makes a dismissal permanent.** A pair already in that table has been
      -- answered — by the diver, or by an admin in Studio — and `do nothing` is what keeps
      -- "looked at and dismissed" from decaying back into "suspected" on the next rerun. It is
      -- defence in depth today, since a site arrives once; it is the whole guarantee the day
      -- anything else reruns this (a rename is the obvious one). `do update set status =
      -- 'open'` here is the M1h/M1i defect rebuilt: a memory that cannot hold a "no".
      on conflict (site_id, candidate_id) do nothing;
    exception
      when others then
        -- Swallowed on purpose, and said out loud where the owner can read it: a Postgres
        -- WARNING reaches the project's logs and never reaches the client, which is the right
        -- audience for "the flag you cannot see was not written". `raise exception` here would
        -- undo the whole point of the block.
        raise warning 'push_changes: duplicate recheck skipped (%)', sqlerrm;
    end;
  end if;

  -- ── dive_centers ───────────────────────────────────────────────────────────────────────
  -- No recheck twin, and that is §5 rather than an omission: there is no `similar_centers`,
  -- because §5 asks for the fuzzy duplicate check about a *site*. File 6 records the same
  -- decision at the other end.
  perform public.sync_reject_unknown_keys('dive_centers', v_changes->'dive_centers', array['latitude', 'longitude']);

  -- The rows this push may not change, as for sites: a late edit of a centre held goes to
  -- `center_edits` (#54), through `file_late_edit` as well.
  with sent as (
    select (pushed.value->>'id')::uuid as id, pushed.value
      from jsonb_array_elements(coalesce(v_changes->'dive_centers', '[]'::jsonb)) as pushed(value)
  ),
  held as (
    select c.id, sent.value->>'deleted_at' is not null as tombstone,
           (select jsonb_object_agg(f.key, sent.value->f.key)
              from unnest(public.suggestible_fields('centre')) as f(key)
             where sent.value ? f.key
               and not (f.key in ('latitude', 'longitude') and jsonb_typeof(sent.value->f.key) = 'null')
               and sent.value->f.key is distinct from public.sync_site(to_jsonb(c), c.location)->f.key) as fields
      from sent
      join public.dive_centers as c on c.id = sent.id
     where c.approved_at is not null or c.status not in ('pending', 'private')
  )
  select coalesce(array_agg(held.id), '{}'::uuid[]),
         public.sync_hidden_place_ids('dive_centers', array(select sent.id from sent)),
         coalesce(jsonb_agg(jsonb_build_object('id', held.id, 'fields', held.fields))
                    filter (where held.fields is not null and not held.tombstone), '[]'::jsonb)
    into v_held, v_hidden, v_late
    from held;

  perform public.file_late_edit('centre', (late.value->>'id')::uuid, late.value->'fields')
     from jsonb_array_elements(v_late) as late(value);

  -- A share of a rejected centre counts only from a phone that has seen the rejection, as for sites.
  with incoming as (
    select coalesce(public.sync_site(to_jsonb(held), held.location), '{}'::jsonb) || pushed.value
           || case when held.status = 'private' and held.rejected_at is not null
                        and (pushed.value->>'rejected_at')::timestamptz is distinct from held.rejected_at
                   then '{"status": "private"}'::jsonb else '{}'::jsonb end as payload
      from jsonb_array_elements(coalesce(v_changes->'dive_centers', '[]'::jsonb)) as pushed(value)
      left join public.dive_centers as held on held.id = (pushed.value->>'id')::uuid
     where (pushed.value->>'id')::uuid <> all (v_held || v_hidden)
  ),
  upserted as (
    insert into public.dive_centers as t (
      id, name, country, location, website,
      address, phone, email, opening_hours, services, agencies, description, status,
      created_by, created_at, updated_at, deleted_at
    )
    select
      (incoming.payload->>'id')::uuid, incoming.payload->>'name', incoming.payload->>'country',
      case
        when incoming.payload->>'latitude' is not null and incoming.payload->>'longitude' is not null
        then extensions.st_setsrid(extensions.st_makepoint(
               (incoming.payload->>'longitude')::double precision,
               (incoming.payload->>'latitude')::double precision), 4326)::extensions.geography
      end,
      incoming.payload->>'website',
      incoming.payload->>'address', incoming.payload->>'phone', incoming.payload->>'email',
      incoming.payload->>'opening_hours',
      public.sync_json_array(incoming.payload->'services'),
      public.sync_json_array(incoming.payload->'agencies'),
      incoming.payload->>'description', incoming.payload->>'status',
      v_uid, coalesce((incoming.payload->>'created_at')::timestamptz, v_now), v_now,
      (incoming.payload->>'deleted_at')::timestamptz
    from incoming
    on conflict (id) do update set
      name = excluded.name, country = excluded.country, location = excluded.location,
      website = excluded.website,
      address = excluded.address, phone = excluded.phone, email = excluded.email,
      opening_hours = excluded.opening_hours, services = excluded.services,
      agencies = excluded.agencies, description = excluded.description, status = excluded.status,
      updated_at = v_now, deleted_at = excluded.deleted_at
    returning t.*
  )
  select coalesce(jsonb_agg(public.sync_site(to_jsonb(u), u.location)), '[]'::jsonb) into v_rows from upserted as u;
  select v_rows || coalesce(jsonb_agg(public.sync_site(to_jsonb(h), h.location)), '[]'::jsonb)
    into v_rows
    from public.dive_centers as h
   where h.id = any (v_held);
  v_out := v_out || jsonb_build_object('dive_centers', v_rows);

  return jsonb_build_object('server_time', public.iso_z(v_now), 'changes', v_out);
end;
$$;


-- ─── pull_changes ────────────────────────────────────────────────────────────────────────
--
-- Returns `{ server_time, last_pulled_at, next, changes: { "<table>": [ row, … ] } }`.
--
-- THE WATERMARK IS THE SERVER'S AND IT IS DELIBERATELY EARLY. §7.3: last_pulled_at comes from
-- the server's response, never the phone's clock — divers change time zones constantly. But
-- `now()` alone is not safe as a watermark, and the reason is the one the brief asks about:
-- `now()` is TRANSACTION START. A push that began before this pull and commits after it
-- stamped its rows with a time earlier than this pull's `now()`, and this pull cannot see
-- them — its snapshot was taken before that commit. Returning `now()` would step the
-- watermark past rows that were never delivered, and they would never be delivered again.
--
-- So the watermark handed back is `now()` minus an overlap window, and the next pull re-reads
-- that window. Re-reading is free: the client upserts by comparing updated_at (§7), so a row
-- it already has is a no-op. One minute is far longer than any push can take — Supabase caps
-- `authenticated` statements in the single-digit seconds — and the only thing that could
-- outrun it is a writing transaction held open for over a minute, which nothing in this
-- schema can do. `server_time` is the un-shifted clock, reported so the shift is visible
-- rather than looking like a bug.
--
-- WHAT COMES BACK: the caller's own rows from the six private tables, and the WHOLE
-- community catalogue changed since the watermark (§5/§7: all of it while the community is
-- young, country-scoped once it isn't). Tombstoned, `merged` and `hidden` rows are all
-- included, which is deliberate and is file 3's stated reading of the SELECT policy: a pull
-- has to deliver a merge and a deletion for the client to act on, and which rows a diver is
-- SHOWN is the client's question. The catalogue is every place that has been public, and the
-- caller's own that have not (#54): file 3's policy narrows these reads, and nothing here
-- filters on status. Leaving rows out changes no page: the order and the position are a row's
-- `(updated_at, id)`, and a place that becomes readable later (an approval) is stamped then.
--
-- IN PAGES, WHEN ASKED (#76). The catalogue is thousands of rows, so a phone asks for
-- `page_size` rows at a time. `page_size` counts ALL tables together: the rows come table by
-- table, in the order of `v_tables`, and an ordinary sync with three changed rows is still one
-- request. `next` is the position to send back as `page_after`, or null when this was the last
-- page. A position is opaque to the phone, and it is a plain jsonb object as text:
--
--   uid     whose download this is. Another account's position is refused: its place in the list
--           would skip every older row of this account, for ever.
--   since   the watermark the download started from — the bound each table starts at.
--   until   the watermark it ends with, taken on its FIRST page. A row that changes while the
--           pages come down is newer than that, so the next pull brings it.
--   table, at, id   the last row sent. `at` keeps its microseconds: `iso_z` cuts to milliseconds,
--           which several rows share, and a bound cut short would send or skip rows at the seam.
--
-- EACH TABLE IS READ IN THE ORDER (updated_at, id), past one bound: `(v_at, v_id)`. A row can only
-- move FORWARD in that order, because every write stamps it later, so no row is skipped between
-- two pages. A table starts at `(since, the largest id)` — after every row stamped exactly at the
-- watermark — and only the table the position names starts at the position's row.
--
-- NO `page_size` IS THE WHOLE ANSWER, as before #76: `limit null` is no limit, and `next` is null.
-- That is what a build from before paging sends, so it keeps working unchanged. PostgREST finds the
-- function by argument NAME, so an old call still matches.
--
-- A POSITION THIS FUNCTION DID NOT WRITE, and a page of no rows, are refused with a class-22 code
-- (bad data): a page size of 0 would otherwise read as a finished download and hand over a
-- watermark for rows never sent.
--
-- WHY THE `drop function` FIRST: `create or replace` cannot add an argument. It would make a second
-- function beside the old one, and a call with the watermark alone would match both — every old
-- build's sync would stop. The drop and the create run in one transaction.
--
-- ON GROWING A COUNTRY SCOPE WITHOUT A FLAG DAY: nothing about the RESPONSE changes — a
-- narrower catalogue is fewer rows in the same array, so no client release has to land with a
-- server one. The scope arrives as one more argument with a default (`countries text[] default
-- null`), the same way `page_size` did: drop this signature, create the new one, same file.
--
-- `volatile` rather than `stable`, although this function writes nothing: supabase-js calls
-- an RPC with POST, and volatility is what decides which verbs PostgREST will accept. The
-- honest marking would be `stable`; the safe one is the default, and being wrong here is a
-- sync that 404s rather than a sync that lies.
drop function if exists public.pull_changes(timestamptz);
create or replace function public.pull_changes(
  last_pulled_at timestamptz default null,
  page_size integer default null,
  page_after text default null
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_overlap constant interval := interval '1 minute';
  v_tables constant text[] := array[
    'dives', 'certifications', 'gear_items', 'dive_samples', 'profiles',
    'dive_sites', 'dive_centers', 'place_versions', 'dive_regions'
  ];
  -- The largest id there is: a bound of (a stamp, this) starts after every row with that stamp.
  v_last_id constant uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  v_left integer := page_size;
  v_step integer := 1;
  v_after jsonb;
  v_since timestamptz;
  v_until timestamptz;
  v_at timestamptz;
  v_id uuid;
  v_out jsonb := '{}'::jsonb;
  v_rows jsonb;
  v_last timestamptz;
  v_next jsonb;
begin
  if v_uid is null then
    raise exception 'pull_changes: no authenticated user' using errcode = '28000';
  end if;

  if page_size < 1 then
    raise exception 'pull_changes: page_size must be at least 1' using errcode = '22023';
  end if;

  if page_after is null then
    v_since := coalesce(last_pulled_at, '-infinity');
    v_until := v_now - v_overlap;
    v_at := v_since;
    v_id := v_last_id;
  else
    v_after := page_after::jsonb;
    v_step := array_position(v_tables, v_after->>'table');
    v_since := (v_after->>'since')::timestamptz;
    v_until := (v_after->>'until')::timestamptz;
    v_at := (v_after->>'at')::timestamptz;
    v_id := (v_after->>'id')::uuid;
    if v_step is null or v_since is null or v_until is null or v_at is null or v_id is null
      or v_after->>'uid' is distinct from v_uid::text then
      raise exception 'pull_changes: not a position of this download' using errcode = '22023';
    end if;
  end if;

  if v_step <= array_position(v_tables, 'dives') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(d)) order by d.updated_at, d.id), '[]'::jsonb),
           max(d.updated_at)
      into v_rows, v_last
      from (select t.* from public.dives as t
             where t.user_id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as d;
    v_out := v_out || jsonb_build_object('dives', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dives', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'certifications') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(c)) order by c.updated_at, c.id), '[]'::jsonb),
           max(c.updated_at)
      into v_rows, v_last
      from (select t.* from public.certifications as t
             where t.user_id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as c;
    v_out := v_out || jsonb_build_object('certifications', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'certifications', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'gear_items') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(g)) order by g.updated_at, g.id), '[]'::jsonb),
           max(g.updated_at)
      into v_rows, v_last
      from (select t.* from public.gear_items as t
             where t.user_id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as g;
    v_out := v_out || jsonb_build_object('gear_items', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'gear_items', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'dive_samples') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(ds)) order by ds.updated_at, ds.id), '[]'::jsonb),
           max(ds.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_samples as t
             where t.user_id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as ds;
    v_out := v_out || jsonb_build_object('dive_samples', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_samples', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'profiles') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(p)) order by p.updated_at, p.id), '[]'::jsonb),
           max(p.updated_at)
      into v_rows, v_last
      from (select t.* from public.profiles as t
             where t.id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as p;
    v_out := v_out || jsonb_build_object('profiles', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'profiles', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'dive_sites') then
    select coalesce(jsonb_agg(public.sync_site(to_jsonb(s), s.location) order by s.updated_at, s.id), '[]'::jsonb),
           max(s.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_sites as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as s;
    v_out := v_out || jsonb_build_object('dive_sites', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_sites', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'dive_centers') then
    select coalesce(jsonb_agg(public.sync_site(to_jsonb(dc), dc.location) order by dc.updated_at, dc.id), '[]'::jsonb),
           max(dc.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_centers as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as dc;
    v_out := v_out || jsonb_build_object('dive_centers', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_centers', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  -- The diver's own versions of places (#55), after the places: a version is read over its place,
  -- so the place lands first. A value the place has just come to hold then reads as matching on the
  -- phone (it says nothing of a field equal to the public one) until the folded version follows,
  -- perhaps a page later; the other way round, the old public value would show in between.
  if v_step <= array_position(v_tables, 'place_versions') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(pv)) order by pv.updated_at, pv.id), '[]'::jsonb),
           max(pv.updated_at)
      into v_rows, v_last
      from (select t.* from public.place_versions as t
             where t.user_id = v_uid
              and (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as pv;
    v_out := v_out || jsonb_build_object('place_versions', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'place_versions', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  -- The curated region list (#91), whole, as the catalogue is: nobody's rows, read by every phone.
  -- A pulled table only: `push_changes` names it nowhere, so no phone can write it.
  if v_step <= array_position(v_tables, 'dive_regions') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(r)) order by r.updated_at, r.id), '[]'::jsonb),
           max(r.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_regions as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as r;
    v_out := v_out || jsonb_build_object('dive_regions', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_regions', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  return jsonb_build_object(
    'server_time', public.iso_z(v_now),
    'last_pulled_at', public.iso_z(v_until),
    'next', case when v_left = 0 then (
      jsonb_build_object('uid', v_uid, 'since', v_since, 'until', v_until) || v_next
    )::text end,
    'changes', v_out
  );
end;
$$;


-- ─── pull_catalogue — a guest's download of the catalogue (#28) ──────────────────────────
--
-- Returns `{ server_time, last_pulled_at, next, changes: { dive_sites, dive_centers, dive_regions } }`:
-- `pull_changes`' envelope with the caller's own tables left out, because a guest has none.
--
-- WHY IT EXISTS. A guest — a phone with no account — reads the community catalogue since #28 (the
-- owner's call: an empty site picker is what a stranger would otherwise meet). `pull_changes`
-- cannot serve it: it refuses a caller with no `auth.uid()`, and it reads six private tables
-- `anon` has no privilege on. So this is the catalogue half on its own.
--
-- IT ASKS FOR NO SESSION, AND THAT IS THE POINT. There is no `auth.uid()` here and no `28000`.
-- It runs as the caller (`security invoker`), so file 3's policies decide what it returns: the
-- `*_select_guest` policies for `anon`, the signed-in ones for anybody else. A place in review or
-- kept private is its creator's alone (#54), and that is decided in those policies: a guest's
-- download brings every place that has been public and no other, with no filter of its own.
--
-- THE THREE READS ARE `pull_changes`' THREE, VERBATIM — the same tables, the same `where`, the
-- same rendering through `sync_site` / `sync_row`, and so the same wire rows a signed-in phone
-- gets. They are copied rather than shared through a helper so that `pull_changes`' body stays as
-- it was; src/db/syncRpcParity.test.ts holds the two copies to one text, so they cannot drift.
-- Tombstoned, `merged` and `hidden` rows come back for `pull_changes`' reason: a guest's dive that
-- points at a merged site has to be told where to move.
--
-- THE WATERMARK IS `pull_changes`' TOO — the server's clock, one minute early, for the reason
-- given there. A phone keeps it apart from its account's watermark (src/db/syncState.ts): the
-- guest download must never move the watermark the account's first pull starts from, or that
-- pull would skip every row of the account older than it.
--
-- THE PAGES ARE `pull_changes`' AS WELL (#76), without the `uid`: there is no account to tie a
-- position to, and every guest reads the same catalogue.
drop function if exists public.pull_catalogue(timestamptz);
create or replace function public.pull_catalogue(
  last_pulled_at timestamptz default null,
  page_size integer default null,
  page_after text default null
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_overlap constant interval := interval '1 minute';
  v_tables constant text[] := array['dive_sites', 'dive_centers', 'dive_regions'];
  -- The largest id there is: a bound of (a stamp, this) starts after every row with that stamp.
  v_last_id constant uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  v_left integer := page_size;
  v_step integer := 1;
  v_after jsonb;
  v_since timestamptz;
  v_until timestamptz;
  v_at timestamptz;
  v_id uuid;
  v_out jsonb := '{}'::jsonb;
  v_rows jsonb;
  v_last timestamptz;
  v_next jsonb;
begin
  if page_size < 1 then
    raise exception 'pull_catalogue: page_size must be at least 1' using errcode = '22023';
  end if;

  if page_after is null then
    v_since := coalesce(last_pulled_at, '-infinity');
    v_until := v_now - v_overlap;
    v_at := v_since;
    v_id := v_last_id;
  else
    v_after := page_after::jsonb;
    v_step := array_position(v_tables, v_after->>'table');
    v_since := (v_after->>'since')::timestamptz;
    v_until := (v_after->>'until')::timestamptz;
    v_at := (v_after->>'at')::timestamptz;
    v_id := (v_after->>'id')::uuid;
    if v_step is null or v_since is null or v_until is null or v_at is null or v_id is null then
      raise exception 'pull_catalogue: not a position of this download' using errcode = '22023';
    end if;
  end if;

  if v_step <= array_position(v_tables, 'dive_sites') then
    select coalesce(jsonb_agg(public.sync_site(to_jsonb(s), s.location) order by s.updated_at, s.id), '[]'::jsonb),
           max(s.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_sites as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as s;
    v_out := v_out || jsonb_build_object('dive_sites', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_sites', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'dive_centers') then
    select coalesce(jsonb_agg(public.sync_site(to_jsonb(dc), dc.location) order by dc.updated_at, dc.id), '[]'::jsonb),
           max(dc.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_centers as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as dc;
    v_out := v_out || jsonb_build_object('dive_centers', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_centers', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  if v_step <= array_position(v_tables, 'dive_regions') then
    select coalesce(jsonb_agg(public.sync_row(to_jsonb(r)) order by r.updated_at, r.id), '[]'::jsonb),
           max(r.updated_at)
      into v_rows, v_last
      from (select t.* from public.dive_regions as t
             where (t.updated_at, t.id) > (v_at, v_id)
             order by t.updated_at, t.id
             limit v_left) as r;
    v_out := v_out || jsonb_build_object('dive_regions', v_rows);
    v_left := v_left - jsonb_array_length(v_rows);
    if v_last is not null then
      v_next := jsonb_build_object('table', 'dive_regions', 'at', v_last, 'id', v_rows->-1->>'id');
    end if;
    v_at := v_since;
    v_id := v_last_id;
  end if;

  return jsonb_build_object(
    'server_time', public.iso_z(v_now),
    'last_pulled_at', public.iso_z(v_until),
    'next', case when v_left = 0 then (
      jsonb_build_object('since', v_since, 'until', v_until) || v_next
    )::text end,
    'changes', v_out
  );
end;
$$;


-- ─── start_over — §7.4's start over, in the account (#194) ────────────────────────────────
--
-- *Start over* deletes a diver's logbook, here and in the account, and the account survives. This is
-- the account's part: every live personal row of the caller's becomes a tombstone, in one statement per
-- table. Tombstones and never a purge (§7.4), because a tombstone is the only deletion §7 can carry to
-- a device that was not there; every other device hears of it on its next pull.
--
-- Until #194 the device wrote the tombstones and pushed them, so a dive it had not downloaded, or that
-- another device had sent since, stayed live and came back with the next sync.
--
-- The tables are the ones with a `user_id` that push_changes takes; syncRpcParity.test.ts holds the
-- list to file 2's, so a personal table added later cannot be left out. Not the community's places,
-- which belong to everyone who has dived them, and not `profiles`, which a device does not push.
--
-- `deleted_at` and `updated_at` are both the transaction clock, as push_changes stamps them (rule 3),
-- and the content is kept. `deleted_at is null` leaves a row deleted before as it is: restamping it
-- would send every old tombstone to every device again, and move the moment it was deleted. That is not
-- rule 4's filter: nothing here is read to be sent.
--
-- The device calls it with the diver waiting, after its own push, and erases itself only once this has
-- answered (src/cloud/localLogbook.ts). It is never kept for a later sync: it deletes whatever the
-- account holds when it runs, and by then that could be months of another device's dives.
--
-- No argument, like `delete_account`: there is nothing through which another account could be named.
-- SECURITY INVOKER like the rest of this file, so file 3's UPDATE policies apply on top of the `where`.
-- Answers with how many rows it tombstoned, which the app does not show.
create or replace function public.start_over()
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := now();
  v_rows bigint;
  v_tombstoned bigint := 0;
begin
  if v_uid is null then
    raise exception 'start_over: no authenticated user' using errcode = '28000';
  end if;

  update public.dives set deleted_at = v_now, updated_at = v_now
   where user_id = v_uid and deleted_at is null;
  get diagnostics v_rows = row_count;
  v_tombstoned := v_tombstoned + v_rows;

  update public.certifications set deleted_at = v_now, updated_at = v_now
   where user_id = v_uid and deleted_at is null;
  get diagnostics v_rows = row_count;
  v_tombstoned := v_tombstoned + v_rows;

  update public.gear_items set deleted_at = v_now, updated_at = v_now
   where user_id = v_uid and deleted_at is null;
  get diagnostics v_rows = row_count;
  v_tombstoned := v_tombstoned + v_rows;

  update public.place_versions set deleted_at = v_now, updated_at = v_now
   where user_id = v_uid and deleted_at is null;
  get diagnostics v_rows = row_count;
  v_tombstoned := v_tombstoned + v_rows;

  update public.dive_samples set deleted_at = v_now, updated_at = v_now
   where user_id = v_uid and deleted_at is null;
  get diagnostics v_rows = row_count;
  v_tombstoned := v_tombstoned + v_rows;

  -- #43: a tombstoned dive takes its review along (file 19's trigger); a centre's has no dive behind it.
  perform public.delete_my_center_reviews();

  return jsonb_build_object('tombstoned', v_tombstoned);
end;
$$;


-- ─── privileges ──────────────────────────────────────────────────────────────────────────
--
-- A new function is executable by PUBLIC in Postgres, and on Supabase also by `anon` and
-- `authenticated` by name: the project's default privileges grant both client roles EXECUTE on
-- every new function in `public`, and `revoke … from public` does not take that away (#60, seen on
-- the owner's project). `anon` is the role the publishable key inside a downloadable app
-- authenticates as. So each function is revoked from all three by name first, then granted:
-- `authenticated` everything, and `anon` exactly what a guest's catalogue download needs (#28) —
-- `pull_catalogue` and the three functions it renders rows with, which run as the invoker and so
-- need EXECUTE of their own. Push and the signed-in pull are never a guest's. (Studio connects as
-- the owner, which needs no grant.)
revoke all on function public.iso_z(timestamptz) from public, anon, authenticated;
revoke all on function public.sync_row(jsonb) from public, anon, authenticated;
revoke all on function public.sync_site(jsonb, extensions.geography) from public, anon, authenticated;
revoke all on function public.sync_json_array(jsonb) from public, anon, authenticated;
revoke all on function public.sync_reject_unknown_keys(text, jsonb, text[]) from public, anon, authenticated;
revoke all on function public.push_changes(jsonb) from public, anon, authenticated;
revoke all on function public.pull_changes(timestamptz, integer, text) from public, anon, authenticated;
revoke all on function public.pull_catalogue(timestamptz, integer, text) from public, anon, authenticated;
revoke all on function public.start_over() from public, anon, authenticated;

grant execute on function public.iso_z(timestamptz) to anon, authenticated;
grant execute on function public.sync_row(jsonb) to anon, authenticated;
grant execute on function public.sync_site(jsonb, extensions.geography) to anon, authenticated;
grant execute on function public.sync_json_array(jsonb) to authenticated;
grant execute on function public.sync_reject_unknown_keys(text, jsonb, text[]) to authenticated;
grant execute on function public.push_changes(jsonb) to authenticated;
grant execute on function public.pull_changes(timestamptz, integer, text) to authenticated;
grant execute on function public.pull_catalogue(timestamptz, integer, text) to anon, authenticated;
grant execute on function public.start_over() to authenticated;

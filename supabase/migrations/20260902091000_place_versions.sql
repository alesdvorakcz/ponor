-- Ponor · #55 · 11 of 11 — your own version of a site or centre
--
-- A diver may keep their own values for a public site or centre ("Only me") without asking anyone:
-- the place stays as everyone sees it, and the diver reads their own values over it. This file holds
-- the table those values live in, its rules, the one comparison the rest of #55 shares, and what
-- keeps a version right when a suggestion is filed or closed and when a public place changes.
--
--   place_versions      one row per diver per place they hold a version of — private
--   place_value_equal   whether two values of one field are the same value, by the phone's rule
--   mark_version_waiting, clear_version_marks, write_late_version, move_place_versions
--                       a suggestion marks the sender's version, closing it clears the marks, a late
--                       edit becomes a version, a merge moves versions — for files 6 and 10
--   version_home, move_late_versions
--                       where a version of a place merged away lives (its survivor), and a version a
--                       push stored after the merge moved on to it — for files 4 and 10
--   forget_suggestion_marks, fold_place_versions, fold_version_at_write
--                       the triggers: a deleted suggestion takes its marks; a value that now
--                       matches the public place folds away, and a version written holding one
--                       stores it without
--
-- THE TABLE. The key is `(user_id, id)`: `id` is the PLACE's own id (a site's or a centre's), so two
-- divers may hold a version of one place and each row is found by who and which place, with no id of
-- its own and no default. `kind` is `site` or `center`, the phone's word (`PlaceKind`); the review
-- functions of file 10 say `centre`, and whatever calls them translates. `fields` holds only the
-- values that are the diver's, keyed by the names the push uses (`suggestible_fields`' keys, the
-- position as a `latitude` / `longitude` pair). `waiting` is `{ field: suggestion id }`: which of
-- those fields wait on a suggestion the diver sent, and which one. It is the server's word: the push
-- never takes it from a phone. A version with no field left is a tombstone (`deleted_at`) and is
-- revived under the same id when the diver makes another.
--
-- Private as `gear_items` is (file 3): a diver reads, inserts and updates their own rows, and
-- nothing else. No client role deletes (the row becomes a tombstone), and a guest has no grant at all.
-- The account's deletion takes the diver's rows (`on delete cascade`, §5).

set search_path = public, extensions;

create table if not exists public.place_versions (
  id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  fields jsonb not null default '{}',
  waiting jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);

-- The pull pages a diver's rows by `updated_at`; the folds and the review functions look a place up
-- by its id across every diver.
create index if not exists place_versions_user_updated_idx on public.place_versions (user_id, updated_at);
create index if not exists place_versions_id_idx on public.place_versions (id);

alter table public.place_versions enable row level security;
revoke all on table public.place_versions from anon, authenticated;
grant select, insert, update on table public.place_versions to authenticated;

drop policy if exists place_versions_select_own on public.place_versions;
create policy place_versions_select_own on public.place_versions
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists place_versions_insert_own on public.place_versions;
create policy place_versions_insert_own on public.place_versions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists place_versions_update_own on public.place_versions;
create policy place_versions_update_own on public.place_versions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── place_value_equal — the one rule for "the same value" ──────────────────────────────────
--
-- The server twin of `sameValue` / `plain` in src/domain/suggestion.ts, tied to it by a parity test:
-- text is trimmed (as JavaScript's `trim` does: newlines, tabs and NBSP too) and `''` is the same as nothing; JSON `null` and SQL null are nothing too; a list
-- of one of the four set fields (`entry`, `site_types`, `services`, `agencies`; the phone's rows say
-- `siteTypes`) is compared without order, every other list in order (`alt_names` is ordered); numbers
-- by value (`18` is `18.0`, which jsonb already does). Immutable, so it may sit in an index or a
-- check later; it reads nothing.
create or replace function public.place_value_equal(p_field text, p_a jsonb, p_b jsonb)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  a jsonb := p_a;
  b jsonb := p_b;
  t text;
  -- JavaScript's String.prototype.trim, spelled out (WhiteSpace and LineTerminator): tab, LF, VT, FF,
  -- CR, space, NBSP, U+1680, U+2000-200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF. btrim strips
  -- spaces only, and `\s` depends on the locale. Trimmed at the ends only, the way `trim` does.
  ws constant text := E'^[\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$';
begin
  if jsonb_typeof(a) = 'string' then
    t := regexp_replace(a #>> '{}', ws, '', 'g');
    a := case when t = '' then null else to_jsonb(t) end;
  elsif jsonb_typeof(a) = 'null' then
    a := null;
  end if;
  if jsonb_typeof(b) = 'string' then
    t := regexp_replace(b #>> '{}', ws, '', 'g');
    b := case when t = '' then null else to_jsonb(t) end;
  elsif jsonb_typeof(b) = 'null' then
    b := null;
  end if;

  if a is null or b is null then
    return a is null and b is null;
  end if;

  if jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array'
     and p_field in ('entry', 'site_types', 'siteTypes', 'services', 'agencies') then
    return coalesce((select jsonb_agg(e order by e) from jsonb_array_elements(a) as x(e)), '[]'::jsonb)
         = coalesce((select jsonb_agg(e order by e) from jsonb_array_elements(b) as y(e)), '[]'::jsonb);
  end if;

  return a = b;
end $$;

-- ─── Who may run it ──────────────────────────────────────────────────────────────────────────
--
-- Revoked by name from both client roles as well as PUBLIC (#60: Supabase's default privileges grant
-- `anon` and `authenticated` EXECUTE on every new function). Then one grant, to a signed-in diver:
-- the push runs as its caller and calls this.
revoke all on function public.place_value_equal(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.place_value_equal(text, jsonb, jsonb) to authenticated;


-- ─── The server keeps a version right (#55) ──────────────────────────────────────────────────
--
-- `waiting` is the server's word (the push never takes it from a phone), so the server says how a
-- suggestion ended: a suggestion marks the fields of the sender's version it proposes (file 6),
-- applying or declining it takes its marks away (file 10), and so does deleting it (a trigger). A late
-- edit of a place that went public becomes the editor's version, waiting (file 10's
-- `file_late_edit`) — on nothing, when a suspended diver's files no suggestion (#57) — and a merge
-- moves versions to the survivor (`merge_place`). Whenever a public place changes, by any of those
-- or by hand, a version's field that now equals the place's value folds away, and whenever a
-- version is written, a field it holds equal to the place's value is not stored (the two triggers
-- at the end).
--
-- THE POSITION IS ONE VALUE. A version holds it as the `latitude` / `longitude` pair, and the
-- phone reads a version holding one of the two as no position of the diver's. So the pair is
-- marked together (both the suggestion's), folded together (both equal to the place's), gained
-- together in a merge (when the survivor's version holds neither), and a late edit of one
-- coordinate is completed with the place's other one, which is the one the diver kept.
--
-- Every function here but the next two runs as its owner: each writes a row of a diver the caller
-- is not (the suggester's, every holder's), and the client roles have no grant on any of them. They
-- are called by file 6's and file 10's `security definer` functions and fired by the two triggers.
-- `version_home` and `move_late_versions` run as their caller, the push's diver among them.
-- None raises on a version it cannot read (`fields` or `waiting` that is not an object, written by
-- hand): a version must never fail a diver's push, an import, or the admin's action.

-- The place a diver's version of `p_place` lives at: the survivor `merged_into` names when the
-- place was merged away (a merge is one hop, file 10), else the place itself. A phone can save a
-- version of a place, or edit a place of its own, before a merge reaches it, and send it after.
-- Written to the merged place it would sit where no reader looks — every read on the phone skips a
-- merged place, and the merge already moved that diver's version on — so whatever writes a version
-- from a phone's word (the push, a late edit) writes it here, and clearing a mark looks here too.
-- `security invoker`, and the one helper here a diver may call: it reads the places with the
-- caller's rights, so it tells a diver nothing file 3's policies do not already show them, and as
-- the owner (inside the functions below) it sees every place.
create or replace function public.version_home(p_place uuid)
  returns uuid
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select coalesce(
    (select p.merged_into from public.dive_sites as p where p.id = p_place and p.status = 'merged'),
    (select p.merged_into from public.dive_centers as p where p.id = p_place and p.status = 'merged'),
    p_place);
$$;

-- The versions a push just stored (push_changes, file 4) whose place was merged away move on to the
-- survivor, and the merged place's row becomes a tombstone again; it answers how many moved. Each
-- is the diver's latest word about that place, which is now the survivor, so it is laid over the
-- diver's version of the survivor: each field it holds replaces the survivor's (the position as the
-- pair: holding either coordinate, it replaces both), every other field of the survivor's stays,
-- and a mark stays only on a field whose value it left as it was (the push's own rule for
-- `waiting`); no version of the survivor, or a tombstone, and it becomes that version, holding its
-- fields alone. This is a late edit's rule (`write_late_version`, below), not the merge's: the
-- merge kept the survivor's own value because both were there at once, while this one came after,
-- and the survivor's value may be the merged place's own older one that the merge moved on. What
-- it lays over was stored by the push, so it is already held to the allow-list. Stamped `now()`,
-- which inside the push's transaction is the push's own `v_now`; the caller names no time, so no
-- row of theirs takes a stamp the server did not make (file 4's rule). `security invoker`, as the
-- push is: it reads and writes the caller's own rows under file 11's policies, so a diver calling it
-- does nothing a push of theirs could not.
create or replace function public.move_late_versions(p_ids uuid[])
  returns integer
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v record;
  v_held jsonb;
  v_waiting jsonb;
  v_live boolean;
  v_fields jsonb;
  v_moved integer := 0;
begin
  if v_uid is null then
    return 0;
  end if;

  for v in
    select t.id, t.kind, t.fields, public.version_home(t.id) as home
      from public.place_versions as t
     where t.user_id = v_uid and t.id = any (p_ids) and t.deleted_at is null
       and jsonb_typeof(t.fields) = 'object'
       and public.version_home(t.id) <> t.id
  loop
    v_held := null;
    v_waiting := null;
    v_live := null;
    select h.fields, h.waiting, h.deleted_at is null into v_held, v_waiting, v_live
      from public.place_versions as h
     where h.user_id = v_uid and h.id = v.home
       for update;
    if v_live is not true or jsonb_typeof(v_held) is distinct from 'object' then
      v_held := '{}'::jsonb;
      v_waiting := '{}'::jsonb;
    elsif jsonb_typeof(v_waiting) is distinct from 'object' then
      v_waiting := '{}'::jsonb;
    end if;

    v_fields := (case when v.fields ? 'latitude' or v.fields ? 'longitude'
                      then v_held - 'latitude' - 'longitude' else v_held end) || v.fields;
    select coalesce(jsonb_object_agg(w.key, w.value), '{}'::jsonb)
      into v_waiting
      from jsonb_each(v_waiting) as w
     where public.place_value_equal(w.key, v_held -> w.key, v_fields -> w.key);

    insert into public.place_versions as t (id, user_id, kind, fields, waiting, created_at, updated_at)
      values (v.home, v_uid, v.kind, v_fields, v_waiting, now(), now())
      on conflict (user_id, id) do update set
        kind = excluded.kind, fields = excluded.fields, waiting = excluded.waiting,
        updated_at = excluded.updated_at, deleted_at = null;

    update public.place_versions as t
       set fields = '{}'::jsonb, waiting = '{}'::jsonb, deleted_at = now(), updated_at = now()
     where t.user_id = v_uid and t.id = v.id;
    v_moved := v_moved + 1;
  end loop;
  return v_moved;
end;
$$;

-- The fields of `p_fields` that `p_user`'s live version of `p_place` holds with the same value get
-- `waiting[field] = p_edit`. A field the version does not hold, or holds with another value (the
-- diver changed it after sending), is not marked; no version, or a tombstone, marks nothing.
create or replace function public.mark_version_waiting(p_user uuid, p_place uuid, p_fields jsonb, p_edit uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_marks jsonb;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then
    return;
  end if;

  select coalesce(jsonb_object_agg(f.key, to_jsonb(p_edit)), '{}'::jsonb)
    into v_marks
    from public.place_versions as v
    cross join lateral jsonb_each(p_fields) as f
   where v.user_id = p_user and v.id = p_place and v.deleted_at is null
     and case when f.key in ('latitude', 'longitude')
              then v.fields ? 'latitude' and v.fields ? 'longitude'
               and p_fields ? 'latitude' and p_fields ? 'longitude'
               and public.place_value_equal('latitude', v.fields -> 'latitude', p_fields -> 'latitude')
               and public.place_value_equal('longitude', v.fields -> 'longitude', p_fields -> 'longitude')
              else v.fields ? f.key and public.place_value_equal(f.key, v.fields -> f.key, f.value) end;

  if v_marks <> '{}'::jsonb then
    update public.place_versions as v
       set waiting = (case when jsonb_typeof(v.waiting) = 'object' then v.waiting else '{}'::jsonb end)
                     || v_marks,
           updated_at = now()
     where v.user_id = p_user and v.id = p_place and v.deleted_at is null;
  end if;
end;
$$;

-- Every mark carrying `p_edit` leaves `p_user`'s version of `p_place` — or of its survivor, where a
-- late edit of a place merged away put its version (`version_home`) — which is stamped when one
-- did. The suggestion was applied, declined or deleted; the field stays the diver's, no longer
-- waiting, unless the place now holds the same value (the fold takes it then).
create or replace function public.clear_version_marks(p_user uuid, p_place uuid, p_edit uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  update public.place_versions as v
     set waiting = coalesce((select jsonb_object_agg(w.key, w.value)
                               from jsonb_each(v.waiting) as w
                              where w.value is distinct from to_jsonb(p_edit)), '{}'::jsonb),
         updated_at = now()
   where v.user_id = p_user and v.id in (p_place, public.version_home(p_place))
     and exists (select 1
                   from jsonb_each(case when jsonb_typeof(v.waiting) = 'object'
                                        then v.waiting else '{}'::jsonb end) as w
                  where w.value = to_jsonb(p_edit));
end;
$$;

-- A late edit (#54) becomes `p_user`'s version of `p_place`, waiting on it: the version is made,
-- or its tombstone revived (holding the late fields alone), or a live one takes the late fields
-- over its own; each late field is marked with `p_edit`. `p_kind` is the version's word, `site` or
-- `center`; `file_late_edit` translates its `centre`. Its fields are already held to the allow-list.
-- A place merged away — a diver's own new place the admin found to be a duplicate, edited on their
-- phone before the merge reached it — has its version at the survivor (`version_home`); the edit
-- itself stays filed on the merged place, as #54 files it, and closing it clears the marks there.
-- No suggestion (`p_edit` null: a suspended diver's late edit files none, #57) is nothing to wait
-- on: no late field is marked, and a mark one of them held goes, since it was for an older value.
-- A mark is never null: the phone reads any mark as waiting, and no suggestion closing would clear it.
create or replace function public.write_late_version(
  p_user uuid, p_kind text, p_place uuid, p_fields jsonb, p_edit uuid
)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_fields jsonb := p_fields;
  v_place jsonb;
  v_marks jsonb;
  v_unmarked text[] := '{}';
begin
  if jsonb_typeof(v_fields) is distinct from 'object' or v_fields = '{}'::jsonb then
    return;
  end if;

  -- One coordinate changed: the other is the place's, which the diver's push left as it was.
  if (v_fields ? 'latitude') <> (v_fields ? 'longitude') then
    if p_kind = 'site' then
      select public.sync_site(to_jsonb(p), p.location) into v_place from public.dive_sites as p where p.id = p_place;
    else
      select public.sync_site(to_jsonb(p), p.location) into v_place from public.dive_centers as p where p.id = p_place;
    end if;
    v_fields := v_fields || jsonb_build_object(
      'latitude', coalesce(v_fields -> 'latitude', v_place -> 'latitude'),
      'longitude', coalesce(v_fields -> 'longitude', v_place -> 'longitude'));
  end if;

  if p_edit is null then
    v_marks := '{}'::jsonb;
    v_unmarked := array(select jsonb_object_keys(v_fields));
  else
    select jsonb_object_agg(k.key, to_jsonb(p_edit)) into v_marks from jsonb_object_keys(v_fields) as k(key);
  end if;

  insert into public.place_versions as t (id, user_id, kind, fields, waiting)
    values (public.version_home(p_place), p_user, p_kind, v_fields, v_marks)
    on conflict (user_id, id) do update set
      kind = excluded.kind,
      fields = (case when t.deleted_at is null and jsonb_typeof(t.fields) = 'object' then t.fields else '{}'::jsonb end)
               || excluded.fields,
      waiting = ((case when t.deleted_at is null and jsonb_typeof(t.waiting) = 'object' then t.waiting else '{}'::jsonb end)
                 - v_unmarked)
                || excluded.waiting,
      updated_at = now(),
      deleted_at = null;
end;
$$;

-- `merge_place` moved `p_from` into `p_into`. For each diver with a live version of `p_from`: with
-- no live version of the survivor, theirs is made (or its tombstone revived) holding the merged
-- version's fields; with one, it gains every field it does not hold (the position only when it
-- holds neither coordinate) and keeps its own. No mark moves: the merged place's suggestions stay
-- where they are (#54). Every version of `p_from` then becomes a tombstone holding nothing.
create or replace function public.move_place_versions(p_from uuid, p_into uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v record;
  v_held jsonb;
  v_live boolean;
  v_gained jsonb;
begin
  for v in
    select f.user_id, f.kind, f.fields
      from public.place_versions as f
     where f.id = p_from and f.deleted_at is null and jsonb_typeof(f.fields) = 'object'
  loop
    v_held := null;
    v_live := null;
    select t.fields, t.deleted_at is null into v_held, v_live
      from public.place_versions as t where t.user_id = v.user_id and t.id = p_into;

    if v_live is not true or jsonb_typeof(v_held) is distinct from 'object' then
      insert into public.place_versions as t (id, user_id, kind, fields, waiting)
        values (p_into, v.user_id, v.kind, v.fields, '{}'::jsonb)
        on conflict (user_id, id) do update set
          kind = excluded.kind, fields = excluded.fields, waiting = '{}'::jsonb, updated_at = now(), deleted_at = null;
    else
      select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
        into v_gained
        from jsonb_each(v.fields) as e
       where not v_held ? e.key
         and not (e.key in ('latitude', 'longitude') and (v_held ? 'latitude' or v_held ? 'longitude'));
      if v_gained <> '{}'::jsonb then
        update public.place_versions as t
           set fields = t.fields || v_gained, updated_at = now()
         where t.user_id = v.user_id and t.id = p_into;
      end if;
    end if;
  end loop;

  update public.place_versions as t
     set fields = '{}'::jsonb, waiting = '{}'::jsonb, updated_at = now(), deleted_at = now()
   where t.id = p_from and t.deleted_at is null;
end;
$$;

-- ─── forget_suggestion_marks — a suggestion deleted takes its marks ──────────────────────────
--
-- A suggestion deleted rather than closed — by `erase_place`, the catalogue reset, or by hand in
-- Studio — would otherwise leave its sender's field *waiting* for ever, and a waiting field offers
-- no *Use the public version*. A suggestion of nobody's (the import's, a departed diver's) has no
-- version to clear, so the trigger does not fire for it.
create or replace function public.forget_suggestion_marks()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if tg_table_name = 'site_edits' then
    perform public.clear_version_marks(old.suggested_by, old.site_id, old.id);
  else
    perform public.clear_version_marks(old.suggested_by, old.center_id, old.id);
  end if;
  return null;
end;
$$;

create or replace trigger site_edits_forget_marks
  after delete on public.site_edits
  for each row when (old.suggested_by is not null)
  execute function public.forget_suggestion_marks();

create or replace trigger center_edits_forget_marks
  after delete on public.center_edits
  for each row when (old.suggested_by is not null)
  execute function public.forget_suggestion_marks();

-- ─── fold_place_versions — a value that now matches folds away ──────────────────────────────
--
-- Whenever a public place's suggestible column or position changes — an applied suggestion or late
-- edit, the catalogue import and its reset, a hand edit in Studio — every live version of that place
-- drops each field that now equals the place's value, with its mark, and is stamped; a version left
-- with no field becomes a tombstone. It reaches every diver who held that value, not only the one who
-- suggested it. The place is rendered by `sync_site`, so its keys are the push's (the position as the
-- pair, a site's sets as `site_types`), and compared by `place_value_equal`. `security definer`: the
-- rows it changes are other divers'. The trigger's `when` names the columns `suggestible_fields`
-- allows (`location` for the pair; own_versions.sql ties the two), so an update of anything else
-- — a status, a stamp, research — does not run it; on a place nobody holds a live version of, which
-- is nearly every place an import run changes, it is one probe of `place_versions (id)`.
create or replace function public.fold_place_versions()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_kind constant text := case tg_table_name when 'dive_sites' then 'site' else 'center' end;
  v_place jsonb;
begin
  if not exists (select 1 from public.place_versions as v where v.id = new.id and v.deleted_at is null) then
    return null;
  end if;
  v_place := public.sync_site(to_jsonb(new), new.location);

  with matched as (
    select v.user_id, array_agg(f.key) as keys
      from public.place_versions as v
      cross join lateral jsonb_each(case when jsonb_typeof(v.fields) = 'object'
                                         then v.fields else '{}'::jsonb end) as f
     where v.id = new.id and v.kind = v_kind and v.deleted_at is null
       and case when f.key in ('latitude', 'longitude')
                then public.place_value_equal('latitude', v.fields -> 'latitude', v_place -> 'latitude')
                 and public.place_value_equal('longitude', v.fields -> 'longitude', v_place -> 'longitude')
                else public.place_value_equal(f.key, f.value, v_place -> f.key) end
     group by v.user_id
  )
  update public.place_versions as v
     set fields = v.fields - m.keys,
         waiting = case when v.fields - m.keys = '{}'::jsonb
                          or jsonb_typeof(v.waiting) is distinct from 'object' then '{}'::jsonb
                        else v.waiting - m.keys end,
         updated_at = now(),
         deleted_at = case when v.fields - m.keys = '{}'::jsonb then now() end
    from matched as m
   where v.id = new.id and v.user_id = m.user_id;
  return null;
end;
$$;

create or replace trigger dive_sites_fold_versions
  after update on public.dive_sites
  for each row when (
    (old.name, old.country, old.location, old.salinity, old.water_body, old.entry, old.max_depth_m,
     old.altitude_m, old.site_types, old.suitable_for, old.alt_names, old.description, old.wreck_name,
     old.wreck_sunk_year)
    is distinct from
    (new.name, new.country, new.location, new.salinity, new.water_body, new.entry, new.max_depth_m,
     new.altitude_m, new.site_types, new.suitable_for, new.alt_names, new.description, new.wreck_name,
     new.wreck_sunk_year))
  execute function public.fold_place_versions();

create or replace trigger dive_centers_fold_versions
  after update on public.dive_centers
  for each row when (
    (old.name, old.country, old.location, old.website, old.address, old.phone, old.email,
     old.opening_hours, old.services, old.agencies, old.description)
    is distinct from
    (new.name, new.country, new.location, new.website, new.address, new.phone, new.email,
     new.opening_hours, new.services, new.agencies, new.description))
  execute function public.fold_place_versions();

-- ─── fold_version_at_write — a version never stores the public value ────────────────────────
--
-- The fold above runs when the PLACE changes. A version can also come to hold a field equal to
-- the place's from its own side, and then that stale value would shadow the next public correction
-- of the field for its diver: a push of a row the phone saved before the place changed (its copy
-- goes up after an applied suggestion folded the server's), a merge giving the survivor's version a
-- field the survivor already has, a hand edit. So EVERY write of a version — the push, a merge, a
-- late edit, a mark, by hand — drops each field equal to the place's value (the position as the
-- pair, as above) with its mark, and a version left with no field is a tombstone (`fields` and
-- `waiting` `{}`, `deleted_at` set). The place is read as the fold above reads it (`sync_site`,
-- `place_value_equal`): the live place, `site` in `dive_sites` and `center` in `dive_centers`. A
-- place the server does not hold, or that was never public, has no public value and folds nothing
-- (a version of it is stored as written, file 4's rule). It changes only the row being written and
-- stamps nothing — whoever writes stamps `updated_at` — and on the fold above's own update it finds
-- nothing more to drop. `security definer`: the place may be one the writer cannot read. A `fields`
-- that is not an object is left as it is (a version never fails a write).
create or replace function public.fold_version_at_write()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_place jsonb;
  v_keys text[];
begin
  if jsonb_typeof(new.fields) is distinct from 'object' then
    return new;
  end if;

  if new.kind = 'site' then
    select public.sync_site(to_jsonb(p), p.location) into v_place
      from public.dive_sites as p
     where p.id = new.id and p.deleted_at is null and p.approved_at is not null;
  elsif new.kind = 'center' then
    select public.sync_site(to_jsonb(p), p.location) into v_place
      from public.dive_centers as p
     where p.id = new.id and p.deleted_at is null and p.approved_at is not null;
  end if;

  if v_place is not null then
    select array_agg(f.key) into v_keys
      from jsonb_each(new.fields) as f
     where case when f.key in ('latitude', 'longitude')
                then public.place_value_equal('latitude', new.fields -> 'latitude', v_place -> 'latitude')
                 and public.place_value_equal('longitude', new.fields -> 'longitude', v_place -> 'longitude')
                else public.place_value_equal(f.key, f.value, v_place -> f.key) end;
    if v_keys is not null then
      new.fields := new.fields - v_keys;
      new.waiting := case when jsonb_typeof(new.waiting) = 'object' then new.waiting - v_keys else '{}'::jsonb end;
    end if;
  end if;

  -- Nothing of the diver's left, however it came to be empty: a tombstone. A write that empties a
  -- live row before an upsert's update sets `deleted_at = null` again (a merge reviving the
  -- survivor's tombstone) is caught here on that update.
  if new.fields = '{}'::jsonb then
    new.waiting := '{}'::jsonb;
    new.deleted_at := coalesce(new.deleted_at, now());
  end if;
  return new;
end;
$$;

create or replace trigger place_versions_fold_at_write
  before insert or update on public.place_versions
  for each row
  execute function public.fold_version_at_write();

-- None of these is a client's to call: revoked by name from both client roles as well as PUBLIC
-- (#60), and granted to nobody. A trigger function needs no grant to fire.
revoke all on function public.mark_version_waiting(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.clear_version_marks(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.write_late_version(uuid, text, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.move_place_versions(uuid, uuid) from public, anon, authenticated;
revoke all on function public.forget_suggestion_marks() from public, anon, authenticated;
revoke all on function public.fold_place_versions() from public, anon, authenticated;
revoke all on function public.fold_version_at_write() from public, anon, authenticated;

-- The two the push calls as its diver (file 4): revoked from PUBLIC and the guest, granted to a
-- signed-in diver, as `place_value_equal` is.
revoke all on function public.version_home(uuid) from public, anon, authenticated;
grant execute on function public.version_home(uuid) to authenticated;
revoke all on function public.move_late_versions(uuid[]) from public, anon, authenticated;
grant execute on function public.move_late_versions(uuid[]) to authenticated;

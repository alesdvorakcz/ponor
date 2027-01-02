-- Ponor · #56 · 13 of 13 — the admin area: who the admin is
--
-- Until #56 the admin worked in Studio, calling file 10's and file 12's actions as the project's
-- owner. The web app's admin area (#56) works from a signed-in diver's session instead, so the
-- server has to know who may. This file holds that, and the functions the area calls are added
-- below it as they are built; each one calls `require_admin` first.
--
--   admins                 one row per admin account
--   require_admin()        raises 42501 'admin only' unless the caller is in `admins` — granted to nobody;
--                          every `admin_*` function (definers, so they run as the owner) calls it first
--   caller_is_admin()      the caller's own answer, for the web app to show its Admin section — the one
--                          door to `admins` a diver has, like `caller_is_trusted` (file 10)
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY THE ADMIN IS A TABLE FILLED IN STUDIO AND NEVER IN A FILE
--
-- A file is pasted to a project and kept in a public repository: an address or an account id in
-- it would be published, and a second project (or a test database) would grant the same person
-- the same power. So no migration inserts a row. The owner adds himself once, in Studio, by
-- address:
--
--   insert into public.admins (user_id) select id from auth.users where email = '<address>' on conflict do nothing;
--
-- The row goes with the account (`on delete cascade`), and nothing a client can call writes it.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements and `create or replace
-- function`, so pasting this file twice changes nothing.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The table ───────────────────────────────────────────────────────────────────────────

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Closed to every client role, as file 12's two: no policy, no grant. `require_admin` and
-- `caller_is_admin` read it as their owner.
alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;


-- ─── require_admin — the guard ───────────────────────────────────────────────────────────
--
-- 42501 is what a missing privilege raises, so the app reads "not the admin" and "no EXECUTE" alike.
-- A call with no one signed in has no `auth.uid()` and is refused too.
create or replace function public.require_admin()
  returns void
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins as a where a.user_id = auth.uid()) then
    raise exception 'admin only' using errcode = '42501';
  end if;
end;
$$;


-- ─── caller_is_admin — the caller's own answer ───────────────────────────────────────────
--
-- It takes no argument, so there is no parameter through which a diver could ask about somebody
-- else. `my_standing` (file 10) does not mention the admin: a phone never learns who one is.
create or replace function public.caller_is_admin()
  returns boolean
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
begin
  return exists (select 1 from public.admins as a where a.user_id = auth.uid());
end;
$$;


-- ─── Who may call what ───────────────────────────────────────────────────────────────────
--
-- Revoked from all three roles by name (#60), then one grant back: the diver's question about themselves.
revoke all on function public.require_admin() from public, anon, authenticated;
revoke all on function public.caller_is_admin() from public, anon, authenticated;

grant execute on function public.caller_is_admin() to authenticated;


-- ─── The wrappers over file 10's and file 12's functions ─────────────────────────────────
--
-- The review and moderation functions (approve_place … reinstate_diver) are granted to nobody: the
-- admin called them in Studio, as the project's owner. The web app's admin area calls these
-- instead, with a signed-in diver's session. Each one is a definer that asks `require_admin`
-- first, so a diver or a guest is refused with 42501 before anything is read, then calls the
-- original and returns what it returns. The originals' error codes pass through unchanged
-- (P0002 not there, 55000 wrong state, 22023 / 22001 / 42703 a value it cannot take).
--
-- Two do a little more:
--   admin_merge_place      first moves every place already merged into `p_id` to `p_into`, because
--                          `merge_place` refuses a place others are merged into (a chain), then
--                          merges `p_id` itself; answers how many it moved.
--   admin_edit_place and   close one research note of the same site in the same transaction, when
--   admin_hide_place       `p_close_note` names it. A note of another site, one already closed, or
--                          any note on a centre is 55000 and rolls the whole call back.

create or replace function public.admin_approve_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.approve_place(p_kind => p_kind, p_id => p_id);
end;
$$;

create or replace function public.admin_reject_place(p_kind text, p_id uuid, p_note text default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.reject_place(p_kind => p_kind, p_id => p_id, p_note => p_note);
end;
$$;

create or replace function public.admin_merge_place(p_kind text, p_id uuid, p_into uuid)
  returns integer
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_child uuid;
  v_moved integer := 0;
begin
  perform public.require_admin();

  if p_kind = 'site' then
    for v_child in select p.id from public.dive_sites as p where p.merged_into = p_id order by p.id loop
      perform public.merge_place(p_kind => p_kind, p_id => v_child, p_into => p_into);
      v_moved := v_moved + 1;
    end loop;
  elsif p_kind = 'centre' then
    for v_child in select p.id from public.dive_centers as p where p.merged_into = p_id order by p.id loop
      perform public.merge_place(p_kind => p_kind, p_id => v_child, p_into => p_into);
      v_moved := v_moved + 1;
    end loop;
  end if;

  perform public.merge_place(p_kind => p_kind, p_id => p_id, p_into => p_into);
  return v_moved;
end;
$$;

create or replace function public.admin_apply_place_edit(p_kind text, p_edit_id uuid, p_fields jsonb default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.apply_place_edit(p_kind => p_kind, p_edit_id => p_edit_id, p_fields => p_fields);
end;
$$;

create or replace function public.admin_reject_place_edit(p_kind text, p_edit_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.reject_place_edit(p_kind => p_kind, p_edit_id => p_edit_id);
end;
$$;

create or replace function public.admin_edit_place(p_kind text, p_id uuid, p_fields jsonb, p_close_note uuid default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.edit_place(p_kind => p_kind, p_id => p_id, p_fields => p_fields);
  if p_close_note is not null then
    update public.dive_site_review_notes as n set status = 'resolved', updated_at = now()
     where p_kind = 'site' and n.id = p_close_note and n.site_id = p_id and n.status = 'open';
    if not found then
      raise exception '%: the note % is not an open note of the % %', 'admin_edit_place', p_close_note, p_kind, p_id using errcode = '55000';
    end if;
  end if;
end;
$$;

create or replace function public.admin_hide_place(p_kind text, p_id uuid, p_close_note uuid default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.hide_place(p_kind => p_kind, p_id => p_id);
  if p_close_note is not null then
    update public.dive_site_review_notes as n set status = 'resolved', updated_at = now()
     where p_kind = 'site' and n.id = p_close_note and n.site_id = p_id and n.status = 'open';
    if not found then
      raise exception '%: the note % is not an open note of the % %', 'admin_hide_place', p_close_note, p_kind, p_id using errcode = '55000';
    end if;
  end if;
end;
$$;

create or replace function public.admin_unhide_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.unhide_place(p_kind => p_kind, p_id => p_id);
end;
$$;

create or replace function public.admin_close_report(p_id uuid, p_outcome text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.close_report(p_id => p_id, p_outcome => p_outcome);
end;
$$;

create or replace function public.admin_suspend_diver(p_user uuid, p_note text default null)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  return public.suspend_diver(p_user => p_user, p_note => p_note);
end;
$$;

create or replace function public.admin_reinstate_diver(p_user uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  perform public.reinstate_diver(p_user => p_user);
end;
$$;


-- ─── The admin's own writes ──────────────────────────────────────────────────────────────
--
-- Nothing in files 10 and 12 did these: they were an update in Studio. Each asks `require_admin`
-- first and stamps `updated_at` on the row it changes.
--
--   admin_close_review_note   an open note becomes `resolved` (P0002 no such note, 55000 not open)
--   admin_set_trust           a diver's `trust`: null · always · never (22023 any other word;
--                             P0002 no such account)
--   admin_set_diver_note      the admin's note on a diver, trimmed, blank = none (22001 past 1,000)
--   admin_set_trusted_after   how many approvals through review make a diver trusted, 1 to 100
--   admin_mark_research       asks research to look at a site next: an open `research` note
--                             written by no research pass (neither stamp), so an import's rerun,
--                             which deletes only research's own open notes, leaves it
--   admin_unmark_research     resolves that mark; none open is nothing to do

create or replace function public.admin_close_review_note(p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  update public.dive_site_review_notes as n set status = 'resolved', updated_at = now()
   where n.id = p_id and n.status = 'open';
  if not found then
    if not exists (select 1 from public.dive_site_review_notes as n where n.id = p_id) then
      raise exception '%: there is no note %', 'admin_close_review_note', p_id using errcode = 'P0002';
    end if;
    raise exception '%: the note % is not open', 'admin_close_review_note', p_id using errcode = '55000';
  end if;
end;
$$;

create or replace function public.admin_set_trust(p_user uuid, p_trust text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  if p_trust is not null and p_trust not in ('always', 'never') then
    raise exception '%: trust is always, never or null, not %', 'admin_set_trust', p_trust using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users as u where u.id = p_user) then
    raise exception '%: there is no account %', 'admin_set_trust', p_user using errcode = 'P0002';
  end if;
  insert into public.contributors as c (user_id, trust) values (p_user, p_trust)
    on conflict (user_id) do update set trust = excluded.trust, updated_at = now();
end;
$$;

create or replace function public.admin_set_diver_note(p_user uuid, p_note text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_note text := nullif(btrim(p_note), '');
begin
  perform public.require_admin();
  if char_length(v_note) > 1000 then
    raise exception '%: a note is at most 1000 characters', 'admin_set_diver_note' using errcode = '22001';
  end if;
  if not exists (select 1 from auth.users as u where u.id = p_user) then
    raise exception '%: there is no account %', 'admin_set_diver_note', p_user using errcode = 'P0002';
  end if;
  insert into public.contributors as c (user_id, note) values (p_user, v_note)
    on conflict (user_id) do update set note = excluded.note, updated_at = now();
end;
$$;

create or replace function public.admin_set_trusted_after(p_count integer)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_id integer;
begin
  perform public.require_admin();
  if p_count is null or p_count < 1 or p_count > 100 then
    raise exception '%: the count is 1 to 100, not %', 'admin_set_trusted_after', p_count using errcode = '22023';
  end if;
  select r.id into v_id from public.review_settings as r order by r.id limit 1;
  if v_id is null then
    insert into public.review_settings (id, trusted_after_approvals) values (1, p_count);
  else
    update public.review_settings as r set trusted_after_approvals = p_count, updated_at = now() where r.id = v_id;
  end if;
end;
$$;

create or replace function public.admin_mark_research(p_site uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_approved timestamptz;
  v_deleted timestamptz;
begin
  perform public.require_admin();
  select s.status, s.approved_at, s.deleted_at into v_status, v_approved, v_deleted
    from public.dive_sites as s where s.id = p_site;
  if not found then
    raise exception '%: there is no site %', 'admin_mark_research', p_site using errcode = 'P0002';
  end if;
  if v_deleted is not null
     or not ((v_status = 'active' and v_approved is not null) or (v_status = 'pending' and v_approved is null)) then
    raise exception '%: the site % is neither in review nor public', 'admin_mark_research', p_site using errcode = '55000';
  end if;
  if not exists (select 1 from public.dive_site_review_notes as n
                  where n.site_id = p_site and n.kind = 'research' and n.status = 'open') then
    insert into public.dive_site_review_notes (site_id, kind, note) values (p_site, 'research', 'Research first');
  end if;
end;
$$;

create or replace function public.admin_unmark_research(p_site uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  update public.dive_site_review_notes as n set status = 'resolved', updated_at = now()
   where n.site_id = p_site and n.kind = 'research' and n.status = 'open';
end;
$$;

-- ─── Who may call what ───────────────────────────────────────────────────────────────────
--
-- Revoked from all three roles by name (#60), then granted to `authenticated` alone: the guard in
-- each body is what tells the admin from a diver.
revoke all on function public.admin_approve_place(text, uuid) from public, anon, authenticated;
revoke all on function public.admin_reject_place(text, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_merge_place(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_apply_place_edit(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_reject_place_edit(text, uuid) from public, anon, authenticated;
revoke all on function public.admin_edit_place(text, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.admin_hide_place(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_unhide_place(text, uuid) from public, anon, authenticated;
revoke all on function public.admin_close_report(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_suspend_diver(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_reinstate_diver(uuid) from public, anon, authenticated;

grant execute on function public.admin_approve_place(text, uuid) to authenticated;
grant execute on function public.admin_reject_place(text, uuid, text) to authenticated;
grant execute on function public.admin_merge_place(text, uuid, uuid) to authenticated;
grant execute on function public.admin_apply_place_edit(text, uuid, jsonb) to authenticated;
grant execute on function public.admin_reject_place_edit(text, uuid) to authenticated;
grant execute on function public.admin_edit_place(text, uuid, jsonb, uuid) to authenticated;
grant execute on function public.admin_hide_place(text, uuid, uuid) to authenticated;
grant execute on function public.admin_unhide_place(text, uuid) to authenticated;
grant execute on function public.admin_close_report(uuid, text) to authenticated;
grant execute on function public.admin_suspend_diver(uuid, text) to authenticated;
grant execute on function public.admin_reinstate_diver(uuid) to authenticated;

revoke all on function public.admin_close_review_note(uuid) from public, anon, authenticated;
revoke all on function public.admin_set_trust(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_set_diver_note(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_set_trusted_after(integer) from public, anon, authenticated;
revoke all on function public.admin_mark_research(uuid) from public, anon, authenticated;
revoke all on function public.admin_unmark_research(uuid) from public, anon, authenticated;

grant execute on function public.admin_close_review_note(uuid) to authenticated;
grant execute on function public.admin_set_trust(uuid, text) to authenticated;
grant execute on function public.admin_set_diver_note(uuid, text) to authenticated;
grant execute on function public.admin_set_trusted_after(integer) to authenticated;
grant execute on function public.admin_mark_research(uuid) to authenticated;
grant execute on function public.admin_unmark_research(uuid) to authenticated;


-- ─── The admin's reads ───────────────────────────────────────────────────────────────────
--
-- Six functions, each `returns jsonb`, each asking `require_admin` before it reads anything. They
-- are definers, so they read what a client role cannot: the review queue, research's notes and
-- facts, and the accounts' addresses (`auth.users.email`) — which no function a diver may call
-- ever answers. Kinds stay `site` / `centre` on the wire.
--
--   admin_queue            every row of `review_queue` (the view stays as it is) plus the creator's address,
--                          the place's position, the admin's research mark of a site in review, a suggestion's
--                          or report's place status, and each `nearby` entry's position
--   admin_research_notes   open notes on public sites, paged, with the counts the filters show
--   admin_place            one place and what the admin needs to judge it
--   admin_search_places    places by name or other name, folded as `search_sites` folds
--   admin_divers           accounts, filtered and paged, with the totals and the threshold
--   admin_diver            one account
--
-- `research_requested_at` is the `created_at` of the site's open `research` note — the one
-- `admin_mark_research` writes with neither research stamp. That note is not listed among a site's
-- `notes` and not among research's notes: it is the mark, reported on its own.
--
-- The two indexes below are what a count of a place's dives reads: `dives` is a diver's table,
-- indexed by diver, and nothing else asks which dives point at a place.

create index if not exists dives_site_id_idx on public.dives (site_id);
create index if not exists dives_center_id_idx on public.dives (center_id);

-- (A `like` pattern that matches a query literally is built inline in each reader that needs one: a
-- helper would be a seventh function for a client role to be refused.)


-- ─── admin_queue ─────────────────────────────────────────────────────────────────────────
--
-- Oldest first (`created_at`, then `item`). The queue is short by design — the morning mail — so
-- the area reads it whole. `place_status` is a suggestion's or report's place, null when it is gone
-- (no row, or deleted) and null for a place item (the item is the place). A gone place has no position.
-- `diver_username` and `diver_name` say who the diver is to others (#147), beside the address; a name
-- item (file 12) is the diver's, so they are its own words too.
create or replace function public.admin_queue()
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  perform public.require_admin();
  select coalesce(jsonb_agg(
           to_jsonb(q) || jsonb_build_object(
             'created_at', public.iso_z(q.created_at),
             'rejected_at', public.iso_z(q.rejected_at),
             'diver_email', (select u.email from auth.users as u where u.id = q.diver),
             'diver_username', (select pr.username from public.profiles as pr where pr.id = q.diver),
             'diver_name', (select pr.display_name from public.profiles as pr where pr.id = q.diver),
             'latitude', case when p.deleted_at is null then extensions.st_y(p.location::extensions.geometry) end,
             'longitude', case when p.deleted_at is null then extensions.st_x(p.location::extensions.geometry) end,
             'research_requested_at', (select public.iso_z(min(n.created_at)) from public.dive_site_review_notes as n
                                        where q.item = 'place' and q.kind = 'site' and n.site_id = q.place_id
                                          and n.kind = 'research' and n.status = 'open'),
             'place_status', case when q.item = 'place' or p.deleted_at is not null then null else p.status end,
             'nearby', case when q.nearby is null then null else
               (select coalesce(jsonb_agg(e.value || jsonb_build_object(
                                 'latitude', extensions.st_y(np.location::extensions.geometry),
                                 'longitude', extensions.st_x(np.location::extensions.geometry))
                               order by e.ord), '[]'::jsonb)
                  from jsonb_array_elements(q.nearby) with ordinality as e(value, ord)
                  left join lateral (
                    select s.location from public.dive_sites as s where q.kind = 'site' and s.id = (e.value ->> 'id')::uuid
                    union all
                    select c.location from public.dive_centers as c where q.kind = 'centre' and c.id = (e.value ->> 'id')::uuid
                  ) as np on true) end)
           order by q.created_at, q.item, q.kind, q.place_id, q.edit_id), '[]'::jsonb)
    into v_rows
    from public.review_queue as q
    left join lateral (
      select s.status, s.location, s.deleted_at from public.dive_sites as s where q.kind = 'site' and s.id = q.place_id
      union all
      select c.status, c.location, c.deleted_at from public.dive_centers as c where q.kind = 'centre' and c.id = q.place_id
    ) as p on true;
  return v_rows;
end;
$$;


-- ─── admin_research_notes ────────────────────────────────────────────────────────────────
--
-- Open notes on public sites (`active`, approved, not deleted). The kinds listed are `name`,
-- `position`, `conflict`, and `unconfirmed` — an `identity` note on a site whose `research` is
-- `unclear`; every other note (an identity note on a verified site, `region`, the admin's `research`
-- mark) is not research's to list. The counts are faceted: `by_kind` follows `p_country`,
-- `by_country` follows `p_kind`, `total` follows both. `by_kind` always has its four keys.
create or replace function public.admin_research_notes(
  p_kind text default null,
  p_country text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  perform public.require_admin();
  if p_kind is not null and p_kind not in ('name', 'position', 'conflict', 'unconfirmed') then
    raise exception '%: the kind is name, position, conflict or unconfirmed, not %', 'admin_research_notes', p_kind using errcode = '22023';
  end if;
  with n as (
    select r.id, r.k as kind,
           case r.k when 'name' then 1 when 'position' then 2 when 'conflict' then 3 else 4 end as rk,
           r.note, r.researched_at, r.created_at, s.id as site_id, s.name, s.country,
           extensions.st_y(s.location::extensions.geometry) as latitude,
           extensions.st_x(s.location::extensions.geometry) as longitude
      from (select x.id, x.site_id, x.note, x.researched_at, x.created_at,
                   case x.kind when 'identity' then 'unconfirmed' else x.kind end as k
              from public.dive_site_review_notes as x
             where x.status = 'open' and x.kind in ('name', 'position', 'conflict', 'identity')) as r
      join public.dive_sites as s on s.id = r.site_id
     where s.status = 'active' and s.approved_at is not null and s.deleted_at is null
       and (r.k <> 'unconfirmed' or s.research = 'unclear')
  ),
  page as (
    select * from n
     where (p_kind is null or n.kind = p_kind) and (p_country is null or n.country = p_country)
     order by n.rk, n.created_at, n.id
     limit v_limit offset v_offset
  )
  select jsonb_build_object(
           'total', (select count(*) from n where (p_kind is null or n.kind = p_kind) and (p_country is null or n.country = p_country)),
           'by_kind', jsonb_build_object(
             'name', (select count(*) from n where n.kind = 'name' and (p_country is null or n.country = p_country)),
             'position', (select count(*) from n where n.kind = 'position' and (p_country is null or n.country = p_country)),
             'conflict', (select count(*) from n where n.kind = 'conflict' and (p_country is null or n.country = p_country)),
             'unconfirmed', (select count(*) from n where n.kind = 'unconfirmed' and (p_country is null or n.country = p_country))),
           'by_country', (select coalesce(jsonb_agg(jsonb_build_object('country', g.country, 'n', g.n) order by g.n desc, g.country nulls last), '[]'::jsonb)
                            from (select n.country, count(*) as n from n where n.country is not null and (p_kind is null or n.kind = p_kind) group by n.country) as g),
           'items', (select coalesce(jsonb_agg(jsonb_build_object(
                               'id', pg.id, 'kind', pg.kind, 'note', pg.note, 'researched_at', public.iso_z(pg.researched_at),
                               'site_id', pg.site_id, 'name', pg.name, 'country', pg.country,
                               'latitude', pg.latitude, 'longitude', pg.longitude)
                             order by pg.rk, pg.created_at, pg.id), '[]'::jsonb) from page as pg))
    into v_result;
  return v_result;
end;
$$;


-- ─── admin_place ─────────────────────────────────────────────────────────────────────────
--
-- One place, as `sync_site` renders it (`fields`) with what the admin judges it by. A private place is
-- its creator's alone (#54) and a deleted one is gone: both are P0002, as an unknown id is. `notes` are
-- a site's open notes except the research mark, `facts` all of research's facts for it; a centre has
-- neither (empty lists) and no mark (null). `dives` counts the dives that name the place and are not
-- deleted; `open_reports` the open reports that point at it.
create or replace function public.admin_place(p_kind text, p_id uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_merged_into uuid;
  v_merged_name text;
  v_approved_at timestamptz;
  v_approved_via text;
  v_rejected_at timestamptz;
  v_rejection_note text;
  v_created_by uuid;
  v_created_at timestamptz;
  v_fields jsonb;
  v_location extensions.geography;
  v_dives integer;
  v_suggestions integer;
  v_nearby jsonb;
  v_merged_here jsonb;
  v_notes jsonb := '[]'::jsonb;
  v_facts jsonb := '[]'::jsonb;
  v_mark timestamptz;
begin
  perform public.require_admin();
  if p_kind is null or p_kind not in ('site', 'centre') then
    raise exception '%: the kind is site or centre, not %', 'admin_place', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select s.status, s.merged_into, (select m.name from public.dive_sites as m where m.id = s.merged_into),
           s.approved_at, s.approved_via, s.rejected_at, s.rejection_note, s.created_by, s.created_at,
           public.sync_site(to_jsonb(s), s.location), s.location
      into v_status, v_merged_into, v_merged_name, v_approved_at, v_approved_via, v_rejected_at, v_rejection_note,
           v_created_by, v_created_at, v_fields, v_location
      from public.dive_sites as s
     where s.id = p_id and s.deleted_at is null and s.status <> 'private';
    if not found then
      raise exception '%: there is no such place %', 'admin_place', p_id using errcode = 'P0002';
    end if;
    select count(*) into v_dives from public.dives as d where d.site_id = p_id and d.deleted_at is null;
    select count(*) into v_suggestions from public.site_edits as e where e.site_id = p_id and e.status = 'open';
    select coalesce(jsonb_agg(jsonb_build_object(
                      'id', n.id, 'name', n.name, 'status', n.status,
                      'distance_m', round(extensions.st_distance(n.location, v_location)),
                      'latitude', extensions.st_y(n.location::extensions.geometry),
                      'longitude', extensions.st_x(n.location::extensions.geometry))
                    order by extensions.st_distance(n.location, v_location), n.id), '[]'::jsonb)
      into v_nearby
      from public.dive_sites as n
     where n.id <> p_id and n.deleted_at is null
       and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
       and extensions.st_dwithin(n.location, v_location, 2000);
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by m.name, m.id), '[]'::jsonb)
      into v_merged_here
      from public.dive_sites as m where m.merged_into = p_id and m.deleted_at is null;
    select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'note', n.note, 'researched_at', public.iso_z(n.researched_at))
                    order by n.created_at, n.id), '[]'::jsonb)
      into v_notes
      from public.dive_site_review_notes as n where n.site_id = p_id and n.status = 'open' and n.kind <> 'research';
    select coalesce(jsonb_agg(jsonb_build_object('field', f.field, 'value', f.value, 'source', f.source,
                                                 'evidence_check', f.evidence_check, 'scope', f.scope, 'published', f.published)
                    order by f.field, f.created_at, f.id), '[]'::jsonb)
      into v_facts
      from public.dive_site_facts as f where f.site_id = p_id;
    select min(n.created_at) into v_mark
      from public.dive_site_review_notes as n where n.site_id = p_id and n.kind = 'research' and n.status = 'open';
  else
    select c.status, c.merged_into, (select m.name from public.dive_centers as m where m.id = c.merged_into),
           c.approved_at, c.approved_via, c.rejected_at, c.rejection_note, c.created_by, c.created_at,
           public.sync_site(to_jsonb(c), c.location), c.location
      into v_status, v_merged_into, v_merged_name, v_approved_at, v_approved_via, v_rejected_at, v_rejection_note,
           v_created_by, v_created_at, v_fields, v_location
      from public.dive_centers as c
     where c.id = p_id and c.deleted_at is null and c.status <> 'private';
    if not found then
      raise exception '%: there is no such place %', 'admin_place', p_id using errcode = 'P0002';
    end if;
    select count(*) into v_dives from public.dives as d where d.center_id = p_id and d.deleted_at is null;
    select count(*) into v_suggestions from public.center_edits as e where e.center_id = p_id and e.status = 'open';
    select coalesce(jsonb_agg(jsonb_build_object(
                      'id', n.id, 'name', n.name, 'status', n.status,
                      'distance_m', round(extensions.st_distance(n.location, v_location)),
                      'latitude', extensions.st_y(n.location::extensions.geometry),
                      'longitude', extensions.st_x(n.location::extensions.geometry))
                    order by extensions.st_distance(n.location, v_location), n.id), '[]'::jsonb)
      into v_nearby
      from public.dive_centers as n
     where n.id <> p_id and n.deleted_at is null
       and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
       and extensions.st_dwithin(n.location, v_location, 2000);
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name) order by m.name, m.id), '[]'::jsonb)
      into v_merged_here
      from public.dive_centers as m where m.merged_into = p_id and m.deleted_at is null;
  end if;

  return jsonb_build_object(
    'kind', p_kind,
    'id', p_id,
    'fields', v_fields,
    'status', v_status,
    'merged_into', v_merged_into,
    'merged_into_name', v_merged_name,
    'approved_at', public.iso_z(v_approved_at),
    'approved_via', v_approved_via,
    'rejected_at', public.iso_z(v_rejected_at),
    'rejection_note', v_rejection_note,
    'created_by', v_created_by,
    'creator_email', (select u.email from auth.users as u where u.id = v_created_by),
    'creator_username', (select pr.username from public.profiles as pr where pr.id = v_created_by),
    'created_at', public.iso_z(v_created_at),
    'dives', v_dives,
    'open_suggestions', v_suggestions,
    'open_reports', (select count(*) from public.reports as r where r.kind = p_kind and r.target_id = p_id and r.status = 'open'),
    'nearby', v_nearby,
    'merged_here', v_merged_here,
    'notes', v_notes,
    'facts', v_facts,
    'research_requested_at', public.iso_z(v_mark));
end;
$$;


-- ─── admin_search_places ─────────────────────────────────────────────────────────────────
--
-- By name and, for a site, any other name, both folded with `name_fold` as `search_sites` folds them;
-- the match is the query anywhere in the folded name (`stonc` finds *Stončica*), ordered by name, then
-- kind, then id. A blank query (null, empty or only spaces) lists the newest places instead, by
-- `created_at` newest first, then kind, then id — the admin's Places list opens on it. Either way each
-- hit carries `created_at`, the day the place was added (an OpenStreetMap import's places all carry the
-- day the import ran). `created_at` is the day the place entered the diver's logbook (the diver's device
-- clock, kept by sync), not the day it was approved: a long-private place published later sorts by its old
-- day. `active`, `pending`, `hidden` and `merged` only — never `private`, never
-- deleted — whatever `p_statuses` names; null is all four.
create or replace function public.admin_search_places(
  p_query text default null,
  p_kind text default null,
  p_statuses text[] default null,
  p_limit integer default 50
)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_query text := nullif(public.name_fold(p_query), '');
  v_pattern text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_statuses text[] := coalesce(p_statuses, array['active', 'pending', 'hidden', 'merged']);
  v_rows jsonb;
begin
  perform public.require_admin();
  if p_kind is not null and p_kind not in ('site', 'centre') then
    raise exception '%: the kind is site or centre, not %', 'admin_search_places', p_kind using errcode = '22023';
  end if;
  v_pattern := case when v_query is null then null
                    else '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  with hits as (
    select 'site'::text as kind, s.id, s.name, s.status, s.country, s.location, s.created_by, s.merged_into,
           public.name_fold(s.name) as folded, s.created_at
      from public.dive_sites as s
     where (p_kind is null or p_kind = 'site') and s.deleted_at is null
       and s.status in ('active', 'pending', 'hidden', 'merged') and s.status = any (v_statuses)
       and (v_pattern is null or public.name_fold(s.name) like v_pattern or public.alt_names_fold(s.alt_names) like v_pattern)
    union all
    select 'centre', c.id, c.name, c.status, c.country, c.location, c.created_by, c.merged_into, public.name_fold(c.name), c.created_at
      from public.dive_centers as c
     where (p_kind is null or p_kind = 'centre') and c.deleted_at is null
       and c.status in ('active', 'pending', 'hidden', 'merged') and c.status = any (v_statuses)
       and (v_pattern is null or public.name_fold(c.name) like v_pattern)
  ),
  page as (
    select * from hits
     order by case when v_query is null then null else hits.folded end nulls last,
              case when v_query is null then hits.created_at end desc nulls last, hits.kind, hits.id
     limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', h.kind, 'id', h.id, 'name', h.name, 'status', h.status, 'country', h.country,
           'latitude', extensions.st_y(h.location::extensions.geometry),
           'longitude', extensions.st_x(h.location::extensions.geometry),
           'dives', case h.kind
                      when 'site' then (select count(*) from public.dives as d where d.site_id = h.id and d.deleted_at is null)
                      else (select count(*) from public.dives as d where d.center_id = h.id and d.deleted_at is null) end,
           'creator_email', (select u.email from auth.users as u where u.id = h.created_by),
           'creator_username', (select pr.username from public.profiles as pr where pr.id = h.created_by),
           'created_at', public.iso_z(h.created_at),
           'merged_into_name', case h.kind
                      when 'site' then (select m.name from public.dive_sites as m where m.id = h.merged_into)
                      else (select m.name from public.dive_centers as m where m.id = h.merged_into) end)
         order by case when v_query is null then null else h.folded end nulls last,
                  case when v_query is null then h.created_at end desc nulls last, h.kind, h.id), '[]'::jsonb)
    into v_rows
    from page as h;
  return v_rows;
end;
$$;


-- ─── admin_divers / admin_diver ──────────────────────────────────────────────────────────
--
-- A `Diver` is `{ user_id, email, created_at, approved, published, in_review, not_added, suggestions,
-- suggestions_applied, suggestions_open, reports, trust, trusted, suspended_at, note, username, name,
-- name_flagged_at, username_flagged_at }`:
--   approved     places of theirs approved through review (what `is_trusted` counts)
--   published    places of theirs public now (active, approved, not deleted), whoever approved them
--   in_review    places of theirs waiting (pending, not approved, not deleted)
--   not_added    places of theirs the admin turned down (private, with `rejected_at`, not deleted)
--   suggestions  suggestions they sent, of any state; `suggestions_applied` and `suggestions_open` its two states
--   reports      reports they sent
--   trusted      `is_trusted` — the diver's standing now, as the trigger reads it
--   username, name   who they are to others (#147, file 15); `*_flagged_at` (from `name_flags`) when a
--                word from the list was saved in one and the admin has not looked yet
-- A diver's own private places are in none of it. Filters: `all` · `contributed` (a place of theirs, not deleted, that is not private,
-- or private with a rejection; a suggestion; a report) · `trusted` · `suspended`; any other is 22023. `p_query` matches the address, the name or the
-- `@username` anywhere, case aside (#147); the order is the name, else the username, else the address, then the id. `total` follows the filter and the query;
-- `trusted` and `suspended` count every account; `threshold` is the approvals that make a diver trusted.
--
-- `admin_diver` (the same argument and signature) returns the one `Diver` and, besides, what they added:
--   places   [{ kind ('site'|'centre'), id, name, status ('active'|'pending'|'hidden'|'merged'|'not_added'), country, dives,
--               created_at, merged_into_name }] — their places not deleted, public, in review, hidden or merged, and the ones
--               turned down (`private` with `rejected_at`, as `not_added`); never a plain private one. Newest first, at most
--               200; `places_total` counts them all.
--   edits    [{ kind, id, place_id, place_name, place_status, status ('open'|'applied'|'rejected'), fields (the sorted keys of
--               the suggestion's `fields`), created_at }] — the suggestions they sent, newest first, at most 200;
--               `edits_total` counts them all. A suggestion's place that is deleted has no name and no status.
-- (Not named `suggestions`: that key is already the count, in the `Diver`.)
create or replace function public.admin_divers(
  p_filter text default 'all',
  p_query text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_filter text := coalesce(p_filter, 'all');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_threshold integer := coalesce((select r.trusted_after_approvals from public.review_settings as r order by r.id limit 1), 3);
  v_pattern text := nullif(btrim(p_query), '');
  v_result jsonb;
begin
  perform public.require_admin();
  if v_filter not in ('all', 'contributed', 'trusted', 'suspended') then
    raise exception '%: the filter is all, contributed, trusted or suspended, not %', 'admin_divers', v_filter using errcode = '22023';
  end if;
  if v_pattern is not null then
    v_pattern := '%' || replace(replace(replace(lower(v_pattern), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  with places as (
    select p.created_by as u,
           count(*) filter (where p.approved_at is not null and p.approved_via = 'review') as approved,
           count(*) filter (where p.status = 'pending' and p.approved_at is null and p.deleted_at is null) as in_review,
           count(*) filter (where p.status = 'private' and p.rejected_at is not null and p.deleted_at is null) as not_added,
           count(*) filter (where p.status = 'active' and p.approved_at is not null and p.deleted_at is null) as published,
           count(*) filter (where (p.status <> 'private' or p.rejected_at is not null) and p.deleted_at is null) as shared
      from (select s.created_by, s.status, s.approved_at, s.approved_via, s.rejected_at, s.deleted_at from public.dive_sites as s
            union all
            select c.created_by, c.status, c.approved_at, c.approved_via, c.rejected_at, c.deleted_at from public.dive_centers as c) as p
     where p.created_by is not null
     group by p.created_by
  ),
  edits as (
    select e.suggested_by as u, count(*) as n,
           count(*) filter (where e.status = 'applied') as applied,
           count(*) filter (where e.status = 'open') as opened
      from (select s.suggested_by, s.status from public.site_edits as s
            union all
            select c.suggested_by, c.status from public.center_edits as c) as e
     where e.suggested_by is not null
     group by e.suggested_by
  ),
  reps as (
    select r.reported_by as u, count(*) as n from public.reports as r where r.reported_by is not null group by r.reported_by
  ),
  d as (
    select u.id as user_id, u.email, u.created_at,
           coalesce(pl.approved, 0) as approved, coalesce(pl.in_review, 0) as in_review, coalesce(pl.not_added, 0) as not_added,
           coalesce(pl.published, 0) as published, coalesce(pl.shared, 0) as shared,
           coalesce(ed.n, 0) as suggestions, coalesce(ed.applied, 0) as suggestions_applied, coalesce(ed.opened, 0) as suggestions_open,
           coalesce(rp.n, 0) as reports, c.trust, c.suspended_at, c.note,
           pr.username, pr.display_name, nf.name_flagged_at, nf.username_flagged_at,
           case when c.suspended_at is not null then false
                else case c.trust when 'always' then true when 'never' then false
                                  else coalesce(pl.approved, 0) >= v_threshold end end as trusted
      from auth.users as u
      left join public.contributors as c on c.user_id = u.id
      left join places as pl on pl.u = u.id
      left join edits as ed on ed.u = u.id
      left join reps as rp on rp.u = u.id
      left join public.profiles as pr on pr.id = u.id
      left join public.name_flags as nf on nf.user_id = u.id
  ),
  hit as (
    select * from d
     where (v_pattern is null or lower(coalesce(d.email, '')) like v_pattern or lower(coalesce(d.display_name, '')) like v_pattern
            or ('@' || d.username) like v_pattern)
       and case v_filter
             when 'contributed' then d.shared + d.suggestions + d.reports > 0
             when 'trusted' then d.trusted
             when 'suspended' then d.suspended_at is not null
             else true end
  ),
  page as (
    select * from hit order by lower(coalesce(hit.display_name, hit.username, hit.email, '')), hit.user_id limit v_limit offset v_offset
  )
  select jsonb_build_object(
           'total', (select count(*) from hit),
           'trusted', (select count(*) from d where d.trusted),
           'suspended', (select count(*) from d where d.suspended_at is not null),
           'threshold', v_threshold,
           'items', (select coalesce(jsonb_agg(jsonb_build_object(
                       'user_id', pg.user_id, 'email', pg.email, 'created_at', public.iso_z(pg.created_at),
                       'approved', pg.approved, 'published', pg.published, 'in_review', pg.in_review, 'not_added', pg.not_added,
                       'suggestions', pg.suggestions, 'suggestions_applied', pg.suggestions_applied,
                       'suggestions_open', pg.suggestions_open, 'reports', pg.reports,
                       'trust', pg.trust, 'trusted', pg.trusted, 'suspended_at', public.iso_z(pg.suspended_at), 'note', pg.note,
                       'username', pg.username, 'name', pg.display_name, 'name_flagged_at', public.iso_z(pg.name_flagged_at),
                       'username_flagged_at', public.iso_z(pg.username_flagged_at))
                     order by lower(coalesce(pg.display_name, pg.username, pg.email, '')), pg.user_id), '[]'::jsonb) from page as pg))
    into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_diver(p_user uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_admin();
  select jsonb_build_object(
           'user_id', u.id, 'email', u.email, 'created_at', public.iso_z(u.created_at),
           'approved', public.approvals_through_review(u.id),
           'published', (select count(*) from public.dive_sites as s where s.created_by = u.id and s.status = 'active' and s.approved_at is not null and s.deleted_at is null)
                      + (select count(*) from public.dive_centers as s where s.created_by = u.id and s.status = 'active' and s.approved_at is not null and s.deleted_at is null),
           'in_review', (select count(*) from public.dive_sites as s where s.created_by = u.id and s.status = 'pending' and s.approved_at is null and s.deleted_at is null)
                      + (select count(*) from public.dive_centers as s where s.created_by = u.id and s.status = 'pending' and s.approved_at is null and s.deleted_at is null),
           'not_added', (select count(*) from public.dive_sites as s where s.created_by = u.id and s.status = 'private' and s.rejected_at is not null and s.deleted_at is null)
                      + (select count(*) from public.dive_centers as s where s.created_by = u.id and s.status = 'private' and s.rejected_at is not null and s.deleted_at is null),
           'suggestions', (select count(*) from public.site_edits as e where e.suggested_by = u.id)
                        + (select count(*) from public.center_edits as e where e.suggested_by = u.id),
           'suggestions_applied', (select count(*) from public.site_edits as e where e.suggested_by = u.id and e.status = 'applied')
                                + (select count(*) from public.center_edits as e where e.suggested_by = u.id and e.status = 'applied'),
           'suggestions_open', (select count(*) from public.site_edits as e where e.suggested_by = u.id and e.status = 'open')
                             + (select count(*) from public.center_edits as e where e.suggested_by = u.id and e.status = 'open'),
           'reports', (select count(*) from public.reports as r where r.reported_by = u.id),
           'trust', c.trust, 'trusted', public.is_trusted(u.id), 'suspended_at', public.iso_z(c.suspended_at), 'note', c.note,
           'username', pr.username, 'name', pr.display_name, 'name_flagged_at', public.iso_z(nf.name_flagged_at),
           'username_flagged_at', public.iso_z(nf.username_flagged_at))
    into v_result
    from auth.users as u
    left join public.contributors as c on c.user_id = u.id
    left join public.profiles as pr on pr.id = u.id
    left join public.name_flags as nf on nf.user_id = u.id
   where u.id = p_user;
  if v_result is null then
    raise exception '%: there is no account %', 'admin_diver', p_user using errcode = 'P0002';
  end if;

  -- What they added: the newest 200 of their places, and of their suggestions, with the totals.
  with mine as (
    select 'site'::text as kind, s.id, s.name, case when s.status = 'private' then 'not_added' else s.status end as status,
           s.country, s.created_at, s.merged_into,
           (select count(*) from public.dives as d where d.site_id = s.id and d.deleted_at is null) as dives,
           (select m.name from public.dive_sites as m where m.id = s.merged_into) as merged_into_name
      from public.dive_sites as s
     where s.created_by = p_user and s.deleted_at is null
       and (s.status in ('active', 'pending', 'hidden', 'merged') or (s.status = 'private' and s.rejected_at is not null))
    union all
    select 'centre', c.id, c.name, case when c.status = 'private' then 'not_added' else c.status end,
           c.country, c.created_at, c.merged_into,
           (select count(*) from public.dives as d where d.center_id = c.id and d.deleted_at is null),
           (select m.name from public.dive_centers as m where m.id = c.merged_into)
      from public.dive_centers as c
     where c.created_by = p_user and c.deleted_at is null
       and (c.status in ('active', 'pending', 'hidden', 'merged') or (c.status = 'private' and c.rejected_at is not null))
  ),
  shown as (select * from mine order by created_at desc, kind, id limit 200)
  select v_result || jsonb_build_object(
           'places_total', (select count(*) from mine),
           'places', (select coalesce(jsonb_agg(jsonb_build_object(
                        'kind', m.kind, 'id', m.id, 'name', m.name, 'status', m.status, 'country', m.country,
                        'dives', m.dives, 'created_at', public.iso_z(m.created_at), 'merged_into_name', m.merged_into_name)
                      order by m.created_at desc, m.kind, m.id), '[]'::jsonb) from shown as m))
    into v_result;

  with sent as (
    select 'site'::text as kind, e.id, e.site_id as place_id, p.name as place_name,
           case when p.deleted_at is null then p.status end as place_status, p.deleted_at as place_deleted_at,
           e.status, e.fields, e.created_at
      from public.site_edits as e
      left join public.dive_sites as p on p.id = e.site_id
     where e.suggested_by = p_user
    union all
    select 'centre', e.id, e.center_id, p.name, case when p.deleted_at is null then p.status end, p.deleted_at,
           e.status, e.fields, e.created_at
      from public.center_edits as e
      left join public.dive_centers as p on p.id = e.center_id
     where e.suggested_by = p_user
  ),
  shown as (select * from sent order by created_at desc, kind, id limit 200)
  select v_result || jsonb_build_object(
           'edits_total', (select count(*) from sent),
           'edits', (select coalesce(jsonb_agg(jsonb_build_object(
                        'kind', x.kind, 'id', x.id, 'place_id', x.place_id,
                        'place_name', case when x.place_deleted_at is null then x.place_name end, 'place_status', x.place_status,
                        'status', x.status,
                        'fields', (select coalesce(jsonb_agg(k.key order by k.key), '[]'::jsonb) from jsonb_object_keys(case when jsonb_typeof(x.fields) = 'object' then x.fields else '{}'::jsonb end) as k(key)),
                        'created_at', public.iso_z(x.created_at))
                      order by x.created_at desc, x.kind, x.id), '[]'::jsonb) from shown as x))
    into v_result;

  -- #43: their reviews, hidden and held ones too, each opened by its id (`admin_review`, file 20). Never one
  -- at a place that is its creator's alone, as with their places above (`admin_reviews`, file 20).
  with written as (
    select r.id, r.kind, r.place_id, r.day, r.rating, r.words, r.state, r.created_at,
           case r.kind when 'site' then (select s.name from public.dive_sites as s where s.id = r.place_id)
                       else (select c.name from public.dive_centers as c where c.id = r.place_id) end as place_name
      from public.admin_reviews as r
     where r.user_id = p_user
  ),
  shown as (select * from written order by day desc, created_at desc, id limit 200)
  select v_result || jsonb_build_object(
           'reviews_total', (select count(*) from written),
           'reviews', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', w.id, 'kind', w.kind, 'place_id', w.place_id, 'place_name', w.place_name, 'day', w.day,
                         'rating', w.rating, 'words', w.words, 'state', w.state)
                       order by w.day desc, w.created_at desc, w.id), '[]'::jsonb) from shown as w))
    into v_result;
  return v_result;
end;
$$;


-- ─── Who may call the reads ──────────────────────────────────────────────────────────────

revoke all on function public.admin_queue() from public, anon, authenticated;
revoke all on function public.admin_research_notes(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_place(text, uuid) from public, anon, authenticated;
revoke all on function public.admin_search_places(text, text, text[], integer) from public, anon, authenticated;
revoke all on function public.admin_divers(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_diver(uuid) from public, anon, authenticated;

grant execute on function public.admin_queue() to authenticated;
grant execute on function public.admin_research_notes(text, text, integer, integer) to authenticated;
grant execute on function public.admin_place(text, uuid) to authenticated;
grant execute on function public.admin_search_places(text, text, text[], integer) to authenticated;
grant execute on function public.admin_divers(text, text, integer, integer) to authenticated;
grant execute on function public.admin_diver(uuid) to authenticated;

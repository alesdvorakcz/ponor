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

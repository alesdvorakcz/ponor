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

-- Ponor · #54 · 10 of 10 — new places are checked before they go public
--
-- Until #54 a place a diver added was everyone's the moment it was pushed. Now a pushed place is
-- `pending` (in review, its creator's alone until the admin approves it), `private` (kept to its
-- creator) or, from a trusted diver, `active` at once. This file holds what decides that:
--
--   contributors           the admin's word on a diver: trust `always`, `never`, or null (count)
--   review_settings        how many approvals through review make a diver trusted (default 3)
--   is_trusted(uuid)       that rule, for any diver — the owner's, granted to nobody
--   caller_is_trusted()    the same answer for the caller alone — the one door to it a diver has
--   my_standing()          `{ "trusted": … }` for the phone, which words its sharing sheet by it
--   place_review_status()  the trigger that reads a pushed `status` as a wish
--   sync_hidden_place_ids  which pushed ids are places the pusher may not see, so the push leaves
--                          them out instead of failing on them
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY A TRIGGER DECIDES THE STATUS, AND NOT push_changes
--
-- 1. THE GRANT NEEDS A GUARD. The push sends `status` so the server learns the creator's wish, and
--    Postgres checks every column an upsert names, so file 3 grants `authenticated` INSERT and
--    UPDATE on it. That grant also reaches the table through REST, around the push. A rule inside
--    push_changes would leave that door open; a BEFORE trigger is on every write a client makes.
--
-- 2. ONLY A CLIENT'S WRITE IS READ AS A WISH. The admin (Studio, and the review functions as their
--    owner), the imports and the owner's pastes write as the owner, and their status stands as
--    written: the trigger's first line hands them back untouched. `current_user` is `authenticated`
--    exactly when a diver writes, because push_changes runs as its caller.
--
-- 3. THE WISH. `private` keeps the place to its creator. Every other value is a share: `pending`
--    from this build, `active` from builds ≤ 16 (which told a guest their place "joins the community
--    map when you sign in"), a word this server does not know, or none. A share without a position
--    stays `private` (a place nobody can find on a map is not offered to everyone); a share of a
--    place the admin rejected goes back to review, trusted or not, so trust never overrules a
--    rejection; a trusted diver's share is public at once; any other share is `pending`.
--
-- 4. A PUBLIC PLACE IS NEVER CHANGED BY A CLIENT'S STATUS. A held row that is public
--    (`approved_at` set) or was merged or hidden keeps the status the server holds. push_changes
--    (file 4) leaves such a row out of its upsert and files the edit as a suggestion instead, and
--    file 3's UPDATE policy refuses it too; this is the third guard.
--
-- 5. THE REVIEW COLUMNS ARE THE SERVER'S. A client's write keeps the held row's `approved_at`,
--    `approved_via`, `rejected_at` and `rejection_note` (a new row starts with none), whatever the
--    statement says — no client role is granted them either (file 3). The one exception is the
--    trigger's own: a trusted share is stamped `approved_at = now()`, `approved_via = 'trusted'`.
--    A rejected place keeps `rejected_at` when it is shared again, so the admin sees it was
--    rejected once.
--
-- 6. A DELETION IS NEVER A SHARE. A tombstone (`deleted_at` set) carries the place's last wish, and
--    read as one it would put a deleted place in review, or make it public for a creator trusted
--    since. So a held place keeps the status the server holds, a place made and deleted before its
--    first push is `private`, and neither is approved.
--
-- TRUST COUNTS APPROVALS THROUGH REVIEW (the owner, 2026-12-06): places in both tables whose
-- creator is the diver, `approved_at` set and `approved_via = 'review'`. A merge is not an
-- approval, and a trusted diver's own instant-public places (`'trusted'`), imported ones
-- (`'import'`) and the places public before #54 (`'existing'`) do not count. The admin can say
-- `always` or `never` in `contributors.trust`, whatever the count, which matters once moderation
-- (#57) can take trust away. Both tables are the admin's, edited in Studio; a missing settings row
-- means 3, so the rule holds before anyone writes one.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements, `create or replace
-- function` and `create or replace trigger`, so pasting this file twice changes nothing. It needs
-- the review columns of file 2 (or *Applying #54*'s `alter table`).
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The admin's two tables ──────────────────────────────────────────────────────────────

-- One row per diver the admin has a word on. `trust` is `always` · `never` · null (the count
-- decides), a word stored and never checked (§10); `note` is the admin's own. It goes with the
-- account (`on delete cascade`): it is about that person and nobody else.
create table if not exists public.contributors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  trust text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row, if any: the lowest `id` is read. No row means the default of 3.
create table if not exists public.review_settings (
  id integer primary key default 1,
  trusted_after_approvals integer not null default 3,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- ─── Closed to every client role ─────────────────────────────────────────────────────────
--
-- Row-level security on and no policy, and no privilege: the owner (Studio) reaches both, and a
-- diver learns their own standing through `my_standing` alone.

alter table public.contributors enable row level security;
revoke all on table public.contributors from anon, authenticated;

alter table public.review_settings enable row level security;
revoke all on table public.review_settings from anon, authenticated;


-- ─── is_trusted — the rule, for any diver ────────────────────────────────────────────────
--
-- `security definer` because it reads `contributors`, closed to every client, and counts the
-- diver's approved places whatever RLS lets the caller see. That makes it the kind of function
-- that must take no caller's word for whose answer it gives, so it is granted to nobody: the
-- admin calls it in Studio, and a diver reaches it only through `caller_is_trusted`.
create or replace function public.is_trusted(p_user uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select case (select c.trust from public.contributors as c where c.user_id = p_user)
    when 'always' then true
    when 'never' then false
    else (select count(*) from public.dive_sites as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review')
       + (select count(*) from public.dive_centers as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review')
       >= coalesce((select r.trusted_after_approvals from public.review_settings as r order by r.id limit 1), 3)
  end;
$$;


-- ─── caller_is_trusted — the caller's own answer ─────────────────────────────────────────
--
-- What the trigger asks, as the pushing diver. It takes no argument, so there is no parameter
-- through which a diver could ask about somebody else.
create or replace function public.caller_is_trusted()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_trusted(auth.uid());
$$;


-- ─── my_standing — what the phone learns ─────────────────────────────────────────────────
--
-- `{ "trusted": true | false }` and nothing more: not the count, not the admin's note. The phone
-- asks on each sync and keeps the last answer, so a trusted diver is told their place goes public
-- at once. `volatile`, as every function a client calls in files 4 and 6: supabase-js posts.
create or replace function public.my_standing()
  returns jsonb
  language sql
  volatile
  security invoker
  set search_path = ''
as $$
  select jsonb_build_object('trusted', public.caller_is_trusted());
$$;


-- ─── place_review_status — a client's status is a wish ───────────────────────────────────
--
-- Points 2–6 of the header, in order. On an upsert's conflict Postgres fires the BEFORE INSERT
-- trigger on the proposed row and then the BEFORE UPDATE trigger on the update; the second sees
-- the held row as `old` and decides, and the first's answer only reaches it as the wish (a share
-- stays a share and a keep a keep, so it decides the same). A null status is a share.
create or replace function public.place_review_status()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    new.approved_at := old.approved_at;
    new.approved_via := old.approved_via;
    new.rejected_at := old.rejected_at;
    new.rejection_note := old.rejection_note;
    if old.approved_at is not null or old.status in ('merged', 'hidden') then
      new.status := old.status;
      return new;
    end if;
  else
    new.approved_at := null;
    new.approved_via := null;
    new.rejected_at := null;
    new.rejection_note := null;
  end if;

  if new.deleted_at is not null then
    if tg_op = 'UPDATE' then
      new.status := old.status;
    else
      new.status := 'private';
    end if;
    return new;
  end if;

  if new.status = 'private' or new.location is null then
    new.status := 'private';
  elsif new.rejected_at is not null then
    new.status := 'pending';
  elsif public.caller_is_trusted() then
    new.status := 'active';
    new.approved_at := now();
    new.approved_via := 'trusted';
  else
    new.status := 'pending';
  end if;
  return new;
end;
$$;

-- Named to fire before file 8's caps (triggers fire in name order); neither reads what the other
-- writes, so the order is not load-bearing.
create or replace trigger dive_sites_review_status
  before insert or update on public.dive_sites
  for each row execute function public.place_review_status();

create or replace trigger dive_centers_review_status
  before insert or update on public.dive_centers
  for each row execute function public.place_review_status();


-- ─── sync_hidden_place_ids — the pushed ids a diver may not see ──────────────────────────
--
-- Of `p_ids`, the places in `p_table` (`dive_sites` or `dive_centers`) that exist and that file 3's
-- SELECT policy hides from the caller: never public (`approved_at` null), and not theirs. A null
-- `created_by` (an account deleted while its place waited) is nobody's, so it is hidden too.
--
-- push_changes runs as the caller, so such a row is invisible to it and looks new; its upsert
-- would then meet the held row and the UPDATE policy would refuse it, taking the diver's whole
-- push down. In practice only a forged id gets here. So the push asks this, leaves those rows out
-- and says nothing of them in its answer: the phone keeps them flagged, as any row the server did
-- not take. `security definer` because RLS is exactly what hides them; it answers only the ids it
-- was handed, and tells the caller nothing about a place but that one with that id exists and is
-- not theirs to see — of a UUIDv7 nobody was given, which a caller cannot guess.
create or replace function public.sync_hidden_place_ids(p_table text, p_ids uuid[])
  returns uuid[]
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
begin
  if p_table = 'dive_sites' then
    return (select coalesce(array_agg(p.id), '{}'::uuid[]) from public.dive_sites as p
             where p.id = any (p_ids) and p.approved_at is null and p.created_by is distinct from (select auth.uid()));
  elsif p_table = 'dive_centers' then
    return (select coalesce(array_agg(p.id), '{}'::uuid[]) from public.dive_centers as p
             where p.id = any (p_ids) and p.approved_at is null and p.created_by is distinct from (select auth.uid()));
  end if;
  raise exception 'sync_hidden_place_ids: unknown table %', p_table using errcode = '22023';
end;
$$;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Revoked by name from both client roles as well as PUBLIC: on Supabase the project's default
-- privileges grant `anon` and `authenticated` EXECUTE on every new function, and `revoke … from
-- public` does not take that away (#60). Then three grants, all to a signed-in diver:
-- `caller_is_trusted`, because the trigger calls it as the pushing diver, `sync_hidden_place_ids`,
-- because push_changes calls it as the pushing diver, and `my_standing`. Firing a trigger needs no
-- EXECUTE on its function, and `is_trusted` stays the owner's.
revoke all on function public.is_trusted(uuid) from public, anon, authenticated;
revoke all on function public.caller_is_trusted() from public, anon, authenticated;
revoke all on function public.my_standing() from public, anon, authenticated;
revoke all on function public.place_review_status() from public, anon, authenticated;
revoke all on function public.sync_hidden_place_ids(text, uuid[]) from public, anon, authenticated;

grant execute on function public.caller_is_trusted() to authenticated;
grant execute on function public.my_standing() to authenticated;
grant execute on function public.sync_hidden_place_ids(text, uuid[]) to authenticated;

-- Ponor · #54 · 10 of 10 — new places are checked before they go public
--
-- Until #54 a place a diver added was everyone's the moment it was pushed. Now a pushed place is
-- `pending` (in review, its creator's alone until the admin approves it), `private` (kept to its
-- creator) or, from a trusted diver, `active` at once. This file holds what decides that:
--
--   contributors           the admin's word on a diver: trust `always`, `never`, or null (count),
--                          and (#57) `suspended_at`, set when the admin suspends the diver
--   review_settings        how many approvals through review make a diver trusted (default 3)
--   approvals_through_review(uuid)
--                          how many of a diver's places the admin approved — what trust counts
--   is_trusted(uuid)       that rule, for any diver — the owner's, granted to nobody; a suspended
--                          diver (#57) is trusted by no rule
--   caller_is_trusted()    the same answer for the caller alone — the one door to it a diver has
--   my_standing()          `{ "trusted": …, "suspended": … }` for the phone, which words its sharing
--                          sheet by it
--   place_review_status()  the trigger that reads a pushed `status` as a wish
--   sync_hidden_place_ids  which pushed ids are places the pusher may not see, so the push leaves
--                          them out instead of failing on them
--   file_late_edit         files the push's late edit of a place the pusher may not change, as the
--                          owner: no client role writes the suggestion tables; a suspended diver's
--                          (#57) files nothing and is only their own version
--   approve_place, reject_place, merge_place, apply_place_edit, reject_place_edit, erase_place
--                          the admin's six actions, run in Studio until #56 — granted to nobody
--   review_queue           the view the admin works from: places in review, open suggestions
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
--    stays `private` (a place nobody can find on a map is not offered to everyone); so does a
--    suspended diver's (#57), on every build, an old one that never heard of suspension included,
--    which shows the place *Only yours* once its push answers; a share of a place the admin
--    rejected goes back to review, trusted or not, so trust never overrules a rejection; a trusted
--    diver's share is public at once, unless a word on the admin's list is in its text (#57: file
--    12's filter), and then it waits in review like anyone's; any other share is `pending`.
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
--    rejected once; the approval clears it with the note.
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
-- `always` or `never` in `contributors.trust`, whatever the count, and a suspension (#57,
-- `suspended_at`) outranks both: a suspended diver is not trusted. Both tables are the admin's,
-- edited in Studio; a missing settings row means 3, so the rule holds before anyone writes one.
--
-- FILE 12 COMES AFTER THIS FILE (#57). The trigger, `my_standing` and `file_late_edit` call
-- moderation's functions (`moderation.caller_suspended`, `moderation.place_flagged`), which file 12
-- creates, and a fresh build runs the files in order. A `language sql` body is checked when it is
-- created, a `plpgsql` one when it runs, so every function here that names file 12 is `plpgsql`;
-- `is_trusted` is too, since it reads `contributors.suspended_at`, which a project from before #57
-- gains from *Applying #57*'s `alter table` and not from the `create table if not exists` below.
-- Until file 12 is there, those functions fail when they run, and the trigger with them fails every
-- push: *Applying #57* pastes the two in one transaction.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements, `create or replace
-- function`, `create or replace trigger` and `create or replace view`, so pasting this file twice
-- changes nothing. It needs the review columns of file 2 (or *Applying #54*'s `alter table`), and
-- the queue view needs `center_edits` and `site_edits.origin` (file 5), because a view, unlike a
-- function body, names its tables when it is created.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The admin's two tables ──────────────────────────────────────────────────────────────

-- One row per diver the admin has a word on. `trust` is `always` · `never` · null (the count
-- decides), a word stored and never checked (§10); `note` is the admin's own. It goes with the
-- account (`on delete cascade`): it is about that person and nobody else.
create table if not exists public.contributors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  trust text,
  note text,
  suspended_at timestamptz,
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


-- ─── approvals_through_review — what trust counts ────────────────────────────────────────
--
-- The header's count, written once for its two readers: `is_trusted` compares it with the
-- setting, and the admin's queue shows it beside each place in review. `security invoker`: both
-- readers run as the owner (`is_trusted` is a definer, the queue is read in Studio), and no
-- client is granted it.
create or replace function public.approvals_through_review(p_user uuid)
  returns integer
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select ((select count(*) from public.dive_sites as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review')
        + (select count(*) from public.dive_centers as p where p.created_by = p_user and p.approved_at is not null and p.approved_via = 'review'))::integer;
$$;


-- ─── is_trusted — the rule, for any diver ────────────────────────────────────────────────
--
-- `security definer` because it reads `contributors`, closed to every client, and counts the
-- diver's approved places whatever RLS lets the caller see. That makes it the kind of function
-- that must take no caller's word for whose answer it gives, so it is granted to nobody: the
-- admin calls it in Studio, and a diver reaches it only through `caller_is_trusted`.
-- A suspended diver (#57) is not trusted, whatever `trust` says or the count: suspension is the
-- admin's later and stronger word. `plpgsql` for the header's reason (file 12 comes after).
create or replace function public.is_trusted(p_user uuid)
  returns boolean
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_trust text;
  v_suspended boolean;
begin
  select c.trust, c.suspended_at is not null into v_trust, v_suspended
    from public.contributors as c where c.user_id = p_user;
  if v_suspended then
    return false;
  end if;
  return case v_trust
    when 'always' then true
    when 'never' then false
    else public.approvals_through_review(p_user)
       >= coalesce((select r.trusted_after_approvals from public.review_settings as r order by r.id limit 1), 3)
  end;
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
-- `{ "trusted": true | false, "suspended": true | false }` and nothing more: not the count, not
-- the admin's note, not why. The phone asks on each sync and keeps the last answer, so a trusted
-- diver is told their place goes public at once, and a suspended one (#57) that sharing is off for
-- their account. A build from before #57 reads `trusted` alone and ignores the rest; a suspended
-- diver is never trusted, so it offers them no public-at-once either. `volatile`, as every
-- function a client calls in files 4 and 6: supabase-js posts. `plpgsql` because it names file 12.
create or replace function public.my_standing()
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
begin
  return jsonb_build_object('trusted', public.caller_is_trusted(), 'suspended', moderation.caller_suspended());
end;
$$;


-- ─── place_review_status — a client's status is a wish ───────────────────────────────────
--
-- Points 2–6 of the header, in order. On an upsert's conflict Postgres fires the BEFORE INSERT
-- trigger on the proposed row and then the BEFORE UPDATE trigger on the update; the second sees
-- the held row as `old` and decides, and the first's answer only reaches it as the wish (a share
-- stays a share and a keep a keep, so it decides the same). A null status is a share.
--
-- The wish is read in this order (#57): a keep or no position → `private`; a suspended diver →
-- `private`; rejected before → `pending`; trusted → `pending` when a listed word is in the row's
-- text, else public at once; anyone else → `pending`. The filter runs for a trusted share only,
-- the one path on which a text would reach everyone unseen; anywhere else the admin reads the
-- place before anyone does. It refuses nothing and says nothing: the place waits, as any place
-- in review does, and no diver learns which word sent it there. Both of file 12's functions run as
-- their owner and are granted to `authenticated`, as whom this runs.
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
  elsif moderation.caller_suspended() then
    new.status := 'private';
  elsif new.rejected_at is not null then
    new.status := 'pending';
  elsif public.caller_is_trusted() then
    if moderation.place_flagged(to_jsonb(new)) then
      new.status := 'pending';
    else
      new.status := 'active';
      new.approved_at := now();
      new.approved_via := 'trusted';
    end if;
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


-- ─── file_late_edit — the push's late edit, filed as the owner ───────────────────────────
--
-- No client role writes `site_edits` or `center_edits` (file 5; the owner's call of 2026-12-07):
-- with INSERT a diver could file a row through REST with any `origin`, any `status`, keys off the
-- allow-list or a removed position, on a place RLS hides from them. So push_changes, which runs as
-- the diver, files each late edit through this function, which runs as its owner and files only
-- what the push would:
--   · a place the caller can see — file 3's SELECT policy, public once or theirs — and may not
--     update: held, the push's rule, which is file 3's UPDATE policy's own-row clause turned round.
--     A place they may update is theirs to edit, not a late edit. Not there, hidden from them, or
--     theirs to edit is one answer (23503), so a call tells a diver nothing RLS hides;
--   · fields that are an object with at least one key, every key on `suggestible_fields` (42703),
--     and never a removed position (22023), as the suggest functions hold a diver's suggestion;
--   · under the caller's name, `origin = 'late edit'`, no note, `status` its default;
--   · and, since #55, as the caller's own version of the place, each field waiting on the late edit
--     (file 11's `write_late_version`).
-- A direct call can do no more than a crafted push can — file a `late edit` under the caller's own
-- name on a place held for them, which `apply_place_edit` writes only onto a live `active` place — so
-- it adds noise to the queue at worst.
--
-- A SUSPENDED DIVER'S LATE EDIT FILES NOTHING (#57). The checks above still hold it, since the
-- version takes only what a suggestion may say; then no suggestion is filed, and the edit is only
-- the diver's own version, written with no suggestion to wait on (`v_edit` stays null, which file
-- 11 reads as nothing waiting). So the push succeeds on every build, the edit stays on the diver's
-- phone, and nobody else sees it.
create or replace function public.file_late_edit(p_kind text, p_place_id uuid, p_fields jsonb)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_unknown text;
  v_held boolean;
  v_edit uuid;
begin
  if v_uid is null then
    raise exception 'file_late_edit: no authenticated user' using errcode = '28000';
  end if;
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'file_late_edit: unknown kind %', p_kind using errcode = '22023';
  end if;
  if jsonb_typeof(p_fields) is distinct from 'object' or p_fields = '{}'::jsonb then
    raise exception 'file_late_edit: fields must be an object with at least one field' using errcode = '22023';
  end if;
  if p_fields ? 'latitude' and jsonb_typeof(p_fields -> 'latitude') = 'null'
     or p_fields ? 'longitude' and jsonb_typeof(p_fields -> 'longitude') = 'null' then
    raise exception 'file_late_edit: a suggestion cannot remove a position' using errcode = '22023';
  end if;

  select string_agg(distinct k.key, ', ' order by k.key)
    into v_unknown
    from jsonb_object_keys(p_fields) as k(key)
   where k.key <> all (public.suggestible_fields(p_kind));
  if v_unknown is not null then
    raise exception 'file_late_edit: % is not a fact a suggestion may propose', v_unknown using errcode = '42703';
  end if;

  if p_kind = 'site' then
    v_held := exists (select 1 from public.dive_sites as p
                       where p.id = p_place_id
                         and (p.approved_at is not null or p.created_by = v_uid)
                         and (p.approved_at is not null or p.status not in ('pending', 'private')));
  else
    v_held := exists (select 1 from public.dive_centers as p
                       where p.id = p_place_id
                         and (p.approved_at is not null or p.created_by = v_uid)
                         and (p.approved_at is not null or p.status not in ('pending', 'private')));
  end if;
  if not v_held then
    raise exception 'file_late_edit: no % % held for the caller', p_kind, p_place_id using errcode = '23503';
  end if;

  if not moderation.caller_suspended() then
    if p_kind = 'site' then
      insert into public.site_edits (site_id, suggested_by, fields, note, origin)
        values (p_place_id, v_uid, p_fields, null, 'late edit') returning id into v_edit;
    else
      insert into public.center_edits (center_id, suggested_by, fields, note, origin)
        values (p_place_id, v_uid, p_fields, null, 'late edit') returning id into v_edit;
    end if;
  end if;

  -- #55: the edit also becomes the caller's own version of the place, waiting on this suggestion
  -- (file 11), so it does not vanish from their phone when the push answers the held row; with
  -- none filed (#57), waiting on nothing. The version speaks the phone's word for a centre.
  perform public.write_late_version(v_uid, case p_kind when 'centre' then 'center' else p_kind end, p_place_id, p_fields, v_edit);
end;
$$;


-- ─── The admin's functions (Studio, until #56) ───────────────────────────────────────────
--
-- One function per action, each taking the kind (`site` or `centre`, anything else 22023) and
-- run as its owner: they write the review columns no client role is granted, and the status
-- trigger hands the owner's writes back untouched, so what they write stands. Nothing marks the
-- admin in the database: EXECUTE is revoked from every client role and granted to nobody, so
-- only the owner — Studio — can run them; #56 decides how a signed-in admin reaches them.
--
-- Each stamps `updated_at = now()` on every row it changes, a suggestion included: phones pull
-- by `updated_at`, and an approval nobody stamped would never reach them. A refusal says why:
-- P0002 for an id that is not there, 55000 for a place or a suggestion not in the state the
-- action needs, 22023 for a value it cannot take.
--
-- IN REVIEW means `pending`, never approved, and not deleted. A place its creator deleted while it
-- waited keeps the status `pending` (the trigger never reads a tombstone as a wish), but it is
-- withdrawn, not waiting: approving it would publish a deleted place, so both refuse it.

-- pending → public. The rejection goes, its time and its note: both were for the creator and for the
-- review, a public row reaches every phone, and nothing reads them on a public place (the owner,
-- 2026-12-07). Until the approval the trigger keeps them when a rejected place is shared again.
create or replace function public.approve_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_approved_at timestamptz;
  v_deleted_at timestamptz;
  v_located boolean;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'approve_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select p.status, p.approved_at, p.deleted_at, p.location is not null into v_status, v_approved_at, v_deleted_at, v_located
      from public.dive_sites as p where p.id = p_id;
  else
    select p.status, p.approved_at, p.deleted_at, p.location is not null into v_status, v_approved_at, v_deleted_at, v_located
      from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'approve_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_status <> 'pending' or v_approved_at is not null or v_deleted_at is not null then
    raise exception 'approve_place: the % % is not in review (%)', p_kind, p_id, v_status using errcode = '55000';
  end if;
  if not v_located then
    raise exception 'approve_place: the % % has no position', p_kind, p_id using errcode = '55000';
  end if;

  if p_kind = 'site' then
    update public.dive_sites as p
       set status = 'active', approved_at = now(), approved_via = 'review', rejected_at = null, rejection_note = null,
           updated_at = now()
     where p.id = p_id;
  else
    update public.dive_centers as p
       set status = 'active', approved_at = now(), approved_via = 'review', rejected_at = null, rejection_note = null,
           updated_at = now()
     where p.id = p_id;
  end if;
end;
$$;

-- pending → private, the creator's, with the time and the note (one or two sentences in the
-- diver's language; 500 characters at most, the column's cap in file 8, so nothing is cut
-- silently). A later rejection replaces both. A place whose creator is gone (the account was
-- deleted while it waited) is erased instead: nobody holds it, so nothing of it should stay.
create or replace function public.reject_place(p_kind text, p_id uuid, p_note text default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_status text;
  v_approved_at timestamptz;
  v_deleted_at timestamptz;
  v_creator uuid;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'reject_place: unknown kind %', p_kind using errcode = '22023';
  end if;
  if length(v_note) > 500 then
    raise exception 'reject_place: a note is 500 characters at most, this one is %', length(v_note) using errcode = '22001';
  end if;

  if p_kind = 'site' then
    select p.status, p.approved_at, p.deleted_at, p.created_by into v_status, v_approved_at, v_deleted_at, v_creator
      from public.dive_sites as p where p.id = p_id;
  else
    select p.status, p.approved_at, p.deleted_at, p.created_by into v_status, v_approved_at, v_deleted_at, v_creator
      from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'reject_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_status <> 'pending' or v_approved_at is not null or v_deleted_at is not null then
    raise exception 'reject_place: the % % is not in review (%)', p_kind, p_id, v_status using errcode = '55000';
  end if;

  if v_creator is null then
    perform public.erase_place(p_kind, p_id);
    return;
  end if;

  if p_kind = 'site' then
    update public.dive_sites as p
       set status = 'private', rejected_at = now(), rejection_note = v_note, updated_at = now()
     where p.id = p_id;
  else
    update public.dive_centers as p
       set status = 'private', rejected_at = now(), rejection_note = v_note, updated_at = now()
     where p.id = p_id;
  end if;
end;
$$;

-- A duplicate goes to its survivor: `status = 'merged'`, `merged_into`. The survivor must be a
-- public place of the same kind: two divers who added the same new place can both follow a merge
-- only into a place every phone receives, so the admin approves one and merges the other into it.
-- A merge is not an approval: `approved_at` stays as it was, and it does not count toward trust.
-- **A merge is one hop.** A place other places are merged into is refused (55000): merging it would
-- make a chain, and the suggest functions follow one hop of `merged_into`, so a suggestion queued
-- on the first place would meet a merged place and be dropped (23503). The admin merges those
-- places into the new survivor first, then this one. A diver's own version of the merged place
-- (#55) moves to the survivor: theirs gains the fields it lacks, or becomes it.
create or replace function public.merge_place(p_kind text, p_id uuid, p_into uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'merge_place: unknown kind %', p_kind using errcode = '22023';
  end if;
  if p_id = p_into then
    raise exception 'merge_place: the % % cannot be merged into itself', p_kind, p_id using errcode = '22023';
  end if;

  if p_kind = 'site' then
    if not exists (select 1 from public.dive_sites as p where p.id = p_id) then
      raise exception 'merge_place: no site %', p_id using errcode = 'P0002';
    end if;
    if exists (select 1 from public.dive_sites as p where p.merged_into = p_id) then
      raise exception 'merge_place: other sites are merged into %; merge them into % first', p_id, p_into using errcode = '55000';
    end if;
    if not exists (select 1 from public.dive_sites as p
                    where p.id = p_into and p.approved_at is not null and p.status = 'active' and p.deleted_at is null) then
      raise exception 'merge_place: % is not a public site', p_into using errcode = '55000';
    end if;
    update public.dive_sites as p set status = 'merged', merged_into = p_into, updated_at = now() where p.id = p_id;
  else
    if not exists (select 1 from public.dive_centers as p where p.id = p_id) then
      raise exception 'merge_place: no centre %', p_id using errcode = 'P0002';
    end if;
    if exists (select 1 from public.dive_centers as p where p.merged_into = p_id) then
      raise exception 'merge_place: other centres are merged into %; merge them into % first', p_id, p_into using errcode = '55000';
    end if;
    if not exists (select 1 from public.dive_centers as p
                    where p.id = p_into and p.approved_at is not null and p.status = 'active' and p.deleted_at is null) then
      raise exception 'merge_place: % is not a public centre', p_into using errcode = '55000';
    end if;
    update public.dive_centers as p set status = 'merged', merged_into = p_into, updated_at = now() where p.id = p_id;
  end if;

  -- #55: a diver's own version of the merged place moves to the survivor (file 11).
  perform public.move_place_versions(p_id, p_into);
end;
$$;

-- An open suggestion's fields, or the admin's own `p_fields` instead (so a note-only suggestion,
-- or a late edit that proposes a revert, can be acted on as he sees fit), written to its place.
-- They are held to what a suggestion may say — file 6's allow-list, and never a position removed
-- — and laid over the place as `sync_site` renders it, the push's own move (file 4): a field not
-- named keeps its value, the pair becomes the point, and a set that is not a list is `[]`.
-- The place must be live and `active` (55000): a suggestion can wait while its place is merged,
-- hidden or deleted, and writing to one of those changes a row no diver may act on any more —
-- a merged place's suggestions are for its survivor, where the admin files them again if he wants
-- them. An `active` place the owner set by hand without approving it takes one, as it takes a late
-- edit (file 4). Its sender's version (#55) stops waiting on it, and a field of any diver's version
-- that the place now matches folds away (file 11's trigger).
create or replace function public.apply_place_edit(p_kind text, p_edit_id uuid, p_fields jsonb default null)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_place uuid;
  v_proposed jsonb;
  v_status text;
  v_by uuid;
  v_place_status text;
  v_place_gone boolean;
  v_fields jsonb;
  v_unknown text;
  v_row jsonb;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'apply_place_edit: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select e.site_id, e.fields, e.status, e.suggested_by into v_place, v_proposed, v_status, v_by
      from public.site_edits as e where e.id = p_edit_id;
  else
    select e.center_id, e.fields, e.status, e.suggested_by into v_place, v_proposed, v_status, v_by
      from public.center_edits as e where e.id = p_edit_id;
  end if;
  if not found then
    raise exception 'apply_place_edit: no % suggestion %', p_kind, p_edit_id using errcode = 'P0002';
  end if;
  if v_status <> 'open' then
    raise exception 'apply_place_edit: the suggestion % is %, not open', p_edit_id, v_status using errcode = '55000';
  end if;
  if p_kind = 'site' then
    select p.status, p.deleted_at is not null into v_place_status, v_place_gone from public.dive_sites as p where p.id = v_place;
  else
    select p.status, p.deleted_at is not null into v_place_status, v_place_gone from public.dive_centers as p where p.id = v_place;
  end if;
  if v_place_status is distinct from 'active' or v_place_gone then
    raise exception 'apply_place_edit: the % % is %, not a live active place', p_kind, v_place,
      case when v_place_gone then 'deleted' else coalesce(v_place_status, 'missing') end using errcode = '55000';
  end if;

  v_fields := coalesce(p_fields, v_proposed);
  if jsonb_typeof(v_fields) <> 'object' then
    raise exception 'apply_place_edit: fields must be a JSON object' using errcode = '22023';
  end if;
  if v_fields ? 'latitude' and jsonb_typeof(v_fields -> 'latitude') = 'null'
     or v_fields ? 'longitude' and jsonb_typeof(v_fields -> 'longitude') = 'null' then
    raise exception 'apply_place_edit: a suggestion cannot remove a position' using errcode = '22023';
  end if;
  select string_agg(distinct k.key, ', ' order by k.key)
    into v_unknown
    from jsonb_object_keys(v_fields) as k(key)
   where k.key <> all (public.suggestible_fields(p_kind));
  if v_unknown is not null then
    raise exception 'apply_place_edit: % is not a fact a suggestion may propose', v_unknown using errcode = '42703';
  end if;

  -- #55: the sender's version no longer waits on this suggestion (file 11). Cleared before the place
  -- is written: that write fires the fold, which drops every version's field the place now matches.
  if v_by is not null then
    perform public.clear_version_marks(v_by, v_place, p_edit_id);
  end if;

  if p_kind = 'site' then
    select public.sync_site(to_jsonb(p), p.location) || v_fields into v_row from public.dive_sites as p where p.id = v_place;
    update public.dive_sites as p set
      name = v_row ->> 'name', country = v_row ->> 'country',
      location = case
        when v_row ->> 'latitude' is not null and v_row ->> 'longitude' is not null
        then extensions.st_setsrid(extensions.st_makepoint(
               (v_row ->> 'longitude')::double precision,
               (v_row ->> 'latitude')::double precision), 4326)::extensions.geography
      end,
      salinity = v_row ->> 'salinity', water_body = v_row ->> 'water_body', entry = public.sync_json_array(v_row -> 'entry'),
      max_depth_m = (v_row ->> 'max_depth_m')::double precision, altitude_m = (v_row ->> 'altitude_m')::double precision,
      site_types = public.sync_json_array(v_row -> 'site_types'), suitable_for = v_row ->> 'suitable_for',
      alt_names = public.sync_json_array(v_row -> 'alt_names'), description = v_row ->> 'description',
      wreck_name = v_row ->> 'wreck_name', wreck_sunk_year = (v_row ->> 'wreck_sunk_year')::integer,
      updated_at = now()
     where p.id = v_place;
    update public.site_edits as e set status = 'applied', updated_at = now() where e.id = p_edit_id;
  else
    select public.sync_site(to_jsonb(p), p.location) || v_fields into v_row from public.dive_centers as p where p.id = v_place;
    update public.dive_centers as p set
      name = v_row ->> 'name', country = v_row ->> 'country',
      location = case
        when v_row ->> 'latitude' is not null and v_row ->> 'longitude' is not null
        then extensions.st_setsrid(extensions.st_makepoint(
               (v_row ->> 'longitude')::double precision,
               (v_row ->> 'latitude')::double precision), 4326)::extensions.geography
      end,
      website = v_row ->> 'website', address = v_row ->> 'address', phone = v_row ->> 'phone', email = v_row ->> 'email',
      opening_hours = v_row ->> 'opening_hours', services = public.sync_json_array(v_row -> 'services'),
      agencies = public.sync_json_array(v_row -> 'agencies'), description = v_row ->> 'description',
      updated_at = now()
     where p.id = v_place;
    update public.center_edits as e set status = 'applied', updated_at = now() where e.id = p_edit_id;
  end if;
end;
$$;

-- An open suggestion turned down. Its place is not touched; its sender's version keeps the values,
-- no longer waiting on it (#55).
create or replace function public.reject_place_edit(p_kind text, p_edit_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_place uuid;
  v_by uuid;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'reject_place_edit: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select e.status, e.site_id, e.suggested_by into v_status, v_place, v_by from public.site_edits as e where e.id = p_edit_id;
  else
    select e.status, e.center_id, e.suggested_by into v_status, v_place, v_by from public.center_edits as e where e.id = p_edit_id;
  end if;
  if not found then
    raise exception 'reject_place_edit: no % suggestion %', p_kind, p_edit_id using errcode = 'P0002';
  end if;
  if v_status <> 'open' then
    raise exception 'reject_place_edit: the suggestion % is %, not open', p_edit_id, v_status using errcode = '55000';
  end if;

  if v_by is not null then
    perform public.clear_version_marks(v_by, v_place, p_edit_id);
  end if;

  if p_kind = 'site' then
    update public.site_edits as e set status = 'rejected', updated_at = now() where e.id = p_edit_id;
  else
    update public.center_edits as e set status = 'rejected', updated_at = now() where e.id = p_edit_id;
  end if;
end;
$$;

-- ERASING A PLACE: for `reject_place` on a place whose creator is gone, and for `delete_account`
-- (file 6) on the places nobody else ever saw. Only such a place: one that was never public
-- (`approved_at` null) and has no creator; anything else is refused, because a public place is in
-- other divers' dives and on every phone, and a place with a creator is theirs.
--
-- In place, never a hard delete: the foreign keys of file 5, 7 and 9 point at a place with no
-- `on delete` action, and a tombstone is what a phone that holds the place understands. So:
--   1. its research rows go (file 9: details, facts, review notes) — research can reach a place
--      while it is in review (#92) — and its duplicate suspicions, either side (file 7);
--   2. its suggestions go too: a late edit can land on a place hidden or merged before it was
--      ever public, so a place never shared may still have one;
--   3. the row becomes a tombstone with every fact and name cleared (`'[]'` for a set), keeping
--      only the id, the stamps, the status and `merged_into`.
-- A place another place is merged into keeps that reference: no place points at an erased one,
-- because `merge_place` refuses a survivor that is not public and only never-public places are
-- erased. The row is visible to nobody (no creator, never approved), and nothing a diver wrote
-- remains of it.
create or replace function public.erase_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_approved_at timestamptz;
  v_creator uuid;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'erase_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select p.approved_at, p.created_by into v_approved_at, v_creator from public.dive_sites as p where p.id = p_id;
  else
    select p.approved_at, p.created_by into v_approved_at, v_creator from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'erase_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_approved_at is not null or v_creator is not null then
    raise exception 'erase_place: the % % was public or still has its creator', p_kind, p_id using errcode = '55000';
  end if;

  if p_kind = 'site' then
    delete from public.dive_site_details as d where d.site_id = p_id;
    delete from public.dive_site_facts as f where f.site_id = p_id;
    delete from public.dive_site_review_notes as n where n.site_id = p_id;
    delete from public.site_duplicate_suspicions as d where d.site_id = p_id or d.candidate_id = p_id;
    delete from public.site_edits as e where e.site_id = p_id;
    update public.dive_sites as p set
      name = null, country = null, location = null, salinity = null, water_body = null, entry = '[]'::jsonb,
      max_depth_m = null, altitude_m = null, site_types = '[]'::jsonb, suitable_for = null, alt_names = '[]'::jsonb,
      description = null, wreck_name = null, wreck_sunk_year = null, region_id = null, min_depth_m = null,
      research = null, notice = null, source = null, approved_via = null, rejected_at = null, rejection_note = null,
      updated_at = now(), deleted_at = now()
     where p.id = p_id;
  else
    delete from public.center_edits as e where e.center_id = p_id;
    update public.dive_centers as p set
      name = null, country = null, location = null, website = null, address = null, phone = null, email = null,
      opening_hours = null, services = '[]'::jsonb, agencies = '[]'::jsonb, description = null, source = null,
      approved_via = null, rejected_at = null, rejection_note = null,
      updated_at = now(), deleted_at = now()
     where p.id = p_id;
  end if;
end;
$$;


-- ─── review_queue — what the admin works from ────────────────────────────────────────────
--
-- One list, read in Studio. `item` says what a row is:
--   place       a place in review (not deleted), oldest first: who made it (`diver`, null once
--               their account is gone) and how many of their places he approved before
--               (`approvals`), when it was rejected before (`rejected_at`, null if never) and
--               with what note, and `nearby`: the public places and the others in review of
--               the same kind within 2 km, nearest first, as `{id, name, status, distance_m}`;
--   suggestion  an open suggestion, oldest first: who sent it (`diver`), where it came from
--               (`origin`: null for a diver's, `late edit` from the push, `import`), its note,
--               and `proposed` beside `current`, the place's values for the same keys as
--               `sync_site` renders them (a position as its pair).
-- `security_invoker`, so a client role that reached it would read through RLS; it is revoked
-- from both anyway (#60), and the owner reads everything.
create or replace view public.review_queue with (security_invoker = true) as
select q.item, q.kind, q.place_id, q.edit_id, q.name, q.diver, q.approvals, q.rejected_at, q.rejection_note,
       q.nearby, q.origin, q.note, q.proposed, q.current, q.created_at
  from (
    select 'place'::text as item, 'site'::text as kind, s.id as place_id, null::uuid as edit_id, s.name,
           s.created_by as diver, public.approvals_through_review(s.created_by) as approvals,
           s.rejected_at, s.rejection_note,
           (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status,
                                                         'distance_m', round(extensions.st_distance(n.location, s.location)))
                                      order by extensions.st_distance(n.location, s.location)), '[]'::jsonb)
              from public.dive_sites as n
             where n.id <> s.id and n.deleted_at is null
               and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
               and extensions.st_dwithin(n.location, s.location, 2000)) as nearby,
           null::text as origin, null::text as note, null::jsonb as proposed, null::jsonb as current, s.created_at
      from public.dive_sites as s
     where s.status = 'pending' and s.approved_at is null and s.deleted_at is null
    union all
    select 'place', 'centre', c.id, null, c.name,
           c.created_by, public.approvals_through_review(c.created_by),
           c.rejected_at, c.rejection_note,
           (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status,
                                                         'distance_m', round(extensions.st_distance(n.location, c.location)))
                                      order by extensions.st_distance(n.location, c.location)), '[]'::jsonb)
              from public.dive_centers as n
             where n.id <> c.id and n.deleted_at is null
               and (n.status = 'pending' or n.status = 'active' and n.approved_at is not null)
               and extensions.st_dwithin(n.location, c.location, 2000)),
           null, null, null, null, c.created_at
      from public.dive_centers as c
     where c.status = 'pending' and c.approved_at is null and c.deleted_at is null
    union all
    -- `fields` is an object whenever a suggest function or the push filed it; anything else
    -- (an insert by hand) shows no current values rather than failing the whole queue.
    select 'suggestion', 'site', e.site_id, e.id, s.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(s), s.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at
      from public.site_edits as e
      join public.dive_sites as s on s.id = e.site_id
     where e.status = 'open'
    union all
    select 'suggestion', 'centre', e.center_id, e.id, c.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(c), c.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at
      from public.center_edits as e
      join public.dive_centers as c on c.id = e.center_id
     where e.status = 'open'
  ) as q
 order by q.item, q.created_at, q.kind, q.place_id;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Revoked by name from both client roles as well as PUBLIC: on Supabase the project's default
-- privileges grant `anon` and `authenticated` EXECUTE on every new function, and `revoke … from
-- public` does not take that away (#60). Then four grants, all to a signed-in diver:
-- `caller_is_trusted`, because the trigger calls it as the pushing diver, `sync_hidden_place_ids`
-- and `file_late_edit`, because push_changes calls them as the pushing diver, and `my_standing`.
-- Firing a trigger needs no EXECUTE on its function; `is_trusted`, the count, the admin's six
-- functions and the queue stay the owner's. The two of file 12's functions that the trigger,
-- `my_standing` and `file_late_edit` call as the diver (#57) are granted there.
revoke all on function public.approvals_through_review(uuid) from public, anon, authenticated;
revoke all on function public.is_trusted(uuid) from public, anon, authenticated;
revoke all on function public.caller_is_trusted() from public, anon, authenticated;
revoke all on function public.my_standing() from public, anon, authenticated;
revoke all on function public.place_review_status() from public, anon, authenticated;
revoke all on function public.sync_hidden_place_ids(text, uuid[]) from public, anon, authenticated;
revoke all on function public.file_late_edit(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.approve_place(text, uuid) from public, anon, authenticated;
revoke all on function public.reject_place(text, uuid, text) from public, anon, authenticated;
revoke all on function public.merge_place(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.apply_place_edit(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.reject_place_edit(text, uuid) from public, anon, authenticated;
revoke all on function public.erase_place(text, uuid) from public, anon, authenticated;
revoke all on table public.review_queue from anon, authenticated;

grant execute on function public.caller_is_trusted() to authenticated;
grant execute on function public.my_standing() to authenticated;
grant execute on function public.sync_hidden_place_ids(text, uuid[]) to authenticated;
grant execute on function public.file_late_edit(text, uuid, jsonb) to authenticated;

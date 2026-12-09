-- Ponor · #57 · 12 of 12 — what divers publish is moderated
--
-- Until #57 anything a diver shared reached everyone once it was approved or trusted, and nobody
-- could say "this one should not be here". This file holds what moderation is made of, in the
-- order a later task builds on it:
--
--   reports                one row per report a diver made on a place: who, what, why, its state
--   flagged_words          the word list the filter reads — the admin's, empty until pasted
--   moderation.text_flagged(text)
--                          a text with a listed word at the start of one of its words
--   moderation.place_flagged(jsonb)
--                          the same over the eight text fields a place has
--   moderation.caller_suspended()
--                          the caller's own suspension (`contributors.suspended_at`, file 10)
--   report_place(...)      the diver's one new call: report a public place
--   review_queue           the admin's view, moved here from file 10 (a view binds its tables when it
--                          is created, and this file creates `reports`): places in review, open
--                          suggestions and open reports, with the filter's `flagged`
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY A SCHEMA OF ITS OWN
--
-- The review trigger runs as the pushing diver (file 10, header 2), so the functions it calls
-- need EXECUTE for `authenticated`. In `public` that would put the filter on the API, and a diver
-- could post any text to it and learn the word list by trying. Supabase's API exposes `public`
-- and `graphql_public` and not this schema, so `usage` on it and EXECUTE on two functions reach
-- the trigger and nothing else. `text_flagged` is granted to nobody: `place_flagged` is a
-- definer and calls it as its owner.
--
-- A WORD IS A STEM. A listed word is flagged when its folded form starts a word of the folded
-- text, so `kurv` catches Kurvy and kurvě, and `cunt` does not catch Scunthorpe, which has
-- another letter before it. The fold is `public.name_fold`'s (file 6): case and accents off, so
-- the list is written once, without the háčky.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements and `create or replace
-- function`, so pasting this file twice changes nothing.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The tables ──────────────────────────────────────────────────────────────────────────

-- One row per report. `id` is the phone's UUIDv7, so a resend changes nothing. `target_id` has no
-- foreign key: a report's kind says which table it points into. `reported_by` outlives the
-- account (`set null`): what the report points at is still there. The words in `kind`, `reason`
-- and `status` are stored and checked by `report_place`, never by a constraint (§10's precedent
-- for `trust`).
create table if not exists public.reports (
  id uuid primary key,
  kind text not null,
  target_id uuid not null,
  reported_by uuid references auth.users (id) on delete set null,
  reason text not null,
  note text,
  status text not null default 'open',
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One open report per diver per thing: a second one replaces the first's reason and note.
create unique index if not exists reports_one_open
  on public.reports (reported_by, kind, target_id)
  where status = 'open';

-- The list is data, not schema: the table is created empty and the owner pastes the starter list
-- kept outside this repository. Every table carries both timestamps (schemaParity), this one too.
create table if not exists public.flagged_words (
  word text primary key,
  lang text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Closed to every client role, as file 10's two: only the functions below and `report_place`
-- (as their owner) and Studio reach them.
alter table public.reports enable row level security;
revoke all on table public.reports from anon, authenticated;

alter table public.flagged_words enable row level security;
revoke all on table public.flagged_words from anon, authenticated;


-- ─── The schema ──────────────────────────────────────────────────────────────────────────

create schema if not exists moderation;
revoke all on schema moderation from public;
grant usage on schema moderation to authenticated;


-- ─── text_flagged — the filter on one text ───────────────────────────────────────────────
--
-- Folded as `public.name_fold` folds names; a word's characters are escaped so that none is read
-- as a pattern. No text (null, empty) is not flagged. `security definer`, since the list is
-- closed to every client.
create or replace function moderation.text_flagged(p_text text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(
    p_text is not null
    and btrim(p_text) <> ''
    and exists (
      select 1
      from public.flagged_words as w
      where btrim(w.word) <> ''
        and public.name_fold(p_text)
            ~ ('(^|[^[:alnum:]])' || regexp_replace(public.name_fold(w.word), '([][\\.^$*+?(){}|-])', '\\\1', 'g'))
    ),
    false);
$$;


-- ─── place_flagged — the filter on a place ───────────────────────────────────────────────
--
-- The eight text fields a place can carry, whichever the row has: each is a string or an array of
-- strings (`alt_names`), and anything else — a number, an object, a null — reads as no text, never
-- as an error, because a push must not fail on a malformed value.
create or replace function moderation.place_flagged(p_row jsonb)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(
    (select bool_or(
              case jsonb_typeof(p_row -> k.key)
                when 'string' then moderation.text_flagged(p_row ->> k.key)
                when 'array' then coalesce((
                  select bool_or(moderation.text_flagged(e.value #>> '{}'))
                  from jsonb_array_elements(p_row -> k.key) as e (value)
                  where jsonb_typeof(e.value) = 'string'), false)
                else false
              end)
     from unnest(array['name', 'alt_names', 'description', 'wreck_name', 'address',
                       'opening_hours', 'website', 'email']) as k (key)
     where jsonb_typeof(p_row) = 'object'),
    false);
$$;


-- ─── caller_suspended — the caller's own standing ────────────────────────────────────────
--
-- `security definer` because it reads `contributors`, closed to every client. It answers for
-- `auth.uid()` and takes nobody's word for whose answer it gives.
create or replace function moderation.caller_suspended()
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (
    select 1 from public.contributors as c
    where c.user_id = auth.uid() and c.suspended_at is not null);
$$;


-- ─── Who may call what ───────────────────────────────────────────────────────────────────
--
-- Every function is revoked from all three roles by name (#60); two are granted back to the diver.

revoke all on function moderation.text_flagged(text) from public, anon, authenticated;
revoke all on function moderation.place_flagged(jsonb) from public, anon, authenticated;
revoke all on function moderation.caller_suspended() from public, anon, authenticated;

grant execute on function moderation.place_flagged(jsonb) to authenticated;
grant execute on function moderation.caller_suspended() to authenticated;


-- ─── report_place — a diver tells the admin a public place should not be there ───────────
--
-- `kind` is `site` or `centre` (the phone's `center` is mapped at the call, as for a suggestion);
-- the place is a public one, read as the owner but only where file 3's SELECT policy would let the
-- caller look, and a merged one is followed one hop to its survivor, as `suggest_site_edit` does.
-- The order is the suggestions' (file 6): session, then kind, then a suspended caller (answered as
-- filed, nothing filed), then the target, so a suspended diver's report meets no refusal and no
-- queue on any build stops on it. A resend (the id exists) changes nothing; else the caller's open
-- report on the same target is replaced in place and its id answered; else a new row. A reason the
-- server does not know is `other`, never a refusal: a later build may know more reasons.
create or replace function public.report_place(
  p_id uuid,
  p_kind text,
  p_target_id uuid,
  p_reason text,
  p_note text default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_reason text := case when p_reason in ('offensive', 'spam', 'personal', 'other') then p_reason else 'other' end;
  v_note text := left(nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), ''), 1000);
  v_target uuid;
  v_live boolean;
  v_open uuid;
begin
  if v_uid is null then
    raise exception 'report_place: no authenticated user' using errcode = '28000';
  end if;

  if p_kind is null or p_kind not in ('site', 'centre') then
    raise exception 'report_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if moderation.caller_suspended() then
    return jsonb_build_object('id', p_id);
  end if;

  if p_kind = 'site' then
    select case when s.status = 'merged' then s.merged_into else s.id end
      into v_target
      from public.dive_sites as s
     where s.id = p_target_id
       and (s.approved_at is not null or s.created_by = v_uid);
    select exists (
      select 1 from public.dive_sites as s
       where s.id = v_target and s.approved_at is not null and s.status = 'active' and s.deleted_at is null)
      into v_live;
  else
    select case when c.status = 'merged' then c.merged_into else c.id end
      into v_target
      from public.dive_centers as c
     where c.id = p_target_id
       and (c.approved_at is not null or c.created_by = v_uid);
    select exists (
      select 1 from public.dive_centers as c
       where c.id = v_target and c.approved_at is not null and c.status = 'active' and c.deleted_at is null)
      into v_live;
  end if;

  if v_target is null or not v_live then
    raise exception 'report_place: no public % %', p_kind, p_target_id using errcode = '23503';
  end if;

  -- A resend: the report is on the server already, whoever's it is. Nothing is changed.
  if exists (select 1 from public.reports as r where r.id = p_id) then
    return jsonb_build_object('id', p_id);
  end if;

  -- One open report per diver per thing: a second takes the place of the first.
  update public.reports as r
     set reason = v_reason, note = v_note, updated_at = now()
   where r.reported_by = v_uid and r.kind = p_kind and r.target_id = v_target and r.status = 'open'
  returning r.id into v_open;

  if v_open is not null then
    return jsonb_build_object('id', v_open);
  end if;

  insert into public.reports (id, kind, target_id, reported_by, reason, note)
    values (p_id, p_kind, v_target, v_uid, v_reason, v_note)
    on conflict (id) do nothing;

  return jsonb_build_object('id', p_id);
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
--               `sync_site` renders them (a position as its pair);
--   report      an open report (#57), oldest first: `place_id` is what it points at (after a merge,
--               the survivor), `edit_id` the report's own id, `name` the place's (null once the
--               place is gone), `diver` who reported, and `reason` and `note` as sent.
-- `reason` and `flagged` come last, because a view can only grow at its end. `reason` is a
-- report's alone. `flagged` is the word filter's verdict: of a place in review, of the row; of a
-- suggestion, of its fields or its note; of a report, of its note.
-- `security_invoker`, so a client role that reached it would read through RLS; it is revoked
-- from both anyway (#60), and the owner reads everything.
create or replace view public.review_queue with (security_invoker = true) as
select q.item, q.kind, q.place_id, q.edit_id, q.name, q.diver, q.approvals, q.rejected_at, q.rejection_note,
       q.nearby, q.origin, q.note, q.proposed, q.current, q.created_at, q.reason, q.flagged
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
           null::text as origin, null::text as note, null::jsonb as proposed, null::jsonb as current, s.created_at,
           null::text as reason, moderation.place_flagged(to_jsonb(s)) as flagged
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
           null, null, null, null, c.created_at,
           null, moderation.place_flagged(to_jsonb(c))
      from public.dive_centers as c
     where c.status = 'pending' and c.approved_at is null and c.deleted_at is null
    union all
    -- `fields` is an object whenever a suggest function or the push filed it; anything else
    -- (an insert by hand) shows no current values rather than failing the whole queue.
    select 'suggestion', 'site', e.site_id, e.id, s.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(s), s.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at,
           null, moderation.place_flagged(e.fields) or moderation.text_flagged(e.note)
      from public.site_edits as e
      join public.dive_sites as s on s.id = e.site_id
     where e.status = 'open'
    union all
    select 'suggestion', 'centre', e.center_id, e.id, c.name, e.suggested_by, null, null, null, null,
           e.origin, e.note, e.fields,
           (select jsonb_object_agg(k.key, public.sync_site(to_jsonb(c), c.location) -> k.key)
              from jsonb_object_keys(case when jsonb_typeof(e.fields) = 'object' then e.fields else '{}'::jsonb end) as k(key)),
           e.created_at,
           null, moderation.place_flagged(e.fields) or moderation.text_flagged(e.note)
      from public.center_edits as e
      join public.dive_centers as c on c.id = e.center_id
     where e.status = 'open'
    union all
    -- A report names its place by kind, and the place may be gone: the name is then null.
    select 'report', r.kind, r.target_id, r.id, s.name, r.reported_by, null, null, null, null,
           null, r.note, null, null, r.created_at,
           r.reason, moderation.text_flagged(r.note)
      from public.reports as r
      left join public.dive_sites as s on s.id = r.target_id
     where r.status = 'open' and r.kind = 'site'
    union all
    select 'report', r.kind, r.target_id, r.id, c.name, r.reported_by, null, null, null, null,
           null, r.note, null, null, r.created_at,
           r.reason, moderation.text_flagged(r.note)
      from public.reports as r
      left join public.dive_centers as c on c.id = r.target_id
     where r.status = 'open' and r.kind = 'centre'
  ) as q
 order by q.item, q.created_at, q.kind, q.place_id;


-- ─── Who may call what (the report, the queue) ───────────────────────────────────────────

revoke all on function public.report_place(uuid, text, uuid, text, text) from public, anon, authenticated;
revoke all on table public.review_queue from anon, authenticated;

grant execute on function public.report_place(uuid, text, uuid, text, text) to authenticated;

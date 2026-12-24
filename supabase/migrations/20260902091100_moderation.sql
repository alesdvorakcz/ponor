-- Ponor · #57 · 12 of 12 — what divers publish is moderated
--
-- Until #57 anything a diver shared reached everyone once it was approved or trusted, and nobody
-- could say "this one should not be here". This file holds what moderation is made of, in the
-- order a later task builds on it:
--
--   reports                one row per report a diver made on a place: who, what, why, its state
--   flagged_words          the word list the filter reads — the admin's, empty until pasted
--   moderation.texts_flagged(text[])
--                          the filter: any of the texts with a listed word at the start of one of
--                          its words, the whole list matched as one pattern
--   moderation.text_flagged(text)
--                          the same for one text
--   moderation.place_flagged(jsonb)
--                          the same over every text a place has
--   moderation.caller_suspended()
--                          the caller's own suspension (`contributors.suspended_at`, file 10)
--   report_place(...)      the diver's one new call: report a public place
--   review_queue           the admin's view, moved here from file 10 (a view binds its tables when it
--                          is created, and this file creates `reports`): places in review, open
--                          suggestions and open reports, with the filter's `flagged`
--   hide_place, unhide_place, edit_place, close_report, suspend_diver, reinstate_diver
--                          the admin's six new actions, run in Studio and, since #56, through file 13's wrappers — granted to nobody;
--                          `edit_place` is also the write file 10's `apply_place_edit` goes through
--   admin_summary()        what waits in the queue and yesterday's mails (#14), as a mail's subject and
--                          text — null on a quiet day
--   send_admin_mail(subject, text)
--                          one mail to the admin through Resend, with pg_net and three Vault secrets —
--                          the summary's here, and file 14's warning (#14); false when it sent nothing
--   send_admin_summary()   mails the summary; scheduled every morning at 06:00 UTC where `pg_cron` and
--                          `pg_net` are on
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY A SCHEMA OF ITS OWN
--
-- The review trigger runs as the pushing diver (file 10, header 2), so the functions it calls
-- need EXECUTE for `authenticated`. In `public` that would put the filter on the API, and a diver
-- could post any text to it and learn the word list by trying. Supabase's API exposes `public`
-- and `graphql_public` and not this schema, so `usage` on it and EXECUTE on two functions reach
-- the trigger and nothing else. `texts_flagged` and `text_flagged` are granted to nobody:
-- `place_flagged` is a definer and calls them as its owner.
--
-- A WORD IS A STEM. A listed word is flagged when its folded form starts a word of the folded
-- text, so `kurv` catches Kurvy and kurvě, and `cunt` does not catch Scunthorpe, which has
-- another letter before it. The fold is `public.name_fold`'s (file 6): case and accents off, so
-- the list is written once, without the háčky.
--
-- ONE PATTERN FOR THE WHOLE LIST. Postgres keeps the 32 patterns a session compiled last, so a
-- pattern per word was compiled again on every call once the list passed 32 words: with the
-- 155-word starter list a place with all eight fields took ~35 ms and 50 of them ~1.7 s, inside a
-- trusted diver's push, which moderation must never fail (spec, anti-goal 1). So each text is
-- folded once and matched against one pattern made of every listed word, built once per call
-- (once per place for `place_flagged`); its text is the same while the list is, so Postgres
-- compiles it once per session. With the same list a place takes ~1 ms and 50 of them ~45 ms,
-- ~65 ms with the guard below (measured on the test harness, 2026-12-10). A list of thousands
-- of stems stays cheap (5,000: 50 places in ~1.1 s). There is a ceiling: a pattern somewhere
-- past 70,000–100,000 characters of words (sooner when they are long and share no beginnings)
-- is more than Postgres compiles, and the compile fails within a tenth of a second. Then every
-- text counts as flagged, so trusted divers' places go to review instead of their push failing,
-- and the server log says why; the list stays a curated one well under that.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements, `create or replace
-- function` and `create or replace view`, and the schedule, which `cron.schedule` updates in place
-- when a job of its name exists, so pasting this file twice changes nothing.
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

-- The list is data, not schema: the table is created empty and the owner pastes the list he keeps
-- in a private repository. Every table carries both timestamps (schemaParity), this one too.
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

-- **Whether a word from the list is in a diver's name or username** (#147): one row per account a stamp
-- was ever written for, by file 15's `profiles_flag` as its owner. A stamp is set when the words are saved
-- with a listed word in them, cleared when they are saved again without one or the admin keeps them, and
-- lists the account in `review_queue` meanwhile. Not on `profiles`, which a diver reads: a stamp there
-- would tell them which of the words they try is on the list. Closed like the two above, and gone with
-- the account. *Applying #147* creates it ahead of file 15 too, which writes it.
create table if not exists public.name_flags (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name_flagged_at timestamptz,
  username_flagged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.name_flags enable row level security;
revoke all on table public.name_flags from anon, authenticated;


-- ─── The schema ──────────────────────────────────────────────────────────────────────────
--
-- Revoked from all three roles by name, as every function is (#60): a revoke from `public` alone
-- would leave standing anything the project's defaults gave a client role, and *Applying #57*'s
-- fourth check asks the project whether a guest uses this schema.

create schema if not exists moderation;
revoke all on schema moderation from public, anon, authenticated;
grant usage on schema moderation to authenticated;


-- ─── texts_flagged — the filter ──────────────────────────────────────────────────────────
--
-- Each text is folded as `public.name_fold` folds names and matched against one pattern: every
-- listed word folded the same way and trimmed, its characters escaped so that none is read as a
-- pattern (a `|` in a word does not split the list, a `)` does not break it), the words as
-- alternatives after the start of the text or a character that is no letter or digit. A word
-- that folds to nothing (a lone accent) is no word, or it would flag every text; no text (null,
-- empty, blank) is not flagged, and nothing is while the list is empty. The words are joined in
-- their order, so the pattern's text changes only with the list. A list Postgres cannot compile
-- (the header's ceiling), or any other failure of the match, flags the texts and logs a warning:
-- a text goes to review, a push never fails here (spec, anti-goal 1).
-- `security definer`, since the list is closed to every client.
create or replace function moderation.texts_flagged(p_texts text[])
  returns boolean
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_pattern text;
begin
  select '(^|[^[:alnum:]])('
         || string_agg(regexp_replace(f.word, '([][\\.^$*+?(){}|-])', '\\\1', 'g'), '|' order by f.word)
         || ')'
    into v_pattern
  from (select btrim(public.name_fold(w.word)) as word from public.flagged_words as w) as f
  where f.word <> '';
  if v_pattern is null then
    return false;
  end if;
  return coalesce(
    (select bool_or(public.name_fold(t.text) ~ v_pattern)
     from unnest(p_texts) as t (text)
     where btrim(t.text) <> ''),
    false);
exception
  when others then
    raise warning 'moderation.texts_flagged: % (%); the texts count as flagged', sqlerrm, sqlstate;
    return true;
end;
$$;


-- ─── text_flagged — the filter on one text ───────────────────────────────────────────────
--
-- The queue asks it of a suggestion's note and of a report's.
create or replace function moderation.text_flagged(p_text text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select moderation.texts_flagged(array[p_text]);
$$;


-- ─── place_flagged — the filter on a place ───────────────────────────────────────────────
--
-- Every text a diver writes on a place and another diver's phone shows, whichever the row has:
-- the free texts (name, other names, description, wreck name, address, opening hours, website,
-- email, a centre's phone) and the vocabulary words and set items too (country, salinity, water
-- body, level, entry, site types, services, agencies), since a phone shows a word it does not
-- know as it is, and file 8 lets one be any 40 characters (found in the PR's review). Each is a
-- string or an array of strings, and anything else — a number, an object, a null — reads as no
-- text, never as an error, because a push must not fail on a malformed value. All of a place's
-- texts go to the filter in one call, so the list becomes a pattern once per place. `source`,
-- `research` and `notice` are the import's and the admin's, which push leaves alone.
create or replace function moderation.place_flagged(p_row jsonb)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select moderation.texts_flagged(array(
    select v.value #>> '{}'
    from unnest(array['name', 'alt_names', 'description', 'wreck_name', 'address',
                      'opening_hours', 'website', 'email', 'phone',
                      'country', 'salinity', 'water_body', 'suitable_for',
                      'entry', 'site_types', 'services', 'agencies']) as k (key),
         jsonb_array_elements(case jsonb_typeof(p_row -> k.key)
                                when 'string' then jsonb_build_array(p_row -> k.key)
                                when 'array' then p_row -> k.key
                              end) as v (value)
    where jsonb_typeof(p_row) = 'object'
      and jsonb_typeof(v.value) = 'string'));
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

revoke all on function moderation.texts_flagged(text[]) from public, anon, authenticated;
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
-- queue on any build stops on it. Calls by one diver on one target then go one at a time (an
-- advisory lock until the transaction ends). A resend (the id exists) changes nothing; else the
-- caller's open report on the same target is replaced in place and its id answered; else a new
-- row. A reason the server does not know is `other`, never a refusal: a later build may know
-- more reasons.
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

  -- One call at a time per diver and thing, until this transaction ends: two calls at once (two
  -- phones, or the sign-out's send beside a sync) would both find no open report and both insert,
  -- and the second would break `reports_one_open` (found in the PR's review). Waiting here, the
  -- second sees the first's row and takes the replace below.
  perform pg_advisory_xact_lock(hashtextextended(format('report_place %s %s %s', v_uid, p_kind, v_target), 0));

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
--               place is gone), `diver` who reported, and `reason` and `note` as sent;
--   name        a name or a username with a word from the list (#147, file 15), oldest first: `kind`
--               says which (`name` or `username`), `edit_id` and `diver` are the account, `name` the
--               words as saved, `created_at` when they were saved. It is there until the admin keeps
--               or replaces them, and its `flagged` is always true.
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
    union all
    select 'name', 'name', null, p.id, p.display_name, p.id, null, null, null, null,
           null, null, null, null, f.name_flagged_at,
           null, true
      from public.name_flags as f
      join public.profiles as p on p.id = f.user_id
     where f.name_flagged_at is not null and p.display_name is not null
    union all
    select 'name', 'username', null, p.id, p.username, p.id, null, null, null, null,
           null, null, null, null, f.username_flagged_at,
           null, true
      from public.name_flags as f
      join public.profiles as p on p.id = f.user_id
     where f.username_flagged_at is not null and p.username is not null
  ) as q
 order by q.item, q.created_at, q.kind, q.place_id;


-- ─── Who may call what (the report, the queue) ───────────────────────────────────────────

revoke all on function public.report_place(uuid, text, uuid, text, text) from public, anon, authenticated;
revoke all on table public.review_queue from anon, authenticated;

grant execute on function public.report_place(uuid, text, uuid, text, text) to authenticated;


-- ─── The admin's functions (Studio, and #56's wrappers) ──────────────────────────────────
--
-- Six beside file 10's six, written as those are: each runs as its owner and is granted to nobody,
-- so only the owner — Studio — can run them; the three that take a kind (`hide_place`,
-- `unhide_place`, `edit_place`) refuse one they do not know first (22023), as `close_report` does an
-- outcome other than its two; each answers P0002 for an id that is not there and 55000 for a place,
-- a report or a diver not in the state the action needs; and each stamps `updated_at = now()` on
-- every row it changes, because the phones pull by it and a hide nobody stamped would never leave a
-- phone's map.
--
-- HIDING STOPS A PLACE BEING SHOWN; IT DOES NOT ERASE ITS TEXT. A hidden row still travels in
-- `pull_changes` and `pull_catalogue`, and a guest's REST read reaches it (`approved_at` is set),
-- because the phones need the `hidden` status to drop it. So a report about personal details is
-- answered by cleaning: `edit_place` empties the field, on a hidden place too, and every phone takes
-- the empty value on its next sync. Hiding is for a place that should not be on the map at all.

-- A live `active` place → `hidden`: every phone drops it from the map, the lists and the picker on
-- its next sync (the phone offers only `active`, `pending` and `private`). What was waiting on it is
-- answered: its open reports close as `acted`, and its open suggestions are rejected one by one
-- through `reject_place_edit`, so each is exactly a rejection and its sender's version (#55) stops
-- waiting on it. Anything else — in review, private, merged, deleted, hidden already — is 55000.
create or replace function public.hide_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_gone boolean;
  v_edit uuid;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'hide_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_sites as p where p.id = p_id;
  else
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'hide_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_status is distinct from 'active' or v_gone then
    raise exception 'hide_place: the % % is %, not a live active place', p_kind, p_id,
      case when v_gone then 'deleted' else v_status end using errcode = '55000';
  end if;

  if p_kind = 'site' then
    update public.dive_sites as p set status = 'hidden', updated_at = now() where p.id = p_id;
    for v_edit in select e.id from public.site_edits as e where e.site_id = p_id and e.status = 'open' order by e.created_at, e.id loop
      perform public.reject_place_edit(p_kind, v_edit);
    end loop;
  else
    update public.dive_centers as p set status = 'hidden', updated_at = now() where p.id = p_id;
    for v_edit in select e.id from public.center_edits as e where e.center_id = p_id and e.status = 'open' order by e.created_at, e.id loop
      perform public.reject_place_edit(p_kind, v_edit);
    end loop;
  end if;

  update public.reports as r set status = 'acted', closed_at = now(), updated_at = now()
   where r.kind = p_kind and r.target_id = p_id and r.status = 'open';
end;
$$;

-- `hidden` → `active`: a mistaken hide undone the way it was done. Only a live hidden place; what
-- the hide closed stays closed, as the admin's answers always do (#54: nobody is told an outcome,
-- so none is taken back).
create or replace function public.unhide_place(p_kind text, p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_gone boolean;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'unhide_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_sites as p where p.id = p_id;
  else
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'unhide_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_status is distinct from 'hidden' or v_gone then
    raise exception 'unhide_place: the % % is %, not a live hidden place', p_kind, p_id,
      case when v_gone then 'deleted' else v_status end using errcode = '55000';
  end if;

  if p_kind = 'site' then
    update public.dive_sites as p set status = 'active', updated_at = now() where p.id = p_id;
  else
    update public.dive_centers as p set status = 'active', updated_at = now() where p.id = p_id;
  end if;
end;
$$;

-- The admin's own values onto a live `active` or `hidden` place: how he cleans a description, or
-- empties a field that holds someone's personal details. One write, two doors: file 10's
-- `apply_place_edit` checks its suggestion and that the place is `active`, then writes through this.
-- The fields are held to what a suggestion may say — file 6's `suggestible_fields`, the one
-- allow-list (42703), and never a position removed (22023) — and laid over the place as `sync_site`
-- renders it, the push's own move (file 4): a field not named keeps its value, a field named as
-- null is emptied, the pair becomes the point, and a set that is not a list is `[]`. The place's
-- write fires file 11's fold, so a value any diver's version held and the place now holds folds
-- away. A place in review, private, merged or deleted is 55000: in review it is the creator's still,
-- and the rest no phone shows.
create or replace function public.edit_place(p_kind text, p_id uuid, p_fields jsonb)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
  v_gone boolean;
  v_unknown text;
  v_row jsonb;
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'edit_place: unknown kind %', p_kind using errcode = '22023';
  end if;

  if p_kind = 'site' then
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_sites as p where p.id = p_id;
  else
    select p.status, p.deleted_at is not null into v_status, v_gone from public.dive_centers as p where p.id = p_id;
  end if;
  if not found then
    raise exception 'edit_place: no % %', p_kind, p_id using errcode = 'P0002';
  end if;
  if v_status is null or v_status not in ('active', 'hidden') or v_gone then
    raise exception 'edit_place: the % % is %, not a live active or hidden place', p_kind, p_id,
      case when v_gone then 'deleted' else coalesce(v_status, 'missing') end using errcode = '55000';
  end if;

  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'edit_place: fields must be a JSON object' using errcode = '22023';
  end if;
  if p_fields ? 'latitude' and jsonb_typeof(p_fields -> 'latitude') = 'null'
     or p_fields ? 'longitude' and jsonb_typeof(p_fields -> 'longitude') = 'null' then
    raise exception 'edit_place: a position is never removed' using errcode = '22023';
  end if;
  select string_agg(distinct k.key, ', ' order by k.key)
    into v_unknown
    from jsonb_object_keys(p_fields) as k(key)
   where k.key <> all (public.suggestible_fields(p_kind));
  if v_unknown is not null then
    raise exception 'edit_place: % is not a fact a suggestion may propose', v_unknown using errcode = '42703';
  end if;

  if p_kind = 'site' then
    select public.sync_site(to_jsonb(p), p.location) || p_fields into v_row from public.dive_sites as p where p.id = p_id;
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
     where p.id = p_id;
  else
    select public.sync_site(to_jsonb(p), p.location) || p_fields into v_row from public.dive_centers as p where p.id = p_id;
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
     where p.id = p_id;
  end if;
end;
$$;

-- An open report closed: `acted` (the admin did something about the place) or `dismissed`
-- (nothing to do), any other word 22023. From `open` only (55000), `closed_at` stamped. Nobody is
-- told the outcome (#54's rule); the word is the admin's record.
create or replace function public.close_report(p_id uuid, p_outcome text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_status text;
begin
  if coalesce(p_outcome, '') not in ('acted', 'dismissed') then
    raise exception 'close_report: an outcome is acted or dismissed, not %', p_outcome using errcode = '22023';
  end if;

  select r.status into v_status from public.reports as r where r.id = p_id;
  if not found then
    raise exception 'close_report: no report %', p_id using errcode = 'P0002';
  end if;
  if v_status <> 'open' then
    raise exception 'close_report: the report % is %, not open', p_id, v_status using errcode = '55000';
  end if;

  update public.reports as r set status = p_outcome, closed_at = now(), updated_at = now() where r.id = p_id;
end;
$$;

-- A diver suspended: from now on nothing they share, suggest or report reaches anyone (files 6, 10
-- and `report_place` above read `suspended_at`), and what of theirs waits is answered, the owner's
-- pick B: each of their places in review is rejected through `reject_place` with no note — *Not
-- added*, theirs again — each of their open suggestions through `reject_place_edit`, so each is
-- exactly a rejection (#55's marks clear), and each of their open reports is `closed`. Their public
-- places stay as they are: other divers dived them, and a report on one is the way to anything more.
-- `contributors` gets the row if the admin had no word on the diver yet; his earlier word (`trust`,
-- `note`) stays, and `p_note`, when given, becomes the note. Answers what it answered:
-- `{ "places": n, "suggestions": n, "reports": n }`. A diver suspended already is 55000, and says
-- since when: the first suspension's time is the one worth keeping.
create or replace function public.suspend_diver(p_user uuid, p_note text default null)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_since timestamptz;
  v_places integer := 0;
  v_suggestions integer := 0;
  v_reports integer := 0;
  v_row record;
begin
  if p_user is null or not exists (select 1 from auth.users as u where u.id = p_user) then
    raise exception 'suspend_diver: no diver %', p_user using errcode = 'P0002';
  end if;
  select c.suspended_at into v_since from public.contributors as c where c.user_id = p_user;
  if v_since is not null then
    raise exception 'suspend_diver: the diver % is suspended already, since %', p_user, v_since using errcode = '55000';
  end if;

  insert into public.contributors as c (user_id, note, suspended_at)
    values (p_user, v_note, now())
    on conflict (user_id) do update
      set suspended_at = now(), note = coalesce(v_note, c.note), updated_at = now();

  for v_row in
    select 'site' as kind, p.id from public.dive_sites as p
     where p.created_by = p_user and p.status = 'pending' and p.approved_at is null and p.deleted_at is null
    union all
    select 'centre', p.id from public.dive_centers as p
     where p.created_by = p_user and p.status = 'pending' and p.approved_at is null and p.deleted_at is null
  loop
    perform public.reject_place(v_row.kind, v_row.id, null);
    v_places := v_places + 1;
  end loop;

  for v_row in
    select 'site' as kind, e.id from public.site_edits as e where e.suggested_by = p_user and e.status = 'open'
    union all
    select 'centre', e.id from public.center_edits as e where e.suggested_by = p_user and e.status = 'open'
  loop
    perform public.reject_place_edit(v_row.kind, v_row.id);
    v_suggestions := v_suggestions + 1;
  end loop;

  update public.reports as r set status = 'closed', closed_at = now(), updated_at = now()
   where r.reported_by = p_user and r.status = 'open';
  get diagnostics v_reports = row_count;

  return jsonb_build_object('places', v_places, 'suggestions', v_suggestions, 'reports', v_reports);
end;
$$;

-- The suspension lifted: `suspended_at` null, and nothing else. Nothing comes back: a *Not added*
-- place is the diver's to share again, and goes to review like any share; a rejected suggestion or a
-- closed report stays as it is. A diver who is not suspended is 55000.
create or replace function public.reinstate_diver(p_user uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  if p_user is null or not exists (select 1 from auth.users as u where u.id = p_user) then
    raise exception 'reinstate_diver: no diver %', p_user using errcode = 'P0002';
  end if;
  update public.contributors as c set suspended_at = null, updated_at = now()
   where c.user_id = p_user and c.suspended_at is not null;
  if not found then
    raise exception 'reinstate_diver: the diver % is not suspended', p_user using errcode = '55000';
  end if;
end;
$$;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Nobody but the owner: revoked by name from all three roles (#60), and granted to nobody.

revoke all on function public.hide_place(text, uuid) from public, anon, authenticated;
revoke all on function public.unhide_place(text, uuid) from public, anon, authenticated;
revoke all on function public.edit_place(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.close_report(uuid, text) from public, anon, authenticated;
revoke all on function public.suspend_diver(uuid, text) from public, anon, authenticated;
revoke all on function public.reinstate_diver(uuid) from public, anon, authenticated;


-- ─── The daily summary ───────────────────────────────────────────────────────────────────
--
-- Nothing tells the admin that something waits, so every morning the database mails him how much
-- does. No server code: `pg_cron` runs `send_admin_summary`, which posts the mail through `pg_net` to
-- the provider's HTTP API, with the addresses and the key in Vault. All three functions are the
-- owner's, like the admin's actions above: granted to nobody.

-- What waits, counted as `review_queue` lists it, so the mail and the queue never disagree: open
-- reports, places in review and open suggestions, how many of each the word filter flagged, and how
-- long the oldest has waited. Before the last line, how many of the day's mails went out yesterday
-- (#14, file 14's `mail_days`), while there is a daily limit at all. `{ "subject": …, "text": … }`,
-- plain English text. Null when nothing waits, so no mail goes out on a quiet day — unless yesterday
-- reached sixty of the hundred: then the count is worth a mail of its own. A limit changed since
-- yesterday began is not the one yesterday's mails went out under (the paid plan, and back), so the
-- count is then given alone: nothing is claimed about New account, and a quiet day stays quiet.
create or replace function public.admin_summary()
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_reports integer;
  v_reports_flagged integer;
  v_places integer;
  v_places_flagged integer;
  v_suggestions integer;
  v_suggestions_flagged integer;
  v_names integer;
  v_oldest_item text;
  v_oldest_at timestamptz;
  v_hours integer;
  v_wait text;
  v_limit integer := public.mail_day_limit();
  v_yesterday date := (now() at time zone 'utc')::date - 1;
  v_sent integer;
  v_held boolean;
  v_mails text;
begin
  if v_limit is not null then
    v_sent := coalesce((select d.sent from public.mail_days as d
                         where d.day = to_char(v_yesterday, 'YYYY-MM-DD')), 0);
    v_held := not exists (select 1 from public.mail_settings as m
                           where m.updated_at >= v_yesterday::timestamp at time zone 'utc');
    v_mails := case
      when not v_held then format('Yesterday %s mails went out.', v_sent)
      when v_sent >= v_limit - 10
        then format('Yesterday %s of %s mails went out, so New account was closed for the rest of the day. '
                    'The app told divers to try today.', v_sent, v_limit)
      else format('Yesterday %s of %s mails went out.', v_sent, v_limit) end;
  end if;

  select count(*) filter (where q.item = 'report'),
         count(*) filter (where q.item = 'report' and q.flagged),
         count(*) filter (where q.item = 'place'),
         count(*) filter (where q.item = 'place' and q.flagged),
         count(*) filter (where q.item = 'suggestion'),
         count(*) filter (where q.item = 'suggestion' and q.flagged),
         count(*) filter (where q.item = 'name')
    into v_reports, v_reports_flagged, v_places, v_places_flagged, v_suggestions, v_suggestions_flagged, v_names
    from public.review_queue as q;
  if v_reports + v_places + v_suggestions + v_names = 0 then
    if v_held and v_sent >= ceil(v_limit * 0.6) then
      return jsonb_build_object(
        'subject', format('Ponor: %s of %s mails sent yesterday', v_sent, v_limit),
        'text', concat_ws(chr(10), 'Nothing waits in Ponor''s review queue.', '', v_mails));
    end if;
    return null;
  end if;

  select q.item, q.created_at into v_oldest_item, v_oldest_at
    from public.review_queue as q
   order by q.created_at, q.item
   limit 1;
  v_hours := greatest(floor(extract(epoch from now() - v_oldest_at) / 3600), 0)::integer;
  v_wait := case
    when v_hours >= 48 then (v_hours / 24) || ' days'
    when v_hours >= 24 then '1 day'
    when v_hours >= 2 then v_hours || ' hours'
    when v_hours = 1 then '1 hour'
    else 'less than an hour'
  end;

  return jsonb_build_object(
    'subject', format('Ponor: %s waiting for review%s', v_reports + v_places + v_suggestions + v_names,
                      case when v_reports_flagged + v_places_flagged + v_suggestions_flagged > 0
                           then format(', %s flagged', v_reports_flagged + v_places_flagged + v_suggestions_flagged)
                           else '' end),
    'text', concat_ws(chr(10),
      'Waiting in Ponor''s review queue:',
      '',
      '- ' || case v_reports when 0 then 'no open reports' when 1 then '1 open report' else v_reports || ' open reports' end
           || case when v_reports_flagged > 0 then format(', %s flagged', v_reports_flagged) else '' end,
      '- ' || case v_places when 0 then 'no places in review' when 1 then '1 place in review' else v_places || ' places in review' end
           || case when v_places_flagged > 0 then format(', %s flagged', v_places_flagged) else '' end,
      '- ' || case v_suggestions when 0 then 'no open suggestions' when 1 then '1 open suggestion' else v_suggestions || ' open suggestions' end
           || case when v_suggestions_flagged > 0 then format(', %s flagged', v_suggestions_flagged) else '' end,
      -- A name is there only because of a word from the list, so it has a line only when one waits (#147).
      case v_names when 0 then null when 1 then '- 1 name with a word from your list'
                   else '- ' || v_names || ' names with a word from your list' end,
      '',
      format('The oldest, %s, has waited %s.',
             case v_oldest_item when 'report' then 'a report' when 'place' then 'a place in review'
                                when 'name' then 'a name' else 'a suggestion' end,
             v_wait),
      -- concat_ws skips a null: the line is there only when something is flagged.
      case when v_reports_flagged + v_places_flagged + v_suggestions_flagged > 0
           then 'Flagged: a word from the list is in its text.' end,
      case when v_mails is not null then concat(chr(10), v_mails) end,
      '',
      'Open them at https://ponor.app/app/admin'));
end;
$$;

-- One plain mail to the admin, through Resend: the summary below, and file 14's warning. No Vault, no
-- `pg_net`, or a secret missing or blank: nothing is sent, nothing raises, and the answer is false — a
-- project without the provider's key yet runs its jobs and sends nothing. Otherwise one
-- `net.http_post` to Resend's API, in its shape (from, to, subject, text; the key as a bearer token),
-- and true: handed over, which is not delivered. `pg_net` sends after the transaction commits and keeps
-- the answer in `net._http_response` for a while. Another provider changes this function alone.
-- `plpgsql`, so it is created on a project without Vault or `pg_net`: a body finds `vault` and `net`
-- only when it runs, and it looks for both before it names them. The secrets' names are fixed here:
--   ponor_summary_to      the address the admin's mails go to
--   ponor_summary_from    the sender, on a domain the provider has verified (`Ponor <…>`)
--   ponor_mail_api_key    the provider's API key
create or replace function public.send_admin_mail(p_subject text, p_text text)
  returns boolean
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_to text;
  v_from text;
  v_key text;
begin
  if pg_catalog.to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_catalog.pg_proc as p join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
                     where n.nspname = 'net' and p.proname = 'http_post') then
    return false;
  end if;

  select nullif(btrim(max(s.decrypted_secret) filter (where s.name = 'ponor_summary_to')), ''),
         nullif(btrim(max(s.decrypted_secret) filter (where s.name = 'ponor_summary_from')), ''),
         nullif(btrim(max(s.decrypted_secret) filter (where s.name = 'ponor_mail_api_key')), '')
    into v_to, v_from, v_key
    from vault.decrypted_secrets as s
   where s.name in ('ponor_summary_to', 'ponor_summary_from', 'ponor_mail_api_key');
  if v_to is null or v_from is null or v_key is null then
    return false;
  end if;

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    body := jsonb_build_object('from', v_from, 'to', v_to, 'subject', p_subject, 'text', p_text),
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'));
  return true;
end;
$$;

-- The summary, mailed, when there is one to say.
create or replace function public.send_admin_summary()
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_summary jsonb := public.admin_summary();
begin
  if v_summary is not null then
    perform public.send_admin_mail(v_summary ->> 'subject', v_summary ->> 'text');
  end if;
end;
$$;

revoke all on function public.admin_summary() from public, anon, authenticated;
revoke all on function public.send_admin_mail(text, text) from public, anon, authenticated;
revoke all on function public.send_admin_summary() from public, anon, authenticated;

-- Every morning at 06:00 UTC (07:00 in Prague in winter, 08:00 in summer), only where `pg_cron` and
-- `pg_net` are both on; elsewhere — a project that has not switched them on, the test harness —
-- nothing is scheduled, and the rest of this file stands. `cron.schedule` with a name it has given
-- before updates that job, so a second paste changes nothing. Switched on later, the two extensions
-- need this file pasted again to schedule it.
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net') then
    perform cron.schedule('ponor-admin-summary', '0 6 * * *', 'select public.send_admin_summary()');
  end if;
end $$;

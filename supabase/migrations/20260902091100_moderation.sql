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

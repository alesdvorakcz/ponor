-- Ponor · #43 · 19 of 19 — reviews of dive sites and centres, and what else a dive gives others
--
-- A diver may let a dive say something to others: a review under their name, or anonymous data that only
-- count in the site's averages. A centre is reviewed from its own page. This file holds both, what may be
-- read of them, and blocking a diver whose words one does not want to see.
--
--   reviews                 one row per public review: of a site, made from one dive, or of a centre
--   review_updates          what a writer adds under a review once its week is over
--   diver_blocks            who does not want to read whom
--   visible_reviews         the reviews the caller may read — every read of somebody else's goes through it
--   dive_review()           the trigger on `dives` that makes, corrects, moves and takes back a site's review
--   dive_share_kept()       the trigger before it: a copy of a dive that was never asked takes nothing back
--   set_sharing(...)        the diver's choice, whether their name is shown, and their number of dives
--   save_center_review, delete_center_review, save_review_update
--                           a centre's review, and an update under either kind
--   my_reviews()            the caller's own, with where each stands
--   place_reviews, review_list, diver_reviews
--                           what a place's page, its list and a diver's page read — a guest's too
--   block_diver, unblock_diver, my_blocks
--   move_reviews            a merge takes the reviews to the survivor — for file 10
--   delete_my_center_reviews  for `start_over` (file 4)
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- A REVIEW OF A SITE BELONGS TO ITS DIVE. `dives.share` says what the dive may give (`review`, `anonymous`,
-- `nothing`, or null for a dive nobody was asked about: every one from before #43 and every imported one),
-- `dives.review` its words and `dives.review_skips` what the diver left out. The phone writes those three
-- with the dive, and the trigger here makes the public row from them, so a review goes out in the same push
-- as its dive, a dive logged without signal keeps its review until there is one, and whatever takes the
-- dive away takes the review: a tombstone, `start_over`, `delete_account`. There is no call that writes one.
--
-- THE DIVE IS NEVER OPENED. A review is a COPY of named fields, and the dive stays behind file 3's policies.
-- What nobody else is told: the times, the buddy and the guide, the notes, the gas, the certifications. And
-- three things an answer could give away by accident, so `review_json` leaves them out: the dive's id, the
-- account's id, and when the row was written. A phone's ids are UUIDv7 and carry their millisecond, so a
-- review has a random id of its own, and an update's id, which the phone makes, is told to its writer alone.
--
-- ANONYMOUS DATA ARE NOT COPIED AT ALL. `site_figures` counts them from the dives each time a page asks,
-- as its owner, and hands out figures and how many dives they are from. So a corrected dive corrects them,
-- a deleted one stops counting, and there is no second place where they could be left behind.
--
-- THE WEEK. For seven days from the moment it went out (`editable_until`, this server's clock, never the
-- phone's) a review follows its dive: rating, day, words, conditions. Then it is closed, and the writer may
-- only add under it, each update with a week of its own. Two things still reach a closed review: a dive
-- moved to another site takes it along, since it would stand at the wrong place, and taking it back.
--
-- AT A PLACE NOBODY ELSE SEES. A review is made whatever its site is, and read only while the site is
-- public. So a dive that arrives in a push before its new site, or stands at a site still in review, needs
-- nobody to come back for it: its review comes out with the site, and its week runs from then
-- (`editable_until` is `infinity` until it does, and `review_open_until` reads it). A site hidden for a while
-- hides its reviews and gives them back.
--
-- WHERE IT STANDS. `state` is `public`, `held` (a word from the admin's list is in the words: nobody but
-- the writer reads the review until an admin has looked) or `hidden` (an admin hid it, and `hidden_reason`
-- tells the writer why). Words are checked when they change and not again. A suspended diver's reviews stay
-- as they are and are read by nobody until the diver is let back.
--
-- HIDDEN STAYS HIDDEN. Taking a review back deletes it, words and updates and all. A hidden one is emptied
-- instead (`taken_back`) and its row stays, or its writer would bring it back by deleting it and writing it
-- again. Nothing of what it said is left, and it goes with the account. So is one with an open report: written
-- again it comes back to the admin, report and all. And once an admin has hidden an update, the review is
-- `watched`: every other text under it, and its own when it is written again, waits for the admin, or the
-- hidden words would be back in another place. It is so until the admin has shown what is there and nothing
-- under it is hidden.
--
-- ONLY WORDS WE KNOW. `visibility` and `weather` are text a client may push anything in (§10 stores what it
-- does not know), and a phone draws a word it does not know as it is. So what goes to others is one of the
-- words src/domain/types.ts has, and a level from 0 to 3, or nothing: anything else would be a way past the
-- word list, and in the averages one with nobody's name under it. reviewsParity.test.ts holds the two lists
-- to the phone's.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements, `create or replace` and the
-- revokes, so pasting this file twice changes nothing. A project that has file 2 already needs the new
-- columns of `dives` and `profiles` first (supabase/README.md, *Applying #43*).
-- ─────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- `site` or `centre`, as `reports.kind`, and the place itself: no foreign key, since it is one of two tables.
  kind text not null,
  place_id uuid not null,
  -- The dive a site's review is of, one review each; null for a centre's.
  dive_id uuid unique references public.dives (id) on delete cascade,
  day text not null,
  rating integer not null,
  words text,
  -- A site's: the conditions the diver left in.
  max_depth_m double precision,
  water_temp_c double precision,
  visibility text,
  visibility_m double precision,
  waves integer,
  current integer,
  surge integer,
  weather text,
  -- A centre's: the four optional ratings, and how many dives the writer had logged with it.
  boat integer,
  guides integer,
  safety integer,
  value integer,
  dives_with integer,
  state text not null default 'public',
  hidden_reason text,
  -- A hidden, a reported or a watched one its writer took back: emptied, and kept so that it stays what it was.
  taken_back boolean not null default false,
  editable_until timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- An admin hid an update under it, so what its writer says next waits (`save_review_update`).
  watched boolean not null default false
);

create index if not exists reviews_place_idx on public.reviews (kind, place_id, day desc, id desc);
create index if not exists reviews_user_id_idx on public.reviews (user_id);

create table if not exists public.review_updates (
  -- The phone's, so an update sent twice lands once. Told to the writer alone.
  id uuid primary key,
  review_id uuid not null references public.reviews (id) on delete cascade,
  day text not null,
  words text not null,
  -- A centre's may bring a new rating, which the average then counts; a site's rating is its dive's.
  rating integer,
  state text not null default 'public',
  hidden_reason text,
  editable_until timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists review_updates_review_id_idx on public.review_updates (review_id);

create table if not exists public.diver_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (blocker, blocked)
);

-- The dives `site_figures` counts, and no others.
create index if not exists dives_shared_site_idx on public.dives (site_id)
  where share in ('review', 'anonymous') and deleted_at is null;

-- No client role reads or writes any of the three: every way in is a function below.
alter table public.reviews enable row level security;
revoke all on table public.reviews from anon, authenticated;

alter table public.review_updates enable row level security;
revoke all on table public.review_updates from anon, authenticated;

alter table public.diver_blocks enable row level security;
revoke all on table public.diver_blocks from anon, authenticated;


-- ─── Small answers the rest is made of ───────────────────────────────────────────────────

-- The place `p_id` leads to, whether anybody may see it or not: itself, or the one it was merged into (one
-- hop, as file 10 keeps it).
create or replace function public.review_target(p_kind text, p_id uuid)
  returns uuid
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(
    case p_kind when 'site' then (select m.merged_into from public.dive_sites as m where m.id = p_id and m.status = 'merged')
                when 'centre' then (select m.merged_into from public.dive_centers as m where m.id = p_id and m.status = 'merged') end,
    p_id);
$$;

-- The same, if it is public; null when it is not.
create or replace function public.public_place(p_kind text, p_id uuid)
  returns uuid
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select case p_kind
    when 'site' then (select s.id from public.dive_sites as s
                       where s.id = public.review_target('site', p_id) and s.approved_at is not null and s.status = 'active' and s.deleted_at is null)
    when 'centre' then (select c.id from public.dive_centers as c
                         where c.id = public.review_target('centre', p_id) and c.approved_at is not null and c.status = 'active' and c.deleted_at is null)
  end;
$$;

-- `p_day` if it is a day that has come, anywhere on Earth; null for anything else. §6 stores a bad date
-- with the dive and never refuses it, so a review has to ask.
create or replace function public.review_day(p_day text)
  returns text
  language plpgsql
  stable
  security invoker
  set search_path = ''
as $$
begin
  if p_day !~ '^\d{4}-\d{2}-\d{2}$' or p_day::date > (now() at time zone 'utc')::date + 1 then
    return null;
  end if;
  return p_day;
exception
  when others then
    return null;
end;
$$;

-- One to five, or null.
create or replace function public.review_rating(p_rating integer)
  returns integer
  language sql
  immutable
  security invoker
  set search_path = ''
as $$
  select case when p_rating between 1 and 5 then p_rating end;
$$;

-- What a review says, trimmed and cut to `p_most` characters; null when nothing is left.
create or replace function public.review_words(p_words text, p_most integer)
  returns text
  language sql
  immutable
  security invoker
  set search_path = ''
as $$
  select nullif(left(regexp_replace(p_words, '^\s+|\s+$', '', 'g'), p_most), '');
$$;

-- Who signs (#147): the username, and the name beside it where the diver lets it be shown. A name or a
-- username with a listed word is not shown until an admin has looked (`name_flags`), and with the username
-- gone there is no name either: the page then says *A diver*. Never the account's id.
create or replace function public.diver_signature(p_user uuid)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select jsonb_build_object(
    'name', max(case when p.shows_name and f.name_flagged_at is null and f.username_flagged_at is null then p.display_name end),
    'username', max(case when f.username_flagged_at is null then p.username end))
    from public.profiles as p
    left join public.name_flags as f on f.user_id = p.id
   where p.id = p_user;
$$;


-- ─── visible_reviews — what the caller may read of others ────────────────────────────────
--
-- Public ones, at a public place, by a diver who is neither suspended nor blocked by the caller. It runs
-- as its owner and no client role may select from it, so the functions below decide what of a row is told.
create or replace view public.visible_reviews as
select r.*
  from public.reviews as r
 where r.state = 'public' and not r.taken_back
   and not exists (select 1 from public.contributors as c where c.user_id = r.user_id and c.suspended_at is not null)
   and not exists (select 1 from public.diver_blocks as b where b.blocker = (select auth.uid()) and b.blocked = r.user_id)
   and (r.kind = 'site' and exists (select 1 from public.dive_sites as s
                                     where s.id = r.place_id and s.approved_at is not null and s.status = 'active' and s.deleted_at is null)
        or r.kind = 'centre' and exists (select 1 from public.dive_centers as d
                                          where d.id = r.place_id and d.approved_at is not null and d.status = 'active' and d.deleted_at is null));

revoke all on table public.visible_reviews from anon, authenticated;

-- Until when a review can be changed: what its row says, or a week from when its new site became public; null
-- while nobody else may see the site yet, since then there is no end.
create or replace function public.review_open_until(r public.reviews)
  returns timestamptz
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select case when r.editable_until <> 'infinity' then r.editable_until
              else (select s.approved_at + interval '7 days' from public.dive_sites as s where s.id = r.place_id) end;
$$;

-- One review as JSON. `p_own` adds what its writer alone is told: where it stands, why it was hidden,
-- until when it can be changed, which dive it is of, and every update with the same of its own.
create or replace function public.review_json(r public.reviews, p_own boolean)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.diver_signature(r.user_id)
    || jsonb_build_object('id', r.id, 'day', r.day, 'rating', r.rating, 'words', r.words)
    || case r.kind
         when 'site' then jsonb_build_object(
           'max_depth_m', r.max_depth_m, 'water_temp_c', r.water_temp_c, 'visibility', r.visibility, 'visibility_m', r.visibility_m,
           'waves', r.waves, 'current', r.current, 'surge', r.surge, 'weather', r.weather)
         else jsonb_build_object(
           'boat', r.boat, 'guides', r.guides, 'safety', r.safety, 'value', r.value, 'dives_with', r.dives_with)
       end
    || jsonb_build_object('updates', (
         select coalesce(jsonb_agg(
                  jsonb_build_object('day', u.day, 'words', u.words, 'rating', u.rating)
                  || case when p_own then jsonb_build_object('id', u.id, 'state', u.state, 'hidden_reason', u.hidden_reason, 'editable_until', public.iso_z(u.editable_until)) else '{}'::jsonb end
                  order by u.created_at, u.id), '[]'::jsonb)
           from public.review_updates as u
          where u.review_id = r.id and (p_own or u.state = 'public')))
    || case when p_own then jsonb_build_object(
         'state', r.state, 'hidden_reason', r.hidden_reason, 'editable_until', public.iso_z(public.review_open_until(r)), 'dive_id', r.dive_id)
       else '{}'::jsonb end;
$$;

-- Where a review stands, for a list that is not one place's, and whether others can read it there.
create or replace function public.review_place(r public.reviews)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select jsonb_build_object('place', jsonb_build_object('kind', r.kind, 'id', r.place_id, 'name',
    case r.kind when 'site' then (select s.name from public.dive_sites as s where s.id = r.place_id)
                else (select c.name from public.dive_centers as c where c.id = r.place_id) end,
    'public', public.public_place(r.kind, r.place_id) is not null));
$$;

-- Takes reviews back: gone, with everything under them. A hidden, a reported or a watched one is emptied and
-- kept (above). Locked in a statement of its own, so that the next one sees a report that was on its way.
create or replace function public.take_back_reviews(p_ids uuid[])
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform 1 from public.reviews as r where r.id = any (p_ids) order by r.id for update;
  delete from public.reviews as r
   where r.id = any (p_ids) and r.state <> 'hidden' and not r.watched
     and not exists (select 1 from public.reports as o where o.kind = 'review' and o.target_id = r.id and o.status = 'open');
  delete from public.review_updates as u where u.review_id = any (p_ids);
  update public.reviews as r
     set taken_back = true, state = case r.state when 'hidden' then 'hidden' else 'public' end, words = null,
         max_depth_m = null, water_temp_c = null, visibility = null, visibility_m = null,
         waves = null, current = null, surge = null, weather = null, boat = null, guides = null, safety = null, value = null,
         dives_with = null, updated_at = now()
   where r.id = any (p_ids) and not r.taken_back;
end;
$$;


-- ─── dive_share_kept — a copy that was never asked says nothing ──────────────────────────
--
-- `share` is null on a dive nobody was asked about. Once a dive has an answer, a null can only come from a
-- copy made before it: a second phone that was offline, or one just updated from a build without the
-- column, which pushes before it pulls. A dive goes up whole and the last write wins (§7), so that copy
-- would take the review back, and its updates with it, which exist nowhere else. It keeps the answer, the
-- words and what was left out, and the push's own reply hands them to the phone.
create or replace function public.dive_share_kept()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  if new.share is null and old.share is not null then
    new.share := old.share;
    new.review := old.review;
    new.review_skips := old.review_skips;
  end if;
  return new;
end;
$$;

create or replace trigger dive_share_kept
  before update on public.dives
  for each row execute function public.dive_share_kept();


-- ─── dive_review — the public copy of a shared dive ──────────────────────────────────────
--
-- AFTER every insert and update of a dive, in its transaction, as its owner (the diver has no right on
-- `reviews`). It leaves at once when the dive shares no review and never did, which is almost every dive.
--
-- A review is TAKEN BACK when the dive is a tombstone, when its `share` is no longer `review`, or when it has
-- no site. While the review is open also when the rating or a usable day is gone, since it could not be
-- written like that.
--
-- It is OPEN for its week, and while its site has never been public. One already closed stays closed wherever
-- its dive is moved.
--
-- `review_skips` names what the diver left out: `max_depth_m`, `water_temp_c`, `visibility` (the word and the
-- metres, by either name), `waves`, `current`, `surge`, `weather`. The day and the rating always go.
--
-- **Taking back may fail a push, and making may not.** A delete that failed quietly would leave words
-- public that their writer believes are gone, so nothing catches it. Everything else is caught and logged:
-- a diver's sync is worth more than their review (§1), and the next save of the dive tries again.
create or replace function public.dive_review()
  returns trigger
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_held public.reviews%rowtype;
  v_found boolean;
  v_site uuid;
  v_unseen boolean;
  v_until timestamptz;
  v_open boolean;
  v_rating integer := public.review_rating(new.rating);
  v_day text := public.review_day(new.date);
  v_words text;
  v_state text;
  v_skips jsonb := case when jsonb_typeof(new.review_skips) = 'array' then new.review_skips else '[]'::jsonb end;
begin
  if new.share is distinct from 'review' and (tg_op = 'INSERT' or old.share is distinct from 'review') then
    return null;
  end if;

  select * into v_held from public.reviews as r where r.dive_id = new.id for update;
  v_found := found and not v_held.taken_back;
  v_site := public.review_target('site', new.site_id);
  v_unseen := not exists (select 1 from public.dive_sites as s where s.id = v_site and s.approved_at is not null);
  -- Moved from a site nobody saw to one that has long been public, its week is from now and not from then.
  v_until := case
    when not v_found or v_held.editable_until = 'infinity' and v_site <> v_held.place_id
      then case when v_unseen then 'infinity' else now() + interval '7 days' end
    when v_held.editable_until = 'infinity' then coalesce(public.review_open_until(v_held), 'infinity')
    else v_held.editable_until
  end;
  v_open := now() < v_until;

  if new.deleted_at is not null or new.status is distinct from 'logged' or new.share is distinct from 'review' or v_site is null
     or v_open and (v_rating is null or v_day is null) then
    if v_found then
      perform public.take_back_reviews(array[v_held.id]);
    end if;
    return null;
  end if;

  begin
    if not v_open then
      if v_site <> v_held.place_id then
        update public.reviews as r set place_id = v_site, updated_at = case r.state when 'held' then r.updated_at else now() end where r.id = v_held.id;
      end if;
      return null;
    end if;

    v_words := public.review_words(new.review, 2000);
    v_state := case
      when v_held.state = 'hidden' or v_found and v_held.words is not distinct from v_words then v_held.state
      when v_words is not null and (v_held.watched or moderation.text_flagged(v_words)) then 'held'
      else 'public'
    end;

    insert into public.reviews as r (
      user_id, kind, place_id, dive_id, day, rating, words, max_depth_m, water_temp_c, visibility, visibility_m,
      waves, current, surge, weather, state, editable_until
    ) values (
      new.user_id, 'site', v_site, new.id, v_day, v_rating, v_words,
      case when not v_skips ? 'max_depth_m' and new.max_depth_m between 0 and 500 then new.max_depth_m end,
      case when not v_skips ? 'water_temp_c' and new.water_temp_c between -2 and 40 then new.water_temp_c end,
      case when not v_skips ?| array['visibility', 'visibility_m'] and new.visibility in ('high', 'average', 'low') then new.visibility end,
      case when not v_skips ?| array['visibility', 'visibility_m'] and new.visibility_m between 0 and 100 then new.visibility_m end,
      case when not v_skips ? 'waves' and new.waves between 0 and 3 then new.waves end,
      case when not v_skips ? 'current' and new.current between 0 and 3 then new.current end,
      case when not v_skips ? 'surge' and new.surge between 0 and 3 then new.surge end,
      case when not v_skips ? 'weather' and new.weather in ('sunny', 'cloudy', 'overcast', 'rainy', 'windy', 'foggy') then new.weather end,
      v_state, v_until
    )
    on conflict (dive_id) do update set
      place_id = excluded.place_id, day = excluded.day, rating = excluded.rating, words = excluded.words,
      max_depth_m = excluded.max_depth_m, water_temp_c = excluded.water_temp_c, visibility = excluded.visibility,
      visibility_m = excluded.visibility_m, waves = excluded.waves, current = excluded.current, surge = excluded.surge,
      weather = excluded.weather, state = excluded.state, taken_back = false, editable_until = excluded.editable_until,
      -- A held one has waited since it was held, however often the dive is saved meanwhile.
      updated_at = case when r.state = 'held' and excluded.state = 'held' then r.updated_at else now() end;
  exception
    when others then
      raise warning 'dive_review: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

create or replace trigger dive_review
  after insert or update on public.dives
  for each row execute function public.dive_review();


-- ─── set_sharing — the choice, and what is shown of who signs ────────────────────────────
--
-- `{ "result": "ok" | "invalid" }`. An argument left out changes nothing. The choice is the one the phone
-- offers for the next dive, kept with the account so that a second phone does not ask again; what a dive
-- gives is the dive's own `share`, and changing the choice changes no dive.
create or replace function public.set_sharing(
  p_share text default null,
  p_shows_name boolean default null,
  p_shows_dives boolean default null
)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'set_sharing: no authenticated user' using errcode = '28000';
  end if;
  if p_share is not null and p_share not in ('review', 'anonymous', 'nothing') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if not exists (select 1 from public.profiles as p where p.id = v_uid) then
    insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  end if;
  update public.profiles as p
     set share = coalesce(p_share, p.share), shows_name = coalesce(p_shows_name, p.shows_name),
         shows_dives = coalesce(p_shows_dives, p.shows_dives), updated_at = now()
   where p.id = v_uid;
  return jsonb_build_object('result', 'ok');
end;
$$;


-- ─── A centre's review, and an update under either kind ──────────────────────────────────

-- The caller's one review of a centre: written, or changed while its week lasts. It says how many of the
-- caller's dives are logged with the centre and is dated by the last of them, or by today where there is
-- none: nobody is refused for that, since a dive can be made up, and the review says it. The phone sends
-- its dives first. `{ "result": "ok" | "closed" | "suspended" }`; no public centre is 23503, and a rating
-- that is not one to five is 22023, since the page asks for it.
create or replace function public.save_center_review(
  p_center uuid,
  p_rating integer,
  p_boat integer default null,
  p_guides integer default null,
  p_safety integer default null,
  p_value integer default null,
  p_words text default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_center uuid;
  v_words text := public.review_words(p_words, 2000);
  v_held public.reviews%rowtype;
  v_dives integer;
  v_day text;
  v_state text;
begin
  if v_uid is null then
    raise exception 'save_center_review: no authenticated user' using errcode = '28000';
  end if;
  if moderation.caller_suspended() then
    return jsonb_build_object('result', 'suspended');
  end if;
  -- Held until this commits, so that a merge of the centre waits and then moves this review too.
  perform 1 from public.dive_centers as c where c.id = p_center for share;
  v_center := public.public_place('centre', p_center);
  if v_center is null then
    raise exception 'save_center_review: no public centre %', p_center using errcode = '23503';
  end if;
  if public.review_rating(p_rating) is null then
    raise exception 'save_center_review: a rating is one to five' using errcode = '22023';
  end if;

  -- One at a time for a diver and a centre: two taps would otherwise both find nothing and write two.
  perform pg_advisory_xact_lock(hashtextextended(format('save_center_review %s %s', v_uid, v_center), 0));

  select count(*), max(public.review_day(d.date)) into v_dives, v_day
    from public.dives as d
   where d.user_id = v_uid and d.deleted_at is null and d.status = 'logged'
     and d.center_id in (select c.id from public.dive_centers as c where c.id = v_center or c.status = 'merged' and c.merged_into = v_center);
  v_day := coalesce(v_day, to_char(now() at time zone 'utc', 'YYYY-MM-DD'));

  -- A merge can leave a diver two (`move_reviews`): the newest is the one they go on with, and never an
  -- emptied one while another stands.
  select * into v_held from public.reviews as r
   where r.user_id = v_uid and r.kind = 'centre' and r.place_id = v_center
   order by r.taken_back, r.created_at desc, r.id desc limit 1
     for update;
  v_state := case
    when v_held.state = 'hidden' or v_held.words is not distinct from v_words and v_held.id is not null then v_held.state
    when v_words is not null and (v_held.watched or moderation.text_flagged(v_words)) then 'held'
    else 'public'
  end;

  if v_held.id is null then
    insert into public.reviews (user_id, kind, place_id, day, rating, words, boat, guides, safety, value, dives_with, state)
      values (v_uid, 'centre', v_center, v_day, p_rating, v_words, public.review_rating(p_boat), public.review_rating(p_guides),
              public.review_rating(p_safety), public.review_rating(p_value), v_dives, v_state);
    return jsonb_build_object('result', 'ok');
  end if;

  if now() >= v_held.editable_until and not v_held.taken_back then
    return jsonb_build_object('result', 'closed');
  end if;
  update public.reviews as r
     set editable_until = case when r.taken_back then now() + interval '7 days' else r.editable_until end, taken_back = false,
         day = v_day, rating = p_rating, words = v_words, boat = public.review_rating(p_boat), guides = public.review_rating(p_guides),
         safety = public.review_rating(p_safety), value = public.review_rating(p_value), dives_with = v_dives,
         state = v_state, updated_at = case when r.state = 'held' and v_state = 'held' then r.updated_at else now() end
   where r.id = v_held.id;
  return jsonb_build_object('result', 'ok');
end;
$$;

-- The caller's review of a centre, with its updates. A site's is taken back through its dive's `share`.
create or replace function public.delete_center_review(p_center uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'delete_center_review: no authenticated user' using errcode = '28000';
  end if;
  -- Whether anybody may see the centre now or not: a deletion holds when it is shown again.
  perform public.take_back_reviews(array(
    select r.id from public.reviews as r
     where r.user_id = v_uid and r.kind = 'centre' and r.place_id in (p_center, public.review_target('centre', p_center))));
end;
$$;

-- For `start_over` (file 4), which runs as the caller and has no right on `reviews`.
create or replace function public.delete_my_center_reviews()
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.take_back_reviews(array(
    select r.id from public.reviews as r where r.user_id = (select auth.uid()) and r.kind = 'centre'));
end;
$$;

-- An update under the caller's own review, new or changed within its own week. `p_id` is the phone's, so a
-- retry lands once. `p_day` is the phone's day, taken when it is within a day of the server's.
-- `{ "result": … }`: `ok`; `open`, the review itself can still be changed; `closed`, this update no longer
-- can; `empty`; `full`, twenty are enough under one review; `gone`, the caller has no such review;
-- `suspended`.
create or replace function public.save_review_update(
  p_id uuid,
  p_review uuid,
  p_words text,
  p_day text default null,
  p_rating integer default null
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_words text := public.review_words(p_words, 1000);
  v_today date := (now() at time zone 'utc')::date;
  v_day text := public.review_day(p_day);
  v_review public.reviews%rowtype;
  v_held public.review_updates%rowtype;
  v_state text;
begin
  if v_uid is null then
    raise exception 'save_review_update: no authenticated user' using errcode = '28000';
  end if;
  if moderation.caller_suspended() then
    return jsonb_build_object('result', 'suspended');
  end if;

  select * into v_review from public.reviews as r where r.id = p_review and r.user_id = v_uid and not r.taken_back for update;
  if not found then
    return jsonb_build_object('result', 'gone');
  end if;
  if now() < coalesce(public.review_open_until(v_review), 'infinity') then
    return jsonb_build_object('result', 'open');
  end if;
  if v_words is null then
    return jsonb_build_object('result', 'empty');
  end if;
  if v_day is null or abs(v_day::date - v_today) > 1 then
    v_day := to_char(v_today, 'YYYY-MM-DD');
  end if;

  select * into v_held from public.review_updates as u where u.id = p_id;
  if found then
    if v_held.review_id <> p_review then
      return jsonb_build_object('result', 'gone');
    end if;
    if now() >= v_held.editable_until then
      return jsonb_build_object('result', 'closed');
    end if;
  elsif (select count(*) from public.review_updates as u where u.review_id = p_review) >= 20 then
    return jsonb_build_object('result', 'full');
  end if;

  v_state := case when v_held.state = 'hidden' or v_held.words = v_words then v_held.state
                  when v_review.watched or moderation.text_flagged(v_words) then 'held'
                  else 'public' end;
  insert into public.review_updates as u (id, review_id, day, words, rating, state)
    values (p_id, p_review, v_day, v_words, case when v_review.kind = 'centre' then public.review_rating(p_rating) end, v_state)
  on conflict (id) do update
     set words = excluded.words, rating = excluded.rating, state = excluded.state,
         updated_at = case when u.state = 'held' and excluded.state = 'held' then u.updated_at else now() end;
  return jsonb_build_object('result', 'ok');
end;
$$;

-- The caller's own, of both kinds, the newest day first.
create or replace function public.my_reviews()
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  select coalesce(jsonb_agg(public.review_json(r, true) || public.review_place(r) order by r.day desc, r.created_at desc), '[]'::jsonb)
    from public.reviews as r
   where r.user_id = (select auth.uid()) and not r.taken_back;
$$;

-- `merge_place` (file 10) moved a place into another: its reviews go along. A diver who reviewed both
-- centres keeps both; the average and the form go by the newest.
create or replace function public.move_reviews(p_kind text, p_id uuid, p_into uuid)
  returns void
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  update public.reviews as r
     set place_id = p_into, updated_at = case r.state when 'held' then r.updated_at else now() end,
         -- One that waited for its site to be public is public from now on, and so is its week.
         editable_until = case when r.editable_until = 'infinity' then now() + interval '7 days' else r.editable_until end
   where r.kind = p_kind and r.place_id = p_id;
$$;


-- ─── The averages ────────────────────────────────────────────────────────────────────────
--
-- Of a site, from every dive there that shares a review or anonymous data, named or not: a figure from
-- three dives up, the rating from three divers up, each counted once by their newest. Three dives can be one
-- diver's, and the figure does not say so, nor whose. A range is the lowest and the highest, and from ten dives up the tenth at either end is
-- left out, so that one odd figure does not stretch it. What cannot be true is not counted: water outside
-- -2 to 40 °C, more than 100 m of visibility. NO FIGURE FOR DEPTH: how deep divers went says more about them
-- than about the site (DESIGN.md §0.6).
--
-- A value the diver left out of a review is left out here too, also once the review is taken back. A hidden
-- review's dive does not count, nor does a suspended diver's. One whose words wait for the admin does: the
-- words are what waits. A blocked diver's does: a block is about whose words one reads, and the figures
-- are the same for everybody.
create or replace function public.site_figures(p_site uuid)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
as $$
  with shared as (
    select d.user_id, public.review_day(d.date) as day, d.updated_at, public.review_rating(d.rating) as rating,
           case when not k.skips ?| array['visibility', 'visibility_m'] and d.visibility in ('high', 'average', 'low') then d.visibility end as visibility,
           case when not k.skips ?| array['visibility', 'visibility_m'] and d.visibility_m between 0 and 100 then d.visibility_m end as visibility_m,
           case when not k.skips ? 'current' and d.current between 0 and 3 then d.current end as current,
           case when not k.skips ? 'water_temp_c' and d.water_temp_c between -2 and 40 then d.water_temp_c end as water
      from public.dives as d
      cross join lateral (select case when jsonb_typeof(d.review_skips) = 'array' then d.review_skips else '[]'::jsonb end as skips) as k
     where d.share in ('review', 'anonymous') and d.deleted_at is null and d.status = 'logged'
       and d.site_id in (select s.id from public.dive_sites as s where s.id = p_site or s.status = 'merged' and s.merged_into = p_site)
       and not exists (select 1 from public.contributors as c where c.user_id = d.user_id and c.suspended_at is not null)
       and not exists (select 1 from public.reviews as r where r.dive_id = d.id and r.state = 'hidden')
  ), rated as (
    select distinct on (s.user_id) s.rating from shared as s where s.rating is not null order by s.user_id, s.day desc nulls last, s.updated_at desc
  ), months as (
    select m.month, avg(s.water) as average, count(s.water) as dives
      from generate_series(1, 12) as m (month)
      left join shared as s on substr(s.day, 6, 2)::integer = m.month
     group by m.month
  )
  select jsonb_build_object(
    'rating', (select jsonb_build_object('average', round(avg(r.rating), 1), 'divers', count(*)) from rated as r having count(*) >= 3),
    'visibility_m', (select jsonb_build_object(
                              'low', round((case when count(*) < 10 then min(s.visibility_m) else percentile_cont(0.1) within group (order by s.visibility_m) end)::numeric, 1)::double precision,
                              'high', round((case when count(*) < 10 then max(s.visibility_m) else percentile_cont(0.9) within group (order by s.visibility_m) end)::numeric, 1)::double precision,
                              'dives', count(*))
                       from shared as s where s.visibility_m is not null having count(*) >= 3),
    'visibility', (select jsonb_build_object('value', mode() within group (order by s.visibility), 'dives', count(*))
                     from shared as s where s.visibility is not null having count(*) >= 3),
    'current', (select jsonb_build_object('value', mode() within group (order by s.current), 'dives', count(*))
                  from shared as s where s.current is not null having count(*) >= 3),
    'water_temp_c', (select jsonb_build_object(
                              'low', round((case when count(*) < 10 then min(s.water) else percentile_cont(0.1) within group (order by s.water) end)::numeric, 1)::double precision,
                              'high', round((case when count(*) < 10 then max(s.water) else percentile_cont(0.9) within group (order by s.water) end)::numeric, 1)::double precision,
                              'dives', count(*))
                       from shared as s where s.water is not null having count(*) >= 3),
    'water_by_month', (select case when sum(m.dives) >= 3 then jsonb_agg(
                                case when m.dives > 0 then jsonb_build_object('average', round(m.average::numeric, 1), 'dives', m.dives) end order by m.month) end
                         from months as m));
$$;

-- Of a centre, from its reviews: each diver once, by their newest, and an update's rating before the
-- review's own. The rating from three divers up, each of the four from five.
create or replace function public.center_figures(p_center uuid)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = ''
as $$
  with newest as (
    select distinct on (r.user_id) r.boat, r.guides, r.safety, r.value,
           coalesce((select u.rating from public.review_updates as u
                      where u.review_id = r.id and u.rating is not null and u.state <> 'hidden'
                      order by u.created_at desc, u.id desc limit 1), r.rating) as rating
      from public.reviews as r
     where r.kind = 'centre' and r.place_id = p_center and r.state <> 'hidden' and not r.taken_back
       and not exists (select 1 from public.contributors as c where c.user_id = r.user_id and c.suspended_at is not null)
     order by r.user_id, r.created_at desc, r.id desc
  )
  select jsonb_build_object(
    'rating', case when count(*) >= 3 then jsonb_build_object('average', round(avg(n.rating), 1), 'divers', count(*)) end,
    'boat', case when count(n.boat) >= 5 then jsonb_build_object('average', round(avg(n.boat), 1), 'divers', count(n.boat)) end,
    'guides', case when count(n.guides) >= 5 then jsonb_build_object('average', round(avg(n.guides), 1), 'divers', count(n.guides)) end,
    'safety', case when count(n.safety) >= 5 then jsonb_build_object('average', round(avg(n.safety), 1), 'divers', count(n.safety)) end,
    'value', case when count(n.value) >= 5 then jsonb_build_object('average', round(avg(n.value), 1), 'divers', count(n.value)) end)
    from newest as n;
$$;


-- ─── What a page reads ───────────────────────────────────────────────────────────────────

-- A place's page: the averages, how many reviews there are, the caller's own newest, and the newest of the
-- others: `reviews` with words, or `stars`, those without, while there is none with words. Without words a
-- diver stands there once, by their newest, so somebody with fifty dives in a local quarry does not fill it.
-- Null for a place that is not public; a merged one answers for the place it became.
create or replace function public.place_reviews(p_kind text, p_id uuid, p_limit integer default 3)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_place uuid := public.public_place(p_kind, p_id);
  v_words integer;
  v_stars integer;
  v_list jsonb;
begin
  if v_place is null then
    return null;
  end if;

  select count(*) filter (where r.words is not null), count(distinct r.user_id) filter (where r.words is null)
    into v_words, v_stars
    from public.visible_reviews as r
   where r.kind = p_kind and r.place_id = v_place;
  v_list := public.review_list(p_kind, v_place, true, p_limit);

  return jsonb_build_object(
    'figures', case p_kind when 'site' then public.site_figures(v_place) else public.center_figures(v_place) end,
    'counts', jsonb_build_object('words', v_words, 'stars', v_stars),
    'mine', (select public.review_json(r, true) from public.reviews as r
              where r.user_id = v_uid and r.kind = p_kind and r.place_id = v_place and not r.taken_back
              -- Of two a merge of centres left, the one `save_center_review` goes on with.
              order by case r.kind when 'site' then r.day end desc, r.created_at desc, r.id desc limit 1),
    'reviews', v_list -> 'reviews',
    'stars', case when v_list -> 'reviews' = '[]'::jsonb then public.review_list(p_kind, v_place, false, p_limit) -> 'reviews' else '[]'::jsonb end);
end;
$$;

-- One of the two lists of a place, the newest day first, without the caller's own: `{ "reviews": […],
-- "next": { "day", "id" } | null }`. `next` is handed back as `p_after_day` and `p_after` for the page
-- after this one: a place in the list, not a row, so a review deleted meanwhile breaks nothing.
create or replace function public.review_list(
  p_kind text,
  p_id uuid,
  p_with_words boolean,
  p_limit integer default 20,
  p_after_day text default null,
  p_after uuid default null
)
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  with at_place as (
    select r.*, row_number() over (partition by r.user_id, r.words is null order by r.day desc, r.id desc) as nth
      from public.visible_reviews as r
     where r.kind = p_kind and r.place_id = public.public_place(p_kind, p_id)
       and r.user_id is distinct from (select auth.uid())
  ), page as (
    select a.id, a.day, row_number() over (order by a.day desc, a.id desc) as n
      from at_place as a
     where (a.words is not null) = p_with_words and (p_with_words or a.nth = 1)
       and (p_after_day is null or (a.day, a.id) < (p_after_day, p_after))
     order by a.day desc, a.id desc
     limit least(greatest(p_limit, 1), 50) + 1
  ), shown as (
    select p.* from page as p where p.n <= least(greatest(p_limit, 1), 50)
  )
  select jsonb_build_object(
    'reviews', (select coalesce(jsonb_agg(public.review_json(r, false) order by s.n), '[]'::jsonb)
                  from shown as s join public.reviews as r on r.id = s.id),
    'next', case when (select count(*) from page) > (select count(*) from shown) then
              (select jsonb_build_object('day', s.day, 'id', s.id) from shown as s order by s.n desc limit 1) end);
$$;

-- The page of whoever wrote `p_review`: who they are to others, how many dives they have logged (with those
-- from before Ponor, and null where they do not show it), and their reviews with words at public places.
-- Those without words are not listed: together they would say where somebody was, day by day. A review leads
-- to its writer, so no id of a diver is ever handed out. Null when the caller may not read that review.
create or replace function public.diver_reviews(
  p_review uuid,
  p_limit integer default 20,
  p_after_day text default null,
  p_after uuid default null
)
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  with writer as (
    select r.user_id from public.visible_reviews as r where r.id = p_review
  ), page as (
    select r.id, r.day, row_number() over (order by r.day desc, r.id desc) as n
      from public.visible_reviews as r
      join writer as w on w.user_id = r.user_id
     where r.words is not null
       and (p_after_day is null or (r.day, r.id) < (p_after_day, p_after))
     order by r.day desc, r.id desc
     limit least(greatest(p_limit, 1), 50) + 1
  ), shown as (
    select p.* from page as p where p.n <= least(greatest(p_limit, 1), 50)
  )
  select public.diver_signature(w.user_id) || jsonb_build_object(
    'dives', (select coalesce(p.dives_before, 0) + (select count(*) from public.dives as d
                                                     where d.user_id = w.user_id and d.deleted_at is null and d.status = 'logged')
                from public.profiles as p where p.id = w.user_id and p.shows_dives),
    'count', (select count(*) from public.visible_reviews as r where r.user_id = w.user_id and r.words is not null),
    'reviews', (select coalesce(jsonb_agg(public.review_json(r, false) || public.review_place(r) order by s.n), '[]'::jsonb)
                  from shown as s join public.reviews as r on r.id = s.id),
    'next', case when (select count(*) from page) > (select count(*) from shown) then
              (select jsonb_build_object('day', s.day, 'id', s.id) from shown as s order by s.n desc limit 1) end)
    from writer as w;
$$;


-- ─── Blocking a diver ────────────────────────────────────────────────────────────────────
--
-- The App Store asks for it once divers read each other's words (guideline 1.2). The caller stops reading
-- whatever that diver writes, and nobody tells them. It holds for the account, so a new username does not
-- get around it. A review names its writer, as everywhere here. Blocking twice, oneself, or the writer of a
-- review that is gone changes nothing.
create or replace function public.block_diver(p_review uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'block_diver: no authenticated user' using errcode = '28000';
  end if;
  insert into public.diver_blocks (blocker, blocked)
    select v_uid, r.user_id from public.reviews as r where r.id = p_review and r.user_id <> v_uid
  on conflict (blocker, blocked) do nothing;
end;
$$;

-- `p_id` is the block's, from `my_blocks`, and only its own maker takes it off.
create or replace function public.unblock_diver(p_id uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'unblock_diver: no authenticated user' using errcode = '28000';
  end if;
  delete from public.diver_blocks as b where b.id = p_id and b.blocker = v_uid;
end;
$$;

-- Whom the caller blocks, the newest first.
create or replace function public.my_blocks()
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  select coalesce(jsonb_agg(public.diver_signature(b.blocked) || jsonb_build_object('id', b.id) order by b.created_at desc, b.id), '[]'::jsonb)
    from public.diver_blocks as b
   where b.blocker = (select auth.uid());
$$;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Everything is revoked from both client roles by name as well as from PUBLIC (#60). A guest gets the three
-- reads, as they get the catalogue (#28), and a signed-in diver those and the calls about their own.
revoke all on function public.public_place(text, uuid) from public, anon, authenticated;
revoke all on function public.review_target(text, uuid) from public, anon, authenticated;
revoke all on function public.review_day(text) from public, anon, authenticated;
revoke all on function public.review_rating(integer) from public, anon, authenticated;
revoke all on function public.review_words(text, integer) from public, anon, authenticated;
revoke all on function public.diver_signature(uuid) from public, anon, authenticated;
revoke all on function public.review_open_until(public.reviews) from public, anon, authenticated;
revoke all on function public.review_json(public.reviews, boolean) from public, anon, authenticated;
revoke all on function public.review_place(public.reviews) from public, anon, authenticated;
revoke all on function public.take_back_reviews(uuid[]) from public, anon, authenticated;
revoke all on function public.dive_share_kept() from public, anon, authenticated;
revoke all on function public.dive_review() from public, anon, authenticated;
revoke all on function public.set_sharing(text, boolean, boolean) from public, anon, authenticated;
revoke all on function public.save_center_review(uuid, integer, integer, integer, integer, integer, text) from public, anon, authenticated;
revoke all on function public.delete_center_review(uuid) from public, anon, authenticated;
revoke all on function public.delete_my_center_reviews() from public, anon, authenticated;
revoke all on function public.save_review_update(uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.my_reviews() from public, anon, authenticated;
revoke all on function public.move_reviews(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.site_figures(uuid) from public, anon, authenticated;
revoke all on function public.center_figures(uuid) from public, anon, authenticated;
revoke all on function public.place_reviews(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.review_list(text, uuid, boolean, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.diver_reviews(uuid, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.block_diver(uuid) from public, anon, authenticated;
revoke all on function public.unblock_diver(uuid) from public, anon, authenticated;
revoke all on function public.my_blocks() from public, anon, authenticated;

grant execute on function public.place_reviews(text, uuid, integer) to anon, authenticated;
grant execute on function public.review_list(text, uuid, boolean, integer, text, uuid) to anon, authenticated;
grant execute on function public.diver_reviews(uuid, integer, text, uuid) to anon, authenticated;

grant execute on function public.set_sharing(text, boolean, boolean) to authenticated;
grant execute on function public.save_center_review(uuid, integer, integer, integer, integer, integer, text) to authenticated;
grant execute on function public.delete_center_review(uuid) to authenticated;
grant execute on function public.delete_my_center_reviews() to authenticated;
grant execute on function public.save_review_update(uuid, uuid, text, text, integer) to authenticated;
grant execute on function public.my_reviews() to authenticated;
grant execute on function public.block_diver(uuid) to authenticated;
grant execute on function public.unblock_diver(uuid) to authenticated;
grant execute on function public.my_blocks() to authenticated;

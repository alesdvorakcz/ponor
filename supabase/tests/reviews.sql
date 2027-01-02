-- Server-side tests for #43: reviews of dive sites and centres, and what else a dive gives others.
-- A dive says what of it may go out (`dives.share`); file 19's trigger makes the public review from it,
-- the averages are counted from the dives, and nobody but its writer ever reads the dive behind either.
-- One `\echo case: <name>` line before each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/reviews.sql

create schema test;
grant usage on schema test to anon, authenticated;

create function test.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, false);
  set role authenticated;
end $$;
create function test.as_guest() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', false);
  set role anon;
end $$;
create function test.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

-- Short names for the rows, so a case reads as one. n: the last two digits.
create function test.diver(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid $$;
create function test.site(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-0000000002' || lpad(n::text, 2, '0'))::uuid $$;
create function test.centre(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-0000000003' || lpad(n::text, 2, '0'))::uuid $$;
create function test.dive(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-0000000004' || lpad(n::text, 2, '0'))::uuid $$;
create function test.upd(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-0000000005' || lpad(n::text, 2, '0'))::uuid $$;

-- A diver's phone pushing one dive, with whatever the case gives it on top of a plain one.
create function test.push_dive(p_diver int, p_dive int, p_row jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform test.as_user(test.diver(p_diver));
  v := public.push_changes(jsonb_build_object('dives', jsonb_build_array(
         jsonb_build_object('id', test.dive(p_dive), 'date', '2026-05-18') || p_row)));
  perform test.as_owner();
  return v -> 'changes' -> 'dives' -> 0;
end $$;

-- What a diver (0: a guest) reads of a place, and its reviews' words as one line.
create function test.reads(p_diver int, p_kind text, p_id uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  if p_diver = 0 then perform test.as_guest(); else perform test.as_user(test.diver(p_diver)); end if;
  v := public.place_reviews(p_kind, p_id);
  perform test.as_owner();
  return v;
end $$;
create function test.words(p jsonb) returns text language sql as $$
  select coalesce(string_agg(r ->> 'words', ' | ' order by n), '') from jsonb_array_elements(p -> 'reviews') with ordinality as t (r, n)
$$;
-- Moves a review's week into the past.
create function test.week_over(p_dive int) returns void language sql as $$
  update public.reviews set editable_until = now() - interval '1 second' where dive_id = test.dive(p_dive)
$$;
grant execute on all functions in schema test to anon, authenticated;

-- Jana (1), Petr (2), Luca (3), Eva (4), Karel (5, suspended later), Tom (6).
insert into auth.users (id, email) select test.diver(n), 'diver' || n || '@example.com' from generate_series(1, 6) as n;
update public.profiles set username = 'jana.pod.vodou', display_name = 'Jana N.' where id = test.diver(1);
update public.profiles set username = 'petr_d' where id = test.diver(2);
update public.profiles set username = 'luca_blu', display_name = 'Luca' where id = test.diver(3);
insert into public.flagged_words (word, lang) values ('hookword', 'en');

-- Sites 1 and 2 are public, 3 is Jana's own, 4 was merged into 1. Centres 1 and 2 are public, 3 is merged into 1.
insert into public.dive_sites (id, name, location, status, created_by, approved_at, merged_into) values
  (test.site(1), 'Teti', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'active', null, now(), null),
  (test.site(2), 'Barjak', extensions.st_setsrid(extensions.st_makepoint(16.0, 43.1), 4326), 'active', null, now(), null),
  (test.site(3), 'Only mine', extensions.st_setsrid(extensions.st_makepoint(16.2, 43.1), 4326), 'private', test.diver(1), null, null),
  (test.site(4), 'Teti wreck', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'merged', null, now(), test.site(1));
insert into public.dive_centers (id, name, location, status, created_by, approved_at, merged_into) values
  (test.centre(1), 'Nautica', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'active', null, now(), null),
  (test.centre(2), 'Blue', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'active', null, now(), null),
  (test.centre(3), 'Nautica old', extensions.st_setsrid(extensions.st_makepoint(16.1, 43.0), 4326), 'merged', null, now(), test.centre(1));

\echo case: a dive that says nothing of sharing gives nothing, as every dive before #43 and every imported one
do $$ begin
  perform test.push_dive(1, 1, jsonb_build_object('site_id', test.site(1), 'rating', 4, 'visibility_m', 20, 'notes', 'private words'));
  assert (select share is null from public.dives where id = test.dive(1)), 'a pushed dive shares something by itself';
  assert not exists (select 1 from public.reviews), 'a dive without a choice became a review';
  assert test.reads(2, 'site', test.site(1)) -> 'reviews' = '[]'::jsonb, 'somebody reads a review';
end $$;

\echo case: a rated dive shared as a review is one, with its day, its conditions and its writer
do $$ declare v jsonb; r jsonb; begin
  perform test.push_dive(1, 1, jsonb_build_object('share', 'review', 'review', '  Go with somebody who knows the mooring. ', 'max_depth_m', 28.4,
    'water_temp_c', 19, 'visibility', 'high', 'current', 1, 'weather', 'sunny', 'buddy', 'Petr N.', 'guide', 'Ivo', 'time_in', '09:42'));
  v := test.reads(2, 'site', test.site(1));
  r := v -> 'reviews' -> 0;
  assert jsonb_array_length(v -> 'reviews') = 1, format('Petr reads %s', v -> 'reviews');
  assert r ->> 'words' = 'Go with somebody who knows the mooring.', format('the words are %s', r ->> 'words');
  assert r ->> 'day' = '2026-05-18' and (r ->> 'rating')::int = 4, format('day and rating: %s', r);
  assert (r ->> 'max_depth_m')::float = 28.4 and (r ->> 'water_temp_c')::float = 19 and r ->> 'visibility' = 'high'
     and (r ->> 'visibility_m')::float = 20 and (r ->> 'current')::int = 1 and r ->> 'weather' = 'sunny', format('conditions: %s', r);
  assert r ->> 'name' = 'Jana N.' and r ->> 'username' = 'jana.pod.vodou', format('signed %s', r);
  assert v #>> '{counts,words}' = '1' and v #>> '{counts,stars}' = '0', format('counts: %s', v -> 'counts');
end $$;

\echo case: what another diver gets names neither the dive, nor the account, nor when it was written, nor anything private
do $$ declare v text; begin
  v := test.reads(2, 'site', test.site(1))::text;
  assert position(test.dive(1)::text in v) = 0, 'the dive''s id is in the answer';
  assert position(test.diver(1)::text in v) = 0, 'the account''s id is in the answer';
  assert v !~ 'private words|Petr N|Ivo|09:42|time_in|notes|buddy|guide|created_at|updated_at|editable', format('something private: %s', v);
  assert (select r.id::text not like '________-____-7%' from public.reviews as r where r.dive_id = test.dive(1)), 'the review''s id says when it was made';
end $$;

\echo case: another diver and a guest read the review but not the dive behind it, and no table of file 19
do $$ declare refused int := 0; t text; begin
  perform test.as_user(test.diver(2));
  assert (select count(*) from public.dives) = 0, 'Petr reads a dive of somebody else';
  foreach t in array array['reviews', 'review_updates', 'diver_blocks', 'visible_reviews'] loop
    begin execute format('select 1 from public.%I limit 1', t); exception when insufficient_privilege then refused := refused + 1; end;
  end loop;
  perform test.as_guest();
  begin perform 1 from public.dives; exception when insufficient_privilege then refused := refused + 1; end;
  foreach t in array array['reviews', 'review_updates', 'diver_blocks', 'visible_reviews'] loop
    begin execute format('select 1 from public.%I limit 1', t); exception when insufficient_privilege then refused := refused + 1; end;
  end loop;
  perform test.as_owner();
  assert refused = 9, format('%s of 9 refused', refused);
  assert test.words(test.reads(0, 'site', test.site(1))) = 'Go with somebody who knows the mooring.', 'a guest does not read the review';
end $$;

\echo case: her own review stands apart, with where it is and until when it can be changed
do $$ declare v jsonb; begin
  v := test.reads(1, 'site', test.site(1));
  assert v -> 'reviews' = '[]'::jsonb, 'her own review is among the others';
  assert v #>> '{mine,words}' = 'Go with somebody who knows the mooring.' and v #>> '{mine,state}' = 'public', format('mine: %s', v -> 'mine');
  assert (v #>> '{mine,dive_id}')::uuid = test.dive(1), 'her own review does not say which dive it is of';
  assert (v #>> '{mine,editable_until}')::timestamptz between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour', 'not a week';
  assert v #>> '{counts,words}' = '1', 'her own review is not counted';
  assert test.reads(2, 'site', test.site(1)) -> 'mine' = 'null'::jsonb, 'Petr has a review of his own';
end $$;

\echo case: within the week the dive corrects its review, and what was left out stays out
do $$ declare r jsonb; begin
  perform test.push_dive(1, 1, jsonb_build_object('rating', 5, 'date', '2026-05-17', 'visibility_m', 25, 'review_skips', jsonb_build_array('max_depth_m', 'weather', 'visibility_m')));
  r := test.reads(2, 'site', test.site(1)) -> 'reviews' -> 0;
  assert r -> 'visibility' = 'null'::jsonb and r -> 'visibility_m' = 'null'::jsonb, format('visibility left out by its other name: %s', r);
  perform test.push_dive(1, 1, jsonb_build_object('date', '2026-05-17', 'review_skips', jsonb_build_array('max_depth_m', 'weather')));
  r := test.reads(2, 'site', test.site(1)) -> 'reviews' -> 0;
  assert (r ->> 'rating')::int = 5 and r ->> 'day' = '2026-05-17' and (r ->> 'visibility_m')::float = 25, format('not corrected: %s', r);
  assert r -> 'max_depth_m' = 'null'::jsonb and r -> 'weather' = 'null'::jsonb, format('left out, and there: %s', r);
  assert r ->> 'words' = 'Go with somebody who knows the mooring.', 'a push without the words changed them';
end $$;

\echo case: after the week the review keeps what it says, whatever happens to the dive
do $$ declare r jsonb; before uuid := (select id from public.reviews where dive_id = test.dive(1)); begin
  perform test.week_over(1);
  perform test.push_dive(1, 1, jsonb_build_object('rating', 1, 'date', '2026-05-01', 'review', 'Something else', 'review_skips', '[]'::jsonb));
  r := test.reads(2, 'site', test.site(1)) -> 'reviews' -> 0;
  assert (r ->> 'rating')::int = 5 and r ->> 'day' = '2026-05-17' and r ->> 'words' = 'Go with somebody who knows the mooring.', format('changed after the week: %s', r);
  perform test.push_dive(1, 1, '{"rating": null}'::jsonb);
  assert (select id from public.reviews where dive_id = test.dive(1)) = before, 'a rating taken off after the week took the review';
end $$;

\echo case: a dive moved to another public site takes its review along at any time
do $$ begin
  perform test.push_dive(1, 1, jsonb_build_object('site_id', test.site(2)));
  assert test.reads(2, 'site', test.site(1)) -> 'reviews' = '[]'::jsonb, 'the review stayed at the old site';
  assert test.words(test.reads(2, 'site', test.site(2))) = 'Go with somebody who knows the mooring.', 'the review did not come along';
  perform test.push_dive(1, 1, jsonb_build_object('site_id', test.site(3)));
  assert test.reads(2, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb and test.reads(2, 'site', test.site(3)) is null, 'a review at a site only Jana sees is read';
  perform test.as_user(test.diver(1));
  assert public.my_reviews() #>> '{0,place,public}' = 'false', 'she is not told that nobody can read it there';
  perform test.as_owner();
  perform test.push_dive(1, 1, jsonb_build_object('site_id', null));
  assert not exists (select 1 from public.reviews where dive_id = test.dive(1)), 'a dive without a site has a review';
end $$;

\echo case: a review written at a site that is not public yet comes out with the site, and its week runs from then
do $$ declare v jsonb; begin
  perform test.push_dive(1, 7, jsonb_build_object('site_id', test.site(3), 'rating', 4, 'share', 'review', 'review', 'Found it myself.'));
  perform test.as_user(test.diver(1));
  select r into v from jsonb_array_elements(public.my_reviews()) as r where (r ->> 'dive_id')::uuid = test.dive(7);
  assert v -> 'editable_until' = 'null'::jsonb and v #>> '{place,public}' = 'false', format('it waits with an end: %s', v);
  perform test.as_owner();
  perform test.push_dive(1, 7, '{"review": "I found it myself."}'::jsonb);
  update public.dive_sites set status = 'active', approved_at = now() - interval '6 days' where id = test.site(3);
  assert test.words(test.reads(2, 'site', test.site(3))) = 'I found it myself.', 'the site is public and its review is not';
  assert (test.reads(1, 'site', test.site(3)) #>> '{mine,editable_until}')::timestamptz between now() + interval '23 hours' and now() + interval '25 hours', 'its week is not from when the site became public';
  perform test.push_dive(1, 7, '{"rating": 5}'::jsonb);
  assert test.reads(2, 'site', test.site(3)) #>> '{reviews,0,rating}' = '5', 'closed within its week';
  delete from public.dives where id = test.dive(7);
  update public.dive_sites set status = 'private', approved_at = null where id = test.site(3);
  perform test.push_dive(1, 7, jsonb_build_object('site_id', test.site(3), 'rating', 4, 'share', 'review', 'review', 'Waited long.'));
  update public.dive_sites set status = 'active', approved_at = now() - interval '8 days' where id = test.site(3);
  perform test.push_dive(1, 7, '{"rating": 1}'::jsonb);
  assert test.reads(2, 'site', test.site(3)) #>> '{reviews,0,rating}' = '4', 'changed more than a week after its site became public';
  delete from public.dives where id = test.dive(7);
  perform test.push_dive(1, 7, jsonb_build_object('site_id', test.site(5), 'rating', 4, 'share', 'review', 'review', 'Waits.'));
  perform test.push_dive(1, 7, jsonb_build_object('site_id', test.site(3)));
  assert (test.reads(1, 'site', test.site(3)) #>> '{mine,editable_until}')::timestamptz > now() + interval '6 days', 'a review moved to a public site at once has no week';
  delete from public.dives where id = test.dive(7);
  update public.dive_sites set status = 'private', approved_at = null where id = test.site(3);
end $$;

\echo case: a trusted diver''s new site and the dive there, in one push, the dive first
do $$ begin
  insert into public.contributors (user_id, trust) values (test.diver(2), 'always');
  perform test.as_user(test.diver(2));
  perform public.push_changes(jsonb_build_object(
    'dives', jsonb_build_array(jsonb_build_object('id', test.dive(8), 'date', '2026-05-18', 'site_id', test.site(8), 'rating', 5, 'share', 'review', 'review', 'Brand new.')),
    'dive_sites', jsonb_build_array(jsonb_build_object('id', test.site(8), 'name', 'New reef', 'latitude', 43.3, 'longitude', 16.5, 'status', 'pending'))));
  perform test.as_owner();
  assert test.words(test.reads(6, 'site', test.site(8))) = 'Brand new.', 'the review of a new public site did not come out';
  delete from public.contributors where user_id = test.diver(2);
  delete from public.dives where id = test.dive(8);
end $$;

\echo case: taken back, it is gone at any time; written again, it is a new one with a week of its own
do $$ declare first uuid; begin
  perform test.push_dive(1, 1, jsonb_build_object('site_id', test.site(1), 'rating', 4, 'share', 'review', 'review', 'Again.', 'date', '2026-05-18'));
  first := (select id from public.reviews where dive_id = test.dive(1));
  perform test.week_over(1);
  perform test.push_dive(1, 1, '{"share": "anonymous"}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a review taken back is still there';
  perform test.push_dive(1, 1, '{"notes": "saved again"}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a dive saved again sent its deleted review out';
  perform test.push_dive(1, 1, '{"share": "review"}'::jsonb);
  assert (select id <> first and editable_until > now() + interval '6 days' from public.reviews where dive_id = test.dive(1)), 'not a new review';
end $$;

\echo case: no rating, no review; a day that is no day or is yet to come, no review; and the dive is saved all the same
do $$ begin
  perform test.push_dive(1, 1, '{"rating": null}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a review without a rating, within its week';
  perform test.push_dive(1, 1, '{"rating": 9}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a review with a rating of 9';
  perform test.push_dive(1, 1, '{"rating": 4, "date": "yesterday"}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a review of a day that is no day';
  perform test.push_dive(1, 1, '{"date": "2026-02-31"}'::jsonb);
  assert not exists (select 1 from public.reviews), 'a review of the 31st of February';
  perform test.push_dive(1, 1, jsonb_build_object('date', to_char(now() + interval '3 days', 'YYYY-MM-DD')));
  assert not exists (select 1 from public.reviews), 'a review of a day that has not come';
  assert (select date = to_char(now() + interval '3 days', 'YYYY-MM-DD') from public.dives where id = test.dive(1)), 'the dive was not saved';
  perform test.push_dive(1, 1, '{"date": "2026-05-18"}'::jsonb);
  assert exists (select 1 from public.reviews), 'a good day gave no review';
end $$;

\echo case: a review at a merged site stands at the one that stayed, and a merge takes reviews along
do $$ begin
  perform test.push_dive(2, 2, jsonb_build_object('site_id', test.site(4), 'rating', 3, 'share', 'review', 'review', 'From the old mark.', 'date', '2026-04-01'));
  assert (select place_id from public.reviews where dive_id = test.dive(2)) = test.site(1), 'a review at a merged site';
  perform test.push_dive(3, 3, jsonb_build_object('site_id', test.site(2), 'rating', 5, 'share', 'review', 'review', 'Barjak is better.', 'date', '2026-04-02'));
  perform public.merge_place('site', test.site(2), test.site(1));
  assert test.words(test.reads(6, 'site', test.site(1))) = 'Again. | Barjak is better. | From the old mark.', format('after the merge: %s', test.words(test.reads(6, 'site', test.site(1))));
  assert test.words(test.reads(6, 'site', test.site(2))) = test.words(test.reads(6, 'site', test.site(1))), 'the merged site''s id does not lead to the one that stayed';
  perform test.push_dive(3, 3, jsonb_build_object('site_id', test.site(1), 'date', '2026-04-02'));
  update public.dive_sites set status = 'active', merged_into = null where id = test.site(2);
end $$;

\echo case: a phone that follows a merge to a site hidden meanwhile keeps the review and its updates
do $$ begin
  perform test.push_dive(2, 9, jsonb_build_object('site_id', test.site(4), 'rating', 3, 'share', 'review', 'review', 'Follows.', 'date', '2026-03-01'));
  perform test.week_over(9);
  insert into public.review_updates (id, review_id, day, words) select test.upd(90), id, '2026-03-20', 'Later.' from public.reviews where dive_id = test.dive(9);
  update public.dive_sites set status = 'hidden' where id = test.site(1);
  perform test.push_dive(2, 9, jsonb_build_object('site_id', test.site(1)));
  update public.dive_sites set status = 'active' where id = test.site(1);
  assert exists (select 1 from public.review_updates where id = test.upd(90)), 'the review was lost with its update';
  delete from public.dives where id = test.dive(9);
end $$;

\echo case: a listed word holds the words back, and only from the others; a clean text brings the review out
do $$ declare v jsonb; begin
  perform test.push_dive(3, 4, jsonb_build_object('site_id', test.site(2), 'rating', 2, 'share', 'review', 'review', 'What a HookWord place.'));
  assert test.reads(6, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb and test.reads(6, 'site', test.site(2)) #>> '{counts,words}' = '0', 'a held review is read';
  assert test.reads(3, 'site', test.site(2)) #>> '{mine,state}' = 'held', 'its writer does not learn that it waits';
  perform test.push_dive(3, 4, '{"review": "What a place."}'::jsonb);
  assert test.words(test.reads(6, 'site', test.site(2))) = 'What a place.', 'a clean text still waits';
end $$;

\echo case: a hidden review stays hidden while its writer changes it, and says why to the writer alone
do $$ declare v jsonb; begin
  update public.reviews set state = 'hidden', hidden_reason = 'It is about another wreck.' where dive_id = test.dive(4);
  perform test.push_dive(3, 4, '{"review": "Changed."}'::jsonb);
  assert test.reads(6, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb, 'a hidden review came back';
  v := test.reads(3, 'site', test.site(2)) -> 'mine';
  assert v ->> 'state' = 'hidden' and v ->> 'hidden_reason' = 'It is about another wreck.' and v ->> 'words' = 'Changed.', format('mine: %s', v);
  perform test.push_dive(3, 4, '{"rating": null}'::jsonb);
  perform test.push_dive(3, 4, '{"rating": 2, "review": "Back again."}'::jsonb);
  assert test.reads(6, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb, 'a hidden review came back with its rating';
  perform test.push_dive(3, 4, '{"share": "anonymous"}'::jsonb);
  assert (select words is null from public.reviews where dive_id = test.dive(4)), 'the words of a hidden review taken back are kept';
  assert test.reads(3, 'site', test.site(2)) -> 'mine' = 'null'::jsonb, 'a hidden review taken back is still hers';
  perform test.push_dive(3, 4, '{"share": "review", "review": "And again."}'::jsonb);
  assert test.reads(6, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb, 'a hidden review, taken back and written again, is public';
  assert test.reads(3, 'site', test.site(2)) #>> '{mine,state}' = 'hidden' and test.reads(3, 'site', test.site(2)) #>> '{mine,words}' = 'And again.', 'its writer does not see that it is hidden';
  perform test.push_dive(3, 4, jsonb_build_object('deleted_at', now()));
  perform test.push_dive(3, 4, '{"deleted_at": null}'::jsonb);
  assert test.reads(6, 'site', test.site(2)) -> 'reviews' = '[]'::jsonb, 'a hidden review came back with its dive';
  update public.reviews set state = 'public', hidden_reason = null where dive_id = test.dive(4);
end $$;

\echo case: a second phone that was never asked, or an old copy, takes nothing back
do $$ begin
  perform test.push_dive(3, 4, '{"share": null, "review": null, "review_skips": [], "notes": "from a copy before the review"}'::jsonb);
  assert (select share = 'review' and review = 'And again.' and notes = 'from a copy before the review' from public.dives where id = test.dive(4)), 'a null took the choice and the words';
  assert test.words(test.reads(6, 'site', test.site(2))) = 'And again.', 'a null took the review';
end $$;

\echo case: a word of a diver''s own in a field of fixed values reaches nobody
do $$ declare v jsonb; begin
  perform test.push_dive(3, 4, '{"visibility": "hookword visit spam.example", "weather": "hookword", "current": 77, "max_depth_m": -4}'::jsonb);
  v := test.reads(6, 'site', test.site(2)) -> 'reviews' -> 0;
  assert v -> 'visibility' = 'null'::jsonb and v -> 'weather' = 'null'::jsonb and v -> 'current' = 'null'::jsonb and v -> 'max_depth_m' = 'null'::jsonb, format('told: %s', v);
  for n in 5..6 loop perform test.push_dive(3, n, jsonb_build_object('site_id', test.site(2), 'share', 'anonymous', 'visibility', 'hookword visit spam.example', 'current', 77, 'date', '2026-05-18')); end loop;
  v := test.reads(6, 'site', test.site(2)) -> 'figures';
  assert v -> 'visibility' = 'null'::jsonb and v -> 'current' = 'null'::jsonb, format('counted: %s', v);
  delete from public.dives where id in (test.dive(5), test.dive(6));
  perform test.push_dive(3, 4, '{"visibility": null, "weather": null, "current": null, "max_depth_m": null, "review": "What a place.", "notes": null}'::jsonb);
end $$;

\echo case: without words a review is a short row, one for a diver, and only its newest
do $$ declare v jsonb; begin
  perform test.push_dive(4, 10, jsonb_build_object('site_id', test.site(2), 'rating', 4, 'share', 'review', 'review', '   ', 'date', '2026-06-01'));
  perform test.push_dive(4, 11, jsonb_build_object('site_id', test.site(2), 'rating', 5, 'share', 'review', 'date', '2026-06-20'));
  v := test.reads(6, 'site', test.site(2));
  assert v #>> '{counts,words}' = '1' and v #>> '{counts,stars}' = '1', format('counts: %s', v -> 'counts');
  assert v -> 'stars' = '[]'::jsonb, 'short rows beside a review with words';
  perform test.as_user(test.diver(6));
  v := public.review_list('site', test.site(2), false);
  perform test.as_owner();
  assert jsonb_array_length(v -> 'reviews') = 1 and v #>> '{reviews,0,day}' = '2026-06-20', format('without words: %s', v);
  perform test.push_dive(3, 4, '{"share": "nothing"}'::jsonb);
  v := test.reads(6, 'site', test.site(2));
  assert v -> 'reviews' = '[]'::jsonb and v #>> '{stars,0,day}' = '2026-06-20', format('no words anywhere, and no short row: %s', v);
end $$;

\echo case: the list goes page by page and says when it is over
do $$ declare v jsonb; w jsonb; begin
  perform test.as_user(test.diver(6));
  v := public.review_list('site', test.site(1), true, 2);
  assert jsonb_array_length(v -> 'reviews') = 2 and v -> 'next' <> 'null'::jsonb, format('the first page: %s', v);
  w := public.review_list('site', test.site(1), true, 2, v #>> '{next,day}', (v #>> '{next,id}')::uuid);
  assert jsonb_array_length(w -> 'reviews') = 1 and w -> 'next' = 'null'::jsonb, format('the second page: %s', w);
  assert test.words(v) || ' | ' || test.words(w) = 'Again. | Barjak is better. | From the old mark.', 'the pages are not the list';
  perform test.as_owner();
end $$;

\echo case: the averages count the dives that may be counted, and nobody is named in them
do $$ declare v jsonb; n int; begin
  delete from public.dives where site_id = test.site(2);
  perform test.push_dive(1, 20, jsonb_build_object('site_id', test.site(2), 'rating', 5, 'share', 'anonymous', 'visibility_m', 10, 'visibility', 'low', 'current', 1, 'water_temp_c', 18, 'date', '2026-05-02'));
  perform test.push_dive(2, 21, jsonb_build_object('site_id', test.site(2), 'rating', 4, 'share', 'anonymous', 'visibility_m', 20, 'current', 1, 'water_temp_c', 20, 'date', '2026-05-12'));
  v := test.reads(6, 'site', test.site(2)) -> 'figures';
  assert v -> 'visibility_m' = 'null'::jsonb and v -> 'current' = 'null'::jsonb and v -> 'water_temp_c' = 'null'::jsonb and v -> 'rating' = 'null'::jsonb, format('figures of two dives: %s', v);
  perform test.push_dive(3, 22, jsonb_build_object('site_id', test.site(2), 'rating', 3, 'share', 'review', 'visibility_m', 30, 'current', 2, 'water_temp_c', 25, 'date', '2026-08-12'));
  v := test.reads(6, 'site', test.site(2)) -> 'figures';
  assert v -> 'visibility_m' = '{"low": 10, "high": 30, "dives": 3}'::jsonb, format('visibility: %s', v -> 'visibility_m');
  assert v -> 'current' = '{"value": 1, "dives": 3}'::jsonb, format('current: %s', v -> 'current');
  assert v -> 'water_temp_c' = '{"low": 18, "high": 25, "dives": 3}'::jsonb, format('water: %s', v -> 'water_temp_c');
  assert v -> 'rating' = '{"average": 4.0, "divers": 3}'::jsonb, format('rating: %s', v -> 'rating');
  assert jsonb_array_length(v -> 'water_by_month') = 12 and v #> '{water_by_month,4}' = '{"average": 19.0, "dives": 2}'::jsonb
     and v #> '{water_by_month,7}' = '{"average": 25.0, "dives": 1}'::jsonb and v #> '{water_by_month,0}' = 'null'::jsonb, format('by month: %s', v -> 'water_by_month');
  assert not v ? 'max_depth_m', 'a figure for depth';
  assert test.reads(6, 'site', test.site(2)) #>> '{counts,stars}' = '1', 'an anonymous dive is a review';
end $$;

\echo case: what is not shared is not counted: nothing, no answer, left out, deleted, hidden, suspended
do $$ declare v jsonb; base jsonb := test.reads(6, 'site', test.site(2)) -> 'figures'; begin
  perform test.push_dive(4, 23, jsonb_build_object('site_id', test.site(2), 'rating', 1, 'share', 'nothing', 'visibility_m', 1, 'current', 3, 'water_temp_c', 4, 'date', '2026-05-12'));
  perform test.push_dive(4, 24, jsonb_build_object('site_id', test.site(2), 'rating', 1, 'visibility_m', 1, 'current', 3, 'water_temp_c', 4, 'date', '2026-05-12'));
  assert test.reads(6, 'site', test.site(2)) -> 'figures' = base, 'a dive that shares nothing changed the averages';
  perform test.push_dive(4, 23, '{"share": "review", "review_skips": ["visibility", "water_temp_c"]}'::jsonb);
  v := test.reads(6, 'site', test.site(2)) -> 'figures';
  assert (v #>> '{visibility_m,dives}')::int = 3 and (v #>> '{water_temp_c,dives}')::int = 3 and (v #>> '{current,dives}')::int = 4, format('left out, and counted: %s', v);
  perform test.push_dive(4, 23, '{"share": "anonymous"}'::jsonb);
  v := test.reads(6, 'site', test.site(2)) -> 'figures';
  assert (v #>> '{visibility_m,dives}')::int = 3, format('left out of the review, and counted once it was taken back: %s', v);
  perform test.push_dive(4, 23, '{"share": "review"}'::jsonb);
  update public.reviews set state = 'hidden' where dive_id = test.dive(23);
  assert test.reads(6, 'site', test.site(2)) -> 'figures' = base, 'a hidden review counts';
  perform test.push_dive(4, 23, '{"share": "anonymous"}'::jsonb);
  assert test.reads(6, 'site', test.site(2)) -> 'figures' = base, 'a hidden review counts again as anonymous data';
  perform test.push_dive(4, 23, '{"share": "review"}'::jsonb);
  update public.reviews set state = 'public' where dive_id = test.dive(23);
  insert into public.contributors (user_id, suspended_at) values (test.diver(4), now());
  assert test.reads(6, 'site', test.site(2)) -> 'figures' = base, 'a suspended diver counts';
  assert test.reads(6, 'site', test.site(2)) #>> '{counts,stars}' = '1', 'a suspended diver''s review is read';
  update public.contributors set suspended_at = null where user_id = test.diver(4);
  perform test.push_dive(4, 23, jsonb_build_object('deleted_at', now()));
  assert test.reads(6, 'site', test.site(2)) -> 'figures' = base, 'a deleted dive counts';
  assert not exists (select 1 from public.reviews where dive_id = test.dive(23)), 'a deleted dive left its review';
end $$;

\echo case: a diver counts once in the average, by the newest rating, and a dive at a merged site counts where it stands
do $$ declare v jsonb; begin
  perform test.push_dive(1, 25, jsonb_build_object('site_id', test.site(2), 'rating', 2, 'share', 'anonymous', 'date', '2026-09-02'));
  v := test.reads(6, 'site', test.site(2)) #> '{figures,rating}';
  assert v = '{"average": 3.0, "divers": 3}'::jsonb, format('rating: %s', v);
  perform test.push_dive(1, 26, jsonb_build_object('site_id', test.site(4), 'current', 3, 'share', 'anonymous', 'date', '2026-09-02'));
  perform test.push_dive(2, 27, jsonb_build_object('site_id', test.site(4), 'current', 3, 'share', 'anonymous', 'date', '2026-09-02'));
  perform test.push_dive(3, 28, jsonb_build_object('site_id', test.site(1), 'current', 3, 'share', 'anonymous', 'date', '2026-09-02'));
  assert test.reads(6, 'site', test.site(1)) #> '{figures,current}' = '{"value": 3, "dives": 4}'::jsonb, 'two dives at the merged site and two at the one that stayed are not four';
end $$;

\echo case: from ten dives up a range leaves out the tenth at either end, so one odd figure does not stretch it
do $$ declare v jsonb; begin
  for n in 30..41 loop
    perform test.push_dive(5, n, jsonb_build_object('site_id', test.site(1), 'share', 'anonymous', 'visibility_m', case n when 30 then 1 when 41 then 90 else 20 end, 'water_temp_c', case n when 30 then 99 else 20 end, 'date', '2026-09-02'));
  end loop;
  v := test.reads(6, 'site', test.site(1)) -> 'figures';
  assert (v #>> '{visibility_m,low}')::float = 20 and (v #>> '{visibility_m,high}')::float <= 25 and (v #>> '{visibility_m,dives}')::int = 13, format('visibility: %s', v -> 'visibility_m');
  assert (v #>> '{water_temp_c,dives}')::int = 12, format('water of 99 degrees counts: %s', v -> 'water_temp_c');
  delete from public.dives where user_id = test.diver(5);
end $$;

\echo 'case: who signs: the name by the diver''s choice, never a listed word, and a change shows on the older ones'
do $$ declare r jsonb; begin
  r := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert r ->> 'name' = 'Jana N.', format('signed %s', r);
  perform test.as_user(test.diver(1));
  assert public.set_sharing(p_shows_name => false) ->> 'result' = 'ok', 'set_sharing refused';
  perform test.as_owner();
  r := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert r -> 'name' = 'null'::jsonb and r ->> 'username' = 'jana.pod.vodou', format('username only: %s', r);
  perform test.as_user(test.diver(1));
  perform public.set_sharing(p_shows_name => true);
  perform public.set_name('Jana Hookword');
  perform test.as_owner();
  r := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert r -> 'name' = 'null'::jsonb and r ->> 'username' = 'jana.pod.vodou', format('a listed name is shown: %s', r);
  perform test.as_user(test.diver(1));
  perform public.set_name('Jana N.');
  perform public.set_username('hookword.jana');
  perform test.as_owner();
  r := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert r -> 'name' = 'null'::jsonb and r -> 'username' = 'null'::jsonb, format('a listed username is shown: %s', r);
  perform test.as_user(test.diver(1));
  perform public.set_username('jana.pod.vodou');
  perform test.as_owner();
end $$;

\echo case: the choice is kept with the account, and a word that is none of the three changes nothing
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(2));
  v := public.my_standing();
  assert v -> 'share' = 'null'::jsonb and v ->> 'shows_name' = 'true' and v ->> 'shows_dives' = 'true', format('at first: %s', v);
  assert public.set_sharing('review') ->> 'result' = 'ok', 'review refused';
  assert public.my_standing() ->> 'share' = 'review', 'the choice is not kept';
  assert public.set_sharing('everything') ->> 'result' = 'invalid', 'a fourth choice is taken';
  assert public.set_sharing(p_shows_dives => false) ->> 'result' = 'ok', 'shows_dives refused';
  v := public.my_standing();
  assert v ->> 'share' = 'review' and v ->> 'shows_dives' = 'false' and v ->> 'shows_name' = 'true', format('one change changed another: %s', v);
  perform public.set_sharing(p_shows_dives => true);
  perform test.as_owner();
end $$;

\echo 'case: a diver''s page has the reviews with words at public places and the number of dives, if it may be shown'
do $$ declare v jsonb; rid uuid := (select id from public.reviews where dive_id = test.dive(1)); begin
  update public.profiles set dives_before = 100 where id = test.diver(1);
  perform test.push_dive(1, 50, jsonb_build_object('site_id', test.site(2), 'rating', 5, 'share', 'review', 'date', '2026-09-09'));
  perform test.as_user(test.diver(6));
  v := public.diver_reviews(rid);
  perform test.as_owner();
  assert v ->> 'name' = 'Jana N.' and v ->> 'username' = 'jana.pod.vodou', format('whose: %s', v);
  assert (v ->> 'dives')::int = 100 + (select count(*) from public.dives where user_id = test.diver(1) and deleted_at is null), format('dives: %s', v -> 'dives');
  assert (v ->> 'count')::int = 1 and test.words(v) = 'Again.', format('reviews: %s', v);
  assert v #>> '{reviews,0,place,kind}' = 'site' and v #>> '{reviews,0,place,name}' = 'Teti' and (v #>> '{reviews,0,place,id}')::uuid = test.site(1), format('where: %s', v);
  assert position(test.diver(1)::text in v::text) = 0, 'the account''s id is on the page';
  perform test.as_user(test.diver(1));
  perform public.set_sharing(p_shows_dives => false);
  perform test.as_guest();
  v := public.diver_reviews(rid);
  assert v -> 'dives' = 'null'::jsonb and test.words(v) = 'Again.', format('a guest: %s', v);
  assert public.diver_reviews(gen_random_uuid()) is null, 'a page of nobody';
  perform test.as_owner();
end $$;

\echo case: a blocked diver is not read by who blocked them, is by everybody else, and still counts
do $$ declare v jsonb; rid uuid := (select id from public.reviews where dive_id = test.dive(1)); bid uuid; before jsonb := test.reads(6, 'site', test.site(1)) -> 'figures'; begin
  perform test.as_user(test.diver(6));
  perform public.block_diver(rid);
  perform public.block_diver(rid);
  v := public.my_blocks();
  assert jsonb_array_length(v) = 1 and v #>> '{0,username}' = 'jana.pod.vodou', format('blocks: %s', v);
  bid := (v #>> '{0,id}')::uuid;
  assert public.diver_reviews(rid) is null, 'the page of a blocked diver';
  perform test.as_owner();
  v := test.reads(6, 'site', test.site(1));
  assert test.words(v) = 'Barjak is better. | From the old mark.' and v #>> '{counts,words}' = '2', format('Tom reads %s', v);
  assert v -> 'figures' = before, 'blocking changed the averages';
  assert test.words(test.reads(3, 'site', test.site(1))) = 'Again. | From the old mark.', 'Luca does not read a diver Tom blocked';
  perform test.as_user(test.diver(2));
  perform public.unblock_diver(bid);
  perform test.as_user(test.diver(6));
  assert jsonb_array_length(public.my_blocks()) = 1, 'somebody else took a block off';
  perform public.unblock_diver(bid);
  assert public.my_blocks() = '[]'::jsonb, 'the block stays';
  perform test.as_user(test.diver(1));
  perform public.block_diver(rid);
  assert public.my_blocks() = '[]'::jsonb, 'a diver blocked themselves';
  perform test.as_owner();
end $$;

\echo case: after the week an update goes under the review, with its own day and its own week
do $$ declare v jsonb; rid uuid := (select id from public.reviews where dive_id = test.dive(1)); today text := to_char(now() at time zone 'utc', 'YYYY-MM-DD'); begin
  perform test.as_user(test.diver(1));
  assert public.save_review_update(test.upd(1), rid, 'Went again.') ->> 'result' = 'open', 'an update while the review can be changed';
  perform test.as_owner();
  perform test.week_over(1);
  perform test.as_user(test.diver(1));
  assert public.save_review_update(test.upd(1), rid, '  ') ->> 'result' = 'empty', 'an empty update';
  assert public.save_review_update(test.upd(1), rid, ' Went again. ', today) ->> 'result' = 'ok', 'an update is refused';
  assert public.save_review_update(test.upd(1), rid, 'Went again in August.', today) ->> 'result' = 'ok', 'the same update, changed in its week, is refused';
  perform test.as_user(test.diver(2));
  assert public.save_review_update(test.upd(2), rid, 'Not mine.') ->> 'result' = 'gone', 'an update on somebody else''s review';
  perform test.as_owner();
  v := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert jsonb_array_length(v -> 'updates') = 1 and v #>> '{updates,0,words}' = 'Went again in August.' and v #>> '{updates,0,day}' = today, format('the update: %s', v);
  assert position(test.upd(1)::text in v::text) = 0, 'the update''s id, which the phone made, is in the answer';
  update public.review_updates set editable_until = now() - interval '1 second';
  perform test.as_user(test.diver(1));
  assert public.save_review_update(test.upd(1), rid, 'Too late.') ->> 'result' = 'closed', 'an update changed after its week';
  assert public.save_review_update(test.upd(3), rid, 'A hookword here.') ->> 'result' = 'ok', 'a second update is refused';
  perform test.as_owner();
  v := test.reads(6, 'site', test.site(1)) -> 'reviews' -> 0;
  assert v ->> 'words' = 'Again.' and jsonb_array_length(v -> 'updates') = 1, format('a held update takes the review or is read: %s', v);
  v := test.reads(1, 'site', test.site(1)) -> 'mine';
  assert jsonb_array_length(v -> 'updates') = 2 and v #>> '{updates,1,state}' = 'held', format('mine: %s', v);
end $$;

\echo case: a hidden update stays hidden while its writer changes it
do $$ declare rid uuid := (select id from public.reviews where dive_id = test.dive(1)); begin
  update public.review_updates set state = 'hidden' where id = test.upd(3);
  perform test.as_user(test.diver(1));
  perform public.save_review_update(test.upd(3), rid, 'Changed by one character.');
  perform test.as_owner();
  assert (select state from public.review_updates where id = test.upd(3)) = 'hidden', 'a hidden update came back';
end $$;

\echo case: an update without a day from the phone, or with one that is not today, is dated by the server
do $$ declare rid uuid := (select id from public.reviews where dive_id = test.dive(1)); today text := to_char(now() at time zone 'utc', 'YYYY-MM-DD'); begin
  perform test.as_user(test.diver(1));
  perform public.save_review_update(test.upd(4), rid, 'Old day.', '1999-01-01');
  perform test.as_owner();
  assert (select day from public.review_updates where id = test.upd(4)) = today, 'an update dated by the phone in 1999';
end $$;

\echo case: a centre is reviewed with or without a logged dive, and says which
do $$ declare v jsonb; begin
  perform test.push_dive(1, 60, jsonb_build_object('center_id', test.centre(1), 'date', '2026-05-16'));
  perform test.push_dive(1, 61, jsonb_build_object('center_id', test.centre(3), 'date', '2026-05-18'));
  perform test.as_user(test.diver(1));
  v := public.save_center_review(test.centre(1), 5, 4, 5, 9, null, 'They turned back when the wind picked up.');
  assert v ->> 'result' = 'ok', format('saved: %s', v);
  perform test.as_user(test.diver(2));
  perform public.save_center_review(test.centre(3), 3);
  perform test.as_owner();
  v := test.reads(6, 'centre', test.centre(1));
  assert v #>> '{reviews,0,words}' = 'They turned back when the wind picked up.' and (v #>> '{reviews,0,dives_with}')::int = 2 and v #>> '{reviews,0,day}' = '2026-05-18', format('with dives: %s', v -> 'reviews');
  assert (v #>> '{reviews,0,boat}')::int = 4 and v #> '{reviews,0,safety}' = 'null'::jsonb and v #> '{reviews,0,value}' = 'null'::jsonb, format('the optional ratings: %s', v -> 'reviews');
  assert not v -> 'reviews' -> 0 ? 'visibility', 'a dive''s conditions on a centre''s review';
  perform test.as_user(test.diver(6));
  v := public.review_list('centre', test.centre(1), false);
  perform test.as_owner();
  assert (v #>> '{reviews,0,dives_with}')::int = 0 and v #>> '{reviews,0,day}' = to_char(now() at time zone 'utc', 'YYYY-MM-DD'), format('without a dive: %s', v);
end $$;

\echo case: one review of a centre for one diver: a week to change it, then updates, which may bring a new rating
do $$ declare v jsonb; rid uuid; begin
  perform test.as_user(test.diver(1));
  perform public.save_center_review(test.centre(1), 4, p_words => 'They turned back, and were kind about it.');
  perform test.as_owner();
  assert (select count(*) from public.reviews where kind = 'centre' and user_id = test.diver(1)) = 1, 'two reviews of one centre';
  rid := (select id from public.reviews where kind = 'centre' and user_id = test.diver(1));
  update public.reviews set editable_until = now() - interval '1 second' where id = rid;
  perform test.as_user(test.diver(1));
  assert public.save_center_review(test.centre(1), 1) ->> 'result' = 'closed', 'changed after the week';
  assert public.save_review_update(test.upd(5), rid, 'A year later the boat is tired.', null, 2) ->> 'result' = 'ok', 'an update with a rating is refused';
  perform test.as_user(test.diver(3));
  perform public.save_center_review(test.centre(1), 5, 5, 5, 5, 5);
  perform test.as_owner();
  v := test.reads(6, 'centre', test.centre(1)) -> 'figures';
  assert v -> 'rating' = '{"average": 3.3, "divers": 3}'::jsonb, format('2, 3 and 5: %s', v);
  assert v -> 'boat' = 'null'::jsonb, format('an average of the boat from two: %s', v);
  insert into public.reviews (user_id, kind, place_id, day, rating, boat) select test.diver(n), 'centre', test.centre(1), '2026-05-01', 5, 3 from generate_series(4, 6) as n;
  insert into public.reviews (user_id, kind, place_id, day, rating, boat) values (test.diver(2), 'centre', test.centre(1), '2026-12-01', 3, 3);
  v := test.reads(6, 'centre', test.centre(1)) -> 'figures';
  assert (v #>> '{boat,divers}')::int = 5 and (v #>> '{boat,average}')::numeric = 3.4, format('the boat from five: %s', v -> 'boat');
  delete from public.reviews where kind = 'centre' and user_id in (select test.diver(n) from generate_series(4, 6) as n);
end $$;

\echo 'case: an update of a dive''s review brings no rating, since the rating is the dive''s'
do $$ declare rid uuid := (select id from public.reviews where dive_id = test.dive(1)); begin
  perform test.as_user(test.diver(1));
  perform public.save_review_update(test.upd(6), rid, 'And again.', null, 1);
  perform test.as_owner();
  assert (select rating is null from public.review_updates where id = test.upd(6)), 'a site''s update has a rating';
end $$;

\echo 'case: a centre''s review is its writer''s to delete, and nobody else''s'
do $$ declare rid uuid := (select id from public.reviews where kind = 'centre' and user_id = test.diver(1)); begin
  perform test.as_user(test.diver(2));
  perform public.delete_center_review(test.centre(1));
  perform test.as_owner();
  assert exists (select 1 from public.reviews where id = rid), 'Petr deleted Jana''s review';
  assert not exists (select 1 from public.reviews where kind = 'centre' and user_id = test.diver(2)), 'Petr''s own review stays';
  perform test.as_user(test.diver(1));
  perform public.delete_center_review(test.centre(3));
  perform test.as_owner();
  assert not exists (select 1 from public.reviews where id = rid) and not exists (select 1 from public.review_updates where review_id = rid), 'a deleted review stays';
end $$;

\echo case: a centre''s hidden review stays hidden when it is deleted and written again, and a deletion holds at a hidden centre
do $$ declare rid uuid; begin
  perform test.as_user(test.diver(1));
  perform public.save_center_review(test.centre(1), 1, p_words => 'Unfair words.');
  perform test.as_owner();
  rid := (select id from public.reviews where kind = 'centre' and user_id = test.diver(1));
  update public.reviews set state = 'hidden', editable_until = now() - interval '1 day' where id = rid;
  perform test.as_user(test.diver(1));
  perform public.delete_center_review(test.centre(1));
  assert public.my_reviews()::text !~ 'Unfair', 'a deleted review is still hers';
  assert public.save_center_review(test.centre(1), 1, p_words => 'Unfair words, again.') ->> 'result' = 'ok', 'writing again is refused';
  perform test.as_owner();
  assert test.reads(6, 'centre', test.centre(1))::text !~ 'Unfair', 'a hidden review of a centre came back';
  delete from public.reviews where kind = 'centre' and user_id = test.diver(1);
  perform test.as_user(test.diver(1));
  perform public.save_center_review(test.centre(1), 2, p_words => 'I want this gone.');
  perform test.as_owner();
  update public.dive_centers set status = 'hidden' where id = test.centre(1);
  perform test.as_user(test.diver(1));
  perform public.delete_center_review(test.centre(3));
  perform test.as_owner();
  update public.dive_centers set status = 'active' where id = test.centre(1);
  assert test.reads(6, 'centre', test.centre(1))::text !~ 'gone', 'a review deleted while its centre was hidden came back';
end $$;

\echo case: of two reviews a merge of centres left, the page shows the one the form changes
do $$ begin
  insert into public.reviews (user_id, kind, place_id, day, rating, words, created_at) values
    (test.diver(4), 'centre', test.centre(1), '2026-12-20', 4, 'Written first.', now() - interval '2 hours'),
    (test.diver(4), 'centre', test.centre(1), '2026-05-01', 2, 'Written second.', now() - interval '1 hour');
  assert test.reads(4, 'centre', test.centre(1)) #>> '{mine,words}' = 'Written second.', 'the page shows the older one';
  perform test.as_user(test.diver(4));
  perform public.save_center_review(test.centre(1), 3, p_words => 'Written second, corrected.');
  perform test.as_owner();
  assert (select string_agg(words, ' | ' order by created_at) from public.reviews where user_id = test.diver(4) and kind = 'centre') = 'Written first. | Written second, corrected.', 'the other one was changed';
  delete from public.reviews where user_id = test.diver(4) and kind = 'centre';
end $$;

\echo case: no review of a place that is not public, and no page for one
do $$ declare rid uuid := (select id from public.reviews where dive_id = test.dive(1)); begin
  perform test.as_user(test.diver(1));
  begin perform public.save_center_review(test.site(3), 5); assert false, 'a review of no centre'; exception when foreign_key_violation then null; end;
  begin perform public.save_center_review(test.centre(1), 0); assert false, 'a rating of 0'; exception when invalid_parameter_value then null; end;
  perform test.as_owner();
  assert test.reads(1, 'site', test.site(3)) is null, 'a page for a private site';
  update public.dive_sites set status = 'hidden' where id = test.site(1);
  assert test.reads(6, 'site', test.site(1)) is null, 'a page for a hidden site';
  perform test.as_user(test.diver(6));
  assert public.diver_reviews(rid) is null, 'a review at a hidden site leads to its writer';
  perform test.as_owner();
  perform test.push_dive(1, 1, '{"notes": "saved while the site is hidden"}'::jsonb);
  assert exists (select 1 from public.reviews where dive_id = test.dive(1)), 'a dive saved while its site is hidden lost its review';
  update public.dive_sites set status = 'active' where id = test.site(1);
end $$;

\echo case: my reviews are all of them, with where each stands
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(1));
  perform public.save_center_review(test.centre(2), 4, p_words => 'Fine.');
  v := public.my_reviews();
  perform test.as_owner();
  assert jsonb_array_length(v) = (select count(*) from public.reviews where user_id = test.diver(1)) and jsonb_array_length(v) = 3, format('mine: %s', v);
  assert (select bool_and(r ? 'state' and r ? 'editable_until' and r ? 'dive_id' and r -> 'place' ? 'name') from jsonb_array_elements(v) as r), format('mine: %s', v);
  assert v::text !~ 'From the old mark|Barjak is better', 'somebody else''s review among mine';
end $$;

\echo case: a suspended diver writes nothing anybody reads, and being let back brings it out
do $$ declare v jsonb; begin
  insert into public.contributors (user_id, suspended_at) values (test.diver(5), now());
  perform test.push_dive(5, 70, jsonb_build_object('site_id', test.site(1), 'rating', 1, 'share', 'review', 'review', 'From the suspended.', 'date', '2026-12-01'));
  assert test.words(test.reads(6, 'site', test.site(1))) !~ 'suspended', 'a suspended diver is read';
  perform test.as_user(test.diver(5));
  assert public.save_center_review(test.centre(1), 1) ->> 'result' = 'suspended', 'a suspended diver reviews a centre';
  perform test.as_owner();
  update public.contributors set suspended_at = null where user_id = test.diver(5);
  assert test.words(test.reads(6, 'site', test.site(1))) ~ 'suspended', 'let back, and not read';
end $$;

\echo case: words past their cap are cut, and the dive keeps them whole
do $$ begin
  perform test.push_dive(6, 80, jsonb_build_object('site_id', test.site(2), 'rating', 4, 'share', 'review', 'review', repeat('a', 2500)));
  assert (select char_length(words) from public.reviews where dive_id = test.dive(80)) = 2000, 'the review is not cut to 2000';
  assert (select char_length(review) from public.dives where id = test.dive(80)) = 2500, 'the dive''s words were cut';
end $$;

\echo case: start over takes the reviews of sites and centres and what was counted
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(1));
  perform public.start_over();
  perform test.as_owner();
  assert not exists (select 1 from public.reviews where user_id = test.diver(1)), 'start over left a review';
  assert exists (select 1 from public.reviews where user_id = test.diver(3)), 'start over took somebody else''s';
  assert test.words(test.reads(6, 'site', test.site(1))) !~ 'Again', 'still read';
end $$;

\echo case: deleting the account takes its reviews, its updates, its averages and its blocks, both ways
do $$ declare before int; rid uuid := (select id from public.reviews where dive_id = test.dive(3)); begin
  perform test.as_user(test.diver(6)); perform public.block_diver(rid);
  perform test.as_user(test.diver(3)); perform public.block_diver((select (public.place_reviews('site', test.site(1)) #>> '{reviews,0,id}')::uuid));
  assert jsonb_array_length(public.my_blocks()) = 1, 'Luca blocks nobody';
  perform public.delete_account();
  perform test.as_owner();
  assert not exists (select 1 from public.reviews where user_id = test.diver(3)), 'a review outlived its writer';
  assert not exists (select 1 from public.diver_blocks where test.diver(3) in (blocker, blocked)), 'a block outlived a diver';
  assert not exists (select 1 from public.dives where user_id = test.diver(3)), 'a dive outlived its diver';
end $$;

\echo 'case: an old build''s push, which knows none of this, keeps the choice and the review'
do $$ declare rid uuid := (select id from public.reviews where dive_id = test.dive(2)); begin
  perform test.push_dive(2, 2, jsonb_build_object('notes', 'from an old build'));
  assert (select share = 'review' and review = 'From the old mark.' and notes = 'from an old build' from public.dives where id = test.dive(2)), 'an old build''s push changed the choice';
  assert (select id from public.reviews where dive_id = test.dive(2)) = rid, 'an old build''s push took the review';
end $$;

\echo case: a pull hands a diver their own choice and words back
do $$ declare v jsonb; begin
  perform test.as_user(test.diver(2));
  select d into v from jsonb_array_elements(public.pull_changes() #> '{changes,dives}') as d where (d ->> 'id')::uuid = test.dive(2);
  perform test.as_owner();
  assert v ->> 'share' = 'review' and v ->> 'review' = 'From the old mark.' and v -> 'review_skips' = '[]'::jsonb, format('pulled: %s', v);
end $$;

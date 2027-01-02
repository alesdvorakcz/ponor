-- Server-side tests for #54 (review before public). One `\echo case: <name>` line before each
-- block; run.sh prints it, so the last one above a failure names the case. Run: supabase/tests/run.sh fresh supabase/tests/review.sql
-- Later tasks add their cases below the marker at the end.

create schema test;
grant usage on schema test to anon, authenticated;

-- Helpers are plain functions: `set role` inside a function persists for the session
-- (checked in the harness), so tests can write `select test.as_user('...')`.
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
grant execute on all functions in schema test to anon, authenticated;

\echo case: fresh install applies
do $$ begin
  assert to_regclass('public.dive_sites') is not null, 'public.dive_sites is missing';
  assert to_regprocedure('public.site_details(uuid)') is not null, 'public.site_details(uuid) is missing';
end $$;

\echo case: default privileges are live
do $$ begin
  create table public.t_probe (id int);
  assert has_table_privilege('anon', 'public.t_probe', 'select'), 'anon has no default select on a new table';
  drop table public.t_probe;
end $$;

\echo case: helpers switch role and identity
do $$ declare u uuid := '00000000-0000-0000-0000-0000000000a1'; begin
  perform test.as_user(u);
  assert current_user = 'authenticated', 'as_user did not set role';
  assert auth.uid() = u, 'as_user did not set auth.uid()';
  perform test.as_guest();
  assert current_user = 'anon' and auth.uid() is null, 'as_guest wrong';
  perform test.as_owner();
  assert current_user = 'postgres', 'as_owner did not reset role';
end $$;

-- (later tasks: cases below)

\echo case: the place tables have the review columns
do $$ declare t text; c text; begin
  foreach t in array array['dive_sites', 'dive_centers'] loop
    foreach c in array array['approved_at', 'approved_via', 'rejected_at', 'rejection_note'] loop
      assert exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = c
      ), format('%s has no column %s', t, c);
    end loop;
  end loop;
end $$;

\echo case: no client role may write the review columns
do $$ declare t text; c text; r text; begin
  foreach t in array array['dive_sites', 'dive_centers'] loop
    foreach c in array array['approved_at', 'approved_via', 'rejected_at', 'rejection_note'] loop
      foreach r in array array['anon', 'authenticated'] loop
        assert not has_column_privilege(r, format('public.%s', t), c, 'insert'), format('%s may insert %s.%s', r, t, c);
        assert not has_column_privilege(r, format('public.%s', t), c, 'update'), format('%s may update %s.%s', r, t, c);
      end loop;
    end loop;
  end loop;
end $$;

\echo case: the caps cut approved_via and rejection_note
do $$ declare s uuid; begin
  insert into public.dive_sites (name, approved_via, rejection_note)
    values ('cap probe', repeat('v', 60), repeat('n', 600)) returning id into s;
  assert (select length(approved_via) from public.dive_sites where id = s) = 40, 'approved_via was not cut to 40';
  assert (select length(rejection_note) from public.dive_sites where id = s) = 500, 'rejection_note was not cut to 500';
  insert into public.dive_centers (name, approved_via, rejection_note)
    values ('cap probe', repeat('v', 60), repeat('n', 600)) returning id into s;
  assert (select length(approved_via) from public.dive_centers where id = s) = 40, 'centre approved_via was not cut to 40';
  assert (select length(rejection_note) from public.dive_centers where id = s) = 500, 'centre rejection_note was not cut to 500';
end $$;

-- ─── Task 3: the server reads a pushed status as a wish; trusted divers ──────────────────
-- Helpers: a diver the `created_by` foreign key accepts, a place as a phone pushes it, and a
-- place's stored row read as the owner (past RLS, whatever Task 4 makes it).
create function test.diver(p_id uuid) returns uuid language sql as $$
  insert into auth.users (id) values (p_id) on conflict do nothing;
  select p_id;
$$;
create function test.place(p_id uuid, p_status text, p_lat double precision, p_lon double precision) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'name', 'Probe ' || p_id::text, 'status', p_status,
                            'latitude', p_lat, 'longitude', p_lon);
$$;
create function test.pushed(p_changes jsonb) returns jsonb language sql as $$
  select public.push_changes(p_changes);
$$;
-- The rejection a phone holds once it has pulled the place, as the pull renders it (`to_jsonb`), for
-- the caller's own place: a push that shares a rejected place counts only with it (file 4).
create function test.seen(p_id uuid) returns jsonb language sql as $$
  select jsonb_build_object('rejected_at', coalesce(
    (select to_jsonb(s.rejected_at) from public.dive_sites as s where s.id = p_id),
    (select to_jsonb(c.rejected_at) from public.dive_centers as c where c.id = p_id),
    'null'::jsonb));
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: pending wish stays pending
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000001'); s uuid := 'b3000000-0000-0000-0000-000000000001'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'a pending wish did not stay pending';
  assert (select approved_at is null and approved_via is null from public.dive_sites where id = s), 'a pending place was approved';
end $$;

\echo case: private wish stays private
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000002'); s uuid := 'b3000000-0000-0000-0000-000000000002'; begin
  insert into public.contributors (user_id, trust) values (u, 'always');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'private', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'private', 'a trusted diver''s private wish did not stay private';
  assert (select approved_at is null from public.dive_sites where id = s), 'a private place was approved';
end $$;

\echo 'case: an old build''s active is a share'
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000003'); begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place('b3000000-0000-0000-0000-000000000031', 'active', 45.1, 14.2),
    test.place('b3000000-0000-0000-0000-000000000032', 'published', 45.1, 14.2),
    test.place('b3000000-0000-0000-0000-000000000033', 'pending', 45.1, 14.2) - 'status')));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000031') = 'pending', 'an old build''s active did not go to review';
  assert (select status from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000032') = 'pending', 'a word the server does not know did not go to review';
  assert (select status from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000033') = 'pending', 'a place pushed with no status did not go to review';
  assert (select count(*) from public.dive_sites where created_by = u and approved_at is null) = 3, 'a share by an untrusted diver was approved';
end $$;

\echo case: trusted share is public
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000004'); s uuid := 'b3000000-0000-0000-0000-000000000004'; c uuid := 'c3000000-0000-0000-0000-000000000004'; answer jsonb; begin
  insert into public.contributors (user_id, trust) values (u, 'always');
  perform test.as_user(u);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2)),
    'dive_centers', jsonb_build_array(test.place(c, 'active', 45.1, 14.2))));
  perform test.as_owner();
  assert answer #>> '{changes,dive_sites,0,status}' = 'active', 'the push did not answer a trusted share as active';
  assert (select status = 'active' and approved_at is not null and approved_via = 'trusted' from public.dive_sites where id = s),
    'a trusted diver''s site is not public, approved as trusted';
  assert (select status = 'active' and approved_at is not null and approved_via = 'trusted' from public.dive_centers where id = c),
    'a trusted diver''s centre is not public, approved as trusted';
end $$;

\echo case: share without a position stays private
do $$ declare u uuid := 'a3000000-0000-0000-0000-000000000005'; t uuid := 'a3000000-0000-0000-0000-000000000004'; begin
  perform test.diver(u);
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place('b3000000-0000-0000-0000-000000000051', 'pending', null, null)),
    'dive_centers', jsonb_build_array(test.place('c3000000-0000-0000-0000-000000000051', 'active', 45.1, null))));
  perform test.as_user(t);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place('b3000000-0000-0000-0000-000000000052', 'active', null, null))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000051') = 'private', 'a shared site with no position is not private';
  assert (select status from public.dive_centers where id = 'c3000000-0000-0000-0000-000000000051') = 'private', 'a shared centre with half a position is not private';
  assert (select status = 'private' and approved_at is null from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000052'),
    'a trusted diver''s site with no position went public';
end $$;

\echo case: a rejected place shared again by a trusted diver goes to review
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000006'); s uuid := 'b3000000-0000-0000-0000-000000000006'; rejected timestamptz := now() - interval '1 day'; begin
  insert into public.contributors (user_id, trust) values (u, 'always');
  insert into public.dive_sites (id, name, location, created_by, status, rejected_at, rejection_note)
    values (s, 'Turned down', extensions.st_setsrid(extensions.st_makepoint(14.2, 45.1), 4326)::extensions.geography,
            u, 'private', rejected, 'Not a dive site');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2) || test.seen(s))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'a rejected place shared again by a trusted diver did not go to review';
  assert (select approved_at is null and rejected_at = rejected and rejection_note = 'Not a dive site' from public.dive_sites where id = s),
    'sharing a rejected place again lost its rejection or approved it';
end $$;

\echo case: a share from a phone that has not seen the rejection keeps the place private
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000061');
  s uuid := 'b3000000-0000-0000-0000-000000000061'; c uuid := 'c3000000-0000-0000-0000-000000000061'; answer jsonb; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.6, 14.6)),
                                         'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.6, 14.6))));
  perform test.as_owner();
  perform public.reject_place('site', s, 'Wrong lake');
  perform public.reject_place('centre', c, 'Closed');
  -- The phone renamed both offline, chips untouched: its rows still say `pending` and hold no rejection.
  perform test.as_user(u);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.6, 14.6) || '{"name": "Renamed offline", "rejected_at": null}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.6, 14.6) || '{"name": "Renamed offline"}')));
  perform test.as_owner();
  assert (select status = 'private' and rejected_at is not null and rejection_note = 'Wrong lake' and name = 'Renamed offline'
            from public.dive_sites where id = s), 'a stale share undid the rejection of a site, or the edit was lost';
  assert (select status = 'private' and rejected_at is not null and rejection_note = 'Closed' and name = 'Renamed offline'
            from public.dive_centers where id = c), 'a stale share undid the rejection of a centre, or the edit was lost';
  assert (select e ->> 'status' = 'private' and e ->> 'rejection_note' = 'Wrong lake'
            from jsonb_array_elements(answer #> '{changes,dive_sites}') as e where (e ->> 'id')::uuid = s),
    'the push''s answer does not tell the phone its site was rejected';
end $$;

\echo case: a rejected place shared again and taken back keeps its rejection, and trust does not skip it
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000063'); s uuid := 'b3000000-0000-0000-0000-000000000063'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.8, 14.8))));
  perform test.as_owner();
  perform public.reject_place('site', s, 'Wrong lake');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.8, 14.8) || test.seen(s))));
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'private', 45.8, 14.8) || test.seen(s))));
  perform test.as_owner();
  assert (select status = 'private' and rejected_at is not null and rejection_note = 'Wrong lake' from public.dive_sites where id = s),
    'taking back a rejected place shared again lost its rejection';
  -- Were it cleared, sharing, taking back and sharing again would let a trusted diver past a rejection.
  insert into public.contributors (user_id, trust) values (u, 'always');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.8, 14.8) || test.seen(s))));
  perform test.as_owner();
  assert (select status = 'pending' and approved_at is null from public.dive_sites where id = s),
    'a trusted diver got a rejected place past the review by taking it back first';
end $$;

\echo case: a share from a phone that has seen only an earlier rejection keeps the place private
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000062'); s uuid := 'b3000000-0000-0000-0000-000000000062';
  first jsonb; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.7, 14.7))));
  perform test.as_owner();
  perform public.reject_place('site', s, 'Where is the entry?');
  -- One transaction has one now(): the first rejection is backdated so the second differs from it.
  update public.dive_sites set rejected_at = now() - interval '1 day' where id = s;
  perform test.as_user(u);
  first := test.seen(s);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.7, 14.7) || first)));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'a share after seeing the rejection did not go to review';
  perform public.reject_place('site', s, 'Still no entry');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.7, 14.7) || first)));
  perform test.as_owner();
  assert (select status = 'private' and rejection_note = 'Still no entry' from public.dive_sites where id = s),
    'a share that had seen only the first rejection undid the second';
end $$;

\echo case: removing the position of a place in review makes it private
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000007'); s uuid := 'b3000000-0000-0000-0000-000000000007'; answer jsonb; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'the place did not start in review';
  perform test.as_user(u);
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', null, null))));
  perform test.as_owner();
  assert answer #>> '{changes,dive_sites,0,status}' = 'private', 'the push did not answer private for a place that lost its position';
  assert (select status from public.dive_sites where id = s) = 'private', 'a place in review that lost its position is not private';
end $$;

\echo 'case: a guest''s first push keeps private places private and shares a legacy active one'
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000008');
  legacy uuid := 'b3000000-0000-0000-0000-000000000081'; kept uuid := 'b3000000-0000-0000-0000-000000000082'; unpinned uuid := 'b3000000-0000-0000-0000-000000000083';
  answer jsonb; begin
  perform test.as_user(u);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(legacy, 'active', 45.1, 14.2), test.place(kept, 'private', 45.2, 14.3), test.place(unpinned, 'private', null, null)),
    'dives', jsonb_build_array(
      jsonb_build_object('id', 'd3000000-0000-0000-0000-000000000081', 'date', '2026-11-01', 'site_id', legacy),
      jsonb_build_object('id', 'd3000000-0000-0000-0000-000000000082', 'date', '2026-11-02', 'site_id', kept),
      jsonb_build_object('id', 'd3000000-0000-0000-0000-000000000083', 'date', '2026-11-03', 'site_id', unpinned))));
  perform test.as_owner();
  assert jsonb_array_length(answer #> '{changes,dive_sites}') = 3 and jsonb_array_length(answer #> '{changes,dives}') = 3, 'the first push did not take every row';
  assert (select status from public.dive_sites where id = legacy) = 'pending', 'the legacy active place did not go to review';
  assert (select status from public.dive_sites where id = kept) = 'private', 'a private place with a position was shared';
  assert (select status from public.dive_sites where id = unpinned) = 'private', 'a private place without a position was shared';
  assert (select count(*) from public.dives as d where d.user_id = u and d.site_id = case d.id
            when 'd3000000-0000-0000-0000-000000000081' then legacy
            when 'd3000000-0000-0000-0000-000000000082' then kept
            when 'd3000000-0000-0000-0000-000000000083' then unpinned end) = 3, 'a dive lost its site';
end $$;

\echo 'case: the owner''s insert passes through'
do $$ declare s uuid := 'b3000000-0000-0000-0000-000000000009'; begin
  insert into public.dive_sites (id, name, status) values (s, 'Imported', 'active');
  assert (select status = 'active' and approved_at is null from public.dive_sites where id = s), 'the owner''s insert did not keep its status';
  update public.dive_sites set status = 'hidden', approved_at = now(), approved_via = 'review' where id = s;
  assert (select status = 'hidden' and approved_via = 'review' from public.dive_sites where id = s), 'the owner''s update did not pass through';
end $$;

\echo 'case: a client keeps a public place''s status and cannot write a review column (the trigger alone)'
-- A copy of the table without RLS, so the trigger is tested apart from the policies that guard the
-- same rows first (Task 4) and the push that never sends them (Task 6).
create table test.place_probe (like public.dive_sites including defaults);
create trigger place_probe_review_status before insert or update on test.place_probe
  for each row execute function public.place_review_status();
grant all on test.place_probe to authenticated;
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000010'); here extensions.geography := extensions.st_setsrid(extensions.st_makepoint(14.2, 45.1), 4326)::extensions.geography; begin
  insert into test.place_probe (id, created_by, location, status, approved_at, approved_via) values
    ('b3000000-0000-0000-0000-000000000101', u, here, 'active', now(), 'review'),
    ('b3000000-0000-0000-0000-000000000102', u, here, 'merged', null, null),
    ('b3000000-0000-0000-0000-000000000103', u, here, 'hidden', null, null);
  insert into test.place_probe (id, created_by, location, status, rejected_at, rejection_note) values
    ('b3000000-0000-0000-0000-000000000104', u, here, 'private', now(), 'No');
  perform test.as_user(u);
  update test.place_probe set status = 'private', approved_at = null, approved_via = null;
  update test.place_probe set rejected_at = null, rejection_note = null where id = 'b3000000-0000-0000-0000-000000000104';
  insert into test.place_probe (id, created_by, location, status, approved_at, approved_via, rejected_at, rejection_note) values
    ('b3000000-0000-0000-0000-000000000105', u, here, 'active', now(), 'review', now(), 'forged');
  perform test.as_owner();
  assert (select status = 'active' and approved_via = 'review' and approved_at is not null from test.place_probe where id = 'b3000000-0000-0000-0000-000000000101'),
    'a client changed a public place''s status or its approval';
  assert (select status from test.place_probe where id = 'b3000000-0000-0000-0000-000000000102') = 'merged', 'a client changed a merged place''s status';
  assert (select status from test.place_probe where id = 'b3000000-0000-0000-0000-000000000103') = 'hidden', 'a client changed a hidden place''s status';
  assert (select status = 'private' and rejected_at is not null and rejection_note = 'No' from test.place_probe where id = 'b3000000-0000-0000-0000-000000000104'),
    'a client cleared a rejection';
  assert (select status = 'pending' and approved_at is null and approved_via is null and rejected_at is null and rejection_note is null
            from test.place_probe where id = 'b3000000-0000-0000-0000-000000000105'),
    'a client''s insert kept the review columns it named';
end $$;
drop table test.place_probe;

\echo 'case: trust counts approvals through review on both tables, and the admin''s word overrides it'
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000011'); v uuid := test.diver('a3000000-0000-0000-0000-000000000012'); begin
  insert into public.dive_sites (name, created_by, status, approved_at, approved_via) values
    ('one', u, 'active', now(), 'review'), ('two', u, 'merged', now(), 'review'),
    ('three', v, 'active', now(), 'review'), ('four', v, 'active', now(), 'trusted'),
    ('five', v, 'active', now(), 'import'), ('six', v, 'pending', null, 'review');
  assert not public.is_trusted(u), 'two approvals made a diver trusted';
  insert into public.dive_centers (name, created_by, status, approved_at, approved_via) values ('seven', u, 'active', now(), 'review');
  assert public.is_trusted(u), 'the third approval, a centre''s, did not make a diver trusted';
  assert not public.is_trusted(v), 'an approval that was not a review counted';
  insert into public.review_settings (trusted_after_approvals) values (1);
  assert public.is_trusted(v), 'review_settings did not lower the count';
  delete from public.review_settings;
  insert into public.contributors (user_id, trust) values (u, 'never'), (v, 'always');
  assert not public.is_trusted(u), 'trust ''never'' did not override the count';
  assert public.is_trusted(v), 'trust ''always'' did not override the count';
  update public.contributors set trust = null where user_id = u;
  assert public.is_trusted(u), 'a null trust did not fall back to the count';
end $$;

\echo case: my_standing tells the caller whether they are trusted and (#57) suspended (and, since #147, who they are, and since #43 what they share), and nothing else
do $$ declare answer jsonb; begin
  perform test.as_user('a3000000-0000-0000-0000-000000000004');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": true, "suspended": false}'::jsonb, format('a trusted diver''s standing reads %s', answer);
  perform test.as_user('a3000000-0000-0000-0000-000000000001');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": false, "suspended": false}'::jsonb, format('an untrusted diver''s standing reads %s', answer);
end $$;

\echo case: the review tables and the trust functions are closed to clients
do $$ declare t text; r text; begin
  foreach t in array array['public.contributors', 'public.review_settings'] loop
    assert (select relrowsecurity from pg_class where oid = t::regclass), format('%s has no row-level security', t);
    foreach r in array array['anon', 'authenticated'] loop
      assert not has_table_privilege(r, t, 'select,insert,update,delete,truncate,references,trigger'), format('%s holds a privilege on %s', r, t);
    end loop;
  end loop;
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_function_privilege(r, 'public.is_trusted(uuid)', 'execute'), format('%s may run is_trusted', r);
    assert not has_function_privilege(r, 'public.place_review_status()', 'execute'), format('%s may run place_review_status', r);
  end loop;
  assert not has_function_privilege('anon', 'public.caller_is_trusted()', 'execute'), 'anon may run caller_is_trusted';
  assert not has_function_privilege('anon', 'public.my_standing()', 'execute'), 'anon may run my_standing';
  assert has_function_privilege('authenticated', 'public.caller_is_trusted()', 'execute'), 'authenticated may not run caller_is_trusted';
  assert has_function_privilege('authenticated', 'public.my_standing()', 'execute'), 'authenticated may not run my_standing';
end $$;

-- A pushed tombstone (`deleted_at` set) is never a share: a held place keeps its status, a new one
-- is `private`, and neither is approved.
\echo 'case: a trusted creator''s tombstone of a place in review keeps it in review, unapproved'
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000013'); s uuid := 'b3000000-0000-0000-0000-000000000131'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'the place did not start in review';
  insert into public.contributors (user_id, trust) values (u, 'always');
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.1, 14.2) || jsonb_build_object('deleted_at', now()))));
  perform test.as_owner();
  assert (select deleted_at is not null from public.dive_sites where id = s), 'the tombstone was not stored';
  assert (select status = 'pending' and approved_at is null and approved_via is null from public.dive_sites where id = s),
    'a trusted creator''s tombstone of a place in review was shared or approved';
end $$;

\echo case: a place made and deleted before its first push stays private
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000014'); t uuid := 'a3000000-0000-0000-0000-000000000004'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place('b3000000-0000-0000-0000-000000000141', 'pending', 45.1, 14.2) || jsonb_build_object('deleted_at', now())),
    'dive_centers', jsonb_build_array(test.place('c3000000-0000-0000-0000-000000000141', 'active', 45.1, 14.2) || jsonb_build_object('deleted_at', now()))));
  perform test.as_user(t);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place('b3000000-0000-0000-0000-000000000142', 'active', 45.1, 14.2) || jsonb_build_object('deleted_at', now()))));
  perform test.as_owner();
  assert (select status = 'private' and approved_at is null from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000141'),
    'a site made and deleted offline went to review';
  assert (select status = 'private' and approved_at is null from public.dive_centers where id = 'c3000000-0000-0000-0000-000000000141'),
    'a centre made and deleted offline went to review';
  assert (select status = 'private' and approved_at is null and approved_via is null from public.dive_sites where id = 'b3000000-0000-0000-0000-000000000142'),
    'a trusted diver''s place made and deleted offline went public';
end $$;

\echo case: a tombstone of a place in review keeps its status whatever it carries
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000015'); s uuid := 'b3000000-0000-0000-0000-000000000151'; answer jsonb; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2))));
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'private', 45.1, 14.2) || jsonb_build_object('deleted_at', now()))));
  perform test.as_owner();
  assert answer #>> '{changes,dive_sites,0,status}' = 'pending', 'the push did not answer the held status for a tombstone';
  assert (select status = 'pending' and deleted_at is not null from public.dive_sites where id = s),
    'a tombstone carrying private changed a place in review';
end $$;

\echo case: a tombstone of a private place stays private whatever it carries
do $$ declare u uuid := test.diver('a3000000-0000-0000-0000-000000000016'); s uuid := 'b3000000-0000-0000-0000-000000000161'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'private', 45.1, 14.2))));
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.1, 14.2) || jsonb_build_object('deleted_at', now()))));
  perform test.as_owner();
  assert (select status = 'private' and deleted_at is not null from public.dive_sites where id = s),
    'a tombstone carrying a share put a private place in review';
end $$;

-- ─── Task 4: who sees a place ─────────────────────────────────────────────────────────────
-- One diver (A) holds a place in every state; another diver (B) and a guest look. A pushes a site
-- and a centre in review and a site and a centre kept private; the owner writes the rest (a
-- rejected site, public, merged, hidden and deleted ones) as the admin or the import would,
-- approved as `import`, so A's count of approvals through review stays at nought and A's pushes
-- stay untrusted. `test.ids` reads the ids out of an RPC's array of rows.
create function test.ids(p_rows jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e->>'id')::uuid), '{}') from jsonb_array_elements(p_rows) as e;
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo 'case: task 4 setup: one diver''s places in every state'
do $$ declare a uuid := test.diver('a4000000-0000-0000-0000-000000000001'); answer jsonb; begin
  perform test.diver('a4000000-0000-0000-0000-000000000002');
  perform test.as_user(a);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(
      test.place('b4000000-0000-0000-0000-000000000001', 'pending', 45.1, 14.2) || '{"name": "Zmajevo Oko"}',
      test.place('b4000000-0000-0000-0000-000000000002', 'private', 45.2, 14.3) || '{"name": "Tiha Uvala"}'),
    'dive_centers', jsonb_build_array(
      test.place('c4000000-0000-0000-0000-000000000001', 'pending', 45.1, 14.2) || '{"name": "Zmajevo Diving"}',
      test.place('c4000000-0000-0000-0000-000000000002', 'private', 45.2, 14.3) || '{"name": "Tiha Diving"}')));
  perform test.as_owner();
  assert answer #>> '{changes,dive_sites,0,status}' = 'pending' and answer #>> '{changes,dive_sites,1,status}' = 'private'
     and answer #>> '{changes,dive_centers,0,status}' = 'pending' and answer #>> '{changes,dive_centers,1,status}' = 'private',
    format('the setup push did not store one place in review and one private of each kind: %s', answer);
  insert into public.dive_sites (id, name, created_by, status, rejected_at, rejection_note) values
    ('b4000000-0000-0000-0000-000000000003', 'Crna Stijena', a, 'private', now(), 'Not a dive site');
  insert into public.dive_sites (id, name, created_by, status, approved_at, approved_via, merged_into, deleted_at) values
    ('b4000000-0000-0000-0000-000000000004', 'Plava Spilja', a, 'active', now(), 'import', null, null),
    ('b4000000-0000-0000-0000-000000000005', 'Plava Spilja Sjever', a, 'merged', now(), 'import', 'b4000000-0000-0000-0000-000000000004', null),
    ('b4000000-0000-0000-0000-000000000006', 'Plava Spilja Jug', a, 'hidden', now(), 'import', null, null),
    ('b4000000-0000-0000-0000-000000000007', 'Plava Spilja Zapad', a, 'hidden', null, null, null, null),
    ('b4000000-0000-0000-0000-000000000008', 'Plava Spilja Istok', a, 'active', now(), 'import', null, now());
  insert into public.dive_centers (id, name, created_by, status, approved_at, approved_via) values
    ('c4000000-0000-0000-0000-000000000004', 'Plava Ronjenje', a, 'active', now(), 'import');
end $$;

\echo case: another diver cannot see a place in review or a private one
do $$ begin
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  assert (select count(*) from public.dive_sites where id in ('b4000000-0000-0000-0000-000000000001',
            'b4000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000003')) = 0,
    'another diver sees a site in review, kept private or rejected';
  assert (select count(*) from public.dive_centers where id in ('c4000000-0000-0000-0000-000000000001',
            'c4000000-0000-0000-0000-000000000002')) = 0,
    'another diver sees a centre in review or kept private';
  assert (select count(*) from public.dive_sites where id = 'b4000000-0000-0000-0000-000000000004') = 1
     and (select count(*) from public.dive_centers where id = 'c4000000-0000-0000-0000-000000000004') = 1,
    'another diver does not see a public place';
  perform test.as_owner();
end $$;

\echo case: a guest cannot see one
do $$ begin
  perform test.as_guest();
  assert (select count(*) from public.dive_sites where approved_at is null) = 0, 'a guest sees a site that is not public';
  assert (select count(*) from public.dive_centers where approved_at is null) = 0, 'a guest sees a centre that is not public';
  assert (select count(*) from public.dive_sites where id = 'b4000000-0000-0000-0000-000000000004') = 1
     and (select count(*) from public.dive_centers where id = 'c4000000-0000-0000-0000-000000000004') = 1,
    'a guest does not see a public place';
  perform test.as_owner();
end $$;

\echo case: its creator can
do $$ begin
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  assert (select count(*) from public.dive_sites where id in ('b4000000-0000-0000-0000-000000000001',
            'b4000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000003')) = 3,
    'the creator does not see their site in review, kept private or rejected';
  assert (select count(*) from public.dive_centers where id in ('c4000000-0000-0000-0000-000000000001',
            'c4000000-0000-0000-0000-000000000002')) = 2,
    'the creator does not see their centre in review or kept private';
  perform test.as_owner();
end $$;

\echo case: another diver cannot update it
do $$ declare n integer; m integer; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  update public.dive_sites set name = 'Taken' where id in ('b4000000-0000-0000-0000-000000000001',
    'b4000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000003');
  get diagnostics n = row_count;
  update public.dive_centers set name = 'Taken' where id in ('c4000000-0000-0000-0000-000000000001',
    'c4000000-0000-0000-0000-000000000002');
  get diagnostics m = row_count;
  perform test.as_owner();
  assert n = 0, format('another diver updated %s of the creator''s sites', n);
  assert m = 0, format('another diver updated %s of the creator''s centres', m);
  assert (select count(*) from public.dive_sites where name = 'Taken') + (select count(*) from public.dive_centers where name = 'Taken') = 0,
    'another diver''s update reached a place';
end $$;

\echo case: the creator cannot update a public place
do $$ declare n integer; m integer; mine integer; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  update public.dive_sites set description = 'Renamed' where id in ('b4000000-0000-0000-0000-000000000004',
    'b4000000-0000-0000-0000-000000000005', 'b4000000-0000-0000-0000-000000000006',
    'b4000000-0000-0000-0000-000000000007', 'b4000000-0000-0000-0000-000000000008');
  get diagnostics n = row_count;
  update public.dive_centers set description = 'Renamed' where id = 'c4000000-0000-0000-0000-000000000004';
  get diagnostics m = row_count;
  -- …and still may update the ones that are not public, which the push's upsert relies on.
  update public.dive_sites set description = 'Edited' where id in ('b4000000-0000-0000-0000-000000000001',
    'b4000000-0000-0000-0000-000000000002', 'b4000000-0000-0000-0000-000000000003');
  get diagnostics mine = row_count;
  perform test.as_owner();
  assert n = 0, format('the creator updated %s of their public, merged or hidden sites', n);
  assert m = 0, 'the creator updated their public centre';
  assert mine = 3, format('the creator updated %s of their three sites in review or private, not all three', mine);
end $$;

\echo case: search_sites and similar_sites find a pending place for its creator only
do $$ declare found uuid[]; twins uuid[]; kept uuid[]; public_found uuid[]; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  found := test.ids(public.search_sites(p_query => 'Zmajevo Oko'));
  twins := test.ids(public.similar_sites(p_name => 'Zmajevo Oko'));
  kept := test.ids(public.search_sites(p_query => 'Tiha Uvala'));
  public_found := test.ids(public.search_sites(p_query => 'Plava Spilja'));
  perform test.as_owner();
  assert 'b4000000-0000-0000-0000-000000000001' = any (found), 'search_sites does not find the creator''s place in review';
  assert 'b4000000-0000-0000-0000-000000000001' = any (twins), 'similar_sites does not find the creator''s place in review';
  assert 'b4000000-0000-0000-0000-000000000002' = any (kept), 'search_sites does not find the creator''s private place';
  assert not public_found && array['b4000000-0000-0000-0000-000000000005', 'b4000000-0000-0000-0000-000000000006',
           'b4000000-0000-0000-0000-000000000007', 'b4000000-0000-0000-0000-000000000008']::uuid[],
    format('search_sites offers its creator a merged, hidden or deleted place: %s', public_found);

  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  found := test.ids(public.search_sites(p_query => 'Zmajevo Oko'));
  twins := test.ids(public.similar_sites(p_name => 'Zmajevo Oko'));
  kept := test.ids(public.search_sites(p_query => 'Tiha Uvala'));
  public_found := test.ids(public.search_sites(p_query => 'Plava Spilja'));
  perform test.as_owner();
  assert not 'b4000000-0000-0000-0000-000000000001' = any (found), 'search_sites finds another diver''s place in review';
  assert not 'b4000000-0000-0000-0000-000000000001' = any (twins), 'similar_sites finds another diver''s place in review';
  assert not 'b4000000-0000-0000-0000-000000000002' = any (kept), 'search_sites finds another diver''s private place';
  assert 'b4000000-0000-0000-0000-000000000004' = any (public_found), 'search_sites does not find a public place for another diver';

  perform test.as_guest();
  found := test.ids(public.search_sites(p_query => 'Zmajevo Oko'));
  twins := test.ids(public.similar_sites(p_name => 'Zmajevo Oko'));
  perform test.as_owner();
  assert not 'b4000000-0000-0000-0000-000000000001' = any (found || twins), 'a guest''s search finds a place in review';
end $$;

\echo case: search_centers finds a pending centre for its creator only
do $$ declare mine uuid[]; theirs uuid[]; guest uuid[]; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  mine := test.ids(public.search_centers(p_query => 'Zmajevo Diving'));
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  theirs := test.ids(public.search_centers(p_query => 'Zmajevo Diving'));
  perform test.as_guest();
  guest := test.ids(public.search_centers(p_query => 'Zmajevo Diving'));
  perform test.as_owner();
  assert 'c4000000-0000-0000-0000-000000000001' = any (mine), 'search_centers does not find the creator''s centre in review';
  assert not 'c4000000-0000-0000-0000-000000000001' = any (theirs || guest), 'search_centers finds another diver''s centre in review';
end $$;

\echo 'case: site_details returns nothing for someone else''s place in review'
do $$ begin
  insert into public.dive_site_details (site_id, research_version) values
    ('b4000000-0000-0000-0000-000000000001', 1),
    ('b4000000-0000-0000-0000-000000000002', 2),
    ('b4000000-0000-0000-0000-000000000004', 4);
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  assert public.site_details('b4000000-0000-0000-0000-000000000001') is null, 'another diver reads the details of a place in review';
  assert public.site_details('b4000000-0000-0000-0000-000000000002') is null, 'another diver reads the details of a private place';
  assert public.site_details('b4000000-0000-0000-0000-000000000004') is not null, 'another diver cannot read a public place''s details';
  perform test.as_guest();
  assert public.site_details('b4000000-0000-0000-0000-000000000001') is null, 'a guest reads the details of a place in review';
  assert public.site_details('b4000000-0000-0000-0000-000000000004') is not null, 'a guest cannot read a public place''s details';
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  assert public.site_details('b4000000-0000-0000-0000-000000000001') ->> 'research_version' = '1',
    'the creator cannot read the details of their place in review';
  assert public.site_details('b4000000-0000-0000-0000-000000000002') is not null, 'the creator cannot read the details of their private place';
  perform test.as_owner();
end $$;

\echo case: pull_changes and pull_catalogue leave it out
do $$ declare
  hidden_sites uuid[] := array['b4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000002',
                               'b4000000-0000-0000-0000-000000000003'];
  hidden_centres uuid[] := array['c4000000-0000-0000-0000-000000000001', 'c4000000-0000-0000-0000-000000000002'];
  theirs jsonb; guest jsonb; mine jsonb; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  theirs := public.pull_changes();
  perform test.as_guest();
  guest := public.pull_catalogue();
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  mine := public.pull_changes();
  perform test.as_owner();
  assert not test.ids(theirs #> '{changes,dive_sites}') && hidden_sites, 'another diver''s pull_changes brings a site in review or private';
  assert not test.ids(theirs #> '{changes,dive_centers}') && hidden_centres, 'another diver''s pull_changes brings a centre in review or private';
  assert not test.ids(guest #> '{changes,dive_sites}') && hidden_sites, 'pull_catalogue brings a guest a site in review or private';
  assert not test.ids(guest #> '{changes,dive_centers}') && hidden_centres, 'pull_catalogue brings a guest a centre in review or private';
  assert test.ids(theirs #> '{changes,dive_sites}') @> array['b4000000-0000-0000-0000-000000000004']::uuid[]
     and test.ids(guest #> '{changes,dive_sites}') @> array['b4000000-0000-0000-0000-000000000004']::uuid[],
    'a public site did not come down';
  assert test.ids(mine #> '{changes,dive_sites}') @> hidden_sites and test.ids(mine #> '{changes,dive_centers}') @> hidden_centres,
    'the creator''s pull_changes does not bring their own places';
end $$;

\echo case: pull_changes in pages of one brings what one page does, for another diver and for a guest
do $$ declare whole jsonb; page jsonb; paged uuid[] := '{}'; next text; pages integer := 0; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  whole := public.pull_changes();
  loop
    page := public.pull_changes(null, 1, next);
    paged := paged || test.ids(page #> '{changes,dive_sites}') || test.ids(page #> '{changes,dive_centers}');
    next := page ->> 'next';
    pages := pages + 1;
    exit when next is null or pages > 500;
  end loop;
  perform test.as_owner();
  assert (select array_agg(x order by x) from unnest(paged) as x)
       = (select array_agg(x order by x) from unnest(test.ids(whole #> '{changes,dive_sites}') || test.ids(whole #> '{changes,dive_centers}')) as x),
    'another diver''s pull in pages of one brings different places than one page';
  paged := '{}'; next := null; pages := 0;
  perform test.as_guest();
  whole := public.pull_catalogue();
  loop
    page := public.pull_catalogue(null, 1, next);
    paged := paged || test.ids(page #> '{changes,dive_sites}') || test.ids(page #> '{changes,dive_centers}');
    next := page ->> 'next';
    pages := pages + 1;
    exit when next is null or pages > 500;
  end loop;
  perform test.as_owner();
  assert (select array_agg(x order by x) from unnest(paged) as x)
       = (select array_agg(x order by x) from unnest(test.ids(whole #> '{changes,dive_sites}') || test.ids(whole #> '{changes,dive_centers}')) as x),
    'a guest''s download in pages of one brings different places than one page';
end $$;

\echo case: a merged or hidden place that was public still reaches everyone
do $$ declare
  was_public uuid[] := array['b4000000-0000-0000-0000-000000000005', 'b4000000-0000-0000-0000-000000000006',
                             'b4000000-0000-0000-0000-000000000008'];
  never uuid := 'b4000000-0000-0000-0000-000000000007';
  seen integer; theirs jsonb; guest jsonb; mine jsonb; begin
  perform test.as_user('a4000000-0000-0000-0000-000000000002');
  seen := (select count(*) from public.dive_sites where id = any (was_public));
  theirs := public.pull_changes();
  perform test.as_guest();
  guest := public.pull_catalogue();
  perform test.as_user('a4000000-0000-0000-0000-000000000001');
  mine := public.pull_changes();
  perform test.as_owner();
  assert seen = 3, format('another diver sees %s of a merged, a hidden and a deleted place that were public', seen);
  assert test.ids(theirs #> '{changes,dive_sites}') @> was_public, 'another diver''s pull leaves out a merged, hidden or deleted place that was public';
  assert test.ids(guest #> '{changes,dive_sites}') @> was_public, 'a guest''s download leaves out a merged, hidden or deleted place that was public';
  assert not never = any (test.ids(theirs #> '{changes,dive_sites}') || test.ids(guest #> '{changes,dive_sites}')),
    'a hidden place that was never public reached someone other than its creator';
  assert never = any (test.ids(mine #> '{changes,dive_sites}')), 'a hidden place that was never public did not reach its creator';
end $$;

\echo case: setup for site suggestions
do $$ declare a uuid := test.diver('a6000000-0000-0000-0000-000000000002'); begin
  insert into public.dive_sites (id, name, created_by, status, approved_at, approved_via, merged_into) values
    ('d5000000-0000-0000-0000-000000000001', 'Public site', a, 'active', now(), 'import', null),
    ('d5000000-0000-0000-0000-000000000002', 'Merged site', a, 'merged', now(), 'import', 'd5000000-0000-0000-0000-000000000001'),
    ('d5000000-0000-0000-0000-000000000003', 'Pending site', a, 'pending', null, null, null),
    ('d5000000-0000-0000-0000-000000000004', 'Hidden site', a, 'hidden', now(), 'import', null);
  perform test.diver('a6000000-0000-0000-0000-000000000001');
end $$;

\echo case: a site suggestion sent twice with one id is filed once
do $$ declare r1 jsonb; r2 jsonb; n integer; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  r1 := public.suggest_site_edit('d5100000-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-000000000001', '{"name": "Better"}', 'note');
  r2 := public.suggest_site_edit('d5100000-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-000000000001', '{"name": "Better"}', 'note');
  n := (select count(*) from public.site_edits where site_id = 'd5000000-0000-0000-0000-000000000001');
  perform test.as_owner();
  assert r1 = r2 and r1 ->> 'id' = 'd5100000-0000-0000-0000-000000000001', 'the answer is not the id the phone sent';
  assert n = 1, format('a suggestion sent twice was filed %s times', n);
end $$;

\echo case: a site suggestion on a merged place lands on the survivor
do $$ declare t uuid; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  perform public.suggest_site_edit('d5100000-0000-0000-0000-000000000002', 'd5000000-0000-0000-0000-000000000002', '{}', 'late');
  perform test.as_owner();
  t := (select site_id from public.site_edits where id = 'd5100000-0000-0000-0000-000000000002');
  assert t = 'd5000000-0000-0000-0000-000000000001', 'a suggestion on a merged place did not land on the survivor';
end $$;

\echo case: a hidden or never-public site refuses with 23503
do $$ declare c text; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  foreach c in array array['d5000000-0000-0000-0000-000000000003', 'd5000000-0000-0000-0000-000000000004', 'd5999999-0000-0000-0000-000000000009'] loop
    begin
      perform public.suggest_site_edit(gen_random_uuid(), c::uuid, '{}', 'x');
      perform test.as_owner();
      assert false, format('a suggestion on %s was accepted', c);
    exception when sqlstate '23503' then null;
    end;
  end loop;
  perform test.as_owner();
end $$;

\echo case: a null latitude on a site suggestion refuses with 22023
do $$ begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  begin
    perform public.suggest_site_edit(gen_random_uuid(), 'd5000000-0000-0000-0000-000000000001', '{"latitude": null, "longitude": 1}', null);
    perform test.as_owner();
    assert false, 'a null latitude was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: an unknown field on a site suggestion refuses with 42703
do $$ begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  begin
    perform public.suggest_site_edit(gen_random_uuid(), 'd5000000-0000-0000-0000-000000000001', '{"status": 1}', null);
    perform test.as_owner();
    assert false, 'an unknown field was accepted';
  exception when sqlstate '42703' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: a guest cannot suggest a site edit
do $$ begin
  perform test.as_guest();
  begin
    perform public.suggest_site_edit(gen_random_uuid(), 'd5000000-0000-0000-0000-000000000001', '{}', 'x');
    perform test.as_owner();
    assert false, 'a guest filed a suggestion';
  exception when sqlstate '42501' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: another diver cannot read my site suggestion
do $$ declare mine integer; theirs integer; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000001');
  mine := (select count(*) from public.site_edits);
  perform test.as_user('a6000000-0000-0000-0000-000000000002');
  theirs := (select count(*) from public.site_edits);
  perform test.as_owner();
  assert mine = 2, format('the author sees %s of their two suggestions', mine);
  assert theirs = 0, format('another diver reads %s suggestions', theirs);
end $$;

\echo case: setup for centre suggestions
do $$ declare a uuid := test.diver('a6000000-0000-0000-0000-000000000004'); begin
  insert into public.dive_centers (id, name, created_by, status, approved_at, approved_via, merged_into) values
    ('d6000000-0000-0000-0000-000000000001', 'Public centre', a, 'active', now(), 'import', null),
    ('d6000000-0000-0000-0000-000000000002', 'Merged centre', a, 'merged', now(), 'import', 'd6000000-0000-0000-0000-000000000001'),
    ('d6000000-0000-0000-0000-000000000003', 'Pending centre', a, 'pending', null, null, null),
    ('d6000000-0000-0000-0000-000000000004', 'Hidden centre', a, 'hidden', now(), 'import', null);
  perform test.diver('a6000000-0000-0000-0000-000000000003');
end $$;

\echo case: a centre suggestion sent twice with one id is filed once
do $$ declare r1 jsonb; r2 jsonb; n integer; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  r1 := public.suggest_center_edit('d6100000-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-000000000001', '{"name": "Better"}', 'note');
  r2 := public.suggest_center_edit('d6100000-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-000000000001', '{"name": "Better"}', 'note');
  n := (select count(*) from public.center_edits where center_id = 'd6000000-0000-0000-0000-000000000001');
  perform test.as_owner();
  assert r1 = r2 and r1 ->> 'id' = 'd6100000-0000-0000-0000-000000000001', 'the answer is not the id the phone sent';
  assert n = 1, format('a suggestion sent twice was filed %s times', n);
end $$;

\echo case: a centre suggestion on a merged place lands on the survivor
do $$ declare t uuid; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  perform public.suggest_center_edit('d6100000-0000-0000-0000-000000000002', 'd6000000-0000-0000-0000-000000000002', '{}', 'late');
  perform test.as_owner();
  t := (select center_id from public.center_edits where id = 'd6100000-0000-0000-0000-000000000002');
  assert t = 'd6000000-0000-0000-0000-000000000001', 'a suggestion on a merged place did not land on the survivor';
end $$;

\echo case: a hidden or never-public centre refuses with 23503
do $$ declare c text; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  foreach c in array array['d6000000-0000-0000-0000-000000000003', 'd6000000-0000-0000-0000-000000000004', 'd6999999-0000-0000-0000-000000000009'] loop
    begin
      perform public.suggest_center_edit(gen_random_uuid(), c::uuid, '{}', 'x');
      perform test.as_owner();
      assert false, format('a suggestion on %s was accepted', c);
    exception when sqlstate '23503' then null;
    end;
  end loop;
  perform test.as_owner();
end $$;

\echo case: a null latitude on a centre suggestion refuses with 22023
do $$ begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  begin
    perform public.suggest_center_edit(gen_random_uuid(), 'd6000000-0000-0000-0000-000000000001', '{"latitude": null, "longitude": 1}', null);
    perform test.as_owner();
    assert false, 'a null latitude was accepted';
  exception when sqlstate '22023' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: an unknown field on a centre suggestion refuses with 42703
do $$ begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  begin
    perform public.suggest_center_edit(gen_random_uuid(), 'd6000000-0000-0000-0000-000000000001', '{"status": 1}', null);
    perform test.as_owner();
    assert false, 'an unknown field was accepted';
  exception when sqlstate '42703' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: a guest cannot suggest a centre edit
do $$ begin
  perform test.as_guest();
  begin
    perform public.suggest_center_edit(gen_random_uuid(), 'd6000000-0000-0000-0000-000000000001', '{}', 'x');
    perform test.as_owner();
    assert false, 'a guest filed a suggestion';
  exception when sqlstate '42501' then null;
  end;
  perform test.as_owner();
end $$;

\echo case: another diver cannot read my centre suggestion
do $$ declare mine integer; theirs integer; begin
  perform test.as_user('a6000000-0000-0000-0000-000000000003');
  mine := (select count(*) from public.center_edits);
  perform test.as_user('a6000000-0000-0000-0000-000000000004');
  theirs := (select count(*) from public.center_edits);
  perform test.as_owner();
  assert mine = 2, format('the author sees %s of their two suggestions', mine);
  assert theirs = 0, format('another diver reads %s suggestions', theirs);
end $$;

\echo case: suggestible_fields names the allow-lists and refuses an unknown kind
do $$ begin
  assert cardinality(public.suggestible_fields('site')) = 15, 'the site list is not 15 keys';
  assert public.suggestible_fields('centre') = array['name', 'country', 'latitude', 'longitude', 'website', 'address',
    'phone', 'email', 'opening_hours', 'services', 'agencies', 'description'], 'the centre list differs from the spec';
  begin
    perform public.suggestible_fields('dive');
    assert false, 'an unknown kind was accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;

-- ─── Task 6: a push never fails on a place it may not change ─────────────────────────────
-- Diver E1 holds a place in review that the owner then approves, a private place and a private
-- centre; the owner adds a public site and a public centre of E1's as the import would. E2 pushes
-- edits of them. `test.late_edits` reads the late edits filed on one place, as the owner.
create function test.late_edits(p_place uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('fields', e.fields, 'note', e.note, 'by', e.suggested_by, 'status', e.status)
                            order by e.created_at), '[]'::jsonb)
    from (select site_id as place, fields, note, suggested_by, status, origin, created_at from public.site_edits
          union all
          select center_id, fields, note, suggested_by, status, origin, created_at from public.center_edits) as e
   where e.place = p_place and e.origin = 'late edit';
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: task 6 setup: an approved place, a private one, and public ones of the import
do $$ declare e1 uuid := test.diver('e6000000-0000-0000-0000-000000000001'); begin
  perform test.diver('e6000000-0000-0000-0000-000000000002');
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(
      test.place('e6100000-0000-0000-0000-000000000001', 'pending', 45.1, 14.2) || '{"name": "Vela Draga", "description": "A drop-off"}',
      test.place('e6100000-0000-0000-0000-000000000002', 'private', 45.2, 14.3) || '{"name": "Mala Draga"}'),
    'dive_centers', jsonb_build_array(
      test.place('e6200000-0000-0000-0000-000000000002', 'private', 45.2, 14.3) || '{"name": "Mala Diving"}')));
  perform test.as_owner();
  update public.dive_sites set status = 'active', approved_at = now(), approved_via = 'review'
   where id = 'e6100000-0000-0000-0000-000000000001';
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    ('e6100000-0000-0000-0000-000000000003', 'Plava Grota',
     extensions.st_setsrid(extensions.st_makepoint(14.4, 45.4), 4326)::extensions.geography, e1, 'active', now(), 'import'),
    ('e6100000-0000-0000-0000-000000000004', 'Siva Grota',
     extensions.st_setsrid(extensions.st_makepoint(14.5, 45.5), 4326)::extensions.geography, e1, 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    ('e6200000-0000-0000-0000-000000000001', 'Plava Diving',
     extensions.st_setsrid(extensions.st_makepoint(14.4, 45.4), 4326)::extensions.geography, e1, 'active', now(), 'import');
  assert (select count(*) from public.dive_sites where id::text like 'e61%' and approved_at is not null) = 3,
    'the setup did not make three public sites';
end $$;

\echo case: a late edit of an approved place files a late edit suggestion with only the changed fields and the push answers the held row
do $$ declare s uuid := 'e6100000-0000-0000-0000-000000000001'; c uuid := 'e6200000-0000-0000-0000-000000000001';
  before timestamptz; answer jsonb; begin
  before := (select updated_at from public.dive_sites where id = s);
  perform test.as_user('e6000000-0000-0000-0000-000000000001');
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2) || '{"name": "Vela Draga Jug", "description": "A wall"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'active', 45.4, 14.4) || '{"name": "Plava Diving", "phone": "+385 1"}')));
  perform test.as_owner();
  assert test.late_edits(s) = jsonb_build_array(jsonb_build_object(
      'fields', '{"name": "Vela Draga Jug", "description": "A wall"}'::jsonb, 'note', null,
      'by', 'e6000000-0000-0000-0000-000000000001', 'status', 'open')),
    format('the late edit of an approved site was filed as %s', test.late_edits(s));
  assert test.late_edits(c) = jsonb_build_array(jsonb_build_object(
      'fields', '{"phone": "+385 1"}'::jsonb, 'note', null, 'by', 'e6000000-0000-0000-0000-000000000001', 'status', 'open')),
    format('the late edit of a public centre was filed as %s', test.late_edits(c));
  assert (select name = 'Vela Draga' and description = 'A drop-off' and status = 'active' and updated_at = before
            from public.dive_sites where id = s), 'the push changed an approved site';
  assert (select name = 'Plava Diving' and phone is null from public.dive_centers where id = c), 'the push changed a public centre';
  assert answer #> '{changes,dive_sites}' = jsonb_build_array(public.sync_site(to_jsonb(h), h.location))
           from public.dive_sites as h where h.id = s,
    format('the push did not answer the held site: %s', answer #> '{changes,dive_sites}');
  assert test.ids(answer #> '{changes,dive_centers}') = array[c], 'the push did not answer the held centre';
end $$;

\echo case: an edit of someone elses public place does the same
do $$ declare s uuid := 'e6100000-0000-0000-0000-000000000003'; answer jsonb; begin
  perform test.as_user('e6000000-0000-0000-0000-000000000002');
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'active', 45.4, 14.4) || '{"name": "Plava Grota", "max_depth_m": 32, "entry": ["boat"]}')));
  perform test.as_owner();
  assert test.late_edits(s) = jsonb_build_array(jsonb_build_object(
      'fields', '{"max_depth_m": 32, "entry": ["boat"]}'::jsonb, 'note', null,
      'by', 'e6000000-0000-0000-0000-000000000002', 'status', 'open')),
    format('an edit of someone elses public site was filed as %s', test.late_edits(s));
  assert (select max_depth_m is null and entry = '[]'::jsonb and created_by = 'e6000000-0000-0000-0000-000000000001'
            from public.dive_sites where id = s), 'an edit of someone elses public site changed it';
  assert test.ids(answer #> '{changes,dive_sites}') = array[s], 'the push did not answer the held site';
end $$;

\echo case: a tombstone or status-only change of a public place files nothing
do $$ declare s uuid := 'e6100000-0000-0000-0000-000000000004'; tombstone jsonb; status_only jsonb; begin
  perform test.as_user('e6000000-0000-0000-0000-000000000001');
  tombstone := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'active', 45.5, 14.5) || jsonb_build_object('name', 'Renamed on the way out', 'deleted_at', now()))));
  status_only := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'private', 45.5, 14.5) || '{"name": "Siva Grota"}')));
  perform test.as_owner();
  assert test.late_edits(s) = '[]'::jsonb, format('a tombstone or a status-only change filed %s', test.late_edits(s));
  assert (select status = 'active' and deleted_at is null and name = 'Siva Grota' from public.dive_sites where id = s),
    'a tombstone or a status-only change reached a public site';
  assert test.ids(tombstone #> '{changes,dive_sites}') = array[s] and test.ids(status_only #> '{changes,dive_sites}') = array[s],
    'the push did not answer the held site for a tombstone or a status-only change';
end $$;

\echo case: an edit of a place the admin hid before it was ever public does the same for its creator
do $$ declare s uuid := 'e6100000-0000-0000-0000-000000000007'; answer jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status) values
    (s, 'Skrivena', extensions.st_setsrid(extensions.st_makepoint(14.7, 45.7), 4326)::extensions.geography,
     'e6000000-0000-0000-0000-000000000001', 'hidden');
  perform test.as_user('e6000000-0000-0000-0000-000000000001');
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.7, 14.7) || '{"name": "Skrivena Uvala"}')));
  perform test.as_owner();
  assert test.late_edits(s) -> 0 -> 'fields' = '{"name": "Skrivena Uvala"}'::jsonb,
    format('an edit of a hidden place was filed as %s', test.late_edits(s));
  assert (select name = 'Skrivena' and status = 'hidden' and approved_at is null from public.dive_sites where id = s),
    'an edit changed a hidden place';
  assert answer #>> '{changes,dive_sites,0,status}' = 'hidden', 'the push did not answer the hidden place as the server holds it';
end $$;

\echo case: a forged id of someone elses private place is left out and the push succeeds
do $$ declare s uuid := 'e6100000-0000-0000-0000-000000000002'; c uuid := 'e6200000-0000-0000-0000-000000000002'; answer jsonb; begin
  perform test.as_user('e6000000-0000-0000-0000-000000000002');
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.2, 14.3) || '{"name": "Taken"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.2, 14.3) || '{"name": "Taken"}')));
  perform test.as_owner();
  assert answer #> '{changes,dive_sites}' = '[]'::jsonb and answer #> '{changes,dive_centers}' = '[]'::jsonb,
    format('the push answered a forged id: %s', answer #> '{changes}');
  assert (select name = 'Mala Draga' and status = 'private' and created_by = 'e6000000-0000-0000-0000-000000000001'
            from public.dive_sites where id = s), 'a forged id changed someone elses private site';
  assert (select name = 'Mala Diving' and status = 'private' from public.dive_centers where id = c),
    'a forged id changed someone elses private centre';
  assert test.late_edits(s) = '[]'::jsonb and test.late_edits(c) = '[]'::jsonb, 'a forged id filed a suggestion';
end $$;

\echo case: one push with a late edit, a new place, a forged id and a tombstone succeeds
do $$ declare
  edited uuid := 'e6100000-0000-0000-0000-000000000003'; fresh uuid := 'e6100000-0000-0000-0000-000000000005';
  forged uuid := 'e6100000-0000-0000-0000-000000000002'; gone uuid := 'e6100000-0000-0000-0000-000000000004';
  filed_before integer; answer jsonb; begin
  filed_before := (select count(*) from public.site_edits where origin = 'late edit');
  perform test.as_user('e6000000-0000-0000-0000-000000000002');
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(edited, 'active', 45.4, 14.4) || '{"name": "Plava Grota Sjever"}',
    test.place(fresh, 'private', 45.6, 14.6) || '{"name": "Nova Uvala"}',
    test.place(forged, 'pending', 45.2, 14.3) || '{"name": "Taken"}',
    test.place(gone, 'active', 45.5, 14.5) || jsonb_build_object('name', 'Siva Grota Stara', 'deleted_at', now()))));
  perform test.as_owner();
  assert (select count(*) from public.site_edits where origin = 'late edit') = filed_before + 1,
    format('the push filed %s late edits, not one', (select count(*) from public.site_edits where origin = 'late edit') - filed_before);
  assert test.late_edits(edited) -> -1 -> 'fields' = '{"name": "Plava Grota Sjever"}'::jsonb, 'the late edit is not the edited name';
  assert (select array_agg(x order by x) from unnest(test.ids(answer #> '{changes,dive_sites}')) as x) = array[edited, gone, fresh],
    format('the push answered %s, not the edited, the deleted and the new site', test.ids(answer #> '{changes,dive_sites}'));
  assert (select status = 'private' and created_by = 'e6000000-0000-0000-0000-000000000002' from public.dive_sites where id = fresh),
    'the new private site was not stored as its creators';
  assert (select name = 'Mala Draga' from public.dive_sites where id = forged), 'the forged id changed a place';
  assert (select deleted_at is null and name = 'Plava Grota' from public.dive_sites where id = edited)
     and (select deleted_at is null and name = 'Siva Grota' from public.dive_sites where id = gone), 'the push changed a public site';
end $$;

\echo case: sync_hidden_place_ids names the ids that exist but the caller cannot see
do $$ declare mine uuid[]; theirs uuid[]; centres uuid[]; begin
  insert into public.dive_sites (id, name, created_by, status) values
    ('e6100000-0000-0000-0000-000000000006', 'Orphan in review', null, 'pending');
  perform test.as_user('e6000000-0000-0000-0000-000000000002');
  theirs := public.sync_hidden_place_ids('dive_sites', array['e6100000-0000-0000-0000-000000000001', 'e6100000-0000-0000-0000-000000000002',
    'e6100000-0000-0000-0000-000000000005', 'e6100000-0000-0000-0000-000000000006', 'e6199999-0000-0000-0000-000000000009']::uuid[]);
  centres := public.sync_hidden_place_ids('dive_centers', array['e6200000-0000-0000-0000-000000000001', 'e6200000-0000-0000-0000-000000000002']::uuid[]);
  perform test.as_user('e6000000-0000-0000-0000-000000000001');
  mine := public.sync_hidden_place_ids('dive_sites', array['e6100000-0000-0000-0000-000000000002', 'e6100000-0000-0000-0000-000000000005']::uuid[]);
  perform test.as_owner();
  assert (select array_agg(x order by x) from unnest(theirs) as x) = array['e6100000-0000-0000-0000-000000000002', 'e6100000-0000-0000-0000-000000000006']::uuid[],
    format('another diver is told %s are hidden', theirs);
  assert centres = array['e6200000-0000-0000-0000-000000000002']::uuid[], format('another diver is told the centres %s are hidden', centres);
  assert mine = array['e6100000-0000-0000-0000-000000000005']::uuid[], format('the creator is told %s are hidden', mine);
  begin
    perform public.sync_hidden_place_ids('dives', array[]::uuid[]);
    assert false, 'an unknown table was accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;

\echo case: only a signed-in diver may run sync_hidden_place_ids
do $$ begin
  assert not has_function_privilege('anon', 'public.sync_hidden_place_ids(text, uuid[])', 'execute'), 'anon may run sync_hidden_place_ids';
  assert has_function_privilege('authenticated', 'public.sync_hidden_place_ids(text, uuid[])', 'execute'),
    'authenticated may not run sync_hidden_place_ids';
end $$;

\echo case: a late edit that clears a position files nothing for it
do $$ declare e1 uuid := 'e6000000-0000-0000-0000-000000000001'; s uuid := 'e6100000-0000-0000-0000-000000000008';
  c uuid := 'e6200000-0000-0000-0000-000000000003'; cleared jsonb; renamed jsonb; begin
  -- The creator cleared the position offline while the place waited; the admin approved it meanwhile.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.8, 14.8) || '{"name": "Duboka"}')));
  perform test.as_owner();
  update public.dive_sites set status = 'active', approved_at = now(), approved_via = 'review' where id = s;
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (c, 'Duboka Diving', extensions.st_setsrid(extensions.st_makepoint(14.8, 45.8), 4326)::extensions.geography, e1, 'active', now(), 'import');
  perform test.as_user(e1);
  cleared := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', null, null) || '{"name": "Duboka"}')));
  perform test.as_owner();
  assert test.late_edits(s) = '[]'::jsonb, format('clearing the position of a public site filed %s', test.late_edits(s));
  assert test.ids(cleared #> '{changes,dive_sites}') = array[s], 'the push did not answer the held site';
  perform test.as_user(e1);
  renamed := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', null, 14.9) || '{"name": "Duboka Jug"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'active', null, null) || '{"name": "Duboka Diving", "phone": "+385 2"}')));
  perform test.as_owner();
  assert test.late_edits(s) -> 0 -> 'fields' = '{"name": "Duboka Jug", "longitude": 14.9}'::jsonb and jsonb_array_length(test.late_edits(s)) = 1,
    format('a late edit that clears a latitude was filed as %s', test.late_edits(s));
  assert test.late_edits(c) -> 0 -> 'fields' = '{"phone": "+385 2"}'::jsonb and jsonb_array_length(test.late_edits(c)) = 1,
    format('a late edit that clears a centre''s position was filed as %s', test.late_edits(c));
  assert (select location is not null from public.dive_sites where id = s) and (select location is not null from public.dive_centers where id = c),
    'a late edit removed a position';
  assert test.ids(renamed #> '{changes,dive_sites}') = array[s] and test.ids(renamed #> '{changes,dive_centers}') = array[c],
    'the push did not answer the held places';
end $$;

\echo case: an own place the owner set active without approving it takes a late edit and the push succeeds
do $$ declare e1 uuid := 'e6000000-0000-0000-0000-000000000001'; s uuid := 'e6100000-0000-0000-0000-000000000009';
  c uuid := 'e6200000-0000-0000-0000-000000000004'; answer jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status) values
    (s, 'Rucno', extensions.st_setsrid(extensions.st_makepoint(14.9, 45.9), 4326)::extensions.geography, e1, 'active');
  insert into public.dive_centers (id, name, location, created_by, status) values
    (c, 'Rucno Diving', extensions.st_setsrid(extensions.st_makepoint(14.9, 45.9), 4326)::extensions.geography, e1, 'active');
  perform test.as_user(e1);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.9, 14.9) || '{"name": "Rucno Jug"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.9, 14.9) || '{"name": "Rucno Diving"}')));
  perform test.as_owner();
  assert test.late_edits(s) -> 0 -> 'fields' = '{"name": "Rucno Jug"}'::jsonb, format('the edit was filed as %s', test.late_edits(s));
  assert test.late_edits(c) = '[]'::jsonb, format('a status-only change filed %s', test.late_edits(c));
  assert (select name = 'Rucno' and status = 'active' and approved_at is null from public.dive_sites where id = s),
    'the push changed a place the owner set active';
  assert answer #>> '{changes,dive_sites,0,status}' = 'active' and answer #>> '{changes,dive_centers,0,status}' = 'active',
    format('the push did not answer the held places: %s', answer #> '{changes}');
end $$;

-- ─── Task 7: the admin's functions, erasing, the queue, account deletion ─────────────────
-- The admin runs these in Studio as the owner, which is what `test.as_owner()` is. `test.spot` is a
-- position; `test.refuses` runs a statement and answers whether it raised exactly that SQLSTATE
-- (anything else is raised on). `test.facts_left` lists what an erased row still holds besides the
-- id, the stamps, the status and `merged_into`: an erased row holds nothing else.
create function test.spot(p_lat double precision, p_lon double precision) returns extensions.geography language sql as $$
  select extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326)::extensions.geography;
$$;
create function test.refuses(p_sql text, p_state text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlstate = p_state then return true; end if;
  raise;
end $$;
create function test.facts_left(p_row jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(kv.key, kv.value), '{}'::jsonb)
    from jsonb_each(p_row - array['id', 'created_at', 'updated_at', 'deleted_at', 'status', 'merged_into']) as kv
   where kv.value not in ('null'::jsonb, '[]'::jsonb);
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: approve stamps approved_at, approved_via review, updated_at and clears the rejection
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000001');
  s uuid := 'b7000000-0000-0000-0000-000000000001'; c uuid := 'c7000000-0000-0000-0000-000000000001'; rejected timestamptz := now() - interval '2 days'; begin
  insert into public.dive_sites (id, name, location, created_by, status, rejected_at, rejection_note, updated_at)
    values (s, 'Vrata', test.spot(45.1, 14.1), u, 'pending', rejected, 'Was a beach', '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, updated_at)
    values (c, 'Vrata Diving', test.spot(45.1, 14.1), u, 'pending', '2026-01-01');
  perform public.approve_place('site', s);
  perform public.approve_place('centre', c);
  assert (select status = 'active' and approved_at is not null and approved_via = 'review' and rejection_note is null
            from public.dive_sites where id = s), 'an approved site is not public through review with its note cleared';
  assert (select rejected_at is null from public.dive_sites where id = s), 'approving a site kept when it was rejected';
  assert (select updated_at > '2026-01-01' from public.dive_sites where id = s), 'approving a site did not stamp updated_at';
  assert (select status = 'active' and approved_at is not null and approved_via = 'review' and updated_at > '2026-01-01'
            from public.dive_centers where id = c), 'an approved centre is not public through review, stamped';
end $$;

\echo case: approve refuses a place without a position or not pending
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000002'); begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    ('b7000000-0000-0000-0000-000000000021', 'Nowhere', null, u, 'pending', null, null),
    ('b7000000-0000-0000-0000-000000000022', 'Kept', test.spot(45.2, 14.2), u, 'private', null, null),
    ('b7000000-0000-0000-0000-000000000023', 'Public', test.spot(45.2, 14.2), u, 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, created_by, status) values
    ('c7000000-0000-0000-0000-000000000021', 'Nowhere Diving', null, u, 'pending');
  assert test.refuses($q$select public.approve_place('site', 'b7000000-0000-0000-0000-000000000021')$q$, '55000'),
    'a site with no position was approved';
  assert test.refuses($q$select public.approve_place('centre', 'c7000000-0000-0000-0000-000000000021')$q$, '55000'),
    'a centre with no position was approved';
  assert test.refuses($q$select public.approve_place('site', 'b7000000-0000-0000-0000-000000000022')$q$, '55000'),
    'a private site was approved';
  assert test.refuses($q$select public.approve_place('site', 'b7000000-0000-0000-0000-000000000023')$q$, '55000'),
    'a public site was approved again';
  assert test.refuses($q$select public.approve_place('site', 'b7999999-0000-0000-0000-000000000009')$q$, 'P0002'),
    'a site that does not exist was approved';
  assert test.refuses($q$select public.approve_place('centre', 'b7000000-0000-0000-0000-000000000022')$q$, 'P0002'),
    'a site was approved as a centre';
  assert (select count(*) from public.dive_sites where id::text like 'b7000000-0000-0000-0000-00000000002%' and approved_via = 'review') = 0,
    'a refused approval changed a site';
end $$;

\echo case: every admin function refuses an unknown kind
do $$ declare call text; begin
  foreach call in array array[
    $q$select public.approve_place('dive', gen_random_uuid())$q$,
    $q$select public.reject_place('center', gen_random_uuid(), null)$q$,
    $q$select public.merge_place('sites', gen_random_uuid(), gen_random_uuid())$q$,
    $q$select public.apply_place_edit(null, gen_random_uuid())$q$,
    $q$select public.reject_place_edit('', gen_random_uuid())$q$,
    $q$select public.erase_place('dive_sites', gen_random_uuid())$q$] loop
    assert test.refuses(call, '22023'), format('%s did not refuse an unknown kind with 22023', call);
  end loop;
end $$;

\echo case: reject leaves the place with its creator, rejected, with the note
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000003');
  s uuid := 'b7000000-0000-0000-0000-000000000031'; c uuid := 'c7000000-0000-0000-0000-000000000031'; seen integer; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.3, 14.3)),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.3, 14.3))));
  perform test.as_owner();
  update public.dive_sites set updated_at = '2026-01-01' where id = s;
  perform public.reject_place('site', s, '  Not a dive site, a harbour.  ');
  perform public.reject_place('centre', c);
  assert (select status = 'private' and rejected_at is not null and rejection_note = 'Not a dive site, a harbour.'
                 and created_by = u and deleted_at is null and approved_at is null and updated_at > '2026-01-01'
            from public.dive_sites where id = s), 'a rejected site is not its creator''s, private, with the note, stamped';
  assert (select status = 'private' and rejected_at is not null and rejection_note is null and created_by = u
            from public.dive_centers where id = c), 'a centre rejected without a note is not private with no note';
  perform test.as_user(u);
  seen := (select count(*) from public.dive_sites where id = s and rejection_note is not null);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.3, 14.3) || test.seen(s))));
  perform test.as_owner();
  assert seen = 1, 'the creator cannot read the note on their rejected site';
  assert (select status from public.dive_sites where id = s) = 'pending', 'a rejected site shared again is not in review';
  perform public.reject_place('site', s, 'Still a harbour.');
  assert (select rejection_note from public.dive_sites where id = s) = 'Still a harbour.', 'a later rejection did not replace the note';
end $$;

\echo case: reject refuses a note over 500 characters
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000004'); s uuid := 'b7000000-0000-0000-0000-000000000041'; begin
  insert into public.dive_sites (id, name, location, created_by, status) values (s, 'Wordy', test.spot(45.4, 14.4), u, 'pending');
  assert test.refuses(format('select public.reject_place(%L, %L, %L)', 'site', s, repeat('x', 501)), '22001'),
    'a note of 501 characters was taken';
  assert (select status = 'pending' and rejected_at is null and rejection_note is null from public.dive_sites where id = s),
    'a refused rejection changed the site';
  perform public.reject_place('site', s, repeat('x', 500));
  assert (select length(rejection_note) = 500 and status = 'private' from public.dive_sites where id = s), 'a note of 500 characters was refused';
  assert test.refuses(format('select public.reject_place(%L, %L, null)', 'site', s), '55000'), 'a site no longer in review was rejected again';
end $$;

\echo case: approve and reject refuse a place deleted while in review
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000016');
  s uuid := 'b7000000-0000-0000-0000-000000000161'; c uuid := 'c7000000-0000-0000-0000-000000000161'; begin
  insert into public.dive_sites (id, name, location, created_by, status, deleted_at, updated_at)
    values (s, 'Gone Bay', test.spot(46.6, 15.6), u, 'pending', now(), '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, deleted_at, updated_at)
    values (c, 'Gone Diving', test.spot(46.6, 15.6), u, 'pending', now(), '2026-01-01');
  assert test.refuses(format('select public.approve_place(%L, %L)', 'site', s), '55000'), 'a site deleted while in review was approved';
  assert test.refuses(format('select public.approve_place(%L, %L)', 'centre', c), '55000'), 'a centre deleted while in review was approved';
  assert test.refuses(format('select public.reject_place(%L, %L, %L)', 'site', s, 'No'), '55000'), 'a site deleted while in review was rejected';
  assert test.refuses(format('select public.reject_place(%L, %L)', 'centre', c), '55000'), 'a centre deleted while in review was rejected';
  assert (select status = 'pending' and approved_at is null and rejected_at is null and updated_at = '2026-01-01' from public.dive_sites where id = s),
    'a refused approval or rejection changed the deleted site';
  assert (select status = 'pending' and approved_at is null and rejected_at is null and updated_at = '2026-01-01' from public.dive_centers where id = c),
    'a refused approval or rejection changed the deleted centre';
end $$;

\echo case: reject erases a place whose creator is gone
do $$ declare s uuid := 'b7000000-0000-0000-0000-000000000051'; c uuid := 'c7000000-0000-0000-0000-000000000051';
  other uuid := 'b7000000-0000-0000-0000-000000000052'; e uuid := test.diver('a7000000-0000-0000-0000-000000000005'); begin
  insert into public.dive_sites (id, name, location, created_by, status, description, alt_names, entry, max_depth_m, merged_into, updated_at) values
    (s, 'Orphan', test.spot(45.5, 14.5), null, 'pending', 'A wall', '["Siroce"]', '["shore"]', 30, null, '2026-01-01'),
    (other, 'Orphan twin', test.spot(45.5, 14.5), e, 'pending', null, '[]', '[]', null, null, '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, phone) values (c, 'Orphan Diving', test.spot(45.5, 14.5), null, 'pending', '+385 3');
  insert into public.dive_site_details (site_id, research_version) values (s, 1);
  insert into public.dive_site_facts (site_id, field, value) values (s, 'max_depth_m', '30');
  insert into public.dive_site_review_notes (site_id, kind, note) values (s, 'identity', 'Two places?');
  insert into public.site_duplicate_suspicions (site_id, candidate_id) values (s, other), (other, s);
  insert into public.site_edits (site_id, suggested_by, fields, origin) values (s, e, '{"name": "Late"}', 'late edit');
  insert into public.center_edits (center_id, suggested_by, fields, origin) values (c, e, '{"name": "Late"}', 'late edit');
  perform public.reject_place('site', s, 'Nobody holds it');
  perform public.reject_place('centre', c);
  assert (select count(*) from public.dive_site_details where site_id = s) + (select count(*) from public.dive_site_facts where site_id = s)
       + (select count(*) from public.dive_site_review_notes where site_id = s) = 0, 'an erased site kept its research';
  assert (select count(*) from public.site_duplicate_suspicions where s in (site_id, candidate_id)) = 0, 'an erased site kept its duplicate suspicions';
  assert (select count(*) from public.site_edits where site_id = s) + (select count(*) from public.center_edits where center_id = c) = 0,
    'an erased place kept its suggestions';
  assert (select deleted_at is not null and updated_at > '2026-01-01' from public.dive_sites where id = s), 'an erased site is not a tombstone stamped now';
  assert test.facts_left((select to_jsonb(p) from public.dive_sites as p where p.id = s)) = '{}'::jsonb,
    format('an erased site still holds %s', test.facts_left((select to_jsonb(p) from public.dive_sites as p where p.id = s)));
  assert test.facts_left((select to_jsonb(p) from public.dive_centers as p where p.id = c)) = '{}'::jsonb,
    format('an erased centre still holds %s', test.facts_left((select to_jsonb(p) from public.dive_centers as p where p.id = c)));
  assert (select deleted_at is not null from public.dive_centers where id = c), 'an erased centre is not a tombstone';
  assert (select name = 'Orphan twin' and deleted_at is null from public.dive_sites where id = other), 'erasing a site touched its twin';
end $$;

\echo case: erase refuses a place that was public or still has its creator
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000006'); begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    ('b7000000-0000-0000-0000-000000000061', 'Was public', test.spot(45.6, 14.6), null, 'hidden', now(), 'import'),
    ('b7000000-0000-0000-0000-000000000062', 'Still held', test.spot(45.6, 14.6), u, 'private', null, null);
  assert test.refuses($q$select public.erase_place('site', 'b7000000-0000-0000-0000-000000000061')$q$, '55000'), 'a place that was public was erased';
  assert test.refuses($q$select public.erase_place('site', 'b7000000-0000-0000-0000-000000000062')$q$, '55000'), 'a place with a creator was erased';
  assert test.refuses($q$select public.erase_place('centre', 'b7000000-0000-0000-0000-000000000061')$q$, 'P0002'), 'a site was erased as a centre';
  assert (select count(*) from public.dive_sites where id::text like 'b7000000-0000-0000-0000-00000000006%' and name is not null and deleted_at is null) = 2,
    'a refused erase changed a place';
end $$;

\echo case: merge refuses a survivor that is not public
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000007');
  dup uuid := 'b7000000-0000-0000-0000-000000000071'; survivor uuid := 'b7000000-0000-0000-0000-000000000072';
  waiting uuid := 'b7000000-0000-0000-0000-000000000073'; hidden uuid := 'b7000000-0000-0000-0000-000000000074';
  centre uuid := 'c7000000-0000-0000-0000-000000000071'; centre_survivor uuid := 'c7000000-0000-0000-0000-000000000072'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, updated_at) values
    (dup, 'Twin', test.spot(45.7, 14.7), u, 'pending', null, null, '2026-01-01'),
    (survivor, 'Twin Bay', test.spot(45.7, 14.7), u, 'active', now(), 'review', '2026-01-01'),
    (waiting, 'Twin Cove', test.spot(45.7, 14.7), u, 'pending', null, null, '2026-01-01'),
    (hidden, 'Twin Rock', test.spot(45.7, 14.7), u, 'hidden', now(), 'import', '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (centre, 'Twin Diving', test.spot(45.7, 14.7), u, 'pending', null, null),
    (centre_survivor, 'Twin Bay Diving', test.spot(45.7, 14.7), u, 'active', now(), 'import');
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', dup, waiting), '55000'), 'a site was merged into one in review';
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', dup, hidden), '55000'), 'a site was merged into a hidden one';
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', dup, centre_survivor), '55000'), 'a site was merged into a centre';
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', survivor, survivor), '22023'), 'a site was merged into itself';
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', 'b7999999-0000-0000-0000-000000000009', survivor), 'P0002'),
    'a site that does not exist was merged';
  assert (select status from public.dive_sites where id = dup) = 'pending', 'a refused merge changed the site';
  perform public.merge_place('site', dup, survivor);
  perform public.merge_place('centre', centre, centre_survivor);
  assert (select status = 'merged' and merged_into = survivor and approved_at is null and updated_at > '2026-01-01'
            from public.dive_sites where id = dup), 'a merged site is not merged into its survivor, unapproved and stamped';
  assert (select status = 'merged' and merged_into = centre_survivor from public.dive_centers where id = centre), 'a centre was not merged';
end $$;

\echo case: apply writes the fields, stamps updated_at and refuses to remove a position
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000008');
  s uuid := 'b7000000-0000-0000-0000-000000000081'; c uuid := 'c7000000-0000-0000-0000-000000000081';
  e1 uuid := 'e7000000-0000-0000-0000-000000000081'; e2 uuid := 'e7000000-0000-0000-0000-000000000082';
  e3 uuid := 'e7000000-0000-0000-0000-000000000083'; e4 uuid := 'e7000000-0000-0000-0000-000000000084'; held jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, salinity, updated_at) values
    (s, 'Old name', test.spot(45.8, 14.8), u, 'active', now(), 'import', 'salt', '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (c, 'Plain Diving', test.spot(45.8, 14.8), u, 'active', now(), 'import');
  insert into public.site_edits (id, site_id, suggested_by, fields, note, updated_at) values
    (e1, s, u, '{"name": "New name", "max_depth_m": 30, "latitude": 45.9, "entry": ["boat"]}', null, '2026-01-01'),
    (e2, s, u, '{}', 'The wall is called Stijena', '2026-01-01'),
    (e3, s, u, '{"latitude": null}', null, '2026-01-01');
  insert into public.center_edits (id, center_id, suggested_by, fields) values (e4, c, u, '{"phone": "+385 4"}');
  perform public.apply_place_edit('site', e1);
  assert (select name = 'New name' and max_depth_m = 30 and entry = '["boat"]'::jsonb and salinity = 'salt'
                 and extensions.st_y(location::extensions.geometry) = 45.9 and extensions.st_x(location::extensions.geometry) = 14.8
                 and updated_at > '2026-01-01' from public.dive_sites where id = s),
    format('the suggestion was not written as proposed: %s', (select public.sync_site(to_jsonb(p), p.location) from public.dive_sites as p where p.id = s));
  assert (select status = 'applied' and updated_at > '2026-01-01' from public.site_edits where id = e1), 'the edit was not marked applied, stamped';
  perform public.apply_place_edit('site', e2, '{"description": "Stijena, a wall to 40 m"}');
  assert (select description = 'Stijena, a wall to 40 m' and name = 'New name' from public.dive_sites where id = s), 'the admin''s own fields were not written';
  assert (select status from public.site_edits where id = e2) = 'applied', 'a note-only edit acted on was not marked applied';
  held := (select to_jsonb(p) from public.dive_sites as p where p.id = s);
  assert test.refuses(format('select public.apply_place_edit(%L, %L)', 'site', e3), '22023'), 'a suggestion removed a position';
  assert test.refuses(format('select public.apply_place_edit(%L, %L, %L)', 'site', e2, '{"longitude": null}'), '55000'),
    'an edit already applied was applied again';
  update public.site_edits set status = 'open' where id = e2;
  assert test.refuses(format('select public.apply_place_edit(%L, %L, %L)', 'site', e2, '{"longitude": null}'), '22023'),
    'the admin''s own fields removed a position';
  assert test.refuses(format('select public.apply_place_edit(%L, %L, %L)', 'site', e2, '{"status": "hidden"}'), '42703'),
    'the admin''s own fields wrote a column no suggestion may';
  assert test.refuses(format('select public.apply_place_edit(%L, %L)', 'centre', e2), 'P0002'), 'a site edit was applied as a centre edit';
  assert (select to_jsonb(p) from public.dive_sites as p where p.id = s) = held, 'a refused apply changed the site';
  assert (select status from public.site_edits where id = e3) = 'open', 'a refused suggestion was not left open';
  perform public.apply_place_edit('centre', e4);
  assert (select phone = '+385 4' and name = 'Plain Diving' from public.dive_centers where id = c), 'a centre edit was not written';
  assert (select status from public.center_edits where id = e4) = 'applied', 'a centre edit was not marked applied';
end $$;

\echo case: reject_place_edit touches no place
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000009');
  s uuid := 'b7000000-0000-0000-0000-000000000091'; e uuid := 'e7000000-0000-0000-0000-000000000091';
  c uuid := 'c7000000-0000-0000-0000-000000000091'; ec uuid := 'e7000000-0000-0000-0000-000000000092'; held jsonb; held_centre jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, updated_at) values
    (s, 'Steady', test.spot(45.9, 14.9), u, 'active', now(), 'import', '2026-01-01');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via, updated_at) values
    (c, 'Steady Diving', test.spot(45.9, 14.9), u, 'active', now(), 'import', '2026-01-01');
  insert into public.site_edits (id, site_id, suggested_by, fields, updated_at) values (e, s, u, '{"name": "Wobbly"}', '2026-01-01');
  insert into public.center_edits (id, center_id, suggested_by, fields) values (ec, c, u, '{"name": "Wobbly Diving"}');
  held := (select to_jsonb(p) from public.dive_sites as p where p.id = s);
  held_centre := (select to_jsonb(p) from public.dive_centers as p where p.id = c);
  perform public.reject_place_edit('site', e);
  perform public.reject_place_edit('centre', ec);
  assert (select status = 'rejected' and updated_at > '2026-01-01' from public.site_edits where id = e), 'the site edit was not marked rejected, stamped';
  assert (select status from public.center_edits where id = ec) = 'rejected', 'the centre edit was not marked rejected';
  assert (select to_jsonb(p) from public.dive_sites as p where p.id = s) = held, 'rejecting a suggestion changed the site';
  assert (select to_jsonb(p) from public.dive_centers as p where p.id = c) = held_centre, 'rejecting a suggestion changed the centre';
  assert test.refuses(format('select public.reject_place_edit(%L, %L)', 'site', e), '55000'), 'an edit already rejected was rejected again';
end $$;

\echo case: the third approval makes a diver trusted and trust never overrides it
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000010'); standing jsonb; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place('b7000000-0000-0000-0000-000000000101', 'pending', 46.1, 15.1),
                                    test.place('b7000000-0000-0000-0000-000000000102', 'pending', 46.2, 15.2)),
    'dive_centers', jsonb_build_array(test.place('c7000000-0000-0000-0000-000000000101', 'pending', 46.1, 15.1))));
  perform test.as_owner();
  perform public.approve_place('site', 'b7000000-0000-0000-0000-000000000101');
  perform public.approve_place('site', 'b7000000-0000-0000-0000-000000000102');
  assert not public.is_trusted(u), 'two approvals made a diver trusted';
  perform public.approve_place('centre', 'c7000000-0000-0000-0000-000000000101');
  assert public.is_trusted(u), 'the third approval did not make a diver trusted';
  perform test.as_user(u);
  standing := public.my_standing();
  perform test.as_owner();
  assert standing - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": true, "suspended": false}'::jsonb, format('a diver with three approvals is told %s', standing);
  insert into public.contributors (user_id, trust) values (u, 'never');
  assert not public.is_trusted(u), 'trust never did not override three approvals';
end $$;

\echo case: a rejection note never leaves its creator
do $$ declare a uuid := test.diver('a7000000-0000-0000-0000-000000000011'); b uuid := test.diver('a7000000-0000-0000-0000-000000000012');
  s uuid := 'b7000000-0000-0000-0000-000000000111'; theirs jsonb; mine jsonb; begin
  perform test.as_user(a);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 46.3, 15.3))));
  perform test.as_owner();
  perform public.reject_place('site', s, 'Please add the entry point.');
  perform test.as_user(a);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 46.3, 15.3) || test.seen(s) || '{"description": "Entry from the jetty"}')));
  perform test.as_owner();
  assert (select status = 'pending' and rejection_note = 'Please add the entry point.' from public.dive_sites where id = s),
    'the re-shared place is not in review with its note';
  perform public.approve_place('site', s);
  perform test.as_user(b);
  theirs := (select e from jsonb_array_elements(public.pull_changes() #> '{changes,dive_sites}') as e where e ->> 'id' = s::text);
  perform test.as_user(a);
  mine := (select e from jsonb_array_elements(public.pull_changes() #> '{changes,dive_sites}') as e where e ->> 'id' = s::text);
  perform test.as_owner();
  assert theirs is not null and theirs ? 'rejection_note', 'another diver does not pull the approved place';
  assert theirs -> 'rejection_note' = 'null'::jsonb, format('another diver pulls the rejection note %s', theirs -> 'rejection_note');
  assert mine -> 'rejection_note' = 'null'::jsonb, 'the creator still pulls a note on an approved place';
end $$;

\echo case: delete_account keeps places in review and erases the other private ones
do $$ declare d uuid := test.diver('a7000000-0000-0000-0000-000000000013'); other uuid := test.diver('a7000000-0000-0000-0000-000000000014');
  waiting uuid := 'b7000000-0000-0000-0000-000000000131'; kept uuid := 'b7000000-0000-0000-0000-000000000132';
  rejected uuid := 'b7000000-0000-0000-0000-000000000133'; shared uuid := 'b7000000-0000-0000-0000-000000000134';
  hidden uuid := 'b7000000-0000-0000-0000-000000000135'; theirs uuid := 'b7000000-0000-0000-0000-000000000136';
  centre_waiting uuid := 'c7000000-0000-0000-0000-000000000131'; centre_kept uuid := 'c7000000-0000-0000-0000-000000000132';
  withdrawn uuid := 'b7000000-0000-0000-0000-000000000137'; centre_withdrawn uuid := 'c7000000-0000-0000-0000-000000000133';
  answer jsonb; place uuid; begin
  perform test.as_user(d);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(waiting, 'pending', 46.4, 15.4) || '{"name": "Waiting Bay"}',
                                    test.place(kept, 'private', 46.4, 15.4) || '{"name": "My Secret", "description": "Behind the rock"}'),
    'dive_centers', jsonb_build_array(test.place(centre_waiting, 'pending', 46.4, 15.4), test.place(centre_kept, 'private', 46.4, 15.4)),
    'dives', jsonb_build_array(jsonb_build_object('id', 'd7000000-0000-0000-0000-000000000131', 'date', '2026-11-01', 'site_id', kept))));
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, rejected_at, rejection_note) values
    (rejected, 'Turned Down', test.spot(46.4, 15.4), d, 'private', null, null, now(), 'A harbour'),
    (shared, 'Everyones', test.spot(46.4, 15.4), d, 'active', now(), 'review', null, null),
    (hidden, 'Hidden Early', test.spot(46.4, 15.4), d, 'hidden', null, null, null, null),
    (theirs, 'Someone Elses', test.spot(46.4, 15.4), other, 'private', null, null, null, null);
  -- Deleted by the diver while in review: the status stays `pending`, but it is not in review (R10).
  insert into public.dive_sites (id, name, location, created_by, status, deleted_at) values
    (withdrawn, 'Withdrawn Bay', test.spot(46.4, 15.4), d, 'pending', now());
  insert into public.dive_centers (id, name, location, created_by, status, deleted_at) values
    (centre_withdrawn, 'Withdrawn Diving', test.spot(46.4, 15.4), d, 'pending', now());
  insert into public.dive_site_details (site_id, research_version) values (kept, 1);
  insert into public.dive_site_facts (site_id, field, value) values (kept, 'max_depth_m', '12');
  insert into public.dive_site_review_notes (site_id, kind, note) values (kept, 'pin', 'Off by a bay');
  insert into public.site_duplicate_suspicions (site_id, candidate_id) values (kept, shared), (waiting, kept);
  insert into public.site_edits (site_id, suggested_by, fields, origin) values (hidden, d, '{"name": "Hidden Late"}', 'late edit');
  perform test.as_user(d);
  answer := public.delete_account();
  perform test.as_owner();
  assert answer = '{"deleted": true, "dive_sites_kept": 2, "dive_centers_kept": 1}'::jsonb,
    format('delete_account answered %s, not two sites and one centre kept (in review and public, not deleted)', answer);
  assert not exists (select 1 from auth.users where id = d), 'the account was not deleted';
  assert not exists (select 1 from public.dives where user_id = d), 'the dives were not deleted';
  assert (select status = 'pending' and created_by is null and name = 'Waiting Bay' and deleted_at is null from public.dive_sites where id = waiting),
    'a site in review did not stay, without its creator';
  assert (select status = 'pending' and created_by is null and deleted_at is null from public.dive_centers where id = centre_waiting),
    'a centre in review did not stay, without its creator';
  assert (select status = 'active' and created_by is null and name = 'Everyones' and deleted_at is null from public.dive_sites where id = shared),
    'a public site did not stay';
  foreach place in array array[kept, rejected, hidden, withdrawn] loop
    assert (select deleted_at is not null from public.dive_sites where id = place), format('the site %s was not erased', place);
    assert test.facts_left((select to_jsonb(p) from public.dive_sites as p where p.id = place)) = '{}'::jsonb,
      format('the erased site %s still holds %s', place, test.facts_left((select to_jsonb(p) from public.dive_sites as p where p.id = place)));
  end loop;
  assert (select deleted_at is not null from public.dive_centers where id = centre_kept)
     and test.facts_left((select to_jsonb(p) from public.dive_centers as p where p.id = centre_kept)) = '{}'::jsonb, 'the private centre was not erased';
  assert test.facts_left((select to_jsonb(p) from public.dive_centers as p where p.id = centre_withdrawn)) = '{}'::jsonb,
    'a centre deleted while in review was not erased';
  assert (select count(*) from public.dive_site_details where site_id = kept) + (select count(*) from public.dive_site_facts where site_id = kept)
       + (select count(*) from public.dive_site_review_notes where site_id = kept) = 0, 'an erased site kept its research rows';
  assert (select count(*) from public.site_duplicate_suspicions where kept in (site_id, candidate_id)) = 0, 'an erased site kept its suspicions';
  assert (select count(*) from public.site_edits where site_id = hidden) = 0, 'an erased site kept its suggestions';
  assert (select name = 'Someone Elses' and created_by = other and deleted_at is null from public.dive_sites where id = theirs),
    'another diver''s private site was touched';
  assert exists (select 1 from public.review_queue where place_id = waiting and diver is null), 'the site in review left the queue';
end $$;

\echo case: review_queue lists pending places oldest first with nearby ones within 2 km
do $$ declare u uuid := test.diver('a7000000-0000-0000-0000-000000000015');
  oldest uuid := 'b7000000-0000-0000-0000-000000000151'; younger uuid := 'b7000000-0000-0000-0000-000000000152';
  near_public uuid := 'b7000000-0000-0000-0000-000000000153'; near_pending uuid := 'b7000000-0000-0000-0000-000000000154';
  far uuid := 'b7000000-0000-0000-0000-000000000155'; near_private uuid := 'b7000000-0000-0000-0000-000000000156';
  near_deleted uuid := 'b7000000-0000-0000-0000-000000000157'; centre uuid := 'c7000000-0000-0000-0000-000000000151';
  near_centre uuid := 'c7000000-0000-0000-0000-000000000152'; edit uuid := 'e7000000-0000-0000-0000-000000000151';
  done uuid := 'e7000000-0000-0000-0000-000000000152'; centre_edit uuid := 'e7000000-0000-0000-0000-000000000153';
  ours uuid[]; places uuid[]; got public.review_queue; begin
  ours := array[oldest, younger, near_public, near_pending, far, near_private, near_deleted, centre, near_centre];
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, rejected_at, created_at, deleted_at) values
    (oldest, 'Queue First', test.spot(44.0, 16.0), u, 'pending', null, null, now() - interval '1 day', '2026-01-01', null),
    (younger, 'Queue Second', test.spot(44.0, 16.5), u, 'pending', null, null, null, '2026-01-02', null),
    (near_public, 'Near Public', test.spot(44.01, 16.0), null, 'active', now(), 'import', null, '2026-01-01', null),
    (near_pending, 'Near Pending', test.spot(44.015, 16.0), null, 'pending', null, null, null, '2026-01-03', null),
    (far, 'Far Public', test.spot(44.03, 16.0), null, 'active', now(), 'import', null, '2026-01-01', null),
    (near_private, 'Near Private', test.spot(44.005, 16.0), null, 'private', null, null, null, '2026-01-01', null),
    (near_deleted, 'Near Deleted', test.spot(44.002, 16.0), null, 'pending', null, null, null, '2025-12-31', now());
  insert into public.dive_sites (name, created_by, status, approved_at, approved_via) values
    ('Approved Before', u, 'active', now(), 'review'), ('Imported Before', u, 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via, created_at) values
    (centre, 'Queue Diving', test.spot(44.0, 16.0), u, 'pending', null, null, '2026-01-04'),
    (near_centre, 'Near Diving', test.spot(44.01, 16.0), null, 'active', now(), 'import', '2026-01-01');
  insert into public.site_edits (id, site_id, suggested_by, fields, note, origin, status, created_at) values
    (edit, near_public, u, '{"name": "Near Public Bay", "latitude": 44.011}', 'The pin is in the bay', null, 'open', '2026-01-05'),
    (done, near_public, u, '{"name": "Done"}', null, null, 'applied', '2026-01-05');
  insert into public.center_edits (id, center_id, suggested_by, fields, origin, created_at) values
    (centre_edit, near_centre, u, '{"phone": "+385 5"}', 'late edit', '2026-01-06');
  places := (select array_agg(q.place_id) from public.review_queue as q where q.item = 'place' and q.place_id = any (ours));
  assert places = array[oldest, younger, near_pending, centre], format('the queue lists %s, not the four places in review oldest first', places);
  got := (select q from public.review_queue as q where q.item = 'place' and q.place_id = oldest);
  assert got.kind = 'site' and got.name = 'Queue First' and got.diver = u, format('the oldest place reads %s', to_jsonb(got));
  assert got.approvals = 1, format('the creator''s approvals through review read %s, not 1', got.approvals);
  assert got.rejected_at is not null and (select q.rejected_at from public.review_queue as q where q.place_id = younger and q.item = 'place') is null,
    'the queue does not say which place was rejected before';
  assert (select array_agg(n ->> 'id') from jsonb_array_elements(got.nearby) as n) = array[near_public::text, near_pending::text],
    format('the oldest place has %s nearby, not the public and the pending one within 2 km, nearest first', got.nearby);
  assert (got.nearby -> 0 ->> 'distance_m')::numeric between 1100 and 1125 and got.nearby -> 0 ->> 'name' = 'Near Public',
    format('the nearest place reads %s', got.nearby -> 0);
  assert (select q.nearby from public.review_queue as q where q.item = 'place' and q.place_id = centre) -> 0 ->> 'id' = near_centre::text
     and jsonb_array_length((select q.nearby from public.review_queue as q where q.item = 'place' and q.place_id = centre)) = 1,
    'the centre in review does not have the nearby centre, and only it, beside it';
  got := (select q from public.review_queue as q where q.item = 'suggestion' and q.edit_id = edit);
  assert got.kind = 'site' and got.place_id = near_public and got.name = 'Near Public' and got.note = 'The pin is in the bay',
    format('the open suggestion reads %s', to_jsonb(got));
  assert got.proposed = '{"name": "Near Public Bay", "latitude": 44.011}'::jsonb and got.current = '{"name": "Near Public", "latitude": 44.01}'::jsonb,
    format('the suggestion shows %s beside %s', got.proposed, got.current);
  assert not exists (select 1 from public.review_queue where edit_id = done), 'an applied suggestion is still in the queue';
  assert (select q.kind = 'centre' and q.origin = 'late edit' and q.current = '{"phone": null}'::jsonb
            from public.review_queue as q where q.edit_id = centre_edit), 'the open centre suggestion is not in the queue as a late edit';
end $$;

\echo case: a client cannot run any admin function or read the queue
do $$ declare f text; r text; begin
  foreach f in array array['public.approve_place(text, uuid)', 'public.reject_place(text, uuid, text)', 'public.merge_place(text, uuid, uuid)',
                           'public.apply_place_edit(text, uuid, jsonb)', 'public.reject_place_edit(text, uuid)', 'public.erase_place(text, uuid)',
                           'public.approvals_through_review(uuid)'] loop
    foreach r in array array['anon', 'authenticated'] loop
      assert not has_function_privilege(r, f, 'execute'), format('%s may run %s', r, f);
    end loop;
  end loop;
  foreach r in array array['anon', 'authenticated'] loop
    assert not has_table_privilege(r, 'public.review_queue', 'select,insert,update,delete'), format('%s may read or write the review queue', r);
  end loop;
  assert not has_function_privilege('anon', 'public.delete_account()', 'execute'), 'anon may run delete_account';
  assert has_function_privilege('authenticated', 'public.delete_account()', 'execute'), 'authenticated may not run delete_account';
  perform test.as_user('a7000000-0000-0000-0000-000000000001');
  assert test.refuses($q$select public.approve_place('site', 'b7000000-0000-0000-0000-000000000001')$q$, '42501'), 'a diver ran approve_place';
  assert test.refuses($q$select count(*) from public.review_queue$q$, '42501'), 'a diver read the review queue';
  perform test.as_guest();
  assert test.refuses($q$select public.erase_place('site', 'b7000000-0000-0000-0000-000000000001')$q$, '42501'), 'a guest ran erase_place';
  perform test.as_owner();
end $$;

-- ─── The final review's fixes ────────────────────────────────────────────────────────────
-- `test.stamped` names which of the two approval stamps a set of rows still carries as keys.
create function test.stamped(p_rows jsonb) returns text[] language sql as $$
  select coalesce(array_agg(distinct k.key order by k.key), '{}')
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as e, jsonb_object_keys(e) as k(key)
   where k.key in ('approved_at', 'approved_via');
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: no row leaves the server with approved_at or approved_via
do $$ declare a uuid := test.diver('a8000000-0000-0000-0000-000000000001'); b uuid := test.diver('a8000000-0000-0000-0000-000000000002');
  s uuid := 'b8000000-0000-0000-0000-000000000001'; c uuid := 'c8000000-0000-0000-0000-000000000001';
  theirs jsonb; mine jsonb; guest jsonb; answer jsonb; found jsonb; again jsonb; begin
  -- Turned down once, shared again and approved: public, `approved_via = 'review'`, `rejected_at` cleared.
  perform test.as_user(a);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 46.5, 15.5) || '{"name": "Stamp Reef"}'),
                                         'dive_centers', jsonb_build_array(test.place(c, 'pending', 46.5, 15.5) || '{"name": "Stamp Diving"}')));
  perform test.as_owner();
  perform public.reject_place('site', s, 'Where is the entry?');
  perform test.as_user(a);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 46.5, 15.5) || test.seen(s) || '{"name": "Stamp Reef"}')));
  perform test.as_owner();
  perform public.approve_place('site', s);
  perform public.approve_place('centre', c);
  assert (select approved_via = 'review' and rejected_at is null from public.dive_sites where id = s), 'the setup did not approve a place rejected once';
  perform test.as_user(b);
  theirs := public.pull_changes();
  perform test.as_user(a);
  mine := public.pull_changes();
  answer := test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 46.5, 15.5) || '{"name": "Stamp Reef Late"}')));
  found := public.search_sites(p_query => 'Stamp Reef');
  again := public.similar_sites(p_name => 'Stamp Reef');
  perform test.as_guest();
  guest := public.pull_catalogue();
  perform test.as_owner();
  assert s = any (test.ids(theirs #> '{changes,dive_sites}')) and c = any (test.ids(guest #> '{changes,dive_centers}')),
    'the approved places did not come down';
  assert test.stamped(theirs #> '{changes,dive_sites}') || test.stamped(theirs #> '{changes,dive_centers}') = '{}',
    format('another diver''s pull carries %s', test.stamped(theirs #> '{changes,dive_sites}') || test.stamped(theirs #> '{changes,dive_centers}'));
  assert test.stamped(mine #> '{changes,dive_sites}') || test.stamped(mine #> '{changes,dive_centers}') = '{}',
    format('the creator''s pull carries %s', test.stamped(mine #> '{changes,dive_sites}'));
  assert test.stamped(guest #> '{changes,dive_sites}') || test.stamped(guest #> '{changes,dive_centers}') = '{}',
    format('a guest''s download carries %s', test.stamped(guest #> '{changes,dive_sites}') || test.stamped(guest #> '{changes,dive_centers}'));
  assert s = any (test.ids(answer #> '{changes,dive_sites}')) and test.stamped(answer #> '{changes,dive_sites}') = '{}',
    format('the push''s answer for a held place carries %s', test.stamped(answer #> '{changes,dive_sites}'));
  assert s = any (test.ids(found)) and test.stamped(found) || test.stamped(again) = '{}',
    format('search_sites or similar_sites carries %s', test.stamped(found) || test.stamped(again));
  -- A place rejected once and approved later says nothing of the rejection (the owner, 2026-12-07).
  assert (select e -> 'rejected_at' = 'null'::jsonb and e -> 'rejection_note' = 'null'::jsonb
            from jsonb_array_elements(theirs #> '{changes,dive_sites}') as e where (e ->> 'id')::uuid = s),
    'another diver''s row of a place rejected once still carries the rejection';
end $$;

\echo case: merge refuses a place other places are merged into
do $$ declare u uuid := test.diver('a8000000-0000-0000-0000-000000000003');
  b uuid := 'b8000000-0000-0000-0000-000000000031'; c uuid := 'b8000000-0000-0000-0000-000000000032'; d uuid := 'b8000000-0000-0000-0000-000000000033';
  cb uuid := 'c8000000-0000-0000-0000-000000000031'; cc uuid := 'c8000000-0000-0000-0000-000000000032'; cd uuid := 'c8000000-0000-0000-0000-000000000033'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (b, 'Chain B', test.spot(46.6, 15.6), u, 'active', now(), 'import'),
    (c, 'Chain C', test.spot(46.6, 15.6), u, 'active', now(), 'import'),
    (d, 'Chain D', test.spot(46.6, 15.6), u, 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (cb, 'Chain B Diving', test.spot(46.6, 15.6), u, 'active', now(), 'import'),
    (cc, 'Chain C Diving', test.spot(46.6, 15.6), u, 'active', now(), 'import'),
    (cd, 'Chain D Diving', test.spot(46.6, 15.6), u, 'active', now(), 'import');
  perform public.merge_place('site', c, b);
  perform public.merge_place('centre', cc, cb);
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'site', b, d), '55000'),
    'a site other sites are merged into was merged, making a chain';
  assert test.refuses(format('select public.merge_place(%L, %L, %L)', 'centre', cb, cd), '55000'),
    'a centre other centres are merged into was merged, making a chain';
  assert (select status = 'active' and merged_into is null from public.dive_sites where id = b), 'a refused merge changed the site';
  assert (select status = 'active' and merged_into is null from public.dive_centers where id = cb), 'a refused merge changed the centre';
  -- The way through: what was merged into it goes to the new survivor first.
  perform public.merge_place('site', c, d);
  perform public.merge_place('site', b, d);
  assert (select count(*) from public.dive_sites where id in (b, c) and status = 'merged' and merged_into = d) = 2,
    'the two sites do not both point straight at the survivor';
end $$;

\echo case: apply refuses a suggestion on a place that is merged, hidden, deleted or not active
do $$ declare u uuid := test.diver('a8000000-0000-0000-0000-000000000004');
  live uuid := 'b8000000-0000-0000-0000-000000000041'; merged uuid := 'b8000000-0000-0000-0000-000000000042';
  hidden uuid := 'b8000000-0000-0000-0000-000000000043'; gone uuid := 'b8000000-0000-0000-0000-000000000044';
  waiting uuid := 'b8000000-0000-0000-0000-000000000045'; centre uuid := 'c8000000-0000-0000-0000-000000000041';
  target uuid; edit uuid; held jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, merged_into, deleted_at) values
    (live, 'Applied Live', test.spot(46.7, 15.7), u, 'active', now(), 'import', null, null),
    (merged, 'Applied Merged', test.spot(46.7, 15.7), u, 'merged', now(), 'import', live, null),
    (hidden, 'Applied Hidden', test.spot(46.7, 15.7), u, 'hidden', now(), 'import', null, null),
    (gone, 'Applied Gone', test.spot(46.7, 15.7), u, 'active', now(), 'import', null, now()),
    (waiting, 'Applied Waiting', test.spot(46.7, 15.7), u, 'pending', null, null, null, null);
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (centre, 'Applied Hidden Diving', test.spot(46.7, 15.7), u, 'hidden', now(), 'import');
  insert into public.center_edits (id, center_id, suggested_by, fields) values ('e8000000-0000-0000-0000-000000000046', centre, u, '{"name": "Renamed"}');
  foreach target in array array[merged, hidden, gone, waiting] loop
    edit := ('e8000000-0000-0000-0000-0000000000' || right(target::text, 2))::uuid;
    insert into public.site_edits (id, site_id, suggested_by, fields) values (edit, target, u, '{"name": "Renamed"}');
    held := (select to_jsonb(p) from public.dive_sites as p where p.id = target);
    assert test.refuses(format('select public.apply_place_edit(%L, %L)', 'site', edit), '55000'),
      format('a suggestion was applied to the %s site', (select status from public.dive_sites where id = target));
    assert (select to_jsonb(p) from public.dive_sites as p where p.id = target) = held, 'a refused apply changed the site';
    assert (select status from public.site_edits where id = edit) = 'open', 'a refused suggestion was not left open';
  end loop;
  assert test.refuses($q$select public.apply_place_edit('centre', 'e8000000-0000-0000-0000-000000000046')$q$, '55000'),
    'a suggestion was applied to a hidden centre';
  assert (select name from public.dive_centers where id = centre) = 'Applied Hidden Diving', 'a refused apply changed the centre';
  insert into public.site_edits (id, site_id, suggested_by, fields) values ('e8000000-0000-0000-0000-000000000047', live, u, '{"name": "Applied Live Bay"}');
  perform public.apply_place_edit('site', 'e8000000-0000-0000-0000-000000000047');
  assert (select name from public.dive_sites where id = live) = 'Applied Live Bay', 'a suggestion on a live public site was not applied';
end $$;

-- ─── Task 22: suggestions reach the server only through its functions ────────────────────
-- No client role writes `site_edits` or `center_edits` (the owner's call of 2026-12-07): the
-- suggest functions (file 6) and `file_late_edit` (file 10) file as their owner, after their checks.
-- G1 holds a site and a centre in review and a private site, and a site of theirs merged before it
-- was ever public; G2 holds a public site and centre, a centre hidden before it was ever public, and
-- a site and a centre merged before they were ever public, both into the public ones.
\echo case: task 22 setup: public, never-public and merged places of two divers
do $$ declare g1 uuid := test.diver('a9000000-0000-0000-0000-000000000001'); g2 uuid := test.diver('a9000000-0000-0000-0000-000000000002'); begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, merged_into) values
    ('b9000000-0000-0000-0000-000000000001', 'Javna Uvala', test.spot(47.1, 16.1), g2, 'active', now(), 'import', null),
    ('b9000000-0000-0000-0000-000000000002', 'Moja Uvala', test.spot(47.2, 16.2), g1, 'pending', null, null, null),
    ('b9000000-0000-0000-0000-000000000003', 'Tiha Uvala', test.spot(47.3, 16.3), g1, 'private', null, null, null),
    ('b9000000-0000-0000-0000-000000000004', 'Njihova Uvala', test.spot(47.1, 16.1), g2, 'merged', null, null, 'b9000000-0000-0000-0000-000000000001'),
    ('b9000000-0000-0000-0000-000000000005', 'Moja Stara Uvala', test.spot(47.1, 16.1), g1, 'merged', null, null, 'b9000000-0000-0000-0000-000000000001');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via, merged_into) values
    ('c9000000-0000-0000-0000-000000000001', 'Javna Diving', test.spot(47.1, 16.1), g2, 'active', now(), 'import', null),
    ('c9000000-0000-0000-0000-000000000002', 'Moja Diving', test.spot(47.2, 16.2), g1, 'pending', null, null, null),
    ('c9000000-0000-0000-0000-000000000003', 'Skrivena Diving', test.spot(47.3, 16.3), g2, 'hidden', null, null, null),
    ('c9000000-0000-0000-0000-000000000004', 'Njihova Diving', test.spot(47.1, 16.1), g2, 'merged', null, null, 'c9000000-0000-0000-0000-000000000001');
end $$;

\echo case: a signed-in diver cannot write either suggestion table directly
do $$ declare g1 uuid := 'a9000000-0000-0000-0000-000000000001'; r text; t text; begin
  perform test.as_user(g1);
  -- Under the diver's own name, as the old insert policy allowed: a forged import, already applied,
  -- proposing a key off the allow-list.
  assert test.refuses(format($q$insert into public.site_edits (site_id, suggested_by, fields, origin, status)
                                values (%L, %L, '{"status": "hidden"}', 'import', 'applied')$q$,
                             'b9000000-0000-0000-0000-000000000001', g1), '42501'),
    'a diver inserted a forged import suggestion into site_edits';
  -- A centre never public: the foreign key would tell the diver its id exists.
  assert test.refuses(format($q$insert into public.center_edits (center_id, suggested_by, fields) values (%L, %L, '{"name": "Probe"}')$q$,
                             'c9000000-0000-0000-0000-000000000003', g1), '42501'),
    'a diver inserted a suggestion on a never-public centre into center_edits';
  perform test.as_owner();
  assert not exists (select 1 from public.site_edits where site_id = 'b9000000-0000-0000-0000-000000000001')
     and not exists (select 1 from public.center_edits where center_id = 'c9000000-0000-0000-0000-000000000003'),
    'a refused direct insert left a suggestion behind';
  foreach t in array array['public.site_edits', 'public.center_edits'] loop
    foreach r in array array['anon', 'authenticated'] loop
      assert not has_table_privilege(r, t, 'insert'), format('%s may insert into %s', r, t);
      assert not has_table_privilege(r, t, 'update'), format('%s may update %s', r, t);
    end loop;
    assert has_table_privilege('authenticated', t, 'select'), format('a diver may not read their own rows of %s', t);
    assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = split_part(t, '.', 2) and cmd <> 'SELECT'),
      format('%s still has a policy for a write', t);
  end loop;
end $$;

\echo case: the suggest functions still file a site and a centre suggestion under the caller
do $$ declare g1 uuid := 'a9000000-0000-0000-0000-000000000001'; begin
  perform test.as_user(g1);
  perform public.suggest_site_edit('d9100000-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-000000000001', '{"max_depth_m": 30}', 'deeper');
  perform public.suggest_center_edit('d9200000-0000-0000-0000-000000000001', 'c9000000-0000-0000-0000-000000000001', '{"phone": "+385 3"}', null);
  perform test.as_owner();
  assert (select site_id = 'b9000000-0000-0000-0000-000000000001' and suggested_by = g1 and origin is null and status = 'open'
                 and fields = '{"max_depth_m": 30}'::jsonb and note = 'deeper'
            from public.site_edits where id = 'd9100000-0000-0000-0000-000000000001'),
    'the site suggestion was not filed as the diver''s, open, with no origin';
  assert (select center_id = 'c9000000-0000-0000-0000-000000000001' and suggested_by = g1 and origin is null and status = 'open'
                 and fields = '{"phone": "+385 3"}'::jsonb and note is null
            from public.center_edits where id = 'd9200000-0000-0000-0000-000000000001'),
    'the centre suggestion was not filed as the diver''s, open, with no origin';
end $$;

\echo case: a suggestion follows a merge only from a place the caller can see
do $$ declare g1 uuid := 'a9000000-0000-0000-0000-000000000001'; begin
  perform test.as_user(g1);
  -- Someone else's places merged before they were ever public are hidden from the caller: the same
  -- answer as no place at all, though the function reads the table as its owner.
  assert test.refuses(format('select public.suggest_site_edit(%L, %L, %L)', gen_random_uuid(), 'b9000000-0000-0000-0000-000000000004', '{"name": "Probe"}'), '23503'),
    'a suggestion on someone elses never-public merged site was filed on its survivor';
  assert test.refuses(format('select public.suggest_center_edit(%L, %L, %L)', gen_random_uuid(), 'c9000000-0000-0000-0000-000000000004', '{"name": "Probe"}'), '23503'),
    'a suggestion on someone elses never-public merged centre was filed on its survivor';
  -- The caller's own place in review, and someone else's centre never public, take none either.
  assert test.refuses(format('select public.suggest_site_edit(%L, %L, %L)', gen_random_uuid(), 'b9000000-0000-0000-0000-000000000002', '{"name": "Probe"}'), '23503'),
    'a suggestion on the callers own site in review was filed';
  assert test.refuses(format('select public.suggest_center_edit(%L, %L, %L)', gen_random_uuid(), 'c9000000-0000-0000-0000-000000000003', '{"name": "Probe"}'), '23503'),
    'a suggestion on someone elses never-public centre was filed';
  -- The caller's own place, merged before it was public, is theirs to see: it lands on the survivor.
  perform public.suggest_site_edit('d9100000-0000-0000-0000-000000000002', 'b9000000-0000-0000-0000-000000000005', '{}', 'moved');
  perform test.as_owner();
  assert (select site_id from public.site_edits where id = 'd9100000-0000-0000-0000-000000000002') = 'b9000000-0000-0000-0000-000000000001',
    'a suggestion on the callers own merged site did not land on the survivor';
  assert (select count(*) from public.site_edits where suggested_by = g1) = 2 and (select count(*) from public.center_edits where suggested_by = g1) = 1,
    'a refused suggestion was filed';
end $$;

\echo case: file_late_edit files a genuine late edit under the caller and nothing else
do $$ declare g1 uuid := 'a9000000-0000-0000-0000-000000000001'; s uuid := 'b9000000-0000-0000-0000-000000000001';
  c uuid := 'c9000000-0000-0000-0000-000000000001'; call text := 'select public.file_late_edit(%L, %L, %L)'; begin
  assert not has_function_privilege('anon', 'public.file_late_edit(text, uuid, jsonb)', 'execute'), 'anon may run file_late_edit';
  assert has_function_privilege('authenticated', 'public.file_late_edit(text, uuid, jsonb)', 'execute'), 'authenticated may not run file_late_edit';
  assert test.refuses(format(call, 'site', s, '{"name": "Probe"}'), '28000'), 'file_late_edit filed without a signed-in caller';
  perform test.as_guest();
  assert test.refuses(format(call, 'site', s, '{"name": "Probe"}'), '42501'), 'a guest ran file_late_edit';
  perform test.as_user(g1);
  -- A place the caller may update is not a late edit: their own in review, or kept private.
  assert test.refuses(format(call, 'site', 'b9000000-0000-0000-0000-000000000002', '{"name": "Probe"}'), '23503'),
    'a late edit of the callers own site in review was filed';
  assert test.refuses(format(call, 'site', 'b9000000-0000-0000-0000-000000000003', '{"name": "Probe"}'), '23503'),
    'a late edit of the callers own private site was filed';
  assert test.refuses(format(call, 'centre', 'c9000000-0000-0000-0000-000000000002', '{"name": "Probe"}'), '23503'),
    'a late edit of the callers own centre in review was filed';
  -- A place the caller cannot see is the same answer as no place.
  assert test.refuses(format(call, 'centre', 'c9000000-0000-0000-0000-000000000003', '{"name": "Probe"}'), '23503'),
    'a late edit of someone elses never-public centre was filed';
  assert test.refuses(format(call, 'site', 'b9000000-0000-0000-0000-000000000004', '{"name": "Probe"}'), '23503'),
    'a late edit of someone elses never-public merged site was filed';
  assert test.refuses(format(call, 'site', 'b9999999-0000-0000-0000-000000000009', '{"name": "Probe"}'), '23503'),
    'a late edit of no site was filed';
  -- What a suggestion may not say, on a place that does take late edits.
  assert test.refuses(format(call, 'site', s, '{"status": "hidden"}'), '42703'), 'a late edit proposing status was filed';
  assert test.refuses(format(call, 'centre', c, '{"origin": "import"}'), '42703'), 'a late edit proposing origin was filed';
  assert test.refuses(format(call, 'site', s, '{"latitude": null, "longitude": 16.1}'), '22023'), 'a late edit removing a position was filed';
  assert test.refuses(format(call, 'site', s, '{}'), '22023'), 'an empty late edit was filed';
  assert test.refuses(format(call, 'site', s, '[]'), '22023'), 'a late edit that is not an object was filed';
  assert test.refuses(format(call, 'dive', s, '{"name": "Probe"}'), '22023'), 'a late edit of an unknown kind was filed';
  -- Someone else's public site and centre: filed under the caller, as the push files them.
  perform public.file_late_edit('site', s, '{"name": "Javna Uvala Sjever"}');
  perform public.file_late_edit('centre', c, '{"phone": "+385 4"}');
  perform test.as_owner();
  assert test.late_edits(s) = jsonb_build_array(jsonb_build_object(
      'fields', '{"name": "Javna Uvala Sjever"}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the late edit of someone elses public site was filed as %s', test.late_edits(s));
  assert test.late_edits(c) = jsonb_build_array(jsonb_build_object(
      'fields', '{"phone": "+385 4"}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the late edit of someone elses public centre was filed as %s', test.late_edits(c));
  assert (select count(*) from public.site_edits where origin = 'late edit' and site_id::text like 'b9%') = 1
     and (select count(*) from public.center_edits where origin = 'late edit' and center_id::text like 'c9%') = 1,
    'a refused late edit was filed';
end $$;

\echo case: one push of several held places files one late edit per edited row and answers every held row
do $$ declare g1 uuid := 'a9000000-0000-0000-0000-000000000001'; g2 uuid := 'a9000000-0000-0000-0000-000000000002';
  s1 uuid := 'b9000000-0000-0000-0000-000000000011'; s2 uuid := 'b9000000-0000-0000-0000-000000000012';
  s3 uuid := 'b9000000-0000-0000-0000-000000000013'; s4 uuid := 'b9000000-0000-0000-0000-000000000014';
  c1 uuid := 'c9000000-0000-0000-0000-000000000011'; c2 uuid := 'c9000000-0000-0000-0000-000000000012';
  answer jsonb; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s1, 'Prva Stijena', test.spot(47.5, 16.5), g2, 'active', now(), 'import'),
    (s2, 'Druga Stijena', test.spot(47.6, 16.6), g2, 'active', now(), 'import'),
    (s3, 'Treca Stijena', test.spot(47.7, 16.7), g2, 'active', now(), 'import'),
    (s4, 'Cetvrta Stijena', test.spot(47.8, 16.8), g2, 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via) values
    (c1, 'Prvi Centar', test.spot(47.5, 16.5), g2, 'active', now(), 'import'),
    (c2, 'Drugi Centar', test.spot(47.6, 16.6), g2, 'active', now(), 'import');
  perform test.as_user(g1);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(
      test.place(s1, 'active', 47.5, 16.5) || '{"name": "Prva Stijena Jug"}',
      test.place(s2, 'active', 47.6, 16.6) || '{"name": "Druga Stijena", "max_depth_m": 31}',
      test.place(s3, 'private', 47.7, 16.7) || '{"name": "Treca Stijena"}',
      test.place(s4, 'active', 47.8, 16.8) || jsonb_build_object('name', 'Cetvrta Stijena Stara', 'deleted_at', now())),
    'dive_centers', jsonb_build_array(
      test.place(c1, 'active', 47.5, 16.5) || '{"name": "Prvi Centar", "phone": "+385 5"}',
      test.place(c2, 'active', 47.6, 16.6) || '{"name": "Drugi Centar Sjever"}')));
  perform test.as_owner();
  assert test.late_edits(s1) = jsonb_build_array(jsonb_build_object('fields', '{"name": "Prva Stijena Jug"}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the first edited site was filed as %s', test.late_edits(s1));
  assert test.late_edits(s2) = jsonb_build_array(jsonb_build_object('fields', '{"max_depth_m": 31}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the second edited site was filed as %s', test.late_edits(s2));
  assert test.late_edits(s3) = '[]'::jsonb, format('a status-only change filed %s', test.late_edits(s3));
  assert test.late_edits(s4) = '[]'::jsonb, format('a tombstone filed %s', test.late_edits(s4));
  assert test.late_edits(c1) = jsonb_build_array(jsonb_build_object('fields', '{"phone": "+385 5"}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the first edited centre was filed as %s', test.late_edits(c1));
  assert test.late_edits(c2) = jsonb_build_array(jsonb_build_object('fields', '{"name": "Drugi Centar Sjever"}'::jsonb, 'note', null, 'by', g1, 'status', 'open')),
    format('the second edited centre was filed as %s', test.late_edits(c2));
  assert (select array_agg(x order by x) from unnest(test.ids(answer -> 'changes' -> 'dive_sites')) as x) = array[s1, s2, s3, s4],
    format('the push answered the sites %s, not the four held', test.ids(answer -> 'changes' -> 'dive_sites'));
  assert (select array_agg(x order by x) from unnest(test.ids(answer -> 'changes' -> 'dive_centers')) as x) = array[c1, c2],
    format('the push answered the centres %s, not the two held', test.ids(answer -> 'changes' -> 'dive_centers'));
  assert (select count(*) from public.dive_sites where id in (s1, s2, s3, s4) and status = 'active' and deleted_at is null and max_depth_m is null
            and name in ('Prva Stijena', 'Druga Stijena', 'Treca Stijena', 'Cetvrta Stijena')) = 4
     and (select count(*) from public.dive_centers where id in (c1, c2) and phone is null and name in ('Prvi Centar', 'Drugi Centar')) = 2,
    'the push changed a held place';
end $$;

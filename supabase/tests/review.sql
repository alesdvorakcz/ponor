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

\echo case: an old build's active is a share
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
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'pending', 'a rejected place shared again by a trusted diver did not go to review';
  assert (select approved_at is null and rejected_at = rejected and rejection_note = 'Not a dive site' from public.dive_sites where id = s),
    'sharing a rejected place again lost its rejection or approved it';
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

\echo case: a guest's first push keeps private places private and shares a legacy active one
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

\echo case: the owner's insert passes through
do $$ declare s uuid := 'b3000000-0000-0000-0000-000000000009'; begin
  insert into public.dive_sites (id, name, status) values (s, 'Imported', 'active');
  assert (select status = 'active' and approved_at is null from public.dive_sites where id = s), 'the owner''s insert did not keep its status';
  update public.dive_sites set status = 'hidden', approved_at = now(), approved_via = 'review' where id = s;
  assert (select status = 'hidden' and approved_via = 'review' from public.dive_sites where id = s), 'the owner''s update did not pass through';
end $$;

\echo case: a client keeps a public place's status and cannot write a review column (the trigger alone)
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

\echo case: trust counts approvals through review on both tables, and the admin's word overrides it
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

\echo case: my_standing tells the caller whether they are trusted, and nothing else
do $$ declare answer jsonb; begin
  perform test.as_user('a3000000-0000-0000-0000-000000000004');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer = '{"trusted": true}'::jsonb, format('a trusted diver''s standing reads %s', answer);
  perform test.as_user('a3000000-0000-0000-0000-000000000001');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer = '{"trusted": false}'::jsonb, format('an untrusted diver''s standing reads %s', answer);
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
\echo case: a trusted creator's tombstone of a place in review keeps it in review, unapproved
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

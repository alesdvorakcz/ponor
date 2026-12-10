-- Server-side tests for #56 (file 13): who the admin is. One `\echo case: <name>` line before each block.
-- Run: SECTION=56 PONOR_PG_CONTAINER=ponor-pg56 supabase/tests/run.sh fresh supabase/tests/admin.sql

create schema test;
grant usage on schema test to anon, authenticated;

-- The helpers of review.sql: `set role` inside a function persists for the session.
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

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005601', 'diver@example.com'),
  ('00000000-0000-0000-0000-000000005602', 'admin@example.com')
  on conflict do nothing;

\echo case: a diver is not the admin
do $$ declare refused boolean := false; begin
  perform test.as_user('00000000-0000-0000-0000-000000005601');
  assert public.caller_is_admin() = false, 'a diver is the admin';
  -- require_admin is granted to nobody, so a diver cannot call it; it is the admin functions
  -- (definers) that do, as their owner, with the caller's auth.uid().
  perform test.as_owner();
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005601', false);
  begin perform public.require_admin(); exception when insufficient_privilege then refused := true; end;
  perform test.as_owner();
  assert refused, 'require_admin let a diver through, or raised another code';
end $$;

\echo case: the admin is the admin
do $$ begin
  insert into public.admins (user_id) values ('00000000-0000-0000-0000-000000005602');
  perform test.as_user('00000000-0000-0000-0000-000000005602');
  assert public.caller_is_admin() = true, 'the admin is not the admin';
  perform test.as_owner();
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005602', false);
  perform public.require_admin();
  perform test.as_owner();
  -- and the other diver still is not
  perform test.as_user('00000000-0000-0000-0000-000000005601');
  assert public.caller_is_admin() = false, 'a diver became the admin with the admin';
  perform test.as_owner();
end $$;

\echo case: require_admin says admin only, with 42501
do $$ declare state text; msg text; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005601', false);
  begin perform public.require_admin(); exception when others then get stacked diagnostics state = returned_sqlstate, msg = message_text; end;
  assert state = '42501' and msg = 'admin only', format('got %s %s', state, msg);
  -- no one signed in at all
  perform set_config('request.jwt.claim.sub', '', false);
  state := null;
  begin perform public.require_admin(); exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '42501', format('a call with no one signed in got %s', state);
end $$;

\echo case: a guest cannot ask
do $$ declare refused boolean := false; begin
  perform test.as_guest();
  begin perform public.caller_is_admin(); exception when insufficient_privilege then refused := true; end;
  perform test.as_owner();
  assert refused, 'a guest called caller_is_admin';
end $$;

\echo case: deleting the admin's account removes the row
do $$ begin
  assert exists (select 1 from public.admins where user_id = '00000000-0000-0000-0000-000000005602'), 'no admin row';
  delete from auth.users where id = '00000000-0000-0000-0000-000000005602';
  assert not exists (select 1 from public.admins), 'the admin row outlived the account';
end $$;

\echo case: admins is closed
do $$ declare refused int := 0; r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005601', false);
    execute format('set role %I', r);
    begin perform 1 from public.admins; exception when insufficient_privilege then refused := refused + 1; end;
    begin insert into public.admins (user_id) values ('00000000-0000-0000-0000-000000005601'); exception when insufficient_privilege then refused := refused + 1; end;
    reset role;
  end loop;
  assert refused = 4, format('%s of 4 refused with 42501', refused);
  assert not exists (select 1 from public.admins), 'a client wrote to admins';
end $$;

-- ─── The wrappers (Task 2) ───────────────────────────────────────────────────────────────

create function test.admin_calls() returns text[] language sql as $$
  select array['admin_apply_place_edit', 'admin_approve_place', 'admin_close_report', 'admin_edit_place', 'admin_hide_place',
               'admin_merge_place', 'admin_reinstate_diver', 'admin_reject_place', 'admin_reject_place_edit',
               'admin_suspend_diver', 'admin_unhide_place']
$$;
grant execute on function test.admin_calls() to anon, authenticated;

create function test.refuses(p_sql text, p_state text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlstate = p_state then return true; end if;
  raise;
end $$;
grant execute on function test.refuses(text, text) to anon, authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005603', 'admin2@example.com')
  on conflict do nothing;
insert into public.admins (user_id) values ('00000000-0000-0000-0000-000000005603') on conflict do nothing;

\echo case: every admin function refuses a diver and a guest
do $$ declare f record; n integer := 0; state text; args text; begin
  for f in select p.oid::regprocedure as sig, p.proname, p.pronargs from pg_proc as p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
              and p.proname = any (test.admin_calls()) order by p.proname loop
    n := n + 1;
    assert not has_function_privilege('anon', f.sig, 'execute'), format('anon may execute %s', f.sig);
    args := (select string_agg('null', ', ') from generate_series(1, f.pronargs));
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005601', false);
    set role authenticated;
    state := null;
    begin execute format('select public.%I(%s)', f.proname, args);
    exception when others then get stacked diagnostics state = returned_sqlstate; end;
    reset role;
    assert state = '42501', format('%s as a diver answered %s, not 42501', f.sig, state);
    perform set_config('request.jwt.claim.sub', '', false);
    set role authenticated;
    state := null;
    begin execute format('select public.%I(%s)', f.proname, args);
    exception when others then get stacked diagnostics state = returned_sqlstate; end;
    reset role;
    assert state = '42501', format('%s with no one signed in answered %s, not 42501', f.sig, state);
  end loop;
  assert n = 11, format('%s admin functions, not the eleven wrappers', n);
end $$;

\echo case: approve through the wrapper equals approve as the owner
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  a uuid := 'b5600000-0000-0000-0000-000000000001'; b uuid := 'b5600000-0000-0000-0000-000000000002'; begin
  insert into public.dive_sites (id, name, location, created_by, status, updated_at) values
    (a, 'Wrapped A', extensions.st_setsrid(extensions.st_makepoint(14.1, 45.1), 4326)::extensions.geography, u, 'pending', '2026-01-01'),
    (b, 'Wrapped B', extensions.st_setsrid(extensions.st_makepoint(14.1, 45.1), 4326)::extensions.geography, u, 'pending', '2026-01-01');
  perform public.approve_place('site', a);
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_approve_place('site', b);
  perform test.as_owner();
  assert (select status = 'active' and approved_via = 'review' and approved_at is not null and updated_at > '2026-01-01' from public.dive_sites where id = a), 'the owner''s approve is not what the test expects';
  assert (select x.status = y.status and x.approved_via = y.approved_via and (x.approved_at is not null) = (y.approved_at is not null)
                 and (x.updated_at > '2026-01-01') = (y.updated_at > '2026-01-01')
            from public.dive_sites as x, public.dive_sites as y where x.id = a and y.id = b), 'the wrapper approved differently';
end $$;

\echo case: codes pass through
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  pub uuid := 'b5600000-0000-0000-0000-000000000011'; pend uuid := 'b5600000-0000-0000-0000-000000000012'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (pub, 'Codes public', extensions.st_setsrid(extensions.st_makepoint(14.2, 45.2), 4326)::extensions.geography, u, 'active', now(), 'import');
  insert into public.dive_sites (id, name, location, created_by, status) values
    (pend, 'Codes pending', extensions.st_setsrid(extensions.st_makepoint(14.2, 45.2), 4326)::extensions.geography, u, 'pending');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_approve_place(%L, %L)', 'site', 'b5600000-0000-0000-0000-0000000000ff'), 'P0002'), 'unknown place not P0002';
  assert test.refuses(format('select public.admin_approve_place(%L, %L)', 'site', pub), '55000'), 'a public site approved, not 55000';
  assert test.refuses(format('select public.admin_reject_place(%L, %L, %L)', 'site', pend, repeat('n', 501)), '22001'), 'a 501-character note not 22001';
  assert test.refuses(format('select public.admin_edit_place(%L, %L, %L::jsonb)', 'site', pub, '{"nope": 1}'), '42703'), 'an unknown field not 42703';
  assert test.refuses(format('select public.admin_approve_place(%L, %L)', 'wreck', pend), '22023'), 'an unknown kind not 22023';
  perform test.as_owner();
end $$;

\echo case: the merge takes earlier merges along
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601'; moved integer;
  a uuid := 'b5600000-0000-0000-0000-000000000021'; b uuid := 'b5600000-0000-0000-0000-000000000022'; c uuid := 'b5600000-0000-0000-0000-000000000023';
  d uuid := 'd5600000-0000-0000-0000-000000000021'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (a, 'Merge A', extensions.st_setsrid(extensions.st_makepoint(14.3, 45.3), 4326)::extensions.geography, u, 'active', now(), 'import'),
    (b, 'Merge B', extensions.st_setsrid(extensions.st_makepoint(14.3, 45.3), 4326)::extensions.geography, u, 'active', now(), 'import'),
    (c, 'Merge C', extensions.st_setsrid(extensions.st_makepoint(14.3, 45.3), 4326)::extensions.geography, u, 'active', now(), 'import');
  perform public.merge_place('site', c, b);
  insert into public.dives (id, user_id, date, site_id, site_name) values (d, u, '2026-05-05', b, 'Merge B');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  moved := public.admin_merge_place('site', b, a);
  perform test.as_owner();
  assert moved = 1, format('moved %s, not 1', moved);
  assert (select merged_into = a and status = 'merged' from public.dive_sites where id = c), 'the earlier merge was not moved to the new survivor';
  assert (select merged_into = a and status = 'merged' from public.dive_sites where id = b), 'B is not merged into A';
  assert (select status = 'active' and merged_into is null from public.dive_sites where id = a), 'the survivor changed';
  -- The server does not touch a dive: the device repoints it on its next pull (DESIGN.md §10, M2r).
  assert (select site_name = 'Merge B' from public.dives where id = d), 'the dive''s name snapshot changed';
end $$;

\echo case: p_close_note closes one note, and a wrong note rolls back
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  s uuid := 'b5600000-0000-0000-0000-000000000031'; other uuid := 'b5600000-0000-0000-0000-000000000032';
  n1 uuid := '15600000-0000-0000-0000-000000000031'; n2 uuid := '15600000-0000-0000-0000-000000000032'; n3 uuid := '15600000-0000-0000-0000-000000000033'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s, 'Noted', extensions.st_setsrid(extensions.st_makepoint(14.4, 45.4), 4326)::extensions.geography, u, 'active', now(), 'import'),
    (other, 'Noted elsewhere', extensions.st_setsrid(extensions.st_makepoint(14.4, 45.4), 4326)::extensions.geography, u, 'active', now(), 'import');
  insert into public.dive_site_review_notes (id, site_id, kind, note) values
    (n1, s, 'name', 'one'), (n2, s, 'position', 'two'), (n3, other, 'name', 'three');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_edit_place('site', s, '{"name": "Noted, renamed"}'::jsonb, n1);
  perform test.as_owner();
  assert (select status = 'resolved' from public.dive_site_review_notes where id = n1), 'the named note was not closed';
  assert (select status = 'open' from public.dive_site_review_notes where id = n2), 'the other note was closed too';
  assert (select name = 'Noted, renamed' from public.dive_sites where id = s), 'the edit was not applied';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_edit_place(%L, %L, %L::jsonb, %L)', 'site', s, '{"name": "Should roll back"}', n3), '55000'),
    'a note of another site was accepted';
  assert test.refuses(format('select public.admin_edit_place(%L, %L, %L::jsonb, %L)', 'site', s, '{"name": "Should roll back"}', n1), '55000'),
    'a closed note was accepted';
  perform test.as_owner();
  assert (select name = 'Noted, renamed' from public.dive_sites where id = s), 'a refused call changed the place';
  assert (select status = 'open' from public.dive_site_review_notes where id = n3), 'a note of another site was closed';
end $$;

\echo case: hide closes its note
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  s uuid := 'b5600000-0000-0000-0000-000000000041'; n uuid := '15600000-0000-0000-0000-000000000041'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s, 'Hidden soon', extensions.st_setsrid(extensions.st_makepoint(14.5, 45.5), 4326)::extensions.geography, u, 'active', now(), 'import');
  insert into public.dive_site_review_notes (id, site_id, kind, note) values (n, s, 'name', 'gone');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_hide_place('site', s, n);
  perform test.as_owner();
  assert (select status = 'hidden' from public.dive_sites where id = s), 'the site is not hidden';
  assert (select status = 'resolved' from public.dive_site_review_notes where id = n), 'the note was not closed';
end $$;

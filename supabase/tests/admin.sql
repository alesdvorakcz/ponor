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
               'admin_suspend_diver', 'admin_unhide_place',
               'admin_close_review_note', 'admin_set_trust', 'admin_set_diver_note', 'admin_set_trusted_after',
               'admin_mark_research', 'admin_unmark_research',
               'admin_queue', 'admin_research_notes', 'admin_place', 'admin_search_places', 'admin_divers', 'admin_diver']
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
  assert n = 23, format('%s admin functions, not the twenty-three', n);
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

\echo case: apply and reject through the wrapper do what the originals do
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  s uuid := 'b5600000-0000-0000-0000-0000000000a1';
  e1 uuid := 'e5600000-0000-0000-0000-0000000000a1'; e2 uuid := 'e5600000-0000-0000-0000-0000000000a2'; e3 uuid := 'e5600000-0000-0000-0000-0000000000a3'; begin
  insert into public.dive_sites (id, name, location, max_depth_m, created_by, status, approved_at, approved_via) values
    (s, 'Edited', extensions.st_setsrid(extensions.st_makepoint(15.1, 45.1), 4326)::extensions.geography, 20, u, 'active', now(), 'import');
  insert into public.site_edits (id, site_id, suggested_by, fields) values
    (e1, s, u, '{"max_depth_m": 30}'), (e2, s, u, '{"max_depth_m": 31}'), (e3, s, u, '{"max_depth_m": 32}');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  -- without p_fields the diver's own values are written
  perform public.admin_apply_place_edit('site', e1);
  perform test.as_owner();
  assert (select max_depth_m = 30 from public.dive_sites where id = s), 'the diver''s value was not written';
  assert (select status = 'applied' from public.site_edits where id = e1), 'the suggestion was not marked applied';
  -- with p_fields the admin's values are
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_apply_place_edit('site', e2, '{"max_depth_m": 33}'::jsonb);
  perform test.as_owner();
  assert (select max_depth_m = 33 from public.dive_sites where id = s), 'the admin''s own value was not written';
  assert (select status = 'applied' from public.site_edits where id = e2), 'the second suggestion was not marked applied';
  -- a rejection touches the suggestion and not the place
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_reject_place_edit('site', e3);
  perform test.as_owner();
  assert (select status = 'rejected' from public.site_edits where id = e3), 'the suggestion was not rejected';
  assert (select max_depth_m = 33 from public.dive_sites where id = s), 'a rejection changed the place';
  -- and each is for an open suggestion only
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_apply_place_edit(%L, %L)', 'site', e1), '55000'), 'an applied suggestion applied again, not 55000';
  assert test.refuses(format('select public.admin_reject_place_edit(%L, %L)', 'site', e3), '55000'), 'a rejected suggestion rejected again, not 55000';
  perform test.as_owner();
end $$;

\echo case: unhide through the wrapper makes a hidden place public again
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601'; s uuid := 'b5600000-0000-0000-0000-0000000000a2'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s, 'Unhidden', extensions.st_setsrid(extensions.st_makepoint(15.2, 45.2), 4326)::extensions.geography, u, 'hidden', now(), 'import');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_unhide_place('site', s);
  perform test.as_owner();
  assert (select status = 'active' from public.dive_sites where id = s), 'the site is not public again';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_unhide_place(%L, %L)', 'site', s), '55000'), 'a public site unhidden, not 55000';
  perform test.as_owner();
end $$;

\echo case: closing a report through the wrapper, as acted and as dismissed
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  s uuid := 'b5600000-0000-0000-0000-0000000000a3';
  r1 uuid := '00000000-0000-7000-0000-0000000056a1'; r2 uuid := '00000000-0000-7000-0000-0000000056a2'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s, 'Reported', extensions.st_setsrid(extensions.st_makepoint(15.3, 45.3), 4326)::extensions.geography, u, 'active', now(), 'import');
  insert into public.reports (id, kind, target_id, reported_by, reason) values (r1, 'site', s, u, 'spam'), (r2, 'site', s, '00000000-0000-0000-0000-000000005603', 'other');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_close_report(r1, 'acted');
  perform public.admin_close_report(r2, 'dismissed');
  perform test.as_owner();
  assert (select status = 'acted' and closed_at is not null from public.reports where id = r1), 'the report was not closed as acted';
  assert (select status = 'dismissed' and closed_at is not null from public.reports where id = r2), 'the report was not closed as dismissed';
  assert (select status = 'active' from public.dive_sites where id = s), 'closing a report touched the place';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_close_report(%L, %L)', r1, 'acted'), '55000'), 'a closed report closed again, not 55000';
  perform test.as_owner();
end $$;

\echo case: suspending and reinstating through the wrapper
do $$ declare d uuid := '00000000-0000-0000-0000-000000005607'; counts jsonb;
  pend uuid := 'b5600000-0000-0000-0000-0000000000a4'; pub uuid := 'b5600000-0000-0000-0000-0000000000a5';
  e uuid := 'e5600000-0000-0000-0000-0000000000a4';
  r uuid := '00000000-0000-7000-0000-0000000056a3'; begin
  insert into auth.users (id, email) values (d, 'suspended@example.com');
  insert into public.dive_sites (id, name, location, created_by, status) values
    (pend, 'Suspended pending', extensions.st_setsrid(extensions.st_makepoint(15.4, 45.4), 4326)::extensions.geography, d, 'pending');
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (pub, 'Suspended public', extensions.st_setsrid(extensions.st_makepoint(15.4, 45.4), 4326)::extensions.geography, d, 'active', now(), 'review');
  insert into public.site_edits (id, site_id, suggested_by, fields) values (e, pub, d, '{"max_depth_m": 40}');
  insert into public.reports (id, kind, target_id, reported_by, reason) values (r, 'site', pub, d, 'other');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  counts := public.admin_suspend_diver(d, '  repeat spam  ');
  perform test.as_owner();
  assert counts = '{"places": 1, "suggestions": 1, "reports": 1}'::jsonb, format('the counts are %s', counts);
  assert (select suspended_at is not null and note = 'repeat spam' from public.contributors where user_id = d), 'the diver is not suspended with the note';
  assert (select status = 'private' and rejected_at is not null from public.dive_sites where id = pend), 'the place in review was not rejected';
  assert (select status = 'rejected' from public.site_edits where id = e), 'the open suggestion was not rejected';
  assert (select status = 'closed' from public.reports where id = r), 'the open report was not closed';
  assert (select status = 'active' from public.dive_sites where id = pub), 'a public place changed';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_suspend_diver(%L)', d), '55000'), 'a suspended diver suspended again, not 55000';
  perform public.admin_reinstate_diver(d);
  perform test.as_owner();
  assert (select suspended_at is null and note = 'repeat spam' from public.contributors where user_id = d), 'the diver is not reinstated, or the note went';
  assert (select status = 'private' from public.dive_sites where id = pend), 'reinstating brought the rejected place back';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_reinstate_diver(%L)', d), '55000'), 'a diver who is not suspended reinstated, not 55000';
  perform test.as_owner();
end $$;

-- ─── The admin's own writes (Task 3) ─────────────────────────────────────────────────────

\echo case: closing a research note
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  s uuid := 'b5600000-0000-0000-0000-000000000051'; n uuid := '15600000-0000-0000-0000-000000000051'; begin
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (s, 'Closing', extensions.st_setsrid(extensions.st_makepoint(14.6, 45.6), 4326)::extensions.geography, u, 'active', now(), 'import');
  insert into public.dive_site_review_notes (id, site_id, kind, note, updated_at) values (n, s, 'name', 'doubt', '2026-01-01');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_close_review_note(n);
  perform test.as_owner();
  assert (select status = 'resolved' and updated_at > '2026-01-01' from public.dive_site_review_notes where id = n), 'the note was not closed';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_close_review_note(%L)', n), '55000'), 'a closed note closed again, not 55000';
  assert test.refuses(format('select public.admin_close_review_note(%L)', '15600000-0000-0000-0000-0000000000ff'), 'P0002'), 'an unknown note not P0002';
  perform test.as_owner();
end $$;

\echo case: trust is always, never or the count
do $$ declare t uuid := '00000000-0000-0000-0000-000000005604'; begin
  insert into auth.users (id, email) values (t, 'trust@example.com');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_set_trust(%L, %L)', t, 'sometimes'), '22023'), 'an unknown word not 22023';
  assert test.refuses(format('select public.admin_set_trust(%L, %L)', '00000000-0000-0000-0000-0000000056ff', 'always'), 'P0002'), 'an unknown account not P0002';
  perform public.admin_set_trust(t, 'always');
  perform test.as_owner();
  assert public.is_trusted(t), 'always did not make the diver trusted with no approvals';
  assert (select trust = 'always' from public.contributors where user_id = t), 'trust not stored';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_set_trust(t, 'never');
  perform test.as_owner();
  assert not public.is_trusted(t), 'never left the diver trusted';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_set_trust(t, null);
  perform test.as_owner();
  assert (select trust is null from public.contributors where user_id = t), 'null did not clear the word';
  assert not public.is_trusted(t), 'a diver with no approvals is trusted by the count';
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via)
    select gen_random_uuid(), 'Counted ' || i, extensions.st_setsrid(extensions.st_makepoint(14.7, 45.7), 4326)::extensions.geography, t, 'active', now(), 'review'
      from generate_series(1, 3) as i;
  assert public.is_trusted(t), 'three approvals through review did not make the diver trusted once the word was cleared';
end $$;

\echo case: the admin's note on a diver
do $$ declare t uuid := '00000000-0000-0000-0000-000000005605'; begin
  insert into auth.users (id, email) values (t, 'noted@example.com');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_set_diver_note(%L, %L)', t, repeat('n', 1001)), '22001'), '1001 characters not 22001';
  assert test.refuses(format('select public.admin_set_diver_note(%L, %L)', '00000000-0000-0000-0000-0000000056ff', 'x'), 'P0002'), 'an unknown account not P0002';
  perform public.admin_set_diver_note(t, '  a careful diver  ');
  perform test.as_owner();
  assert (select note = 'a careful diver' from public.contributors where user_id = t), 'the note was not trimmed and stored';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_set_diver_note(t, repeat('n', 1000));
  perform public.admin_set_diver_note(t, '  ');
  perform test.as_owner();
  assert (select note is null from public.contributors where user_id = t), 'a blank note was not stored as null';
end $$;

\echo case: the trust threshold
do $$ declare t uuid := '00000000-0000-0000-0000-000000005606'; begin
  insert into auth.users (id, email) values (t, 'threshold@example.com');
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via)
    select gen_random_uuid(), 'Threshold ' || i, extensions.st_setsrid(extensions.st_makepoint(14.8, 45.8), 4326)::extensions.geography, t, 'active', now(), 'review'
      from generate_series(1, 4) as i;
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses('select public.admin_set_trusted_after(0)', '22023'), '0 not 22023';
  assert test.refuses('select public.admin_set_trusted_after(101)', '22023'), '101 not 22023';
  assert test.refuses('select public.admin_set_trusted_after(null)', '22023'), 'null not 22023';
  perform public.admin_set_trusted_after(5);
  perform test.as_owner();
  assert (select trusted_after_approvals = 5 from public.review_settings where id = 1), 'the threshold was not inserted';
  assert not public.is_trusted(t), 'four approvals trusted at a threshold of five';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_set_trusted_after(4);
  perform test.as_owner();
  assert (select count(*) = 1 and min(trusted_after_approvals) = 4 from public.review_settings), 'the row was not updated in place';
  assert public.is_trusted(t), 'four approvals did not trust at a threshold of four';
end $$;

\echo case: marking a site for research
do $$ declare u uuid := '00000000-0000-0000-0000-000000005601';
  pend uuid := 'b5600000-0000-0000-0000-000000000061'; pub uuid := 'b5600000-0000-0000-0000-000000000062';
  priv uuid := 'b5600000-0000-0000-0000-000000000063'; begin
  insert into public.dive_sites (id, name, location, created_by, status) values
    (pend, 'Mark pending', extensions.st_setsrid(extensions.st_makepoint(14.9, 45.9), 4326)::extensions.geography, u, 'pending'),
    (priv, 'Mark private', extensions.st_setsrid(extensions.st_makepoint(14.9, 45.9), 4326)::extensions.geography, u, 'private');
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via) values
    (pub, 'Mark public', extensions.st_setsrid(extensions.st_makepoint(14.9, 45.9), 4326)::extensions.geography, u, 'active', now(), 'import');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_mark_research(%L)', priv), '55000'), 'a private site marked, not 55000';
  assert test.refuses(format('select public.admin_mark_research(%L)', 'b5600000-0000-0000-0000-0000000000ff'), 'P0002'), 'an unknown site not P0002';
  perform public.admin_mark_research(pub);
  perform public.admin_mark_research(pub);
  perform public.admin_mark_research(pend);
  perform test.as_owner();
  assert (select count(*) = 1 from public.dive_site_review_notes where site_id = pub and kind = 'research' and status = 'open'
                and note = 'Research first' and research_version is null and researched_at is null), 'a second mark did not stay one open note';
  assert (select count(*) = 1 from public.dive_site_review_notes where site_id = pend and kind = 'research' and status = 'open'), 'a pending site was not marked';
  -- the import's rerun deletes research's own open notes only
  delete from public.dive_site_review_notes where research_version is not null and status = 'open';
  assert (select count(*) = 1 from public.dive_site_review_notes where site_id = pub and kind = 'research' and status = 'open'), 'a rerun took the admin''s mark';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_unmark_research(pub);
  perform public.admin_unmark_research(pub);
  perform public.admin_unmark_research(priv);
  perform test.as_owner();
  assert (select status = 'resolved' and updated_at > created_at - interval '1 second' from public.dive_site_review_notes where site_id = pub and kind = 'research'), 'the mark was not resolved';
  assert (select count(*) = 1 from public.dive_site_review_notes where site_id = pub and kind = 'research'), 'unmarking twice made another note';
  -- marking again after a close opens a new one
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_mark_research(pub);
  perform test.as_owner();
  assert (select count(*) = 1 from public.dive_site_review_notes where site_id = pub and kind = 'research' and status = 'open'), 'a closed mark was not reopened as a new note';
end $$;


-- ─── The admin's reads (Task 4) ──────────────────────────────────────────────────────────
--
-- Seed. Three divers (alice trusted by word, bob plain, carol suspended), sites in each state
-- in country ZZ, a centre, suggestions of all three origins, a report on a hidden site and one on a
-- place that is gone, review notes of every kind on a verified and an unclear site, two dives.

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005611', 'alice@example.com'),
  ('00000000-0000-0000-0000-000000005612', 'bob@example.net'),
  ('00000000-0000-0000-0000-000000005613', 'carol@example.org'),
  ('00000000-0000-0000-0000-000000005614', 'dora@example.com')
  on conflict do nothing;

do $$ declare alice uuid := '00000000-0000-0000-0000-000000005611'; bob uuid := '00000000-0000-0000-0000-000000005612';
  carol uuid := '00000000-0000-0000-0000-000000005613'; begin
  insert into public.contributors (user_id, trust) values (alice, 'always');
  insert into public.contributors (user_id, trust, suspended_at, note) values (carol, 'always', now(), 'spam');
  insert into public.dive_sites (id, name, country, research, location, created_by, status, approved_at, approved_via, created_at) values
    ('c5600000-0000-0000-0000-000000000001', 'Kelly pending', 'ZZ', null, extensions.st_setsrid(extensions.st_makepoint(10.0, 40.0), 4326)::extensions.geography, alice, 'pending', null, null, '2026-02-01'),
    ('c5600000-0000-0000-0000-000000000002', 'Stončica', 'ZZ', 'verified', extensions.st_setsrid(extensions.st_makepoint(10.001, 40.0), 4326)::extensions.geography, bob, 'active', now(), 'review', '2026-01-01'),
    ('c5600000-0000-0000-0000-000000000003', 'Unclear reef', 'ZZ', 'unclear', extensions.st_setsrid(extensions.st_makepoint(11.0, 41.0), 4326)::extensions.geography, null, 'active', now(), 'import', '2026-01-02'),
    ('c5600000-0000-0000-0000-000000000004', 'Verified reef', 'ZZ', 'verified', extensions.st_setsrid(extensions.st_makepoint(12.0, 42.0), 4326)::extensions.geography, null, 'active', now(), 'import', '2026-01-03'),
    ('c5600000-0000-0000-0000-000000000005', 'Secret stonc', 'ZZ', null, extensions.st_setsrid(extensions.st_makepoint(13.0, 43.0), 4326)::extensions.geography, alice, 'private', null, null, '2026-01-04'),
    ('c5600000-0000-0000-0000-000000000006', 'Hidden stonc', 'ZZ', null, extensions.st_setsrid(extensions.st_makepoint(14.0, 44.0), 4326)::extensions.geography, bob, 'hidden', now(), 'import', '2026-01-05'),
    ('c5600000-0000-0000-0000-000000000007', 'Merged stonc', 'ZZ', null, extensions.st_setsrid(extensions.st_makepoint(10.001, 40.0), 4326)::extensions.geography, bob, 'merged', now(), 'import', '2026-01-06'),
    ('c5600000-0000-0000-0000-000000000008', 'Deleted stonc', 'ZZ', null, extensions.st_setsrid(extensions.st_makepoint(15.0, 45.0), 4326)::extensions.geography, bob, 'active', now(), 'import', '2026-01-07');
  update public.dive_sites set merged_into = 'c5600000-0000-0000-0000-000000000002' where id = 'c5600000-0000-0000-0000-000000000007';
  update public.dive_sites set deleted_at = now() where id = 'c5600000-0000-0000-0000-000000000008';
  -- dora's one place went public through trust, and her word has since been reset to the count
  insert into public.dive_sites (id, name, country, research, location, created_by, status, approved_at, approved_via, created_at) values
    ('c5600000-0000-0000-0000-000000000009', 'Dora''s reef', 'DD', 'verified', extensions.st_setsrid(extensions.st_makepoint(16.0, 46.0), 4326)::extensions.geography, '00000000-0000-0000-0000-000000005614', 'active', now(), 'trusted', '2026-01-09');
  insert into public.dive_site_review_notes (id, site_id, kind, note, researched_at, created_at) values
    ('15600000-0000-0000-0000-000000000109', 'c5600000-0000-0000-0000-000000000009', 'name', 'dora name', '2026-03-09', '2026-03-09');
  insert into public.dive_centers (id, name, country, location, created_by, status, approved_at, approved_via, created_at) values
    ('ce560000-0000-0000-0000-000000000001', 'Stonc dive centre', 'ZZ', extensions.st_setsrid(extensions.st_makepoint(10.0, 40.001), 4326)::extensions.geography, alice, 'active', now(), 'review', '2026-01-08');
  -- notes: name on the verified site, position and identity on the unclear one, conflict on Stončica;
  -- an identity note on a verified site, a region note, a closed name note, a note on a pending site: none listed
  insert into public.dive_site_review_notes (id, site_id, kind, note, researched_at, created_at) values
    ('15600000-0000-0000-0000-000000000101', 'c5600000-0000-0000-0000-000000000004', 'name', 'name doubt', '2026-03-01', '2026-03-01'),
    ('15600000-0000-0000-0000-000000000102', 'c5600000-0000-0000-0000-000000000003', 'position', 'pin doubt', '2026-03-02', '2026-03-02'),
    ('15600000-0000-0000-0000-000000000103', 'c5600000-0000-0000-0000-000000000003', 'identity', 'identity doubt', '2026-03-03', '2026-03-03'),
    ('15600000-0000-0000-0000-000000000104', 'c5600000-0000-0000-0000-000000000002', 'conflict', 'sources disagree', '2026-03-04', '2026-03-04'),
    ('15600000-0000-0000-0000-000000000105', 'c5600000-0000-0000-0000-000000000004', 'identity', 'verified identity', '2026-03-05', '2026-03-05'),
    ('15600000-0000-0000-0000-000000000106', 'c5600000-0000-0000-0000-000000000004', 'region', 'region doubt', '2026-03-06', '2026-03-06'),
    ('15600000-0000-0000-0000-000000000107', 'c5600000-0000-0000-0000-000000000001', 'name', 'pending name', '2026-03-07', '2026-03-07');
  insert into public.dive_site_review_notes (id, site_id, kind, note, status, created_at) values
    ('15600000-0000-0000-0000-000000000108', 'c5600000-0000-0000-0000-000000000004', 'name', 'closed one', 'resolved', '2026-03-08');
  insert into public.dive_site_facts (id, site_id, field, value, source, evidence_check, scope, published) values
    ('fa560000-0000-0000-0000-000000000001', 'c5600000-0000-0000-0000-000000000002', 'max_depth_m', '28'::jsonb, '{"url": "https://example.com/a"}'::jsonb, 'verified', 'site', 'true'::jsonb);
  -- suggestions of three origins on Stončica, one on the centre
  insert into public.site_edits (id, site_id, suggested_by, fields, note, origin, created_at) values
    ('e5600000-0000-0000-0000-000000000001', 'c5600000-0000-0000-0000-000000000002', bob, '{"max_depth_m": 30}', null, null, '2026-04-01'),
    ('e5600000-0000-0000-0000-000000000002', 'c5600000-0000-0000-0000-000000000002', bob, '{"max_depth_m": 31}', 'late', 'late edit', '2026-04-02'),
    ('e5600000-0000-0000-0000-000000000003', 'c5600000-0000-0000-0000-000000000002', null, '{"max_depth_m": 32}', 'import', 'import', '2026-04-03');
  insert into public.center_edits (id, center_id, suggested_by, fields, created_at) values
    ('ed560000-0000-0000-0000-000000000001', 'ce560000-0000-0000-0000-000000000001', alice, '{"phone": "123"}', '2026-04-04');
  -- a report on a hidden site and one on a place that does not exist
  insert into public.reports (id, kind, target_id, reported_by, reason, note, created_at) values
    ('00000000-0000-7000-0000-000000005601', 'site', 'c5600000-0000-0000-0000-000000000006', bob, 'wrong', 'it is not here', '2026-04-05'),
    ('00000000-0000-7000-0000-000000005602', 'site', 'c5600000-0000-0000-0000-0000000000ee', alice, 'wrong', null, '2026-04-06');
  insert into public.dives (id, user_id, date, site_id, site_name) values
    ('d5600000-0000-0000-0000-000000000101', alice, '2026-05-01', 'c5600000-0000-0000-0000-000000000002', 'Stončica'),
    ('d5600000-0000-0000-0000-000000000102', bob, '2026-05-02', 'c5600000-0000-0000-0000-000000000002', 'Stončica');
  insert into public.dives (id, user_id, date, site_id, site_name, deleted_at) values
    ('d5600000-0000-0000-0000-000000000103', bob, '2026-05-03', 'c5600000-0000-0000-0000-000000000002', 'Stončica', now());
  -- the admin's mark on the pending site and on Stončica
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  perform public.admin_mark_research('c5600000-0000-0000-0000-000000000001');
  perform public.admin_mark_research('c5600000-0000-0000-0000-000000000002');
  perform test.as_owner();
end $$;

\echo case: admin_queue lists the waiting, oldest first, with addresses and positions
do $$ declare q jsonb; item jsonb; prev timestamptz; mine int := 0; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  q := public.admin_queue();
  perform test.as_owner();
  assert jsonb_typeof(q) = 'array', 'not an array';
  prev := '-infinity';
  for item in select value from jsonb_array_elements(q) loop
    assert (item ->> 'created_at')::timestamptz >= prev, 'not oldest first';
    prev := (item ->> 'created_at')::timestamptz;
  end loop;
  -- every column of the view and the added ones are on every row
  assert (select bool_and(value ?& array['item','kind','place_id','edit_id','name','diver','approvals','rejected_at','rejection_note','nearby',
                                         'origin','note','proposed','current','created_at','reason','flagged','diver_email','latitude','longitude',
                                         'research_requested_at','place_status'])
            from jsonb_array_elements(q)), 'a key is missing';
  select * into item from jsonb_array_elements(q) as e(value) where value ->> 'place_id' = 'c5600000-0000-0000-0000-000000000001' and value ->> 'item' = 'place';
  assert item is not null, 'the pending place is not in the queue';
  assert item ->> 'diver_email' = 'alice@example.com', 'no creator address';
  assert (item ->> 'latitude')::float8 = 40.0 and (item ->> 'longitude')::float8 = 10.0, 'the position is not the place''s';
  assert item ->> 'research_requested_at' like '%Z' and item ->> 'created_at' like '%Z', 'the mark and created_at do not end in Z';
  assert (select bool_and(value ->> 'created_at' like '%Z' and (value ->> 'rejected_at' is null or value ->> 'rejected_at' like '%Z')) from jsonb_array_elements(q) as e(value)), 'a queue timestamp does not end in Z';
  assert item -> 'place_status' = 'null'::jsonb, 'a place item has a place_status';
  assert jsonb_array_length(item -> 'nearby') = 1 and item -> 'nearby' -> 0 ->> 'id' = 'c5600000-0000-0000-0000-000000000002'
         and (item -> 'nearby' -> 0 ->> 'latitude')::float8 = 40.0 and (item -> 'nearby' -> 0 ->> 'longitude')::float8 = 10.001
         and (item -> 'nearby' -> 0 ->> 'distance_m') is not null and item -> 'nearby' -> 0 ->> 'status' = 'active', 'nearby is not id, name, status, distance and position';
  -- suggestions: three on the site, one on the centre
  select count(*) into mine from jsonb_array_elements(q) as e(value) where value ->> 'item' = 'suggestion' and value ->> 'place_id' in
    ('c5600000-0000-0000-0000-000000000002', 'ce560000-0000-0000-0000-000000000001');
  assert mine = 4, format('%s suggestions, not 4', mine);
  assert (select count(*) = 3 and bool_and(value ->> 'place_status' = 'active' and value -> 'nearby' = 'null'::jsonb
                                          and value ->> 'research_requested_at' is null)
            from jsonb_array_elements(q) as e(value) where value ->> 'item' = 'suggestion' and value ->> 'kind' = 'site' and value ->> 'place_id' = 'c5600000-0000-0000-0000-000000000002'),
    'a suggestion row is not as expected';
  assert (select value ->> 'diver_email' is null from jsonb_array_elements(q) as e(value) where value ->> 'edit_id' = 'e5600000-0000-0000-0000-000000000003'),
    'a suggestion with no diver has an address';
  -- the report on the hidden site: its status and position; the one on a place that is gone
  select * into item from jsonb_array_elements(q) as e(value) where value ->> 'edit_id' = '00000000-0000-7000-0000-000000005601';
  assert item ->> 'item' = 'report' and item ->> 'place_status' = 'hidden' and item ->> 'diver_email' = 'bob@example.net'
         and (item ->> 'latitude')::float8 = 44.0, 'the report on a hidden site';
  select * into item from jsonb_array_elements(q) as e(value) where value ->> 'edit_id' = '00000000-0000-7000-0000-000000005602';
  assert item -> 'place_status' = 'null'::jsonb and item -> 'latitude' = 'null'::jsonb and item -> 'name' = 'null'::jsonb, 'the report on a gone place';
  -- what is not waiting is not listed
  assert not exists (select 1 from jsonb_array_elements(q) as e(value) where value ->> 'place_id' in
    ('c5600000-0000-0000-0000-000000000005', 'c5600000-0000-0000-0000-000000000008')), 'a private or deleted place is in the queue';
end $$;

\echo case: admin_queue is the view and nothing but the view
do $$ declare q jsonb; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  q := public.admin_queue();
  perform test.as_owner();
  assert jsonb_array_length(q) = (select count(*) from public.review_queue), 'a different number of rows than the view';
end $$;

\echo case: admin_research_notes counts one of each kind and leaves out the rest
do $$ declare a jsonb; k text; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_research_notes(null, 'ZZ');
  assert (a ->> 'total')::int = 4, format('total %s', a ->> 'total');
  assert a -> 'by_kind' = '{"name": 1, "position": 1, "conflict": 1, "unconfirmed": 1}'::jsonb, format('by_kind %s', a -> 'by_kind');
  assert a -> 'by_country' = '[{"country": "ZZ", "n": 4}, {"country": "DD", "n": 1}]'::jsonb, format('by_country %s', a -> 'by_country');
  a := public.admin_research_notes(null, null);
  assert a -> 'by_country' = '[{"country": "ZZ", "n": 4}, {"country": "DD", "n": 1}]'::jsonb, format('unfiltered by_country %s (a null country is not listed)', a -> 'by_country');
  assert (a -> 'items' -> 0 ->> 'researched_at') like '%Z', 'a research note''s timestamp does not end in Z';
  a := public.admin_research_notes(null, 'ZZ');
  assert (select array_agg(value ->> 'kind') from jsonb_array_elements(a -> 'items')) = array['name', 'position', 'conflict', 'unconfirmed'], 'not name, position, conflict, unconfirmed';
  assert not exists (select 1 from jsonb_array_elements(a -> 'items') as e(value) where value ->> 'note' in ('verified identity', 'region doubt', 'closed one', 'pending name', 'Research first')),
    'a note that is not research''s is listed';
  assert (a -> 'items' -> 0) = jsonb_build_object('id', '15600000-0000-0000-0000-000000000101', 'kind', 'name', 'note', 'name doubt',
           'researched_at', (a -> 'items' -> 0 -> 'researched_at'), 'site_id', 'c5600000-0000-0000-0000-000000000004', 'name', 'Verified reef',
           'country', 'ZZ', 'latitude', 42.0, 'longitude', 12.0), format('item shape %s', a -> 'items' -> 0);
  -- a kind
  a := public.admin_research_notes('unconfirmed', 'ZZ');
  assert (a ->> 'total')::int = 1 and a -> 'items' -> 0 ->> 'note' = 'identity doubt' and a -> 'items' -> 0 ->> 'kind' = 'unconfirmed', 'unconfirmed is not the unclear site''s identity note';
  assert a -> 'by_kind' = '{"name": 1, "position": 1, "conflict": 1, "unconfirmed": 1}'::jsonb, 'by_kind follows the kind filter';
  -- a country that has none
  a := public.admin_research_notes(null, 'YY');
  assert (a ->> 'total')::int = 0 and a -> 'items' = '[]'::jsonb and a -> 'by_kind' = '{"name": 0, "position": 0, "conflict": 0, "unconfirmed": 0}'::jsonb, 'an empty country is not empty';
  -- paging
  a := public.admin_research_notes(null, 'ZZ', 2, 2);
  assert (a ->> 'total')::int = 4 and (select array_agg(value ->> 'kind') from jsonb_array_elements(a -> 'items')) = array['conflict', 'unconfirmed'], 'the second page';
  a := public.admin_research_notes(null, 'ZZ', 2, 0);
  assert (select array_agg(value ->> 'kind') from jsonb_array_elements(a -> 'items')) = array['name', 'position'], 'the first page';
  assert test.refuses(format('select public.admin_research_notes(%L)', 'research'), '22023'), 'the research mark is a kind to list';
  perform test.as_owner();
end $$;

\echo case: admin_place on a private site is P0002, a deleted one too, a public one is whole
do $$ declare a jsonb; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert test.refuses(format('select public.admin_place(%L, %L)', 'site', 'c5600000-0000-0000-0000-000000000005'), 'P0002'), 'a private site is shown';
  assert test.refuses(format('select public.admin_place(%L, %L)', 'site', 'c5600000-0000-0000-0000-000000000008'), 'P0002'), 'a deleted site is shown';
  assert test.refuses(format('select public.admin_place(%L, %L)', 'site', 'c5600000-0000-0000-0000-0000000000ee'), 'P0002'), 'an unknown site is shown';
  assert test.refuses(format('select public.admin_place(%L, %L)', 'wreck', 'c5600000-0000-0000-0000-000000000002'), '22023'), 'an unknown kind';
  a := public.admin_place('site', 'c5600000-0000-0000-0000-000000000002');
  perform test.as_owner();
  assert a ->> 'kind' = 'site' and a ->> 'id' = 'c5600000-0000-0000-0000-000000000002' and a ->> 'status' = 'active', 'kind, id, status';
  assert a -> 'fields' ->> 'name' = 'Stončica' and (a -> 'fields' ->> 'latitude')::float8 = 40.0 and not (a -> 'fields' ? 'approved_at'), 'fields are not sync_site';
  assert (a ->> 'dives')::int = 2, format('%s dives, not 2 (a deleted one does not count)', a ->> 'dives');
  assert (a ->> 'open_suggestions')::int = 3 and (a ->> 'open_reports')::int = 0, 'suggestion and report counts';
  assert a ->> 'approved_via' = 'review' and a ->> 'created_by' = '00000000-0000-0000-0000-000000005612' and a ->> 'creator_email' = 'bob@example.net', 'approval and creator';
  assert a -> 'merged_here' = '[{"id": "c5600000-0000-0000-0000-000000000007", "name": "Merged stonc"}]'::jsonb, format('merged_here %s', a -> 'merged_here');
  assert jsonb_array_length(a -> 'notes') = 1 and a -> 'notes' -> 0 ->> 'kind' = 'conflict' and a -> 'notes' -> 0 ? 'researched_at', 'notes: the conflict note, not the mark';
  assert jsonb_array_length(a -> 'facts') = 1 and a -> 'facts' -> 0 ->> 'field' = 'max_depth_m' and a -> 'facts' -> 0 -> 'published' = 'true'::jsonb
         and a -> 'facts' -> 0 ->> 'evidence_check' = 'verified' and a -> 'facts' -> 0 ->> 'scope' = 'site' and a -> 'facts' -> 0 -> 'source' ->> 'url' = 'https://example.com/a', 'facts';
  assert a ->> 'research_requested_at' like '%Z' and a ->> 'created_at' like '%Z' and a ->> 'approved_at' like '%Z' and a -> 'notes' -> 0 ->> 'researched_at' like '%Z', 'a place timestamp does not end in Z';
  assert jsonb_array_length(a -> 'nearby') = 1 and a -> 'nearby' -> 0 ->> 'id' = 'c5600000-0000-0000-0000-000000000001'
         and a -> 'nearby' -> 0 ? 'latitude', 'nearby';
  assert a -> 'merged_into' = 'null'::jsonb and a -> 'merged_into_name' = 'null'::jsonb, 'merged_into';
  -- the merged one names its survivor; the hidden one counts its report
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_place('site', 'c5600000-0000-0000-0000-000000000007');
  assert a ->> 'status' = 'merged' and a ->> 'merged_into_name' = 'Stončica', 'a merged place does not name its survivor';
  a := public.admin_place('site', 'c5600000-0000-0000-0000-000000000006');
  assert a ->> 'status' = 'hidden' and (a ->> 'open_reports')::int = 1, 'a hidden place and its report';
  -- a centre has no notes or facts, and no mark
  a := public.admin_place('centre', 'ce560000-0000-0000-0000-000000000001');
  assert a ->> 'kind' = 'centre' and a -> 'notes' = '[]'::jsonb and a -> 'facts' = '[]'::jsonb and a -> 'research_requested_at' = 'null'::jsonb
         and (a ->> 'open_suggestions')::int = 1 and a -> 'nearby' = '[]'::jsonb, 'the centre';
  perform test.as_owner();
end $$;

\echo case: admin_search_places folds names, skips private and deleted, narrows by kind and status
do $$ declare a jsonb; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_search_places('stonc');
  perform test.as_owner();
  assert (select array_agg(value ->> 'name' order by value ->> 'name') from jsonb_array_elements(a) as e(value))
         = array['Hidden stonc', 'Merged stonc', 'Stonc dive centre', 'Stončica'], format('found %s', (select jsonb_agg(value ->> 'name') from jsonb_array_elements(a) as e(value)));
  assert not exists (select 1 from jsonb_array_elements(a) as e(value) where value ->> 'name' in ('Secret stonc', 'Deleted stonc')), 'a private or deleted place is found';
  -- Since #147 a hit names its creator by username too, made up for the account, so it is read apart.
  assert (select value - 'creator_username' = jsonb_build_object('kind', 'site', 'id', 'c5600000-0000-0000-0000-000000000002', 'name', 'Stončica', 'status', 'active', 'country', 'ZZ',
                    'latitude', 40.0, 'longitude', 10.001, 'dives', 2, 'creator_email', 'bob@example.net', 'created_at', '2026-01-01T00:00:00.000Z', 'merged_into_name', null)
                 and value ->> 'creator_username' ~ '^diver[0-9]{5}$'
            from jsonb_array_elements(a) as e(value) where value ->> 'name' = 'Stončica'), 'the hit''s shape';
  assert (select value ->> 'merged_into_name' = 'Stončica' from jsonb_array_elements(a) as e(value) where value ->> 'name' = 'Merged stonc'), 'a merged hit does not name its survivor';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert (select count(*) from jsonb_array_elements(public.admin_search_places('stonc', 'centre')) as e(value)) = 1, 'the centre only';
  assert (select array_agg(value ->> 'name') from jsonb_array_elements(public.admin_search_places('stonc', null, array['hidden', 'private'])) as e(value)) = array['Hidden stonc'],
    'statuses narrow, and private is never named in';
  assert jsonb_array_length(public.admin_search_places('stonc', null, null, 2)) = 2, 'the limit';
  assert jsonb_array_length(public.admin_search_places('zzzz-nothing')) = 0, 'a query that matches nothing';
  assert test.refuses(format('select public.admin_search_places(%L, %L)', 'x', 'wreck'), '22023'), 'an unknown kind';
  perform test.as_owner();
end $$;

\echo case: admin_search_places with nothing typed lists the newest first, each hit with the day it was added
do $$ declare a jsonb; b jsonb; ids text[]; begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_search_places(null, null);
  b := public.admin_search_places('   ', null);
  assert b = a, 'a blank query is not the same as none';
  ids := (select array_agg(value ->> 'id' order by ord) from jsonb_array_elements(a) with ordinality as e(value, ord)
           where value ->> 'id' like 'c5600000-%' or value ->> 'id' like 'ce560000-%');
  assert ids = array['c5600000-0000-0000-0000-000000000001', 'c5600000-0000-0000-0000-000000000009', 'ce560000-0000-0000-0000-000000000001',
                     'c5600000-0000-0000-0000-000000000007', 'c5600000-0000-0000-0000-000000000006', 'c5600000-0000-0000-0000-000000000004',
                     'c5600000-0000-0000-0000-000000000003', 'c5600000-0000-0000-0000-000000000002'], format('newest first: %s', ids);
  assert (select value ->> 'created_at' from jsonb_array_elements(a) as e(value) where value ->> 'id' = 'c5600000-0000-0000-0000-000000000001') = '2026-02-01T00:00:00.000Z',
    'the day it was added, in iso_z form';
  assert (select value ->> 'created_at' from jsonb_array_elements(public.admin_search_places('stonc')) as e(value) where value ->> 'name' = 'Stončica') = '2026-01-01T00:00:00.000Z',
    'a name search carries the day too';
  -- the kind and status filters, and the limit, hold with nothing typed
  assert (select array_agg(value ->> 'id' order by ord) from jsonb_array_elements(public.admin_search_places(null, 'site', array['hidden', 'merged'])) with ordinality as e(value, ord)
           where value ->> 'id' like 'c5600000-%') = array['c5600000-0000-0000-0000-000000000007', 'c5600000-0000-0000-0000-000000000006'], 'status narrows the newest';
  assert (select array_agg(value ->> 'id') from jsonb_array_elements(public.admin_search_places(null, 'centre')) as e(value) where value ->> 'id' like 'ce560000-%')
         = array['ce560000-0000-0000-0000-000000000001'], 'the centre kind';
  assert public.admin_search_places(null, null, null, 2) = jsonb_build_array(a -> 0, a -> 1), 'the limit takes the newest';
  -- a query still comes by folded name, not by date
  assert (select array_agg(value ->> 'name' order by ord) from jsonb_array_elements(public.admin_search_places('stonc')) with ordinality as e(value, ord))
         = array['Hidden stonc', 'Merged stonc', 'Stonc dive centre', 'Stončica'], 'a name search is by name';
  perform test.as_owner();
end $$;

\echo case: admin_search_places finds a site by another name
do $$ declare a jsonb; begin
  update public.dive_sites set alt_names = '["Zlatni Rat"]'::jsonb where id = 'c5600000-0000-0000-0000-000000000004';
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_search_places('zlatni');
  perform test.as_owner();
  assert jsonb_array_length(a) = 1 and a -> 0 ->> 'name' = 'Verified reef', 'another name is not searched';
end $$;

\echo case: admin_divers lists, filters and counts
do $$ declare a jsonb; d jsonb; accounts int := (select count(*) from auth.users); begin
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_divers('trusted');
  assert exists (select 1 from jsonb_array_elements(a -> 'items') as e(value) where value ->> 'email' = 'alice@example.com'), 'the always diver is not trusted';
  assert not exists (select 1 from jsonb_array_elements(a -> 'items') as e(value) where value ->> 'email' in ('bob@example.net', 'carol@example.org')), 'a plain or suspended diver is trusted';
  assert (a ->> 'total')::int = (a ->> 'trusted')::int, 'total of the trusted filter is not the trusted count';
  a := public.admin_divers('suspended');
  assert (select array_agg(value ->> 'email') from jsonb_array_elements(a -> 'items') as e(value)) = array['carol@example.org'], 'suspended';
  assert (a ->> 'suspended')::int = 1, 'the suspended count';
  a := public.admin_divers('contributed');
  assert exists (select 1 from jsonb_array_elements(a -> 'items') as e(value) where value ->> 'email' = 'bob@example.net'), 'bob contributed';
  -- dora's place went public through trust: approved_via = 'trusted', no approval through review
  a := public.admin_divers('contributed', 'dora');
  assert (a ->> 'total')::int = 1, 'a diver whose place went public through trust did not contribute';
  d := a -> 'items' -> 0;
  assert (d ->> 'published')::int = 1 and (d ->> 'approved')::int = 0 and (d ->> 'in_review')::int = 0, format('dora %s', d);
  assert d ->> 'created_at' like '%Z', 'a diver''s created_at does not end in Z';
  assert public.admin_diver('00000000-0000-0000-0000-000000005613') ->> 'suspended_at' like '%Z', 'suspended_at does not end in Z';
  a := public.admin_divers('contributed');
  assert not exists (select 1 from jsonb_array_elements(a -> 'items') as e(value) where value ->> 'email' = 'carol@example.org'), 'carol contributed nothing';
  a := public.admin_divers('all', 'EXAMPLE.net');
  assert (a ->> 'total')::int = 1 and a -> 'items' -> 0 ->> 'email' = 'bob@example.net', 'the address query';
  a := public.admin_divers('all', '%');
  assert (a ->> 'total')::int = 0, 'a percent sign matched as a pattern';
  a := public.admin_divers('all', null, 2, 1);
  assert jsonb_array_length(a -> 'items') = 2 and (a ->> 'total')::int = accounts, 'paging and the total';
  assert (a ->> 'threshold')::int = 4, format('threshold %s', a ->> 'threshold');
  -- ordered by address
  assert (select array_agg(value ->> 'email') = array_agg(value ->> 'email' order by lower(value ->> 'email'))
            from jsonb_array_elements(public.admin_divers('all', null, 500) -> 'items') as e(value)), 'not ordered by address';
  assert test.refuses(format('select public.admin_divers(%L)', 'everyone'), '22023'), 'an unknown filter';
  -- the counts
  a := public.admin_divers('all', 'example.net');
  d := a -> 'items' -> 0;
  assert (d ->> 'suggestions')::int = 2 and (d ->> 'suggestions_open')::int = 2 and (d ->> 'suggestions_applied')::int = 0 and (d ->> 'reports')::int = 1
         and (d ->> 'approved')::int = 1 and (d ->> 'published')::int = 1 and (d ->> 'in_review')::int = 0, format('bob %s', d);
  a := public.admin_divers('all', 'alice@');
  d := a -> 'items' -> 0;
  assert (d ->> 'in_review')::int = 1 and (d ->> 'not_added')::int = 0 and (d ->> 'suggestions')::int = 1 and (d ->> 'reports')::int = 1
         and d ->> 'trust' = 'always' and d -> 'trusted' = 'true'::jsonb and d -> 'suspended_at' = 'null'::jsonb, format('alice %s', d);
  perform test.as_owner();
end $$;

\echo case: the Contributed filter of admin_divers does not count a deleted place
do $$ declare gone uuid := '00000000-0000-0000-0000-000000005641'; live uuid := '00000000-0000-0000-0000-000000005642'; a jsonb; begin
  insert into auth.users (id, email) values (gone, 'gone.place@example.com'), (live, 'live.place@example.com');
  insert into public.dive_sites (id, name, country, location, created_by, status, approved_at, approved_via, created_at, deleted_at) values
    ('c5640000-0000-0000-0000-000000000001', 'Gone reef', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.5, 40.5), 4326)::extensions.geography, gone, 'active', now(), 'review', '2026-06-01', now()),
    ('c5640000-0000-0000-0000-000000000002', 'Live reef', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.6, 40.6), 4326)::extensions.geography, live, 'active', now(), 'review', '2026-06-01', null);
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  a := public.admin_divers('contributed', 'place@example.com');
  perform test.as_owner();
  assert (select array_agg(value ->> 'email') from jsonb_array_elements(a -> 'items') as e(value)) = array['live.place@example.com'],
    format('contributed: %s', (select array_agg(value ->> 'email') from jsonb_array_elements(a -> 'items') as e(value)));
  delete from public.dive_sites where id::text like 'c5640000-%';
  delete from auth.users where id in (gone, live);
end $$;

\echo case: admin_diver is the same Diver, and an unknown account is P0002
do $$ declare u record; one jsonb; n int := 0; begin
  for u in select id from auth.users loop
    perform test.as_user('00000000-0000-0000-0000-000000005603');
    one := public.admin_diver(u.id);
    assert one - 'places' - 'places_total' - 'edits' - 'edits_total' - 'reviews' - 'reviews_total'
           = (select value from jsonb_array_elements(public.admin_divers('all', null, 500) -> 'items') as e(value) where value ->> 'user_id' = u.id::text),
      format('admin_diver and admin_divers disagree on %s', u.id);
    perform test.as_owner();
    assert (one ->> 'trusted')::boolean = public.is_trusted(u.id), format('trusted is not is_trusted for %s', u.id);
    n := n + 1;
  end loop;
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  assert n > 6, 'too few accounts to mean anything';
  assert one ?& array['user_id','email','created_at','approved','published','in_review','not_added','suggestions','suggestions_applied','suggestions_open','reports','trust','trusted','suspended_at','note'], 'a Diver key is missing';
  assert public.admin_diver('00000000-0000-0000-0000-000000005613') ->> 'note' = 'spam'
         and public.admin_diver('00000000-0000-0000-0000-000000005613') -> 'trusted' = 'false'::jsonb, 'a suspended diver is trusted';
  assert test.refuses(format('select public.admin_diver(%L)', '00000000-0000-0000-0000-0000000056ff'), 'P0002'), 'an unknown account not P0002';
  perform test.as_owner();
end $$;

\echo case: a diver is refused every read, with real arguments too
do $$ declare n int := 0; begin
  perform test.as_user('00000000-0000-0000-0000-000000005611');
  assert test.refuses('select public.admin_queue()', '42501'); n := n + 1;
  assert test.refuses('select public.admin_research_notes()', '42501'); n := n + 1;
  assert test.refuses(format('select public.admin_place(%L, %L)', 'site', 'c5600000-0000-0000-0000-000000000002'), '42501'); n := n + 1;
  assert test.refuses('select public.admin_search_places(''stonc'')', '42501'); n := n + 1;
  assert test.refuses('select public.admin_divers()', '42501'); n := n + 1;
  assert test.refuses(format('select public.admin_diver(%L)', '00000000-0000-0000-0000-000000005612'), '42501'); n := n + 1;
  perform test.as_owner();
  assert n = 6, 'a read answered a diver';
end $$;

\echo case: admin_diver lists what the diver added, newest first, and the suggestions they sent
do $$ declare erin uuid := '00000000-0000-0000-0000-000000005615'; frank uuid := '00000000-0000-0000-0000-000000005616';
  d jsonb; p jsonb; e jsonb; begin
  insert into auth.users (id, email) values (erin, 'erin@example.com'), (frank, 'frank@example.com');
  insert into public.dive_sites (id, name, country, location, created_by, status, approved_at, approved_via, created_at) values
    ('c5610000-0000-0000-0000-00000000000a', 'Erin reef', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.0, 40.0), 4326)::extensions.geography, erin, 'active', now(), 'review', '2026-06-01'),
    ('c5610000-0000-0000-0000-00000000000b', 'Erin waiting', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.1, 40.0), 4326)::extensions.geography, erin, 'pending', null, null, '2026-06-02'),
    ('c5610000-0000-0000-0000-00000000000c', 'Erin turned down', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.2, 40.0), 4326)::extensions.geography, erin, 'private', null, null, '2026-06-03'),
    ('c5610000-0000-0000-0000-00000000000d', 'Erin only me', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.3, 40.0), 4326)::extensions.geography, erin, 'private', null, null, '2026-06-04'),
    ('c5610000-0000-0000-0000-00000000000e', 'Erin deleted', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.4, 40.0), 4326)::extensions.geography, erin, 'active', now(), 'review', '2026-06-05'),
    ('c5610000-0000-0000-0000-00000000000f', 'Erin merged', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.0, 40.0), 4326)::extensions.geography, erin, 'merged', now(), 'review', '2026-06-06');
  update public.dive_sites set rejected_at = '2026-06-10' where id = 'c5610000-0000-0000-0000-00000000000c';
  update public.dive_sites set deleted_at = now() where id = 'c5610000-0000-0000-0000-00000000000e';
  update public.dive_sites set merged_into = 'c5610000-0000-0000-0000-00000000000a' where id = 'c5610000-0000-0000-0000-00000000000f';
  insert into public.dive_centers (id, name, country, location, created_by, status, approved_at, approved_via, created_at) values
    ('ce561000-0000-0000-0000-00000000000a', 'Erin centre', 'HR', extensions.st_setsrid(extensions.st_makepoint(10.0, 40.5), 4326)::extensions.geography, erin, 'active', now(), 'review', '2026-06-07');
  -- another diver's place is not hers
  insert into public.dive_sites (id, name, country, location, created_by, status, approved_at, approved_via, created_at) values
    ('c5610000-0000-0000-0000-0000000000a0', 'Frank''s own', 'HR', extensions.st_setsrid(extensions.st_makepoint(11.0, 41.0), 4326)::extensions.geography, frank, 'active', now(), 'review', '2026-06-08');
  insert into public.dives (id, user_id, date, site_id, site_name) values
    ('d5610000-0000-0000-0000-000000000001', erin, '2026-06-20', 'c5610000-0000-0000-0000-00000000000a', 'Erin reef');
  insert into public.dives (id, user_id, date, site_id, site_name, deleted_at) values
    ('d5610000-0000-0000-0000-000000000002', erin, '2026-06-21', 'c5610000-0000-0000-0000-00000000000a', 'Erin reef', now());
  insert into public.site_edits (id, site_id, suggested_by, fields, status, created_at) values
    ('e5610000-0000-0000-0000-000000000001', 'c5610000-0000-0000-0000-00000000000a', erin, '{"max_depth_m": 30, "description": "x"}', 'open', '2026-07-01'),
    ('e5610000-0000-0000-0000-000000000002', 'c5610000-0000-0000-0000-00000000000e', erin, '{"name": "y"}', 'applied', '2026-07-02'),
    ('e5610000-0000-0000-0000-000000000003', 'c5610000-0000-0000-0000-0000000000a0', frank, '{"name": "z"}', 'open', '2026-07-03');
  insert into public.center_edits (id, center_id, suggested_by, fields, status, created_at) values
    ('ed561000-0000-0000-0000-000000000001', 'ce561000-0000-0000-0000-00000000000a', erin, '{"phone": "123"}', 'rejected', '2026-07-04');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  d := public.admin_diver(erin);
  perform test.as_owner();
  p := d -> 'places';
  assert (d ->> 'places_total')::int = 5 and jsonb_array_length(p) = 5, format('places %s of %s', jsonb_array_length(p), d ->> 'places_total');
  assert (select array_agg(value ->> 'id') from jsonb_array_elements(p) as e(value))
         = array['ce561000-0000-0000-0000-00000000000a', 'c5610000-0000-0000-0000-00000000000f', 'c5610000-0000-0000-0000-00000000000c',
                 'c5610000-0000-0000-0000-00000000000b', 'c5610000-0000-0000-0000-00000000000a'], 'newest first, no private, deleted or foreign place';
  assert p -> 0 = jsonb_build_object('kind', 'centre', 'id', 'ce561000-0000-0000-0000-00000000000a', 'name', 'Erin centre', 'status', 'active', 'country', 'HR',
                                     'dives', 0, 'created_at', '2026-06-07T00:00:00.000Z', 'merged_into_name', null), format('the centre row %s', p -> 0);
  assert p -> 1 ->> 'status' = 'merged' and p -> 1 ->> 'merged_into_name' = 'Erin reef', 'the merged row names its survivor';
  assert p -> 2 ->> 'status' = 'not_added' and p -> 2 ->> 'kind' = 'site', 'a turned-down place is not_added';
  assert p -> 4 ->> 'status' = 'active' and (p -> 4 ->> 'dives')::int = 1, 'dives count the live ones';
  e := d -> 'edits';
  assert (d ->> 'edits_total')::int = 3 and jsonb_array_length(e) = 3, 'three edits';
  assert (select array_agg(value ->> 'id') from jsonb_array_elements(e) as e(value))
         = array['ed561000-0000-0000-0000-000000000001', 'e5610000-0000-0000-0000-000000000002', 'e5610000-0000-0000-0000-000000000001'], 'edits newest first, none of another diver';
  assert e -> 0 = jsonb_build_object('kind', 'centre', 'id', 'ed561000-0000-0000-0000-000000000001', 'place_id', 'ce561000-0000-0000-0000-00000000000a',
                                     'place_name', 'Erin centre', 'place_status', 'active', 'status', 'rejected', 'fields', jsonb_build_array('phone'),
                                     'created_at', '2026-07-04T00:00:00.000Z'), format('the centre edit %s', e -> 0);
  assert e -> 1 -> 'place_name' = 'null'::jsonb and e -> 1 -> 'place_status' = 'null'::jsonb and e -> 1 ->> 'place_id' = 'c5610000-0000-0000-0000-00000000000e',
    'the edit of a deleted place has no name or status';
  assert e -> 2 -> 'fields' = '["description", "max_depth_m"]'::jsonb and e -> 2 ->> 'status' = 'open', 'fields are the sorted keys';
  -- an edit filed by hand with fields that are no object does not fail the page: it lists no fields
  insert into public.site_edits (id, site_id, suggested_by, fields, status, created_at) values
    ('e5610000-0000-0000-0000-000000000004', 'c5610000-0000-0000-0000-00000000000a', erin, '[]'::jsonb, 'open', '2026-07-05'),
    ('e5610000-0000-0000-0000-000000000005', 'c5610000-0000-0000-0000-00000000000a', erin, '"text"'::jsonb, 'open', '2026-07-06');
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  d := public.admin_diver(erin);
  perform test.as_owner();
  assert (d ->> 'edits_total')::int = 5 and d -> 'edits' -> 0 -> 'fields' = '[]'::jsonb and d -> 'edits' -> 1 -> 'fields' = '[]'::jsonb, format('odd fields: %s', d -> 'edits');
  delete from public.site_edits where id in ('e5610000-0000-0000-0000-000000000004', 'e5610000-0000-0000-0000-000000000005');
  -- a diver who added nothing: empty lists, zero totals
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  d := public.admin_diver('00000000-0000-0000-0000-000000005614');
  assert d -> 'edits' = '[]'::jsonb and (d ->> 'edits_total')::int = 0 and (d ->> 'places_total')::int = 1, 'dora has one place and no edits';
  perform test.as_owner();
  -- the cap: 205 places, 200 listed, the total says 205
  insert into public.dive_sites (id, name, country, location, created_by, status, approved_at, approved_via, created_at)
    select ('c5620000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'Frank ' || g, 'HR',
           extensions.st_setsrid(extensions.st_makepoint(12.0 + g / 1000.0, 42.0), 4326)::extensions.geography, frank, 'active', now(), 'review', '2026-08-01'::date + g
      from generate_series(1, 205) as g;
  perform test.as_user('00000000-0000-0000-0000-000000005603');
  d := public.admin_diver(frank);
  perform test.as_owner();
  assert jsonb_array_length(d -> 'places') = 200 and (d ->> 'places_total')::int = 206, format('cap: %s of %s', jsonb_array_length(d -> 'places'), d ->> 'places_total');
  assert d -> 'places' -> 0 ->> 'name' = 'Frank 205', 'the cap keeps the newest';
end $$;

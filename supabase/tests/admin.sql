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

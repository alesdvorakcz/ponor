-- Server-side tests for #194: `start_over`, a start over's deletion in the account. It tombstones every
-- personal row of the caller's, the ones a device never downloaded included. One `\echo case: <name>`
-- line before each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/start_over.sql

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
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id) values
  ('19400000-0000-0000-0000-0000000000a1'),
  ('19400000-0000-0000-0000-0000000000b2');

-- Jana's logbook: one live row in each of the five personal tables, a dive she deleted long ago, and a
-- site she added. Petr's: one live dive. Written as the owner, stamped in the past.
insert into public.dives (id, user_id, date, notes, updated_at) values
  ('19400000-0000-0000-0000-000000000d01', '19400000-0000-0000-0000-0000000000a1', '2026-08-01', 'kept as written', '2026-09-01T00:00:00Z'),
  ('19400000-0000-0000-0000-000000000d02', '19400000-0000-0000-0000-0000000000b2', '2026-08-02', null, '2026-09-01T00:00:00Z');
insert into public.dives (id, user_id, date, updated_at, deleted_at) values
  ('19400000-0000-0000-0000-000000000d03', '19400000-0000-0000-0000-0000000000a1', '2026-07-01', '2026-08-15T00:00:00Z', '2026-08-15T00:00:00Z');
insert into public.certifications (id, user_id, updated_at) values
  ('19400000-0000-0000-0000-000000000c01', '19400000-0000-0000-0000-0000000000a1', '2026-09-01T00:00:00Z');
insert into public.gear_items (id, user_id, updated_at) values
  ('19400000-0000-0000-0000-000000000e01', '19400000-0000-0000-0000-0000000000a1', '2026-09-01T00:00:00Z');
insert into public.dive_samples (id, user_id, series, updated_at) values
  ('19400000-0000-0000-0000-000000000d01', '19400000-0000-0000-0000-0000000000a1', '[{"t":0,"depth":0}]', '2026-09-01T00:00:00Z');
insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, updated_at) values
  ('19400000-0000-0000-0000-000000000501', 'Janas reef', extensions.st_point(16.3, 43.1, 4326)::extensions.geography,
   '19400000-0000-0000-0000-0000000000a1', 'active', '2026-09-01T00:00:00Z', 'trusted', '2026-09-01T00:00:00Z');
insert into public.place_versions (id, user_id, kind, fields, updated_at) values
  ('19400000-0000-0000-0000-000000000501', '19400000-0000-0000-0000-0000000000a1', 'site', '{"notes":"my own note"}', '2026-09-01T00:00:00Z');

\echo case: a guest may not call it
do $$ declare refused boolean := false; begin
  perform test.as_guest();
  begin
    perform public.start_over();
  exception when insufficient_privilege then refused := true;
  end;
  perform test.as_owner();
  assert refused, 'a guest called start_over';
end $$;

\echo case: a call with no account behind it is refused, and changes nothing
do $$ declare code text; begin
  perform set_config('request.jwt.claim.sub', '', false);
  set role authenticated;
  begin
    perform public.start_over();
  exception when others then code := sqlstate;
  end;
  perform test.as_owner();
  assert code = '28000', format('no account answered %s, not 28000', coalesce(code, 'nothing'));
  assert (select count(*) from public.dives where deleted_at is null) = 2, 'a refused call tombstoned a dive';
end $$;

\echo 'case: every live row of the caller''s becomes a tombstone stamped now, its content kept'
do $$ declare
  answer jsonb;
  a uuid := '19400000-0000-0000-0000-0000000000a1';
begin
  perform test.as_user(a);
  answer := public.start_over();
  perform test.as_owner();

  assert answer = '{"tombstoned": 5}'::jsonb, format('answered %s', answer);
  assert (select deleted_at = now() and updated_at = now() and notes = 'kept as written'
            from public.dives where id = '19400000-0000-0000-0000-000000000d01'), 'her dive';
  assert (select deleted_at = now() and updated_at = now() from public.certifications where user_id = a), 'her card';
  assert (select deleted_at = now() and updated_at = now() from public.gear_items where user_id = a), 'her gear';
  assert (select deleted_at = now() and updated_at = now() and series = '[{"t":0,"depth":0}]'::jsonb
            from public.dive_samples where user_id = a), 'her profile';
  assert (select deleted_at = now() and updated_at = now() and fields = '{"notes":"my own note"}'::jsonb
            from public.place_versions where user_id = a), 'her version of a place';
end $$;

\echo case: a row deleted before keeps the moment it was deleted
do $$ begin
  assert (select deleted_at = '2026-08-15T00:00:00Z' and updated_at = '2026-08-15T00:00:00Z'
            from public.dives where id = '19400000-0000-0000-0000-000000000d03'), 'an old tombstone was stamped again';
end $$;

\echo 'case: another diver''s rows and the community''s places stay live'
do $$ begin
  assert (select deleted_at is null and updated_at = '2026-09-01T00:00:00Z'
            from public.dives where id = '19400000-0000-0000-0000-000000000d02'), 'Petr''s dive was touched';
  assert (select deleted_at is null and updated_at = '2026-09-01T00:00:00Z'
            from public.dive_sites where id = '19400000-0000-0000-0000-000000000501'), 'her site was touched';
end $$;

\echo case: a pull from before the start over brings the tombstones to a device that was not there
do $$ declare
  answer jsonb;
begin
  perform test.as_user('19400000-0000-0000-0000-0000000000a1');
  answer := public.pull_changes('2026-08-20T00:00:00Z');
  perform test.as_owner();
  assert (select count(*) from jsonb_array_elements(answer -> 'changes' -> 'dives') as d
           where d ->> 'id' = '19400000-0000-0000-0000-000000000d01' and d ->> 'deleted_at' is not null) = 1,
    format('the dive came down as %s', answer -> 'changes' -> 'dives');
end $$;

\echo case: called again, it finds nothing live and stamps nothing
do $$ declare
  answer jsonb;
begin
  perform test.as_user('19400000-0000-0000-0000-0000000000a1');
  answer := public.start_over();
  perform test.as_owner();
  assert answer = '{"tombstoned": 0}'::jsonb, format('answered %s', answer);
  assert (select updated_at < now() from public.dives where id = '19400000-0000-0000-0000-000000000d01'),
    'a second call stamped her dive again';
end $$;

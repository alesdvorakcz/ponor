-- Server-side tests for #57 (file 12): the tables, the `moderation` schema, the word filter and the
-- suspension check. One `\echo case: <name>` line before each block.
-- Run: SECTION=57 PONOR_PG_CONTAINER=ponor-pg57 supabase/tests/run.sh fresh supabase/tests/moderation.sql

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

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000005701'),
  ('00000000-0000-0000-0000-000000005702')
  on conflict do nothing;

\echo case: the tables exist and no client reads them
do $$ declare refused int := 0; r text; begin
  assert to_regclass('public.reports') is not null, 'no public.reports';
  assert to_regclass('public.flagged_words') is not null, 'no public.flagged_words';
  assert (select count(*) from public.flagged_words) = 0, 'the word list is not created empty';
  assert exists (select 1 from pg_indexes where indexname = 'reports_one_open'), 'no reports_one_open index';
  foreach r in array array['anon', 'authenticated'] loop
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000005701', false);
    execute format('set role %I', r);
    begin perform 1 from public.reports; exception when insufficient_privilege then refused := refused + 1; end;
    begin perform 1 from public.flagged_words; exception when insufficient_privilege then refused := refused + 1; end;
    reset role;
  end loop;
  assert refused = 4, format('%s of 4 selects refused with 42501', refused);
end $$;

\echo case: one open report per diver per thing, and a closed one does not count
do $$ declare u uuid := '00000000-0000-0000-0000-000000005701'; t uuid := '00000000-0000-0000-0000-0000000057a1'; refused boolean := false; begin
  insert into public.reports (id, kind, target_id, reported_by, reason) values ('00000000-0000-0000-0000-0000000057b1', 'site', t, u, 'spam');
  begin
    insert into public.reports (id, kind, target_id, reported_by, reason) values ('00000000-0000-0000-0000-0000000057b2', 'site', t, u, 'other');
  exception when unique_violation then refused := true; end;
  assert refused, 'a second open report on the same thing was filed';
  update public.reports set status = 'closed' where id = '00000000-0000-0000-0000-0000000057b1';
  insert into public.reports (id, kind, target_id, reported_by, reason) values ('00000000-0000-0000-0000-0000000057b2', 'site', t, u, 'other');
  delete from public.reports;
end $$;

\echo case: deleting the reporter keeps the report with reported_by null
do $$ begin
  insert into auth.users (id) values ('00000000-0000-0000-0000-000000005703');
  insert into public.reports (id, kind, target_id, reported_by, reason)
    values ('00000000-0000-0000-0000-0000000057b3', 'centre', '00000000-0000-0000-0000-0000000057a2', '00000000-0000-0000-0000-000000005703', 'spam');
  delete from auth.users where id = '00000000-0000-0000-0000-000000005703';
  assert (select reported_by from public.reports where id = '00000000-0000-0000-0000-0000000057b3') is null, 'reported_by was not set null';
  delete from public.reports;
end $$;

insert into public.flagged_words (word, lang) values ('kurv', 'cs'), ('cunt', 'en');

\echo case: text_flagged catches a stem in any inflection, case or accent, and not inside a word
do $$ begin
  assert moderation.text_flagged('Kurvy na molu'), 'Kurvy na molu is not flagged';
  assert moderation.text_flagged('kurvě'), 'kurvě is not flagged';
  assert moderation.text_flagged('KURVA'), 'KURVA is not flagged';
  assert moderation.text_flagged('a big (cunt)'), 'a word after a bracket is not flagged';
  assert not moderation.text_flagged('Scunthorpe'), 'Scunthorpe is flagged';
  assert not moderation.text_flagged('null'), 'a harmless word is flagged';
  assert not moderation.text_flagged(null), 'null is flagged';
  assert not moderation.text_flagged(''), 'the empty text is flagged';
  assert not moderation.text_flagged('   '), 'a blank text is flagged';
end $$;

\echo case: a word with pattern characters is matched literally
do $$ begin
  insert into public.flagged_words (word) values ('a.c'), ('(x');
  assert moderation.text_flagged('a.c'), 'a.c not matched';
  assert not moderation.text_flagged('abc'), 'the dot of a.c matched any character';
  assert moderation.text_flagged('hello (x'), 'a word with a bracket raised or missed';
  delete from public.flagged_words where word in ('a.c', '(x');
end $$;

\echo case: place_flagged reads each of the eight fields
do $$ declare k text; begin
  foreach k in array array['name', 'description', 'wreck_name', 'address', 'opening_hours', 'website', 'email'] loop
    assert moderation.place_flagged(jsonb_build_object(k, 'Kurvy')), format('%s is not read', k);
    assert not moderation.place_flagged(jsonb_build_object(k, 'Fine')), format('%s flagged for a clean text', k);
  end loop;
  assert moderation.place_flagged('{"alt_names": ["ok", "Kurva"]}'), 'alt_names is not read';
  assert not moderation.place_flagged('{"alt_names": ["ok", "Fine"]}'), 'alt_names flagged for clean names';
  assert not moderation.place_flagged('{"other": "kurva"}'), 'a key that is not a text field was read';
end $$;

\echo case: place_flagged reads a malformed value as no text, never an error
do $$ begin
  assert not moderation.place_flagged('{"alt_names": "x"}'), 'alt_names as a string, flagged';
  assert not moderation.place_flagged('{"name": 5}'), 'a numeric name, flagged';
  assert not moderation.place_flagged('{"name": null, "alt_names": [5, null, {"a": "kurva"}]}'), 'nulls and objects, flagged';
  assert not moderation.place_flagged('{"alt_names": {"a": "kurva"}}'), 'alt_names as an object, flagged';
  assert not moderation.place_flagged('[]'), 'a non-object row flagged';
  assert not moderation.place_flagged('"kurva"'), 'a string row flagged';
  assert not moderation.place_flagged(null), 'a null row flagged';
  assert not moderation.place_flagged('{}'), 'an empty row flagged';
  assert moderation.place_flagged('{"alt_names": [5, "kurva"], "name": 3}'), 'a good element beside a bad one is lost';
end $$;

\echo case: caller_suspended is false without a contributors row, true with suspended_at set, false for a guest
do $$ declare u uuid := '00000000-0000-0000-0000-000000005701'; begin
  perform test.as_user(u);
  assert not moderation.caller_suspended(), 'suspended without a contributors row';
  perform test.as_owner();
  insert into public.contributors (user_id, trust) values (u, 'always');
  perform test.as_user(u);
  assert not moderation.caller_suspended(), 'suspended with suspended_at null';
  perform test.as_owner();
  update public.contributors set suspended_at = now() where user_id = u;
  perform test.as_user(u);
  assert moderation.caller_suspended(), 'not suspended with suspended_at set';
  perform test.as_user('00000000-0000-0000-0000-000000005702');
  assert not moderation.caller_suspended(), 'another diver reads as suspended';
  perform test.as_guest();
  begin
    perform moderation.caller_suspended();
    assert false, 'a guest called caller_suspended';
  exception when insufficient_privilege then null; end;
  perform test.as_owner();
  delete from public.contributors;
end $$;

\echo case: a diver calls place_flagged and caller_suspended but not text_flagged; a guest calls none
do $$ declare refused int := 0; begin
  perform test.as_user('00000000-0000-0000-0000-000000005702');
  assert moderation.place_flagged('{"name": "Kurva"}'), 'a diver cannot call place_flagged';
  begin perform moderation.text_flagged('kurva'); exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_guest();
  begin perform moderation.place_flagged('{}'); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform moderation.text_flagged('x'); exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 3, format('%s of 3 refused with 42501', refused);
  assert not has_function_privilege('anon', 'moderation.caller_suspended()', 'execute'), 'anon holds EXECUTE on caller_suspended';
  assert has_function_privilege('authenticated', 'moderation.caller_suspended()', 'execute'), 'authenticated lacks EXECUTE on caller_suspended';
  assert not has_function_privilege('authenticated', 'moderation.text_flagged(text)', 'execute'), 'authenticated holds EXECUTE on text_flagged';
  assert not has_schema_privilege('anon', 'moderation', 'usage'), 'anon has usage on moderation';
  assert has_schema_privilege('authenticated', 'moderation', 'usage'), 'authenticated has no usage on moderation';
end $$;

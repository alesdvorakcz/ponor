-- Server-side tests for #55 (your own version of a site or centre). One `\echo case: <name>` line
-- before each block; run.sh prints it, so the last one above a failure names the case.
-- Run: supabase/tests/run.sh fresh supabase/tests/own_versions.sql
-- Later tasks add their cases below the marker at the end.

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
  ('55000000-0000-0000-0000-0000000000a1'),
  ('55000000-0000-0000-0000-0000000000b2');

\echo case: the table exists with its key
do $$ begin
  assert to_regclass('public.place_versions') is not null, 'public.place_versions is missing';
  assert (select array_agg(a.attname::text order by k.ord)
            from pg_index i
            cross join lateral unnest(i.indkey) with ordinality as k(attnum, ord)
            join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
           where i.indrelid = 'public.place_versions'::regclass and i.indisprimary) = array['user_id', 'id'],
    'the primary key is not (user_id, id)';
  assert (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'place_versions'
            and indexdef like '%(user_id, updated_at)%') = 1, 'no index on (user_id, updated_at)';
  assert (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'place_versions'
            and indexdef like '%USING btree (id)%') = 1, 'no index on (id)';
  assert (select count(*) from information_schema.columns
           where table_schema = 'public' and table_name = 'place_versions') = 8, 'wrong column count';
  assert (select is_nullable from information_schema.columns
           where table_name = 'place_versions' and column_name = 'deleted_at') = 'YES', 'deleted_at must be nullable';
  assert (select column_default from information_schema.columns
           where table_name = 'place_versions' and column_name = 'fields') like '%{}%', 'fields has no {} default';
  assert (select column_default from information_schema.columns
           where table_name = 'place_versions' and column_name = 'waiting') like '%{}%', 'waiting has no {} default';
end $$;

\echo case: a diver reads and writes only their own rows
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  p uuid := '55000000-0000-0000-0000-000000000101';
begin
  perform test.as_user(a);
  insert into public.place_versions (id, user_id, kind, fields) values (p, a, 'site', '{"name":"mine"}');
  begin
    insert into public.place_versions (id, user_id, kind) values (p, b, 'site');
    assert false, 'a diver wrote a row for someone else';
  exception when insufficient_privilege then null;
  end;
  perform test.as_user(b);
  assert (select count(*) from public.place_versions) = 0, 'B reads A''s row';
  update public.place_versions set fields = '{"name":"taken"}' where id = p;
  perform test.as_user(a);
  assert (select fields ->> 'name' from public.place_versions where id = p) = 'mine', 'B changed A''s row';
  update public.place_versions set fields = '{"name":"edited"}', updated_at = now() where id = p;
  assert (select fields ->> 'name' from public.place_versions where id = p) = 'edited', 'A cannot update their own row';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: two divers hold versions of one place
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  p uuid := '55000000-0000-0000-0000-000000000102';
begin
  perform test.as_user(a);
  insert into public.place_versions (id, user_id, kind, fields) values (p, a, 'site', '{"name":"A"}');
  perform test.as_user(b);
  insert into public.place_versions (id, user_id, kind, fields) values (p, b, 'site', '{"name":"B"}');
  assert (select fields ->> 'name' from public.place_versions where id = p) = 'B', 'B does not read their own';
  assert (select count(*) from public.place_versions) = 1, 'B sees more than their own';
  perform test.as_owner();
  assert (select count(*) from public.place_versions where id = p) = 2, 'both versions are not stored';
  delete from public.place_versions;
end $$;

\echo case: a guest reads nothing
do $$ begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind)
    values ('55000000-0000-0000-0000-000000000103', '55000000-0000-0000-0000-0000000000a1', 'site');
  perform test.as_guest();
  begin
    perform count(*) from public.place_versions;
    assert false, 'a guest read the table';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.place_versions (id, user_id, kind)
      values ('55000000-0000-0000-0000-000000000104', '55000000-0000-0000-0000-0000000000a1', 'site');
    assert false, 'a guest wrote the table';
  exception when insufficient_privilege then null;
  end;
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: no client deletes
do $$ declare a uuid := '55000000-0000-0000-0000-0000000000a1'; begin
  perform test.as_user(a);
  insert into public.place_versions (id, user_id, kind) values ('55000000-0000-0000-0000-000000000105', a, 'site');
  begin
    delete from public.place_versions;
    assert false, 'a diver deleted a row';
  exception when insufficient_privilege then null;
  end;
  assert not has_table_privilege('authenticated', 'public.place_versions', 'delete'), 'delete is granted';
  assert not has_table_privilege('authenticated', 'public.place_versions', 'truncate'), 'truncate is granted';
  assert not has_table_privilege('anon', 'public.place_versions', 'select'), 'anon can select';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: place_value_equal
do $$ begin
  assert public.place_value_equal('entry', '["boat","shore"]', '["shore","boat"]'), 'entry is a set';
  assert public.place_value_equal('site_types', '["a","b"]', '["b","a"]'), 'site_types is a set';
  assert public.place_value_equal('services', '["a","b"]', '["b","a"]'), 'services is a set';
  assert public.place_value_equal('agencies', '["a","b"]', '["b","a"]'), 'agencies is a set';
  assert public.place_value_equal('siteTypes', '["a","b"]', '["b","a"]'), 'siteTypes (row word) is a set';
  assert not public.place_value_equal('alt_names', '["a","b"]', '["b","a"]'), 'alt_names is ordered';
  assert public.place_value_equal('alt_names', '["a","b"]', '["a","b"]'), 'alt_names equal in order';
  assert public.place_value_equal('description', '" x "', '"x"'), 'text is trimmed';
  assert public.place_value_equal('description', '""', 'null'), '"" equals null';
  assert public.place_value_equal('description', to_jsonb((E'x\n')::text), '"x"'), 'a trailing newline is trimmed';
  assert public.place_value_equal('description', to_jsonb((E'\tx\r\n')::text), '"x"'), 'tabs and CRLF are trimmed';
  assert public.place_value_equal('description', to_jsonb((E'\u00a0x\u00a0')::text), '"x"'), 'NBSP is trimmed';
  assert public.place_value_equal('description', to_jsonb((E'\ufeffx\u2028')::text), '"x"'), 'BOM and U+2028 are trimmed';
  assert public.place_value_equal('description', to_jsonb((E' \n\t\u00a0')::text), 'null'), 'all-whitespace equals null';
  assert not public.place_value_equal('description', to_jsonb((E'a\nb')::text), '"a b"'), 'inner whitespace is kept';
  assert public.place_value_equal('description', '"  "', 'null'), 'blank equals null';
  assert public.place_value_equal('description', null, 'null'), 'SQL null equals JSON null';
  assert public.place_value_equal('description', null, null), 'SQL null equals SQL null';
  assert public.place_value_equal('description', null, '""'), 'SQL null equals ""';
  assert public.place_value_equal('max_depth_m', '18', '18.0'), 'numbers by value';
  assert not public.place_value_equal('max_depth_m', '18', '19'), '18 is not 19';
  assert not public.place_value_equal('description', '"x"', '"y"'), 'x is not y';
  assert not public.place_value_equal('entry', '["boat"]', '["boat","shore"]'), 'sets of different size';
  assert not public.place_value_equal('entry', '["boat"]', 'null'), 'a set is not nothing';
end $$;

\echo case: place_value_equal is immutable and runs for a signed-in diver only
do $$ begin
  assert (select provolatile from pg_proc where oid = 'public.place_value_equal(text, jsonb, jsonb)'::regprocedure) = 'i', 'not immutable';
  assert has_function_privilege('authenticated', 'public.place_value_equal(text, jsonb, jsonb)', 'execute'), 'authenticated cannot run it';
  assert not has_function_privilege('anon', 'public.place_value_equal(text, jsonb, jsonb)', 'execute'), 'anon can run it';
end $$;

-- ─── Task 2: the push and the pull carry versions ───────────────────────────────────────
create function test.pv(p_id uuid, p_kind text, p_fields jsonb) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'kind', p_kind, 'fields', p_fields);
$$;
create function test.pushv(p_row jsonb) returns jsonb language sql as $$
  select public.push_changes(jsonb_build_object('place_versions', jsonb_build_array(p_row)));
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: a pushed version is stored for the caller
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000201';
  r jsonb;
begin
  perform test.as_user(a);
  r := test.pushv(test.pv(p, 'site', '{"name":"x"}'));
  assert jsonb_array_length(r #> '{changes,place_versions}') = 1, 'no answer row';
  assert r #> '{changes,place_versions,0}' ->> 'id' = p::text, 'the answer is not the row';
  assert r #> '{changes,place_versions,0}' -> 'fields' ->> 'name' = 'x', 'fields not answered';
  assert (select user_id from public.place_versions where id = p) = a, 'not stored for the caller';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: fields keep only suggestible keys
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000202';
  q uuid := '55000000-0000-0000-0000-000000000203';
begin
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '{"name":"x","status":"active","zzz":1}'));
  assert (select fields from public.place_versions where id = p) = '{"name":"x"}', 'a site kept a foreign key';
  perform test.pushv(test.pv(q, 'center', '{"name":"c","website":"w","max_depth_m":9}'));
  assert (select fields from public.place_versions where id = q) = '{"name":"c","website":"w"}', 'a centre kept a site key';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: an unknown kind stores no fields
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000204';
begin
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'wreck', '{"name":"x"}'));
  assert (select fields from public.place_versions where id = p) = '{}', 'an unknown kind kept fields';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: waiting is never taken from the push
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000205';
begin
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '{"name":"x"}') || '{"waiting":{"name":"55000000-0000-0000-0000-0000000000ff"}}');
  assert (select waiting from public.place_versions where id = p) = '{}', 'a pushed waiting was stored';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: a pushed change to a field drops its mark
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000206';
  e text := '55000000-0000-0000-0000-0000000000e1';
  f text := '55000000-0000-0000-0000-0000000000e2';
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, waiting)
    values (p, a, 'site', '{"name":"a","description":"d"}',
            jsonb_build_object('name', e, 'description', f));
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '{"name":"b","description":"d"}'));
  assert (select waiting from public.place_versions where id = p) = jsonb_build_object('description', f),
    'the changed field kept its mark or the other lost it';
  -- the same value again changes nothing about the other field's mark
  perform test.pushv(test.pv(p, 'site', '{"name":"b","description":" d "}'));
  assert (select waiting from public.place_versions where id = p) = jsonb_build_object('description', f),
    'a re-push lost the other field''s mark';
  perform test.as_owner();
  update public.place_versions set waiting = jsonb_build_object('name', e) where id = p;
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '{"name":"b","description":"d"}'));
  assert (select waiting from public.place_versions where id = p) = jsonb_build_object('name', e),
    'pushing the same value dropped its mark';
  perform test.pushv(test.pv(p, 'site', '{"description":"d"}'));
  assert (select waiting from public.place_versions where id = p) = '{}', 'a removed field kept its mark';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: a version of a place the caller cannot see is stored
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000207';
begin
  perform test.as_user(a);
  assert not exists (select 1 from public.dive_sites where id = p), 'the place is visible';
  perform test.pushv(test.pv(p, 'site', '{"name":"x"}'));
  assert (select count(*) from public.place_versions where id = p) = 1, 'a version of an unseen place was not stored';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: two divers push the same place id
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  p uuid := '55000000-0000-0000-0000-000000000208';
  ra jsonb; rb jsonb;
begin
  perform test.as_user(a);
  ra := test.pushv(test.pv(p, 'site', '{"name":"A"}'));
  perform test.as_user(b);
  rb := test.pushv(test.pv(p, 'site', '{"name":"B"}'));
  assert jsonb_array_length(rb #> '{changes,place_versions}') = 1, 'B''s answer carries more than one row';
  assert rb #> '{changes,place_versions,0}' -> 'fields' ->> 'name' = 'B', 'B''s answer is not B''s row';
  assert ra #> '{changes,place_versions,0}' -> 'fields' ->> 'name' = 'A', 'A''s answer is not A''s row';
  perform test.as_owner();
  assert (select count(*) from public.place_versions where id = p) = 2, 'both are not stored';
  assert (select fields ->> 'name' from public.place_versions where id = p and user_id = a) = 'A', 'A''s row changed';
  delete from public.place_versions;
end $$;

\echo case: the pull pages versions by (updated_at, id) for the caller only
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  r jsonb; r2 jsonb; ids text[];
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    ('55000000-0000-0000-0000-000000000303', a, 'site', '{"name":"3"}', '2026-01-01 10:00:00+00'),
    ('55000000-0000-0000-0000-000000000301', a, 'site', '{"name":"1"}', '2026-01-01 10:00:00+00'),
    ('55000000-0000-0000-0000-000000000302', a, 'center', '{"name":"2"}', '2026-01-01 11:00:00+00'),
    ('55000000-0000-0000-0000-000000000399', b, 'site', '{"name":"B"}', '2026-01-01 10:00:00+00');
  perform test.as_user(a);
  r := public.pull_changes(null, 2);
  ids := array(select e ->> 'id' from jsonb_array_elements(r #> '{changes,place_versions}') e);
  assert ids = array['55000000-0000-0000-0000-000000000301', '55000000-0000-0000-0000-000000000303'],
    'the first page is not ordered by (updated_at, id): ' || ids::text;
  assert r ->> 'next' is not null, 'no cursor after a full page';
  r2 := public.pull_changes(null, 2, r ->> 'next');
  ids := array(select e ->> 'id' from jsonb_array_elements(r2 #> '{changes,place_versions}') e);
  assert ids = array['55000000-0000-0000-0000-000000000302'], 'the second page is wrong: ' || ids::text;
  perform test.as_user(b);
  r := public.pull_changes(null, 50);
  assert jsonb_array_length(r #> '{changes,place_versions}') = 1, 'B pulled A''s versions';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: a tombstone pushes and pulls
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000209';
  r jsonb;
begin
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '{"name":"x"}'));
  r := test.pushv(test.pv(p, 'site', '{}') || jsonb_build_object('deleted_at', now()));
  assert r #> '{changes,place_versions,0}' ->> 'deleted_at' is not null, 'the answer has no deleted_at';
  r := public.pull_changes(null, 50);
  assert jsonb_array_length(r #> '{changes,place_versions}') = 1, 'the tombstone is not pulled';
  assert r #> '{changes,place_versions,0}' ->> 'deleted_at' is not null, 'the pulled row is not a tombstone';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: a non-object fields is stored as {} and the push succeeds
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000210';
  e text := '55000000-0000-0000-0000-0000000000e1';
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, waiting)
    values (p, a, 'site', '{"name":"a"}', jsonb_build_object('name', e));
  perform test.as_user(a);
  perform test.pushv(test.pv(p, 'site', '["x","y"]'));
  assert (select fields from public.place_versions where id = p) = '{}', 'an array was not stored as {}';
  assert (select waiting from public.place_versions where id = p) = '{}', 'an array kept a mark';
  perform test.pushv(test.pv(p, 'site', '"text"'));
  assert (select fields from public.place_versions where id = p) = '{}', 'a string was not stored as {}';
  perform test.pushv(test.pv(p, 'site', '42'));
  assert (select fields from public.place_versions where id = p) = '{}', 'a number was not stored as {}';
  perform test.pushv(test.pv(p, 'site', 'null'));
  assert (select fields from public.place_versions where id = p) = '{}', 'a JSON null was not stored as {}';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

\echo case: a push that omits fields keeps the held fields and every mark
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000000211';
  e text := '55000000-0000-0000-0000-0000000000e1';
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, waiting)
    values (p, a, 'site', '{"name":"a"}', jsonb_build_object('name', e));
  perform test.as_user(a);
  perform test.pushv(jsonb_build_object('id', p, 'kind', 'site'));
  assert (select fields from public.place_versions where id = p) = '{"name":"a"}', 'the held fields changed';
  assert (select waiting from public.place_versions where id = p) = jsonb_build_object('name', e), 'a mark was lost';
  perform test.as_owner();
  delete from public.place_versions;
end $$;

-- (later tasks: cases below)

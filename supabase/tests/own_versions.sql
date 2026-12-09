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

-- (later tasks: cases below)

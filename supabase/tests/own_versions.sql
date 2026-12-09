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

\echo case: the pull pages versions by (updated_at, id) for the caller only, after the places
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  paged uuid := '55000000-0000-0000-0000-000000000398';
  r jsonb; ids text[] := '{}';
  pages integer := 0; version_pages integer := 0; first_version integer; last_place integer;
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    ('55000000-0000-0000-0000-000000000303', a, 'site', '{"name":"3"}', '2026-01-01 10:00:00+00'),
    ('55000000-0000-0000-0000-000000000301', a, 'site', '{"name":"1"}', '2026-01-01 10:00:00+00'),
    ('55000000-0000-0000-0000-000000000302', a, 'center', '{"name":"2"}', '2026-01-01 11:00:00+00'),
    ('55000000-0000-0000-0000-000000000399', b, 'site', '{"name":"B"}', '2026-01-01 10:00:00+00');
  -- A place stamped later than every version still comes down first: a version is read over its place.
  insert into public.dive_sites (id, name, status, approved_at, approved_via, updated_at) values
    (paged, 'Paged', 'active', now(), 'import', '2026-06-01 10:00:00+00');
  perform test.as_user(a);
  r := public.pull_changes(null, 2);
  loop
    pages := pages + 1;
    if jsonb_array_length(coalesce(r #> '{changes,place_versions}', '[]')) > 0 then
      first_version := coalesce(first_version, pages);
      version_pages := version_pages + 1;
      ids := ids || array(select e ->> 'id' from jsonb_array_elements(r #> '{changes,place_versions}') e);
    end if;
    if jsonb_array_length(coalesce(r #> '{changes,dive_sites}', '[]'))
       + jsonb_array_length(coalesce(r #> '{changes,dive_centers}', '[]')) > 0 then
      last_place := pages;
    end if;
    exit when r ->> 'next' is null;
    r := public.pull_changes(null, 2, r ->> 'next');
  end loop;
  assert ids = array['55000000-0000-0000-0000-000000000301', '55000000-0000-0000-0000-000000000303',
                     '55000000-0000-0000-0000-000000000302'],
    'the versions are not ordered by (updated_at, id): ' || ids::text;
  assert version_pages = 2, format('three versions came over %s pages of two', version_pages);
  assert last_place is not null and last_place <= first_version,
    format('a place came after a version: the last place on page %s, the first version on page %s', last_place, first_version);
  perform test.as_user(b);
  r := public.pull_changes(null);
  assert jsonb_array_length(r #> '{changes,place_versions}') = 1, 'B pulled A''s versions';
  perform test.as_owner();
  delete from public.place_versions;
  delete from public.dive_sites where id = paged;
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
  r := public.pull_changes(null);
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

-- ─── Task 3: suggestions mark versions; the review functions clear them; the fold ───────
-- review.sql's helpers, as it has them: a diver the foreign keys accept, a place as a phone pushes
-- it, a push, a position, whether a statement raised exactly one SQLSTATE, and the ids of an RPC's
-- rows. `test.version` is one diver's version of one place, read as the owner; `test.late_edit` the
-- id of the late edit filed on a place with exactly those fields (the server makes the ids).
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
create function test.ids(p_rows jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e->>'id')::uuid), '{}') from jsonb_array_elements(p_rows) as e;
$$;
create function test.version(p_user uuid, p_id uuid) returns jsonb language sql as $$
  select to_jsonb(v) from public.place_versions as v where v.user_id = p_user and v.id = p_id;
$$;
create function test.late_edit(p_place uuid, p_fields jsonb) returns uuid language sql as $$
  select e.id from (select id, site_id as place, fields, origin from public.site_edits
                    union all
                    select id, center_id, fields, origin from public.center_edits) as e
   where e.place = p_place and e.origin = 'late edit' and e.fields = p_fields;
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: task 3 setup: a third diver
do $$ begin
  perform test.diver('55000000-0000-0000-0000-0000000000c3');
end $$;

\echo case: a suggestion marks the fields the version holds with that value
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000101';
  c uuid := '55300000-0000-0000-0000-000000000102';
  e uuid := '55310000-0000-0000-0000-000000000101';
  e2 uuid := '55310000-0000-0000-0000-000000000102';
  ec uuid := '55310000-0000-0000-0000-000000000103';
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (s, 'Plava Grota', test.spot(45.4, 14.4), 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (c, 'Plava Diving', test.spot(45.4, 14.4), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    (s, a, 'site', '{"max_depth_m": 18, "name": "x", "entry": ["shore", "boat"], "latitude": 45.5, "longitude": 14.5}', '2026-01-01'),
    (c, a, 'center', '{"phone": "+385 1", "latitude": 45.5, "longitude": 14.5}', '2026-01-01');
  perform test.as_user(a);
  -- 18.0 is 18, a set in another order is the same set; a name the diver changed since is not
  -- theirs any more, and a position is one value: a pair with one coordinate changed marks neither.
  perform public.suggest_site_edit(e, s,
    '{"max_depth_m": 18.0, "name": "y", "entry": ["boat", "shore"], "latitude": 45.5, "longitude": 14.6}');
  perform public.suggest_center_edit(ec, c, '{"phone": " +385 1 ", "latitude": 45.5, "longitude": 14.5}');
  perform test.as_owner();
  assert test.version(a, s) -> 'waiting' = jsonb_build_object('max_depth_m', e, 'entry', e),
    format('the site suggestion marked %s', test.version(a, s) -> 'waiting');
  assert (test.version(a, s) ->> 'updated_at')::timestamptz > '2026-01-01', 'marking did not stamp updated_at';
  assert test.version(a, c) -> 'waiting' = jsonb_build_object('phone', ec, 'latitude', ec, 'longitude', ec),
    format('the centre suggestion marked %s', test.version(a, c) -> 'waiting');
  -- Sent again with the same id, it files nothing and marks nothing new.
  update public.place_versions set waiting = '{}', updated_at = '2026-01-01' where id = s;
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"max_depth_m": 18}');
  perform test.as_owner();
  assert test.version(a, s) -> 'waiting' = '{}' and (test.version(a, s) ->> 'updated_at')::timestamptz = '2026-01-01',
    'a suggestion sent again marked the version';
  -- A suggestion of nothing the version holds marks and stamps nothing.
  perform test.as_user(a);
  perform public.suggest_site_edit(e2, s, '{"description": "A wall"}', 'note');
  perform test.as_owner();
  assert test.version(a, s) -> 'waiting' = '{}' and (test.version(a, s) ->> 'updated_at')::timestamptz = '2026-01-01',
    'a suggestion of a field the version does not hold marked or stamped it';
  delete from public.place_versions;
end $$;

\echo case: a suggestion without a version marks nothing
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  s uuid := '55300000-0000-0000-0000-000000000201';
  e uuid := '55310000-0000-0000-0000-000000000201';
  f uuid := '55310000-0000-0000-0000-000000000202';
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (s, 'Siva Grota', test.spot(45.5, 14.5), 'active', now(), 'import');
  -- B's version is a tombstone, so it is no version.
  insert into public.place_versions (id, user_id, kind, fields, updated_at, deleted_at) values
    (s, b, 'site', '{"max_depth_m": 18}', '2026-01-01', '2026-01-02');
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"max_depth_m": 18}');
  perform test.as_user(b);
  perform public.suggest_site_edit(f, s, '{"max_depth_m": 18}');
  perform test.as_owner();
  assert test.version(a, s) is null, 'a suggestion made a version';
  assert test.version(b, s) -> 'waiting' = '{}' and (test.version(b, s) ->> 'updated_at')::timestamptz = '2026-01-01',
    'a suggestion marked a tombstone';
  delete from public.place_versions;
end $$;

\echo case: apply clears its marks and the fold drops the matching field
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000301';
  c uuid := '55300000-0000-0000-0000-000000000302';
  e uuid := '55310000-0000-0000-0000-000000000301';
  ec uuid := '55310000-0000-0000-0000-000000000302';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m) values
    (s, 'Duboka', test.spot(45.3, 14.3), 'active', now(), 'import', 30);
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (c, 'Duboka Diving', test.spot(45.3, 14.3), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    (s, a, 'site', '{"max_depth_m": 18}', '2026-01-01'),
    (c, a, 'center', '{"phone": "+385 9"}', '2026-01-01');
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"max_depth_m": 18}');
  perform public.suggest_center_edit(ec, c, '{"phone": "+385 9"}');
  perform test.as_owner();
  assert test.version(a, s) -> 'waiting' = jsonb_build_object('max_depth_m', e), 'the suggestion did not mark the version';
  update public.place_versions set updated_at = '2026-01-01';
  perform public.apply_place_edit('site', e);
  perform public.apply_place_edit('centre', ec);
  v := test.version(a, s);
  assert v ->> 'deleted_at' is not null and v -> 'fields' = '{}' and v -> 'waiting' = '{}'
         and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('the applied value did not fold the version into a tombstone: %s', v);
  v := test.version(a, c);
  assert v ->> 'deleted_at' is not null and v -> 'fields' = '{}' and v -> 'waiting' = '{}',
    format('the applied centre value did not fold the version into a tombstone: %s', v);
  delete from public.place_versions;
end $$;

\echo case: apply with other values clears the mark and keeps the field
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000401';
  e uuid := '55310000-0000-0000-0000-000000000401';
  other uuid := '55310000-0000-0000-0000-000000000402';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m) values
    (s, 'Plitka', test.spot(45.2, 14.2), 'active', now(), 'import', 30);
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (s, a, 'site', '{"max_depth_m": 18, "name": "Mine"}', jsonb_build_object('name', other));
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"max_depth_m": 18}');
  perform test.as_owner();
  update public.place_versions set updated_at = '2026-01-01';
  perform public.apply_place_edit('site', e, '{"max_depth_m": 20}');
  v := test.version(a, s);
  assert (select max_depth_m from public.dive_sites where id = s) = 20, 'the admin''s value was not written';
  assert v ->> 'deleted_at' is null and v -> 'fields' = '{"max_depth_m": 18, "name": "Mine"}'
         and v -> 'waiting' = jsonb_build_object('name', other) and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('apply with other values left the version as %s', v);
  delete from public.place_versions;
end $$;

\echo case: reject clears its marks only
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000501';
  c uuid := '55300000-0000-0000-0000-000000000502';
  e1 uuid := '55310000-0000-0000-0000-000000000501';
  e2 uuid := '55310000-0000-0000-0000-000000000502';
  ec uuid := '55310000-0000-0000-0000-000000000503';
  nobody uuid := '55310000-0000-0000-0000-000000000504';
  held jsonb; v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m) values
    (s, 'Mirna', test.spot(45.1, 14.1), 'active', now(), 'import', 30);
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (c, 'Mirna Diving', test.spot(45.1, 14.1), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields) values
    (s, a, 'site', '{"max_depth_m": 18, "name": "x"}'),
    (c, a, 'center', '{"phone": "+385 3"}');
  perform test.as_user(a);
  perform public.suggest_site_edit(e1, s, '{"max_depth_m": 18}');
  perform public.suggest_site_edit(e2, s, '{"name": "x"}');
  perform public.suggest_center_edit(ec, c, '{"phone": "+385 3"}');
  perform test.as_owner();
  update public.place_versions set updated_at = '2026-01-01';
  held := (select to_jsonb(p) from public.dive_sites as p where p.id = s);
  perform public.reject_place_edit('site', e1);
  perform public.reject_place_edit('centre', ec);
  v := test.version(a, s);
  assert v -> 'waiting' = jsonb_build_object('name', e2) and v -> 'fields' = '{"max_depth_m": 18, "name": "x"}'
         and v ->> 'deleted_at' is null and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('reject left the version as %s', v);
  assert (select to_jsonb(p) from public.dive_sites as p where p.id = s) = held, 'reject changed the place';
  assert test.version(a, c) -> 'waiting' = '{}' and test.version(a, c) -> 'fields' = '{"phone": "+385 3"}',
    format('reject left the centre version as %s', test.version(a, c));
  -- A suggestion nobody sent any more (a departed diver's, the import's) is rejected as before.
  insert into public.site_edits (id, site_id, suggested_by, fields, origin) values (nobody, s, null, '{"name": "x"}', 'import');
  perform public.reject_place_edit('site', nobody);
  assert test.version(a, s) -> 'waiting' = jsonb_build_object('name', e2), 'a suggestion of nobody''s cleared a mark';
  delete from public.place_versions;
end $$;

\echo case: deleting a suggestion clears its marks
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000601';
  c uuid := '55300000-0000-0000-0000-000000000602';
  gone uuid := '55300000-0000-0000-0000-000000000603';
  e uuid := '55310000-0000-0000-0000-000000000601';
  e2 uuid := '55310000-0000-0000-0000-000000000602';
  ec uuid := '55310000-0000-0000-0000-000000000603';
  late uuid := '55310000-0000-0000-0000-000000000604';
  nobody uuid := '55310000-0000-0000-0000-000000000605';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (s, 'Tiha', test.spot(45.0, 14.0), 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (c, 'Tiha Diving', test.spot(45.0, 14.0), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    (s, a, 'site', '{"name": "x", "description": "d"}', '2026-01-01'),
    (c, a, 'center', '{"phone": "+385 4"}', '2026-01-01');
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"name": "x"}');
  perform public.suggest_site_edit(e2, s, '{"description": "d"}');
  perform public.suggest_center_edit(ec, c, '{"phone": "+385 4"}');
  perform test.as_owner();
  update public.place_versions set updated_at = '2026-01-01';
  -- By hand in Studio.
  delete from public.site_edits where id = e;
  delete from public.center_edits where id = ec;
  v := test.version(a, s);
  assert v -> 'waiting' = jsonb_build_object('description', e2) and v -> 'fields' = '{"name": "x", "description": "d"}'
         and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('a deleted suggestion left the version as %s', v);
  assert test.version(a, c) -> 'waiting' = '{}', 'a deleted centre suggestion left its mark';
  -- A suggestion of nobody's goes without touching anything.
  insert into public.site_edits (id, site_id, suggested_by, fields, origin) values (nobody, s, null, '{"description": "d"}', 'import');
  delete from public.site_edits where id = nobody;
  assert test.version(a, s) -> 'waiting' = jsonb_build_object('description', e2), 'a deleted suggestion of nobody''s cleared a mark';
  -- `erase_place` deletes the suggestions of a place it erases.
  insert into public.dive_sites (id, name, location, created_by, status, approved_at) values
    (gone, 'Gone', test.spot(45.0, 14.1), null, 'hidden', null);
  insert into public.site_edits (id, site_id, suggested_by, fields, origin) values (late, gone, a, '{"name": "z"}', 'late edit');
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (gone, a, 'site', '{"name": "z"}', jsonb_build_object('name', late));
  perform public.erase_place('site', gone);
  assert test.version(a, gone) -> 'waiting' = '{}' and test.version(a, gone) -> 'fields' = '{"name": "z"}',
    format('erasing a place left its suggestion''s mark: %s', test.version(a, gone));
  delete from public.place_versions;
end $$;

\echo case: the fold reaches other divers holding the same value
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  k uuid := '55000000-0000-0000-0000-0000000000c3';
  s uuid := '55300000-0000-0000-0000-000000000701';
  e uuid := '55310000-0000-0000-0000-000000000701';
  f uuid := '55310000-0000-0000-0000-000000000702';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m) values
    (s, 'Zajednička', test.spot(44.9, 13.9), 'active', now(), 'import', 30);
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
    (s, a, 'site', '{"max_depth_m": 18}', '{}', '2026-01-01'),
    (s, b, 'site', '{"max_depth_m": 18, "name": "Mine"}', jsonb_build_object('max_depth_m', f), '2026-01-01'),
    (s, k, 'site', '{"max_depth_m": 19}', '{}', '2026-01-01');
  perform test.as_user(a);
  perform public.suggest_site_edit(e, s, '{"max_depth_m": 18}');
  perform test.as_owner();
  update public.place_versions set updated_at = '2026-01-01';
  perform public.apply_place_edit('site', e);
  assert test.version(a, s) ->> 'deleted_at' is not null, 'the suggester''s version was not folded';
  v := test.version(b, s);
  assert v -> 'fields' = '{"name": "Mine"}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is null
         and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('another diver holding the same value was left as %s', v);
  v := test.version(k, s);
  assert v -> 'fields' = '{"max_depth_m": 19}' and (v ->> 'updated_at')::timestamptz = '2026-01-01',
    format('a diver holding another value was changed: %s', v);
  delete from public.place_versions;
end $$;

\echo case: the fold runs on a hand edit and leaves other fields
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000000801';
  c uuid := '55300000-0000-0000-0000-000000000802';
  f uuid := '55310000-0000-0000-0000-000000000801';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, salinity) values
    (s, 'Ručna', test.spot(45.1, 14.2), 'active', now(), 'import', 'salt');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (c, 'Ručna Diving', test.spot(45.1, 14.2), 'active', now(), 'import');
  -- `salinity` already equals the public value: only a change of a suggestible column runs this fold.
  -- Every write of a version folds such a field away (a case below), so this row is written past that
  -- trigger, as one stored before it would be.
  alter table public.place_versions disable trigger place_versions_fold_at_write;
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
    (s, a, 'site', '{"description": "Wall", "name": "Mine", "salinity": "salt", "latitude": 45.1, "longitude": 14.3}',
     jsonb_build_object('description', f, 'latitude', f, 'longitude', f), '2026-01-01'),
    (c, a, 'center', '{"phone": "+385 2", "website": "w"}', '{}', '2026-01-01');
  alter table public.place_versions enable trigger place_versions_fold_at_write;
  update public.dive_sites set status = 'active', updated_at = now(), research = 'checked' where id = s;
  assert test.version(a, s) -> 'fields' ? 'salinity' and (test.version(a, s) ->> 'updated_at')::timestamptz = '2026-01-01',
    'a change of no suggestible column ran the fold';
  update public.dive_sites set description = ' Wall ', updated_at = now() where id = s;
  v := test.version(a, s);
  assert v -> 'fields' = '{"name": "Mine", "latitude": 45.1, "longitude": 14.3}'
         and v -> 'waiting' = jsonb_build_object('latitude', f, 'longitude', f)
         and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('a hand edit of the description left the version as %s', v);
  -- The position is one value: the latitude alone matching drops nothing; both matching drop both.
  update public.place_versions set updated_at = '2026-01-01' where id = s;
  update public.dive_sites set location = test.spot(45.1, 14.25) where id = s;
  assert test.version(a, s) -> 'fields' = '{"name": "Mine", "latitude": 45.1, "longitude": 14.3}'
         and (test.version(a, s) ->> 'updated_at')::timestamptz = '2026-01-01',
    format('half a position folded: %s', test.version(a, s));
  update public.dive_sites set location = test.spot(45.1, 14.3) where id = s;
  v := test.version(a, s);
  assert v -> 'fields' = '{"name": "Mine"}' and v -> 'waiting' = '{}', format('a matching position did not fold: %s', v);
  -- The last field folding leaves a tombstone.
  update public.dive_sites set name = 'Mine' where id = s;
  v := test.version(a, s);
  assert v ->> 'deleted_at' is not null and v -> 'fields' = '{}' and v -> 'waiting' = '{}',
    format('a version with no field left is not a tombstone: %s', v);
  update public.dive_centers set phone = '+385 2' where id = c;
  assert test.version(a, c) -> 'fields' = '{"website": "w"}', format('a hand edit of a centre did not fold: %s', test.version(a, c));
  delete from public.place_versions;
end $$;

\echo case: the fold fires on every suggestible column and the position
do $$ declare
  k text; col text; def text;
begin
  def := pg_get_triggerdef((select oid from pg_trigger where tgname = 'dive_sites_fold_versions'));
  assert def ~* 'after update on public\.dive_sites for each row when', format('the site fold is %s', def);
  foreach k in array public.suggestible_fields('site') loop
    col := case when k in ('latitude', 'longitude') then 'location' else k end;
    assert def ~ ('\mold\.' || col || '\M') and def ~ ('\mnew\.' || col || '\M'), format('the site fold does not watch %s: %s', col, def);
  end loop;
  def := pg_get_triggerdef((select oid from pg_trigger where tgname = 'dive_centers_fold_versions'));
  assert def ~* 'after update on public\.dive_centers for each row when', format('the centre fold is %s', def);
  foreach k in array public.suggestible_fields('centre') loop
    col := case when k in ('latitude', 'longitude') then 'location' else k end;
    assert def ~ ('\mold\.' || col || '\M') and def ~ ('\mnew\.' || col || '\M'), format('the centre fold does not watch %s: %s', col, def);
  end loop;
  foreach k in array array['site_edits', 'center_edits'] loop
    def := pg_get_triggerdef((select oid from pg_trigger where tgname = k || '_forget_marks'));
    assert def ~* ('after delete on public\.' || k || ' for each row when \(\(old\.suggested_by is not null\)\)'),
      format('%s has no after delete trigger for a suggester: %s', k, def);
  end loop;
end $$;

\echo 'case: a late edit becomes the creator''s version, waiting'
do $$ declare
  e1 uuid := test.diver('55000000-0000-0000-0000-0000000000e1');
  s uuid := '55300000-0000-0000-0000-000000000901';
  c uuid := '55300000-0000-0000-0000-000000000902';
  l uuid; l2 uuid; l3 uuid; l4 uuid; lc uuid;
  answer jsonb; v jsonb;
begin
  -- review.sql's #54 setup: a place pushed into review, approved by the owner; a centre likewise.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2) || '{"name": "Vela Draga", "description": "A drop-off"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.1, 14.2) || '{"name": "Vela Diving"}')));
  perform test.as_owner();
  update public.dive_sites set status = 'active', approved_at = now(), approved_via = 'review' where id = s;
  update public.dive_centers set status = 'active', approved_at = now(), approved_via = 'review' where id = c;
  assert test.version(e1, s) is null, 'the setup made a version';

  perform test.as_user(e1);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2) || '{"name": "Vela Draga Jug", "description": "A wall"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.1, 14.2) || '{"name": "Vela Diving", "phone": "+385 1"}')));
  perform test.as_owner();
  assert test.ids(answer #> '{changes,dive_sites}') = array[s], 'the push did not answer the held site';
  l := test.late_edit(s, '{"name": "Vela Draga Jug", "description": "A wall"}');
  lc := test.late_edit(c, '{"phone": "+385 1"}');
  assert l is not null and lc is not null, 'the late edits were not filed';
  v := test.version(e1, s);
  assert v ->> 'kind' = 'site' and v -> 'fields' = '{"name": "Vela Draga Jug", "description": "A wall"}'
         and v -> 'waiting' = jsonb_build_object('name', l, 'description', l) and v ->> 'deleted_at' is null,
    format('the late edit made the version %s', v);
  v := test.version(e1, c);
  assert v ->> 'kind' = 'center' and v -> 'fields' = '{"phone": "+385 1"}' and v -> 'waiting' = jsonb_build_object('phone', lc),
    format('the late centre edit made the version %s', v);

  -- A tombstone is revived holding the late fields alone.
  update public.place_versions set fields = '{}', waiting = '{}', deleted_at = now() where id = s;
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.1, 14.2) || '{"name": "Vela", "description": "A drop-off"}')));
  perform test.as_owner();
  l2 := test.late_edit(s, '{"name": "Vela"}');
  v := test.version(e1, s);
  assert v ->> 'deleted_at' is null and v -> 'fields' = '{"name": "Vela"}' and v -> 'waiting' = jsonb_build_object('name', l2),
    format('the late edit did not revive the tombstone: %s', v);

  -- A live version keeps its other fields and their marks.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.1, 14.2) || '{"name": "Vela Draga", "description": "Steep"}')));
  perform test.as_owner();
  l3 := test.late_edit(s, '{"description": "Steep"}');
  v := test.version(e1, s);
  assert v -> 'fields' = '{"name": "Vela", "description": "Steep"}'
         and v -> 'waiting' = jsonb_build_object('name', l2, 'description', l3),
    format('a second late edit left the version as %s', v);

  -- One coordinate moved: the version holds the pair, both waiting.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(s, 'pending', 45.15, 14.2) || '{"name": "Vela Draga", "description": "A drop-off"}')));
  perform test.as_owner();
  l4 := test.late_edit(s, '{"latitude": 45.15}');
  assert l4 is not null, 'the late edit of one coordinate was not filed as itself';
  v := test.version(e1, s);
  assert v -> 'fields' = '{"name": "Vela", "description": "Steep", "latitude": 45.15, "longitude": 14.2}'
         and v -> 'waiting' = jsonb_build_object('name', l2, 'description', l3, 'latitude', l4, 'longitude', l4),
    format('a late edit of one coordinate left the version as %s', v);
  delete from public.place_versions;
end $$;

\echo case: a merge moves a version to the survivor
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  k uuid := '55000000-0000-0000-0000-0000000000c3';
  dup uuid := '55300000-0000-0000-0000-000000001001';
  survivor uuid := '55300000-0000-0000-0000-000000001002';
  cdup uuid := '55300000-0000-0000-0000-000000001003';
  csurvivor uuid := '55300000-0000-0000-0000-000000001004';
  f uuid := '55310000-0000-0000-0000-000000001001';
  g uuid := '55310000-0000-0000-0000-000000001002';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (dup, 'Twin', test.spot(45.7, 14.7), 'active', now(), 'import'),
    (survivor, 'Twin Bay', test.spot(45.7, 14.7), 'active', now(), 'import');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via) values
    (cdup, 'Twin Diving', test.spot(45.7, 14.7), 'active', now(), 'import'),
    (csurvivor, 'Twin Bay Diving', test.spot(45.7, 14.7), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at, deleted_at) values
    -- A: no version of the survivor.
    (dup, a, 'site', '{"name": "a", "max_depth_m": 18}', jsonb_build_object('name', f), '2026-01-01', null),
    -- B: a version of each; the survivor's keeps its own name, position and mark.
    (dup, b, 'site', '{"name": "b", "description": "d", "latitude": 45.6, "longitude": 14.6}', '{}', '2026-01-01', null),
    (survivor, b, 'site', '{"name": "bs", "latitude": 45.8, "longitude": 14.8}', jsonb_build_object('name', g), '2026-01-01', null),
    -- K: the survivor's version is a tombstone, so it is none.
    (dup, k, 'site', '{"name": "k"}', '{}', '2026-01-01', null),
    (survivor, k, 'site', '{}', '{}', '2026-01-01', '2026-01-02'),
    (cdup, a, 'center', '{"phone": "+385 5"}', '{}', '2026-01-01', null);
  perform public.merge_place('site', dup, survivor);
  perform public.merge_place('centre', cdup, csurvivor);
  v := test.version(a, survivor);
  assert v ->> 'kind' = 'site' and v -> 'fields' = '{"name": "a", "max_depth_m": 18}' and v -> 'waiting' = '{}'
         and v ->> 'deleted_at' is null,
    format('a diver without a version of the survivor got %s', v);
  v := test.version(b, survivor);
  assert v -> 'fields' = '{"name": "bs", "description": "d", "latitude": 45.8, "longitude": 14.8}'
         and v -> 'waiting' = jsonb_build_object('name', g) and (v ->> 'updated_at')::timestamptz > '2026-01-01',
    format('the survivor''s version became %s', v);
  v := test.version(k, survivor);
  assert v -> 'fields' = '{"name": "k"}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is null,
    format('the survivor''s tombstone became %s', v);
  v := test.version(a, csurvivor);
  assert v ->> 'kind' = 'center' and v -> 'fields' = '{"phone": "+385 5"}', format('the centre''s version became %s', v);
  assert (select bool_and(deleted_at is not null and fields = '{}' and waiting = '{}' and updated_at > '2026-01-01')
            from public.place_versions where id in (dup, cdup)) and (select count(*) from public.place_versions where id in (dup, cdup)) = 4,
    'a merged place''s versions are not tombstones';
  delete from public.place_versions;
end $$;

\echo case: the version helpers run as their owner for nobody else
do $$ declare
  fn text;
  fns constant text[] := array[
    'public.mark_version_waiting(uuid, uuid, jsonb, uuid)',
    'public.clear_version_marks(uuid, uuid, uuid)',
    'public.write_late_version(uuid, text, uuid, jsonb, uuid)',
    'public.move_place_versions(uuid, uuid)',
    'public.fold_place_versions()',
    'public.fold_version_at_write()',
    'public.forget_suggestion_marks()'];
begin
  foreach fn in array fns loop
    assert to_regprocedure(fn) is not null, format('%s is missing', fn);
    assert (select prosecdef from pg_proc where oid = to_regprocedure(fn)), format('%s is not security definer', fn);
    assert (select 'search_path=""' = any (proconfig) from pg_proc where oid = to_regprocedure(fn)),
      format('%s has no empty search_path', fn);
    assert not has_function_privilege('authenticated', fn, 'execute'), format('authenticated can run %s', fn);
    assert not has_function_privilege('anon', fn, 'execute'), format('anon can run %s', fn);
  end loop;
  perform test.as_user('55000000-0000-0000-0000-0000000000a1');
  assert test.refuses(format('select public.mark_version_waiting(%L, %L, %L, %L)', '55000000-0000-0000-0000-0000000000b2',
           '55300000-0000-0000-0000-000000000101', '{}', '55310000-0000-0000-0000-000000000101'), '42501'),
    'a diver ran mark_version_waiting';
  perform test.as_owner();
end $$;

-- ─── The final review: a version never stores the public value; a malformed mark; the deletion ───

\echo case: a pushed version stores no field equal to the public place
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000001101';
  secret uuid := '55300000-0000-0000-0000-000000001102';
  e uuid := '55310000-0000-0000-0000-000000001101';
  r jsonb; v jsonb;
begin
  perform test.as_owner();
  -- The admin has applied 18 m; the phone's copy, saved before that, still holds it.
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m, entry) values
    (s, 'Kamenjak', test.spot(44.8, 13.9), 'active', now(), 'import', 18, '["shore", "boat"]');
  insert into public.dive_sites (id, name, location, status, created_by) values
    (secret, 'Secret', test.spot(44.8, 13.9), 'private', a);
  perform test.as_user(a);
  -- 18.0 is 18, a set in another order is the same set, and the position is one value: the latitude
  -- alone equal to the place's folds nothing.
  r := test.pushv(test.pv(s, 'site',
    '{"max_depth_m": 18.0, "name": "Mine", "entry": ["boat", "shore"], "latitude": 44.8, "longitude": 13.95}'));
  perform test.as_owner();
  v := test.version(a, s);
  assert v -> 'fields' = '{"name": "Mine", "latitude": 44.8, "longitude": 13.95}' and v ->> 'deleted_at' is null,
    format('the push stored %s', v -> 'fields');
  assert r #> '{changes,place_versions,0}' -> 'fields' = v -> 'fields', format('the answer carries %s', r #> '{changes,place_versions,0}');
  -- Every field equal to the place's: a tombstone, and the answer says so.
  perform test.as_user(a);
  r := test.pushv(test.pv(s, 'site', '{"max_depth_m": 18, "name": " Kamenjak ", "latitude": 44.8, "longitude": 13.9}'));
  perform test.as_owner();
  v := test.version(a, s);
  assert v -> 'fields' = '{}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is not null,
    format('a push of only public values left %s', v);
  assert r #> '{changes,place_versions,0}' ->> 'deleted_at' is not null, 'the answer is not a tombstone';
  -- A mark kept by the push (the value did not change) goes with its field when the field folds: a row
  -- stored before the fold at write, holding the value the admin since applied, pushed unchanged.
  alter table public.place_versions disable trigger place_versions_fold_at_write;
  update public.place_versions set fields = '{"max_depth_m": 18, "description": "Wall"}',
         waiting = jsonb_build_object('max_depth_m', e, 'description', e), deleted_at = null
   where id = s and user_id = a;
  alter table public.place_versions enable trigger place_versions_fold_at_write;
  perform test.as_user(a);
  perform test.pushv(test.pv(s, 'site', '{"max_depth_m": 18, "description": "Wall"}'));
  perform test.as_owner();
  v := test.version(a, s);
  assert v -> 'fields' = '{"description": "Wall"}' and v -> 'waiting' = jsonb_build_object('description', e),
    format('the folded field kept its mark, or the other lost it: %s', v);
  -- A place that was never public has no public value, so nothing folds.
  perform test.as_user(a);
  perform test.pushv(test.pv(secret, 'site', '{"name": "Secret"}'));
  perform test.as_owner();
  assert test.version(a, secret) -> 'fields' = '{"name": "Secret"}', format('a never-public place folded %s', test.version(a, secret));
  delete from public.place_versions;
end $$;

\echo 'case: a merge gives the survivor''s version only fields unlike its public values'
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  k uuid := '55000000-0000-0000-0000-0000000000c3';
  dup uuid := '55300000-0000-0000-0000-000000001201';
  survivor uuid := '55300000-0000-0000-0000-000000001202';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, description, max_depth_m) values
    (dup, 'Twin', test.spot(45.7, 14.7), 'active', now(), 'import', null, null),
    (survivor, 'Twin Bay', test.spot(45.7, 14.7), 'active', now(), 'import', 'Bay', 25);
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at, deleted_at) values
    -- A: no version of the survivor; the merged place's holds the survivor's own name and description.
    (dup, a, 'site', '{"name": "Twin Bay", "description": "Bay", "max_depth_m": 18}', '{}', '2026-01-01', null),
    -- B: every field the survivor's; their version of it is a tombstone, which stays one.
    (dup, b, 'site', '{"name": "Twin Bay", "description": "Bay"}', '{}', '2026-01-01', null),
    (survivor, b, 'site', '{}', '{}', '2026-01-01', '2026-01-02'),
    -- K: a live version of the survivor gains the salinity, not the survivor's description.
    (dup, k, 'site', '{"description": "Bay", "salinity": "fresh"}', '{}', '2026-01-01', null),
    (survivor, k, 'site', '{"name": "k"}', '{}', '2026-01-01', null);
  perform public.merge_place('site', dup, survivor);
  v := test.version(a, survivor);
  assert v -> 'fields' = '{"max_depth_m": 18}' and v ->> 'deleted_at' is null, format('A''s survivor version is %s', v);
  v := test.version(b, survivor);
  assert v -> 'fields' = '{}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is not null,
    format('B''s survivor version, all public values, is %s', v);
  v := test.version(k, survivor);
  assert v -> 'fields' = '{"name": "k", "salinity": "fresh"}' and v ->> 'deleted_at' is null,
    format('K''s survivor version is %s', v);
  delete from public.place_versions;
end $$;

\echo case: a version written directly stores no field equal to the public place, and stamps nothing
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  s uuid := '55300000-0000-0000-0000-000000001301';
  c uuid := '55300000-0000-0000-0000-000000001302';
  gone uuid := '55300000-0000-0000-0000-000000001303';
  e uuid := '55310000-0000-0000-0000-000000001301';
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, salinity) values
    (s, 'Izravna', test.spot(45.2, 14.4), 'active', now(), 'import', 'salt');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via, phone) values
    (c, 'Izravna Diving', test.spot(45.2, 14.4), 'active', now(), 'import', '+385 7');
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, deleted_at) values
    (gone, 'Gone', test.spot(45.2, 14.5), 'active', now(), 'import', now());
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
    (s, a, 'site', '{"salinity": "salt", "name": "Mine", "latitude": 45.2, "longitude": 14.41}',
     jsonb_build_object('salinity', e, 'name', e), '2026-01-01'),
    (c, a, 'center', '{"phone": " +385 7 ", "website": "w"}', '{}', '2026-01-01'),
    (gone, a, 'site', '{"name": "Gone"}', '{}', '2026-01-01');
  v := test.version(a, s);
  assert v -> 'fields' = '{"name": "Mine", "latitude": 45.2, "longitude": 14.41}' and v -> 'waiting' = jsonb_build_object('name', e)
         and (v ->> 'updated_at')::timestamptz = '2026-01-01',
    format('an insert stored %s', v);
  assert test.version(a, c) -> 'fields' = '{"website": "w"}', format('a centre insert stored %s', test.version(a, c));
  assert test.version(a, gone) -> 'fields' = '{"name": "Gone"}', 'a deleted place folded a version';
  -- The pair equal to the place's folds as one value.
  update public.place_versions set fields = fields || '{"longitude": 14.4}' where id = s;
  v := test.version(a, s);
  assert v -> 'fields' = '{"name": "Mine"}' and (v ->> 'updated_at')::timestamptz = '2026-01-01',
    format('an update to the public position left %s', v);
  -- The last field equal to the place's: a tombstone.
  update public.place_versions set fields = '{"name": "Izravna"}' where id = s;
  v := test.version(a, s);
  assert v -> 'fields' = '{}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is not null,
    format('a version left with nothing is %s', v);
  delete from public.place_versions;
end $$;

\echo case: the fold at write is a before trigger on every write of a version
do $$ declare def text; begin
  def := pg_get_triggerdef((select oid from pg_trigger where tgname = 'place_versions_fold_at_write'));
  assert def ~* 'before insert or update on public\.place_versions for each row execute function (public\.)?fold_version_at_write\(\)',
    format('the fold at write is %s', def);
end $$;

\echo case: a held waiting that is not an object never fails the push
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  p uuid := '55000000-0000-0000-0000-000000001401';
  w jsonb;
begin
  foreach w in array array['"oops"', '[1, 2]', '5', 'null']::jsonb[] loop
    perform test.as_owner();
    delete from public.place_versions;
    insert into public.place_versions (id, user_id, kind, fields, waiting) values (p, a, 'site', '{"name": "a"}', w);
    perform test.as_user(a);
    perform test.pushv(test.pv(p, 'site', '{"name": "b"}'));
    perform test.as_owner();
    assert test.version(a, p) -> 'fields' = '{"name": "b"}' and test.version(a, p) -> 'waiting' = '{}',
      format('a held waiting of %s left %s', w, test.version(a, p));
  end loop;
  delete from public.place_versions;
end $$;

\echo 'case: deleting the account takes the diver''s versions and leaves everyone else''s'
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  d uuid := test.diver('55000000-0000-0000-0000-0000000000d4');
  p uuid := '55000000-0000-0000-0000-000000001501';
  q uuid := '55000000-0000-0000-0000-000000001502';
begin
  perform test.as_owner();
  insert into public.place_versions (id, user_id, kind, fields, deleted_at) values
    (p, d, 'site', '{"name": "D''s"}', null),
    (q, d, 'center', '{}', now()),
    (p, a, 'site', '{"name": "A''s"}', null);
  perform test.as_user(d);
  perform public.delete_account();
  perform test.as_owner();
  assert not exists (select 1 from auth.users where id = d), 'the account is still there';
  assert (select count(*) from public.place_versions where user_id = d) = 0, 'the diver''s versions, a tombstone among them, outlived the account';
  assert test.version(a, p) -> 'fields' = '{"name": "A''s"}', 'another diver''s version of the same place went with it';
  delete from public.place_versions;
end $$;

-- ─── Review of PR #131: a version that arrives after its place was merged away ──────────────

\echo 'case: a version pushed for a place merged away is laid over the survivor''s, and its suggestion marks it there'
do $$ declare
  a uuid := '55000000-0000-0000-0000-0000000000a1';
  dup uuid := '55300000-0000-0000-0000-000000001601';
  survivor uuid := '55300000-0000-0000-0000-000000001602';
  sent uuid := '55310000-0000-0000-0000-000000001601';
  answer jsonb;
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (dup, 'Twin', test.spot(45.7, 14.7), 'active', now(), 'import'),
    (survivor, 'Twin Bay', test.spot(45.7, 14.7), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, updated_at) values
    (dup, a, 'site', '{"name": "N1"}', '2026-01-01');
  perform public.merge_place('site', dup, survivor);
  assert test.version(a, survivor) -> 'fields' = '{"name": "N1"}', 'the merge did not move the version';

  -- The phone saved N2 before the merge reached it, and pushes it to the merged place, every column
  -- as a phone sends it (`deleted_at` too).
  perform test.as_user(a);
  answer := test.pushv(test.pv(dup, 'site', '{"name": "N2", "description": "late"}') || '{"deleted_at": null}');
  assert test.ids(answer #> '{changes,place_versions}') = array[dup], format('the answer is %s', answer);
  assert answer #> '{changes,place_versions,0}' -> 'fields' = '{}'
         and answer #> '{changes,place_versions,0}' ->> 'deleted_at' is not null,
    format('the merged place''s row was answered as %s', answer #> '{changes,place_versions,0}');
  perform test.as_owner();
  v := test.version(a, dup);
  assert v -> 'fields' = '{}' and v ->> 'deleted_at' is not null, format('the merged place''s version is %s', v);
  v := test.version(a, survivor);
  -- Stamped with the push's own time (the block is one transaction, so `now()` is the push's `v_now`).
  assert v -> 'fields' = '{"name": "N2", "description": "late"}' and v ->> 'deleted_at' is null
         and (v ->> 'updated_at')::timestamptz = now() and (test.version(a, dup) ->> 'updated_at')::timestamptz = now(),
    format('the survivor''s version is %s', v);

  -- The suggestion queued with it goes to the survivor (one hop) and finds the value there.
  perform test.as_user(a);
  perform public.suggest_site_edit(sent, dup, '{"name": "N2"}');
  perform test.as_owner();
  assert test.version(a, survivor) -> 'waiting' = jsonb_build_object('name', sent),
    format('the suggestion marked %s', test.version(a, survivor));
  delete from public.site_edits;
  delete from public.place_versions;
end $$;

\echo 'case: laid over a survivor, a late version keeps the survivor''s other fields and the marks it leaves alone, and replaces the pair'
do $$ declare
  b uuid := '55000000-0000-0000-0000-0000000000b2';
  k uuid := '55000000-0000-0000-0000-0000000000c3';
  dup uuid := '55300000-0000-0000-0000-000000001611';
  survivor uuid := '55300000-0000-0000-0000-000000001612';
  g uuid := '55310000-0000-0000-0000-000000001611';
  h uuid := '55310000-0000-0000-0000-000000001612';
  j uuid := '55310000-0000-0000-0000-000000001613';
  answer jsonb;
  v jsonb;
begin
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (dup, 'Twin', test.spot(45.7, 14.7), 'active', now(), 'import'),
    (survivor, 'Twin Bay', test.spot(45.7, 14.7), 'active', now(), 'import');
  insert into public.place_versions (id, user_id, kind, fields, waiting, updated_at) values
    (survivor, b, 'site', '{"name": "bs", "salinity": "fresh", "max_depth_m": 9, "latitude": 45.8, "longitude": 14.8}',
     jsonb_build_object('name', g, 'salinity', h, 'max_depth_m', j, 'latitude', j, 'longitude', j), '2026-01-01');
  perform public.merge_place('site', dup, survivor);

  perform test.as_user(b);
  perform test.pushv(test.pv(dup, 'site', '{"name": "bs", "max_depth_m": 12, "latitude": 45.6, "longitude": 14.6}') || '{"deleted_at": null}');
  perform test.as_owner();
  v := test.version(b, survivor);
  assert v -> 'fields' = '{"name": "bs", "salinity": "fresh", "max_depth_m": 12, "latitude": 45.6, "longitude": 14.6}',
    format('the survivor''s fields are %s', v -> 'fields');
  assert v -> 'waiting' = jsonb_build_object('name', g, 'salinity', h), format('the survivor''s marks are %s', v -> 'waiting');

  -- Both pushed at once: the merged place's laid over the survivor's, and the answer is both as stored.
  perform test.as_user(k);
  answer := public.push_changes(jsonb_build_object('place_versions', jsonb_build_array(
    test.pv(survivor, 'site', '{"name": "kb", "max_depth_m": 10}') || '{"deleted_at": null}',
    test.pv(dup, 'site', '{"name": "ka"}') || '{"deleted_at": null}')));
  perform test.as_owner();
  v := test.version(k, survivor);
  assert v -> 'fields' = '{"name": "ka", "max_depth_m": 10}', format('the survivor pushed beside it is %s', v);
  assert (select e -> 'fields' from jsonb_array_elements(answer #> '{changes,place_versions}') as e
           where e ->> 'id' = survivor::text) = '{"name": "ka", "max_depth_m": 10}',
    format('the answer is %s', answer #> '{changes,place_versions}');
  assert (select (e ->> 'deleted_at') is not null from jsonb_array_elements(answer #> '{changes,place_versions}') as e
           where e ->> 'id' = dup::text),
    format('the answer is %s', answer #> '{changes,place_versions}');

  -- A tombstone pushed for the merged place stays one and leaves the survivor's alone.
  perform test.as_user(k);
  perform test.pushv(test.pv(dup, 'site', '{}') || jsonb_build_object('deleted_at', now()));
  perform test.as_owner();
  assert test.version(k, survivor) -> 'fields' = '{"name": "ka", "max_depth_m": 10}', 'a pushed tombstone reached the survivor';
  assert test.version(k, dup) ->> 'deleted_at' is not null, 'a pushed tombstone came back to life';
  delete from public.place_versions;
end $$;

\echo 'case: a late edit of the diver''s own place merged away becomes their version of the survivor, and closing it clears the mark there'
do $$ declare
  e1 uuid := test.diver('55000000-0000-0000-0000-0000000000e1');
  mine uuid := '55300000-0000-0000-0000-000000001621';
  survivor uuid := '55300000-0000-0000-0000-000000001622';
  l uuid;
  v jsonb;
begin
  -- A new place of the diver's, in review; the admin finds it a duplicate and merges it.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(mine, 'pending', 45.3, 14.3) || '{"name": "Plavi Zid"}')));
  perform test.as_owner();
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (survivor, 'Plavi Zid Bay', test.spot(45.3, 14.3), 'active', now(), 'import');
  perform public.merge_place('site', mine, survivor);

  -- The phone edited it before the merge reached it.
  perform test.as_user(e1);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(mine, 'pending', 45.3, 14.3) || '{"name": "Plavi Zid", "description": "A wall"}')));
  perform test.as_owner();
  l := test.late_edit(mine, '{"description": "A wall"}');
  assert l is not null, 'the late edit was not filed on the merged place';
  assert test.version(e1, mine) is null, format('the merged place got a version: %s', test.version(e1, mine));
  v := test.version(e1, survivor);
  assert v -> 'fields' = '{"description": "A wall"}' and v -> 'waiting' = jsonb_build_object('description', l),
    format('the survivor''s version is %s', v);

  perform public.reject_place_edit('site', l);
  v := test.version(e1, survivor);
  assert v -> 'fields' = '{"description": "A wall"}' and v -> 'waiting' = '{}',
    format('declining the late edit left %s', v);
  delete from public.site_edits;
  delete from public.place_versions;
end $$;

\echo case: the two helpers the push calls run as their caller, for a signed-in diver only
do $$ declare
  fn text;
  fns constant text[] := array['public.version_home(uuid)', 'public.move_late_versions(uuid[])'];
begin
  foreach fn in array fns loop
    assert to_regprocedure(fn) is not null, format('%s is missing', fn);
    assert not (select prosecdef from pg_proc where oid = to_regprocedure(fn)), format('%s is security definer', fn);
    assert (select 'search_path=""' = any (proconfig) from pg_proc where oid = to_regprocedure(fn)),
      format('%s has no empty search_path', fn);
    assert has_function_privilege('authenticated', fn, 'execute'), format('authenticated cannot run %s', fn);
    assert not has_function_privilege('anon', fn, 'execute'), format('anon can run %s', fn);
  end loop;
end $$;

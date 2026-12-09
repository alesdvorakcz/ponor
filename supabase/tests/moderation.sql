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

-- ─── Task 2: suspension and the filter where a diver publishes ──────────────────────────
-- review.sql's helpers, as it has them: a diver the foreign keys accept, a place as a phone pushes
-- it, a push, a position, and the ids of an RPC's rows; and own_versions.sql's `test.version`, one
-- diver's version of one place, read as the owner. Three divers: one suspended (trusted `always`,
-- so the suspension is seen to outrank the admin's trust), one trusted, and one who is neither.
-- The word list still holds `kurv` and `cunt` from the filter's cases above.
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
create function test.ids(p_rows jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e->>'id')::uuid), '{}') from jsonb_array_elements(p_rows) as e;
$$;
create function test.version(p_user uuid, p_id uuid) returns jsonb language sql as $$
  select to_jsonb(v) from public.place_versions as v where v.user_id = p_user and v.id = p_id;
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: task 2 setup: a suspended diver, a trusted one, and one who is neither
do $$ begin
  perform test.diver('00000000-0000-0000-0000-0000000057d1');
  perform test.diver('00000000-0000-0000-0000-0000000057d2');
  perform test.diver('00000000-0000-0000-0000-0000000057d3');
  insert into public.contributors (user_id, trust, suspended_at) values
    ('00000000-0000-0000-0000-0000000057d1', 'always', now()),
    ('00000000-0000-0000-0000-0000000057d2', 'always', null);
end $$;

\echo 'case: a suspended diver''s share stays private, pushed or written directly'
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d1';
  s uuid := '00000000-0000-0000-0000-0000000057e1'; c uuid := '00000000-0000-0000-0000-0000000057f1';
  direct uuid := '00000000-0000-0000-0000-0000000057e2'; again uuid := '00000000-0000-0000-0000-0000000057e3'; begin
  -- The push of an old build that never heard of suspension: a new site and centre with a position,
  -- shared (`pending`). And the same diver writing a row through REST, around the push, as `active`.
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2)),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.1, 14.2))));
  insert into public.dive_sites (id, name, location, created_by, status)
    values (direct, 'Written directly', test.spot(45.1, 14.2), u, 'active');
  perform test.as_owner();
  assert (select status from public.dive_sites where id = s) = 'private', 'a suspended diver''s pushed site was shared';
  assert (select status from public.dive_centers where id = c) = 'private', 'a suspended diver''s pushed centre was shared';
  assert (select status from public.dive_sites where id = direct) = 'private', 'a suspended diver''s direct write was shared';
  assert (select count(*) from public.dive_sites where id in (s, direct) and (approved_at is not null or approved_via is not null)) = 0
         and (select approved_at is null from public.dive_centers where id = c),
    'a suspended diver''s place was approved';

  -- It was the suspension: lifted (by hand here), the same diver's next share is public at once.
  update public.contributors set suspended_at = null where user_id = u;
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(again, 'pending', 45.1, 14.2))));
  perform test.as_owner();
  assert (select status = 'active' and approved_via = 'trusted' from public.dive_sites where id = again),
    'a trusted diver no longer suspended was not public at once';
  update public.contributors set suspended_at = now() where user_id = u;
end $$;

\echo 'case: a suspended diver''s suggestion answers its id and files nothing'
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d1';
  s uuid := '00000000-0000-0000-0000-0000000057e4'; c uuid := '00000000-0000-0000-0000-0000000057f4';
  e1 uuid := '00000000-0000-0000-0000-000000005791'; e2 uuid := '00000000-0000-0000-0000-000000005792';
  e3 uuid := '00000000-0000-0000-0000-000000005793'; e4 uuid := '00000000-0000-0000-0000-000000005794';
  answer jsonb; begin
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via)
    values (s, 'Public Reef', test.spot(45.2, 14.3), 'active', now(), 'review');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via)
    values (c, 'Public Diving', test.spot(45.2, 14.3), 'active', now(), 'review');
  -- Their own versions hold the values they suggest, so a suggestion filed would mark them waiting.
  insert into public.place_versions (id, user_id, kind, fields) values
    (s, u, 'site', '{"name": "Their Reef"}'), (c, u, 'center', '{"phone": "+385 9"}');

  perform test.as_user(u);
  answer := public.suggest_site_edit(e1, s, '{"name": "Their Reef"}', 'a note');
  assert answer = jsonb_build_object('id', e1), format('the site suggestion answered %s', answer);
  answer := public.suggest_center_edit(e2, c, '{"phone": "+385 9"}', null);
  assert answer = jsonb_build_object('id', e2), format('the centre suggestion answered %s', answer);
  -- Nothing a suspended diver sends meets a refusal, so no queue on any build stops on one.
  answer := public.suggest_site_edit(e3, '00000000-0000-0000-0000-0000000057ee', '{"name": "Gone"}', null);
  assert answer = jsonb_build_object('id', e3), format('a suggestion on no place answered %s', answer);
  answer := public.suggest_center_edit(e4, c, '{"status": "hidden"}', null);
  assert answer = jsonb_build_object('id', e4), format('a suggestion off the allow-list answered %s', answer);
  perform test.as_owner();

  assert (select count(*) from public.site_edits where id in (e1, e3) or site_id = s) = 0, 'a suspended diver filed a site suggestion';
  assert (select count(*) from public.center_edits where id in (e2, e4) or center_id = c) = 0, 'a suspended diver filed a centre suggestion';
  assert test.version(u, s) -> 'waiting' = '{}' and test.version(u, c) -> 'waiting' = '{}',
    format('a suspended diver''s version was marked waiting: %s, %s', test.version(u, s) -> 'waiting', test.version(u, c) -> 'waiting');
  delete from public.place_versions;
end $$;

\echo 'case: a suspended diver''s late edit is their version and files nothing'
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d1';
  s uuid := '00000000-0000-0000-0000-0000000057e5'; c uuid := '00000000-0000-0000-0000-0000000057f5';
  older uuid := '00000000-0000-0000-0000-000000005795'; kept uuid := '00000000-0000-0000-0000-000000005796';
  answer jsonb; v jsonb; begin
  -- Their own places, public since before the suspension: a push of a change to them is a late edit.
  insert into public.dive_sites (id, name, location, created_by, status, approved_at, approved_via, description)
    values (s, 'Probe ' || s, test.spot(45.1, 14.2), u, 'active', now(), 'review', 'Public words');
  insert into public.dive_centers (id, name, location, created_by, status, approved_at, approved_via)
    values (c, 'Probe ' || c, test.spot(45.1, 14.2), u, 'active', now(), 'review');
  -- A version from before the suspension: one field waiting on an older suggestion, which the late
  -- edit changes, and one it leaves as it was.
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (s, u, 'site', '{"description": "Older words", "max_depth_m": 30}', jsonb_build_object('description', older, 'max_depth_m', kept));

  perform test.as_user(u);
  answer := test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(test.place(s, 'pending', 45.1, 14.2) || '{"description": "Their words"}'),
    'dive_centers', jsonb_build_array(test.place(c, 'pending', 45.1, 14.2) || '{"phone": "+385 7"}')));
  perform test.as_owner();

  assert test.ids(answer #> '{changes,dive_sites}') = array[s] and test.ids(answer #> '{changes,dive_centers}') = array[c],
    format('the push did not answer the held places: %s', answer -> 'changes');
  assert (select count(*) from public.site_edits where site_id = s) = 0, 'a suspended diver''s late edit of a site was filed';
  assert (select count(*) from public.center_edits where center_id = c) = 0, 'a suspended diver''s late edit of a centre was filed';
  assert (select description from public.dive_sites where id = s) = 'Public words', 'the late edit changed the public site';
  v := test.version(u, s);
  assert v -> 'fields' = '{"description": "Their words", "max_depth_m": 30}'
         and v -> 'waiting' = jsonb_build_object('max_depth_m', kept) and v ->> 'deleted_at' is null,
    format('the late edit left the site version as %s', v);
  v := test.version(u, c);
  assert v ->> 'kind' = 'center' and v -> 'fields' = '{"phone": "+385 7"}' and v -> 'waiting' = '{}' and v ->> 'deleted_at' is null,
    format('the late edit made the centre version %s', v);
  delete from public.place_versions;
end $$;

\echo 'case: my_standing says suspended, and a suspended diver is not trusted whatever the admin''s trust says'
do $$ declare answer jsonb; begin
  perform test.as_user('00000000-0000-0000-0000-0000000057d1');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer = '{"trusted": false, "suspended": true}', format('a suspended diver with trust always is told %s', answer);
  assert not public.is_trusted('00000000-0000-0000-0000-0000000057d1'), 'is_trusted answers true for a suspended diver';
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer = '{"trusted": true, "suspended": false}', format('a trusted diver is told %s', answer);
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer = '{"trusted": false, "suspended": false}', format('a diver the admin has no word on is told %s', answer);
end $$;

\echo case: a trusted share with a listed word is pending, and without one is active
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d2';
  clean uuid := '00000000-0000-0000-0000-0000000057e6'; named uuid := '00000000-0000-0000-0000-0000000057e7';
  alt uuid := '00000000-0000-0000-0000-0000000057e8'; described uuid := '00000000-0000-0000-0000-0000000057e9';
  direct uuid := '00000000-0000-0000-0000-0000000057ea';
  clean_centre uuid := '00000000-0000-0000-0000-0000000057f6'; listed_centre uuid := '00000000-0000-0000-0000-0000000057f7'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(
      test.place(clean, 'pending', 45.3, 14.4) || '{"name": "Clean Reef", "description": "A wall", "alt_names": ["Scunthorpe Bank"]}',
      test.place(named, 'pending', 45.3, 14.4) || '{"name": "Kurvy Reef"}',
      test.place(alt, 'pending', 45.3, 14.4) || '{"alt_names": ["Fine", "KURVA"]}',
      test.place(described, 'pending', 45.3, 14.4) || '{"description": "Na kurvě"}'),
    'dive_centers', jsonb_build_array(
      test.place(clean_centre, 'pending', 45.3, 14.4) || '{"name": "Clean Diving"}',
      test.place(listed_centre, 'pending', 45.3, 14.4) || '{"opening_hours": "Kurvy daily"}')));
  insert into public.dive_sites (id, name, location, created_by, status)
    values (direct, 'Kurvy Direct', test.spot(45.3, 14.4), u, 'active');
  perform test.as_owner();
  assert (select status = 'active' and approved_via = 'trusted' and approved_at is not null from public.dive_sites where id = clean),
    'a trusted diver''s share without a listed word was not public at once';
  assert (select status = 'active' and approved_via = 'trusted' from public.dive_centers where id = clean_centre),
    'a trusted diver''s centre without a listed word was not public at once';
  assert (select count(*) from public.dive_sites
           where id in (named, alt, described, direct) and status = 'pending' and approved_at is null and approved_via is null) = 4,
    format('a trusted share with a listed word went public: %s',
           (select jsonb_object_agg(name, status) from public.dive_sites where id in (named, alt, described, direct)));
  assert (select status = 'pending' and approved_at is null from public.dive_centers where id = listed_centre),
    'a trusted diver''s centre with a listed word went public';
end $$;

\echo case: a flagged share from a diver who is not trusted is pending as before
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  listed uuid := '00000000-0000-0000-0000-0000000057eb'; plain uuid := '00000000-0000-0000-0000-0000000057ec'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(listed, 'pending', 45.4, 14.5) || '{"name": "Kurvy Wall"}',
    test.place(plain, 'pending', 45.4, 14.5) || '{"name": "Plain Wall"}')));
  perform test.as_owner();
  assert (select count(*) from public.dive_sites
           where id in (listed, plain) and status = 'pending' and approved_at is null and approved_via is null) = 2,
    'a share from a diver who is not trusted did not go to review';
end $$;

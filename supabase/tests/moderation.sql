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

\echo case: a word that folds to nothing is no word, and a folded word is trimmed
do $$ begin
  insert into public.flagged_words (word) values (E'\u0301'), (E'zzq \u0301');
  assert not moderation.text_flagged('fine'), 'a word that folds to nothing flags every text';
  assert moderation.text_flagged('zzqs'), 'a word that folds with a trailing space is not trimmed';
  delete from public.flagged_words where word in (E'\u0301', E'zzq \u0301');
end $$;

-- Postgres keeps 32 compiled patterns per session, so the filter matches the whole list as one
-- pattern; with more than 32 words, its first and last (as added, and as sorted) still match, a
-- `|` or `)` in a word stays literal and breaks nothing, and a word still starts a word.
\echo case: a list longer than 32 words still matches its first and its last word
do $$ begin
  insert into public.flagged_words (word) values ('zzfirst');
  insert into public.flagged_words (word) select 'mid' || lpad(g::text, 2, '0') from generate_series(1, 38) as g;
  insert into public.flagged_words (word) values ('p|q'), ('x)y'), ('aalast');
  assert (select count(*) from public.flagged_words) > 32, 'the list is not longer than 32 words';
  assert moderation.text_flagged('the zzfirst one'), 'the first word added (last as sorted) is not matched';
  assert moderation.text_flagged('the Aalast one'), 'the last word added (first as sorted) is not matched';
  assert moderation.text_flagged('Mid38s'), 'a word from the middle of the list is not matched';
  assert moderation.text_flagged('Kurvy'), 'a word listed before the long list is not matched';
  assert not moderation.text_flagged('amid01'), 'a word of the long list matched inside a word';
  assert moderation.text_flagged('p|q'), 'a word with a bar is not matched';
  assert not moderation.text_flagged('q'), 'the bar of p|q split the list';
  assert not moderation.text_flagged('fine'), 'a clean text is flagged, or x)y broke the list';
  assert moderation.place_flagged('{"name": "Fine", "email": "aalast@example.org"}'), 'place_flagged misses the last word added';
  assert not moderation.place_flagged('{"name": "Fine", "alt_names": ["q", "amid01"]}'), 'place_flagged flags a clean row';
  delete from public.flagged_words where word in ('zzfirst', 'p|q', 'x)y', 'aalast') or word like 'mid__';
end $$;

\echo case: place_flagged reads every text a diver writes and a phone shows, words and set items too
do $$ declare k text; begin
  foreach k in array array['name', 'description', 'wreck_name', 'address', 'opening_hours', 'website', 'email', 'phone',
                           'country', 'salinity', 'water_body', 'suitable_for'] loop
    assert moderation.place_flagged(jsonb_build_object(k, 'Kurvy')), format('%s is not read', k);
    assert not moderation.place_flagged(jsonb_build_object(k, 'Fine')), format('%s flagged for a clean text', k);
  end loop;
  foreach k in array array['alt_names', 'entry', 'site_types', 'services', 'agencies'] loop
    assert moderation.place_flagged(jsonb_build_object(k, jsonb_build_array('ok', 'Kurva'))), format('%s is not read', k);
    assert not moderation.place_flagged(jsonb_build_object(k, jsonb_build_array('ok', 'Fine'))), format('%s flagged for clean words', k);
  end loop;
  assert not moderation.place_flagged('{"source": "kurva", "research": "kurva", "notice": "kurva"}'),
    'a field only the import and the admin write was read';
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

\echo case: texts_flagged, the filter itself, is called by no client role
do $$ declare refused int := 0; begin
  perform test.as_user('00000000-0000-0000-0000-000000005702');
  begin perform moderation.texts_flagged(array['kurva']); exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_guest();
  begin perform moderation.texts_flagged(array['kurva']); exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 2, format('%s of 2 refused with 42501', refused);
  assert not has_function_privilege('authenticated', 'moderation.texts_flagged(text[])', 'execute'), 'authenticated holds EXECUTE on texts_flagged';
  assert not has_function_privilege('anon', 'moderation.texts_flagged(text[])', 'execute'), 'anon holds EXECUTE on texts_flagged';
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
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": false, "suspended": true}', format('a suspended diver with trust always is told %s', answer);
  assert not public.is_trusted('00000000-0000-0000-0000-0000000057d1'), 'is_trusted answers true for a suspended diver';
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": true, "suspended": false}', format('a trusted diver is told %s', answer);
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  answer := public.my_standing();
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": false, "suspended": false}', format('a diver the admin has no word on is told %s', answer);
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

\echo case: a trusted share with a listed word only in a centre's phone, or only in a site type, is pending
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d2';
  by_phone uuid := '00000000-0000-0000-0000-0000000057fa'; by_type uuid := '00000000-0000-0000-0000-0000000057fb'; begin
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object(
    'dive_sites', jsonb_build_array(
      test.place(by_type, 'pending', 45.3, 14.4) || '{"name": "Plain Wall", "site_types": ["wall", "Kurva"]}'),
    'dive_centers', jsonb_build_array(
      test.place(by_phone, 'pending', 45.3, 14.4) || '{"name": "Plain Diving", "phone": "+385 21 Kurvy"}')));
  perform test.as_owner();
  assert (select status = 'pending' and approved_at is null from public.dive_centers where id = by_phone),
    'a trusted centre with a listed word only in its phone went public';
  assert (select status = 'pending' and approved_at is null from public.dive_sites where id = by_type),
    'a trusted site with a listed word only in a site type went public';
end $$;

-- 5,000 words of 33 letters that share no beginnings make a pattern of ~170,000 characters, more
-- than Postgres compiles (the moderation header's ceiling).
\echo case: a list too big to compile flags every text, and a trusted share goes to review instead of the push failing
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d2'; clean uuid := '00000000-0000-0000-0000-0000000057f9'; begin
  insert into public.flagged_words (word) select 'w' || md5(g::text) from generate_series(1, 5000) as g;
  assert moderation.text_flagged('fine'), 'a list too big to compile did not flag a text';
  assert not moderation.text_flagged('   '), 'a blank text is flagged under a list too big to compile';
  perform test.as_user(u);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(clean, 'pending', 45.3, 14.4) || '{"name": "Clean Ledge"}')));
  perform test.as_owner();
  assert (select status = 'pending' and approved_at is null from public.dive_sites where id = clean),
    'a trusted share under a list too big to compile went public, or was not filed';
  delete from public.flagged_words where word ~ '^w[0-9a-f]{32}$';
  assert not moderation.text_flagged('fine'), 'the filter did not recover once the list was curated again';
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

-- ─── Task 3: report_place and the admin's queue ──────────────────────────────────────────
-- Places the reports point at: a public site and centre, a site in review, a hidden one, a deleted
-- one, a merged one and the survivor it merged into. The divers are task 2's: d1 suspended, d2
-- trusted, d3 neither.
create function test.public_site(p_id uuid, p_name text default null) returns uuid language sql as $$
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via)
    values (p_id, coalesce(p_name, 'Public ' || p_id::text), test.spot(46.1, 15.1), 'active', now(), 'review');
  select p_id;
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: a diver reports a public site
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0000-000000005771'; c uuid := '00000000-0000-0000-0000-000000005781';
  r1 uuid := '00000000-0000-0000-0000-000000005791'; r2 uuid := '00000000-0000-0000-0000-000000005792';
  answer jsonb; row public.reports; begin
  perform test.public_site(s, 'Reported Reef');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via)
    values (c, 'Reported Diving', test.spot(46.1, 15.1), 'active', now(), 'review');
  perform test.as_user(u);
  answer := public.report_place(r1, 'site', s, 'spam', '  Ads for a shop  ');
  assert answer = jsonb_build_object('id', r1), format('the report answered %s', answer);
  answer := public.report_place(r2, 'centre', c, 'offensive');
  assert answer = jsonb_build_object('id', r2), format('the centre report answered %s', answer);
  perform test.as_owner();
  select * into row from public.reports where id = r1;
  assert row.kind = 'site' and row.target_id = s and row.reported_by = u and row.reason = 'spam'
     and row.note = 'Ads for a shop' and row.status = 'open' and row.closed_at is null,
    format('the report was filed as %s', to_jsonb(row));
  assert (select kind = 'centre' and note is null from public.reports where id = r2), 'the centre report was filed wrong';
  delete from public.reports;
end $$;

\echo case: a resend changes nothing
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0000-000000005771'; r1 uuid := '00000000-0000-0000-0000-000000005791';
  before_row jsonb; answer jsonb; begin
  perform test.as_user(u);
  perform public.report_place(r1, 'site', s, 'spam', 'first');
  perform test.as_owner();
  before_row := (select to_jsonb(r) from public.reports as r where id = r1);
  perform test.as_user(u);
  -- The same id with another reason: a resend of the killed app's call, not a new report.
  answer := public.report_place(r1, 'site', s, 'personal', 'changed');
  perform test.as_owner();
  assert answer = jsonb_build_object('id', r1), format('the resend answered %s', answer);
  assert (select count(*) from public.reports) = 1, 'a resend filed a second row';
  assert (select to_jsonb(r) from public.reports as r where id = r1) = before_row, 'a resend changed the row';
  delete from public.reports;
end $$;

\echo case: a second report replaces the open one
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0000-000000005771';
  r1 uuid := '00000000-0000-0000-0000-000000005791'; r2 uuid := '00000000-0000-0000-0000-000000005792';
  answer jsonb; first_updated timestamptz; begin
  perform test.as_user(u);
  perform public.report_place(r1, 'site', s, 'spam', 'first note');
  perform test.as_owner();
  first_updated := (select updated_at from public.reports where id = r1);
  perform test.as_user(u);
  answer := public.report_place(r2, 'site', s, 'offensive', null);
  perform test.as_owner();
  assert answer = jsonb_build_object('id', r1), format('the replacing report answered %s, not the first id', answer);
  assert (select count(*) from public.reports) = 1, 'two reports are open on one place';
  assert (select reason = 'offensive' and note is null and status = 'open' and updated_at >= first_updated
            from public.reports where id = r1), 'the open report did not take the new reason and note';
  -- A closed report does not count: the next one is a new row.
  update public.reports set status = 'dismissed', closed_at = now() where id = r1;
  perform test.as_user(u);
  answer := public.report_place(r2, 'site', s, 'spam', null);
  perform test.as_owner();
  assert answer = jsonb_build_object('id', r2), 'a report after a closed one did not file as new';
  assert (select count(*) from public.reports) = 2, 'a report after a closed one was not a new row';
  delete from public.reports;
end $$;

\echo case: a report on a merged place lands on the survivor
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  survivor uuid := '00000000-0000-0000-0000-000000005772'; gone uuid := '00000000-0000-0000-0000-000000005773';
  gone_centre uuid := '00000000-0000-0000-0000-000000005782'; survivor_centre uuid := '00000000-0000-0000-0000-000000005783';
  r1 uuid := '00000000-0000-0000-0000-000000005791'; r2 uuid := '00000000-0000-0000-0000-000000005792'; begin
  perform test.public_site(survivor);
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, merged_into)
    values (gone, 'Merged away', test.spot(46.1, 15.1), 'merged', now(), 'review', survivor);
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via)
    values (survivor_centre, 'Survivor Diving', test.spot(46.1, 15.1), 'active', now(), 'review');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via, merged_into)
    values (gone_centre, 'Merged Diving', test.spot(46.1, 15.1), 'merged', now(), 'review', survivor_centre);
  perform test.as_user(u);
  perform public.report_place(r1, 'site', gone, 'spam');
  perform public.report_place(r2, 'centre', gone_centre, 'spam');
  perform test.as_owner();
  assert (select target_id from public.reports where id = r1) = survivor, 'the site report did not land on the survivor';
  assert (select target_id from public.reports where id = r2) = survivor_centre, 'the centre report did not land on the survivor';
  delete from public.reports;
end $$;

\echo case: on a place in review, a hidden one, a deleted one or none: 23503
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d3';
  waiting uuid := '00000000-0000-0000-0000-000000005774'; hidden uuid := '00000000-0000-0000-0000-000000005775';
  deleted uuid := '00000000-0000-0000-0000-000000005776'; private_place uuid := '00000000-0000-0000-0000-000000005777';
  merged_to_hidden uuid := '00000000-0000-0000-0000-000000005778';
  waiting_centre uuid := '00000000-0000-0000-0000-000000005784';
  t uuid; refused int := 0; begin
  insert into public.dive_sites (id, name, location, status, created_by) values
    (waiting, 'Waiting', test.spot(46.2, 15.2), 'pending', '00000000-0000-0000-0000-0000000057d2'),
    (private_place, 'Private', test.spot(46.2, 15.2), 'private', '00000000-0000-0000-0000-0000000057d2');
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (hidden, 'Hidden', test.spot(46.2, 15.2), 'hidden', now(), 'review');
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, deleted_at)
    values (deleted, 'Deleted', test.spot(46.2, 15.2), 'active', now(), 'review', now());
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, merged_into)
    values (merged_to_hidden, 'Merged into hidden', test.spot(46.2, 15.2), 'merged', now(), 'review', hidden);
  insert into public.dive_centers (id, name, location, status, created_by)
    values (waiting_centre, 'Waiting Diving', test.spot(46.2, 15.2), 'pending', '00000000-0000-0000-0000-0000000057d2');
  perform test.as_user(u);
  foreach t in array array[waiting, hidden, deleted, private_place, merged_to_hidden, '00000000-0000-0000-0000-0000000057ef'::uuid] loop
    begin perform public.report_place(gen_random_uuid(), 'site', t, 'spam');
    exception when foreign_key_violation then refused := refused + 1; end;
  end loop;
  begin perform public.report_place(gen_random_uuid(), 'centre', waiting_centre, 'spam');
  exception when foreign_key_violation then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 7, format('%s of 7 reports refused with 23503', refused);
  assert (select count(*) from public.reports) = 0, 'a refused report was filed';
  -- A diver's own place in review is theirs to see, and still not a thing to report.
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  begin perform public.report_place(gen_random_uuid(), 'site', waiting, 'spam'); assert false, 'the creator reported their own place in review';
  exception when foreign_key_violation then null; end;
  perform test.as_owner();
end $$;

\echo case: an unknown kind: 22023
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771'; k text; refused int := 0; begin
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  foreach k in array array['center', 'reviews', '', 'SITE'] loop
    begin perform public.report_place(gen_random_uuid(), k, s, 'spam');
    exception when invalid_parameter_value then refused := refused + 1; end;
  end loop;
  begin perform public.report_place(gen_random_uuid(), null, s, 'spam');
  exception when invalid_parameter_value then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 5, format('%s of 5 kinds refused with 22023', refused);
  assert (select count(*) from public.reports) = 0, 'a report of an unknown kind was filed';
end $$;

\echo case: an unknown reason is stored as other
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771'; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); begin
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  perform public.report_place(a, 'site', s, 'wrongly_placed');
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  perform public.report_place(b, 'site', s, null);
  perform test.as_owner();
  assert (select reason from public.reports where id = a) = 'other', 'an unknown reason was not stored as other';
  assert (select reason from public.reports where id = b) = 'other', 'a null reason was not stored as other';
  delete from public.reports;
end $$;

\echo case: a 1,500-character note is cut to 1,000, and a blank one is null
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771'; a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); begin
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  perform public.report_place(a, 'site', s, 'other', repeat('x', 1500));
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  perform public.report_place(b, 'site', s, 'other', E' \n ');
  perform test.as_owner();
  assert (select length(note) from public.reports where id = a) = 1000, 'the note was not cut to 1,000';
  assert (select note is null from public.reports where id = b), 'a blank note was not null';
  delete from public.reports;
end $$;

\echo case: a guest cannot call report_place
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771'; begin
  perform test.as_guest();
  begin perform public.report_place(gen_random_uuid(), 'site', s, 'spam'); assert false, 'a guest reported';
  exception when insufficient_privilege then null; end;
  perform test.as_owner();
  -- A signed-in call with no subject (the token of a deleted account) is a 28000, as a suggestion.
  perform set_config('request.jwt.claim.sub', '', false);
  set role authenticated;
  begin perform public.report_place(gen_random_uuid(), 'site', s, 'spam'); assert false, 'a call with no session was filed';
  exception when sqlstate '28000' then null; end;
  perform test.as_owner();
  assert not has_function_privilege('anon', 'public.report_place(uuid, text, uuid, text, text)', 'execute'), 'anon holds EXECUTE on report_place';
  assert has_function_privilege('authenticated', 'public.report_place(uuid, text, uuid, text, text)', 'execute'), 'authenticated lacks EXECUTE on report_place';
  assert (select count(*) from public.reports) = 0, 'a guest or a call with no session filed a report';
end $$;

\echo 'case: a suspended diver''s report answers its id and files nothing'
do $$ declare u uuid := '00000000-0000-0000-0000-0000000057d1'; s uuid := '00000000-0000-0000-0000-000000005771';
  r uuid := gen_random_uuid(); answer jsonb; begin
  perform test.as_user(u);
  answer := public.report_place(r, 'site', s, 'spam', 'note');
  assert answer = jsonb_build_object('id', r), format('a suspended diver''s report answered %s', answer);
  -- Nothing about the place refuses it either, whatever it names: no queue on any build stops on it.
  answer := public.report_place(r, 'site', '00000000-0000-0000-0000-0000000057ef', 'spam');
  assert answer = jsonb_build_object('id', r), format('a suspended diver''s report of nothing answered %s', answer);
  perform test.as_owner();
  assert (select count(*) from public.reports) = 0, 'a suspended diver filed a report';
end $$;

\echo case: the queue shows the report, oldest first, with its reason
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771'; c uuid := '00000000-0000-0000-0000-000000005781';
  r1 uuid := '00000000-0000-0000-0000-0000000057a1'; r2 uuid := '00000000-0000-0000-0000-0000000057a2';
  r3 uuid := '00000000-0000-0000-0000-0000000057a3'; got public.review_queue; ids uuid[]; begin
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  perform public.report_place(r1, 'site', s, 'personal', 'A phone number');
  perform public.report_place(r2, 'centre', c, 'spam');
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  perform public.report_place(r3, 'site', s, 'offensive');
  perform test.as_owner();
  update public.reports set created_at = now() - interval '3 days' where id = r2;
  update public.reports set created_at = now() - interval '2 days' where id = r1;
  update public.reports set created_at = now() - interval '1 day' where id = r3;
  -- The view's own order, read through a subquery that keeps it (ids of a view that sorts).
  ids := (select array_agg(o.edit_id) from (select edit_id from public.review_queue where item = 'report') as o);
  assert ids = array[r2, r1, r3], format('the reports came in the order %s', ids);
  select * into got from public.review_queue where item = 'report' and edit_id = r1;
  assert got.kind = 'site' and got.place_id = s and got.name = 'Reported Reef'
     and got.diver = '00000000-0000-0000-0000-0000000057d3' and got.note = 'A phone number' and got.reason = 'personal'
     and got.created_at is not null and not got.flagged and got.proposed is null and got.current is null,
    format('the report row reads %s', to_jsonb(got));
  select * into got from public.review_queue where item = 'report' and edit_id = r2;
  assert got.kind = 'centre' and got.place_id = c and got.name = 'Reported Diving', format('the centre report row reads %s', to_jsonb(got));
  -- A report on a place that is gone shows a null name; the report is still listed.
  delete from public.dive_centers where id = c;
  select * into got from public.review_queue where item = 'report' and edit_id = r2;
  assert got.edit_id = r2 and got.name is null, 'a report on a place that is gone is missing or named';
  -- The columns the view had before keep their places; the two new ones are appended.
  assert (select array_agg(attname::text order by attnum) from pg_attribute
           where attrelid = 'public.review_queue'::regclass and attnum > 0 and not attisdropped)
       = array['item', 'kind', 'place_id', 'edit_id', 'name', 'diver', 'approvals', 'rejected_at', 'rejection_note',
               'nearby', 'origin', 'note', 'proposed', 'current', 'created_at', 'reason', 'flagged'],
    'the queue''s columns are not the old ones and then reason and flagged';
  assert (select count(*) from public.review_queue where item <> 'report' and reason is not null) = 0, 'an item that is not a report has a reason';
  delete from public.reports;
end $$;

\echo case: the queue flags a place in review, a suggestion and a report holding a listed word
do $$ declare s uuid := '00000000-0000-0000-0000-000000005771';
  waiting uuid := '00000000-0000-0000-0000-000000005791'; waiting_clean uuid := '00000000-0000-0000-0000-000000005792';
  e1 uuid := '00000000-0000-0000-0000-0000000057a4'; e2 uuid := '00000000-0000-0000-0000-0000000057a5'; e3 uuid := '00000000-0000-0000-0000-0000000057a6';
  r1 uuid := '00000000-0000-0000-0000-0000000057a7'; r2 uuid := '00000000-0000-0000-0000-0000000057a8'; begin
  insert into public.dive_sites (id, name, location, status, created_by) values
    (waiting, 'Kurvy Hole', test.spot(46.3, 15.3), 'pending', '00000000-0000-0000-0000-0000000057d3'),
    (waiting_clean, 'Clean Hole', test.spot(46.3, 15.3), 'pending', '00000000-0000-0000-0000-0000000057d3');
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  perform public.suggest_site_edit(e1, s, '{"description": "Na kurvě"}', null);
  perform public.suggest_site_edit(e2, s, '{"name": "Pier Reef"}', 'This is Kurva');
  perform public.suggest_site_edit(e3, s, '{"name": "Pier Two"}', 'Fine');
  perform public.report_place(r1, 'site', s, 'other', 'Kurvy everywhere');
  perform test.as_user('00000000-0000-0000-0000-0000000057d2');
  perform public.report_place(r2, 'site', s, 'other', 'Fine');
  perform test.as_owner();
  assert (select flagged from public.review_queue where item = 'place' and place_id = waiting), 'a place in review with a listed word is not flagged';
  assert not (select flagged from public.review_queue where item = 'place' and place_id = waiting_clean), 'a clean place in review is flagged';
  assert (select flagged from public.review_queue where item = 'suggestion' and edit_id = e1), 'a suggestion with a listed word in a field is not flagged';
  assert (select flagged from public.review_queue where item = 'suggestion' and edit_id = e2), 'a suggestion with a listed word in its note is not flagged';
  assert not (select flagged from public.review_queue where item = 'suggestion' and edit_id = e3), 'a clean suggestion is flagged';
  assert (select flagged from public.review_queue where item = 'report' and edit_id = r1), 'a report with a listed word is not flagged';
  assert not (select flagged from public.review_queue where item = 'report' and edit_id = r2), 'a clean report is flagged';
  assert (select count(*) from public.review_queue where flagged is null) = 0, 'a queue row has a null flagged';
  delete from public.reports; delete from public.site_edits where id in (e1, e2, e3);
  delete from public.dive_sites where id in (waiting, waiting_clean);
end $$;

-- ─── Task 4: the admin's functions ───────────────────────────────────────────────────────
-- Run as the owner, as Studio runs them. Every place, suggestion and report below carries an id
-- under `…-0574-…`, so none meets an earlier case's. `test.refuses` is review.sql's: whether a
-- statement fails with exactly that SQLSTATE (any other error is raised). Divers d2 (trusted) and d3
-- (neither) are task 2's; d4 and d5 are new, and d4 is suspended and reinstated below.
create function test.refuses(p_sql text, p_state text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlstate = p_state then return true; end if;
  raise;
end $$;
create function test.public_centre(p_id uuid, p_name text default null) returns uuid language sql as $$
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via, updated_at)
    values (p_id, coalesce(p_name, 'Public ' || p_id::text), test.spot(46.5, 15.5), 'active', now(), 'review', '2026-01-01');
  select p_id;
$$;
grant execute on all functions in schema test to anon, authenticated;

\echo case: hide_place stamps updated_at, closes reports as acted and rejects open suggestions
do $$ declare d2 uuid := '00000000-0000-0000-0000-0000000057d2'; d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0574-000000000101'; c uuid := '00000000-0000-0000-0574-000000000102';
  other uuid := '00000000-0000-0000-0574-000000000103';
  e1 uuid := '00000000-0000-0000-0574-0000000001e1'; e2 uuid := '00000000-0000-0000-0574-0000000001e2';
  e3 uuid := '00000000-0000-0000-0574-0000000001e3'; done uuid := '00000000-0000-0000-0574-0000000001e4';
  r1 uuid := '00000000-0000-0000-0574-0000000001a1'; r2 uuid := '00000000-0000-0000-0574-0000000001a2';
  r3 uuid := '00000000-0000-0000-0574-0000000001a3'; r4 uuid := '00000000-0000-0000-0574-0000000001a4';
  r5 uuid := '00000000-0000-0000-0574-0000000001a5'; v jsonb; begin
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, updated_at) values
    (s, 'Hidden Soon', test.spot(46.5, 15.5), 'active', now(), 'review', '2026-01-01'),
    (other, 'Stays Shown', test.spot(46.5, 15.5), 'active', now(), 'review', '2026-01-01');
  perform test.public_centre(c, 'Hidden Soon Diving');
  -- Two open reports and a dismissed one on the site, one on the centre, one on another site.
  insert into public.reports (id, kind, target_id, reported_by, reason, status, closed_at, updated_at) values
    (r1, 'site', s, d3, 'offensive', 'open', null, '2026-01-01'),
    (r2, 'site', s, d2, 'spam', 'open', null, '2026-01-01'),
    (r3, 'site', s, d3, 'spam', 'dismissed', '2026-01-02', '2026-01-02'),
    (r4, 'centre', c, d3, 'personal', 'open', null, '2026-01-01'),
    (r5, 'site', other, d3, 'spam', 'open', null, '2026-01-01');
  -- A diver's open suggestion, their version waiting on it; one of nobody's (the import's); one
  -- applied before; one on the centre.
  insert into public.site_edits (id, site_id, suggested_by, fields, status, updated_at) values
    (e1, s, d3, '{"name": "Their Name"}', 'open', '2026-01-01'),
    (e2, s, null, '{"max_depth_m": 12}', 'open', '2026-01-01'),
    (done, s, d3, '{"max_depth_m": 40}', 'applied', '2026-01-02');
  insert into public.center_edits (id, center_id, suggested_by, fields, status, updated_at) values
    (e3, c, d3, '{"phone": "+385 1"}', 'open', '2026-01-01');
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (s, d3, 'site', '{"name": "Their Name"}', jsonb_build_object('name', e1)),
    (c, d3, 'center', '{"phone": "+385 1"}', jsonb_build_object('phone', e3));

  perform public.hide_place('site', s);
  perform public.hide_place('centre', c);

  assert (select status = 'hidden' and updated_at > '2026-01-01' and name = 'Hidden Soon' and approved_at is not null
            from public.dive_sites where id = s), 'the site was not hidden and stamped, or lost a fact';
  assert (select status = 'hidden' and updated_at > '2026-01-01' from public.dive_centers where id = c), 'the centre was not hidden and stamped';
  assert (select count(*) from public.reports
           where id in (r1, r2, r4) and status = 'acted' and closed_at is not null and updated_at > '2026-01-01') = 3,
    format('the open reports were not closed as acted: %s',
           (select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'closed_at', closed_at)) from public.reports where id in (r1, r2, r4)));
  assert (select status = 'dismissed' and closed_at = '2026-01-02' and updated_at = '2026-01-02' from public.reports where id = r3),
    'a report closed before was touched';
  assert (select status = 'open' and closed_at is null from public.reports where id = r5), 'a report on another place was closed';
  assert (select status = 'active' and updated_at = '2026-01-01' from public.dive_sites where id = other), 'another site was changed';
  assert (select count(*) from public.site_edits where id in (e1, e2) and status = 'rejected' and updated_at > '2026-01-01') = 2,
    'the site''s open suggestions were not rejected and stamped';
  assert (select status = 'rejected' from public.center_edits where id = e3), 'the centre''s open suggestion was not rejected';
  assert (select status = 'applied' and updated_at = '2026-01-02' from public.site_edits where id = done), 'an applied suggestion was touched';
  v := test.version(d3, s);
  assert v -> 'waiting' = '{}' and v -> 'fields' = '{"name": "Their Name"}', format('the site version was left as %s', v);
  v := test.version(d3, c);
  assert v -> 'waiting' = '{}' and v -> 'fields' = '{"phone": "+385 1"}', format('the centre version was left as %s', v);
  delete from public.place_versions;
end $$;

\echo case: hide_place refuses a place in review, and anything not live and active
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  waiting uuid := '00000000-0000-0000-0574-000000000201'; hidden uuid := '00000000-0000-0000-0574-000000000202';
  gone uuid := '00000000-0000-0000-0574-000000000203'; merged uuid := '00000000-0000-0000-0574-000000000204';
  mine uuid := '00000000-0000-0000-0574-000000000205'; centre uuid := '00000000-0000-0000-0574-000000000206';
  r uuid := '00000000-0000-0000-0574-0000000002a1'; t uuid; held jsonb; begin
  insert into public.dive_sites (id, name, location, status, created_by, approved_at, approved_via, merged_into, deleted_at) values
    (waiting, 'In Review', test.spot(46.6, 15.6), 'pending', d3, null, null, null, null),
    (hidden, 'Hidden Already', test.spot(46.6, 15.6), 'hidden', null, now(), 'review', null, null),
    (gone, 'Deleted', test.spot(46.6, 15.6), 'active', null, now(), 'review', null, now()),
    (merged, 'Merged', test.spot(46.6, 15.6), 'merged', null, now(), 'review', '00000000-0000-0000-0000-000000005771', null),
    (mine, 'Only Mine', test.spot(46.6, 15.6), 'private', d3, null, null, null, null);
  insert into public.dive_centers (id, name, location, status, created_by) values (centre, 'In Review Diving', test.spot(46.6, 15.6), 'pending', d3);
  insert into public.reports (id, kind, target_id, reported_by, reason) values (r, 'site', hidden, d3, 'spam');
  held := (select jsonb_agg(to_jsonb(p) order by p.id) from public.dive_sites as p where p.id in (waiting, hidden, gone, merged, mine));
  foreach t in array array[waiting, hidden, gone, merged, mine] loop
    assert test.refuses(format('select public.hide_place(%L, %L)', 'site', t), '55000'),
      format('the %s site was hidden', (select status from public.dive_sites where id = t));
  end loop;
  assert test.refuses(format('select public.hide_place(%L, %L)', 'centre', centre), '55000'), 'a centre in review was hidden';
  assert test.refuses(format('select public.hide_place(%L, %L)', 'centre', '00000000-0000-0000-0000-000000005771'), 'P0002'),
    'a site was hidden as a centre';
  assert test.refuses(format('select public.hide_place(%L, %L)', 'sites', '00000000-0000-0000-0000-000000005771'), '22023'),
    'an unknown kind was taken';
  assert (select jsonb_agg(to_jsonb(p) order by p.id) from public.dive_sites as p where p.id in (waiting, hidden, gone, merged, mine)) = held,
    'a refused hide changed a site';
  assert (select status from public.dive_centers where id = centre) = 'pending', 'a refused hide changed the centre';
  assert (select status from public.reports where id = r) = 'open', 'a refused hide closed a report';
  delete from public.reports where id = r;
end $$;

\echo case: unhide_place puts a hidden place back, stamped, and refuses one that is not hidden
do $$ declare s uuid := '00000000-0000-0000-0574-000000000101'; c uuid := '00000000-0000-0000-0574-000000000102';
  waiting uuid := '00000000-0000-0000-0574-000000000201'; gone uuid := '00000000-0000-0000-0574-000000000203'; begin
  update public.dive_sites set updated_at = '2026-01-01' where id = s;
  update public.dive_centers set updated_at = '2026-01-01' where id = c;
  perform public.unhide_place('site', s);
  perform public.unhide_place('centre', c);
  assert (select status = 'active' and updated_at > '2026-01-01' and approved_at is not null from public.dive_sites where id = s),
    'the site was not put back, stamped';
  assert (select status = 'active' and updated_at > '2026-01-01' from public.dive_centers where id = c), 'the centre was not put back, stamped';
  -- Nothing the hide closed comes back with it.
  assert (select count(*) from public.reports where target_id in (s, c) and status = 'open') = 0, 'a closed report came back';
  assert (select count(*) from public.site_edits where site_id = s and status = 'open') = 0, 'a rejected suggestion came back';
  assert test.refuses(format('select public.unhide_place(%L, %L)', 'site', s), '55000'), 'an active site was unhidden';
  assert test.refuses(format('select public.unhide_place(%L, %L)', 'site', waiting), '55000'), 'a site in review was unhidden';
  update public.dive_sites set status = 'hidden' where id = gone;
  assert test.refuses(format('select public.unhide_place(%L, %L)', 'site', gone), '55000'), 'a deleted hidden site was unhidden';
  assert (select status from public.dive_sites where id = gone) = 'hidden', 'a refused unhide changed the site';
  assert test.refuses(format('select public.unhide_place(%L, %L)', 'site', '00000000-0000-0000-0574-0000000000ff'), 'P0002'),
    'a site that is not there was unhidden';
end $$;

\echo case: edit_place empties a description on an active and on a hidden place
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0574-000000000301'; hidden uuid := '00000000-0000-0000-0574-000000000302';
  c uuid := '00000000-0000-0000-0574-000000000303'; v jsonb; begin
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via, description, max_depth_m, salinity, updated_at) values
    (s, 'Edited Reef', test.spot(46.7, 15.7), 'active', now(), 'review', 'Call 555 0101 for Jan', 30, 'salt', '2026-01-01'),
    (hidden, 'Edited Hidden', test.spot(46.7, 15.7), 'hidden', now(), 'review', 'Call 555 0102 for Eva', 20, 'fresh', '2026-01-01');
  insert into public.dive_centers (id, name, location, status, approved_at, approved_via, email, phone, updated_at) values
    (c, 'Edited Diving', test.spot(46.7, 15.7), 'active', now(), 'review', 'jan@example.org', '+385 2', '2026-01-01');
  -- A diver's version holding the depth the admin writes folds away, as an applied suggestion's does.
  insert into public.place_versions (id, user_id, kind, fields) values (s, d3, 'site', '{"max_depth_m": 25}');

  perform public.edit_place('site', s, '{"description": null, "max_depth_m": 25}');
  perform public.edit_place('site', hidden, '{"description": null}');
  perform public.edit_place('centre', c, '{"email": null}');

  assert (select description is null and max_depth_m = 25 and name = 'Edited Reef' and salinity = 'salt' and status = 'active'
                 and extensions.st_y(location::extensions.geometry) = 46.7 and updated_at > '2026-01-01'
            from public.dive_sites where id = s),
    format('the active site was written as %s', (select public.sync_site(to_jsonb(p), p.location) from public.dive_sites as p where p.id = s));
  assert (select description is null and max_depth_m = 20 and status = 'hidden' and updated_at > '2026-01-01'
            from public.dive_sites where id = hidden), 'the hidden site was not emptied and stamped, or was shown again';
  assert (select email is null and phone = '+385 2' and updated_at > '2026-01-01' from public.dive_centers where id = c),
    'the centre''s email was not emptied, stamped';
  v := test.version(d3, s);
  assert v ->> 'deleted_at' is not null and v -> 'fields' = '{}', format('the version holding the written depth was left as %s', v);
  delete from public.place_versions;
end $$;

\echo case: edit_place refuses to remove a position, a field off the allow-list, and a place in review
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0574-000000000301'; waiting uuid := '00000000-0000-0000-0574-000000000201';
  merged uuid := '00000000-0000-0000-0574-000000000204'; gone uuid := '00000000-0000-0000-0574-000000000203';
  held jsonb; begin
  held := (select to_jsonb(p) from public.dive_sites as p where p.id = s);
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', s, '{"latitude": null}'), '22023'), 'a latitude was removed';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', s, '{"longitude": null, "name": "X"}'), '22023'),
    'a longitude was removed';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', s, '{"status": "hidden"}'), '42703'),
    'a column off the allow-list was written';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'centre', '00000000-0000-0000-0574-000000000303', '{"max_depth_m": 3}'), '42703'),
    'a site''s field was written to a centre';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', s, '["description"]'), '22023'), 'fields that are not an object were taken';
  assert test.refuses(format('select public.edit_place(%L, %L, null)', 'site', s), '22023'), 'null fields were taken';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', waiting, '{"description": null}'), '55000'),
    'a place in review was edited';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', merged, '{"description": null}'), '55000'),
    'a merged place was edited';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', gone, '{"description": null}'), '55000'),
    'a deleted place was edited';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'site', '00000000-0000-0000-0574-0000000000ff', '{"name": "X"}'), 'P0002'),
    'a place that is not there was edited';
  assert test.refuses(format('select public.edit_place(%L, %L, %L)', 'center', s, '{"name": "X"}'), '22023'), 'the phone''s word was taken';
  assert (select to_jsonb(p) from public.dive_sites as p where p.id = s) = held, 'a refused edit changed the site';
end $$;

\echo case: apply_place_edit still refuses a hidden place, and still writes an active one
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  hidden uuid := '00000000-0000-0000-0574-000000000302'; s uuid := '00000000-0000-0000-0574-000000000301';
  e1 uuid := '00000000-0000-0000-0574-0000000003e1'; e2 uuid := '00000000-0000-0000-0574-0000000003e2'; held jsonb; begin
  insert into public.site_edits (id, site_id, suggested_by, fields) values
    (e1, hidden, d3, '{"name": "Renamed Hidden"}'),
    (e2, s, d3, '{"name": "Renamed Reef"}');
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (s, d3, 'site', '{"name": "Renamed Reef", "description": "Mine"}', jsonb_build_object('name', e2, 'description', e2));
  held := (select to_jsonb(p) from public.dive_sites as p where p.id = hidden);
  assert test.refuses(format('select public.apply_place_edit(%L, %L)', 'site', e1), '55000'), 'a suggestion was applied to a hidden site';
  assert (select to_jsonb(p) from public.dive_sites as p where p.id = hidden) = held, 'a refused apply changed the hidden site';
  assert (select status from public.site_edits where id = e1) = 'open', 'a refused suggestion was not left open';
  update public.dive_sites set updated_at = '2026-01-01' where id = s;
  perform public.apply_place_edit('site', e2);
  assert (select name = 'Renamed Reef' and updated_at > '2026-01-01' from public.dive_sites where id = s), 'an active site was not written, stamped';
  assert (select status from public.site_edits where id = e2) = 'applied', 'the suggestion was not marked applied';
  -- #55 as before: the sender's marks cleared, and the field the place now holds folded away.
  assert test.version(d3, s) -> 'fields' = '{"description": "Mine"}' and test.version(d3, s) -> 'waiting' = '{}',
    format('the sender''s version was left as %s', test.version(d3, s));
  delete from public.place_versions;
end $$;

\echo case: close_report closes an open report as acted or dismissed, and not twice
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3'; s uuid := '00000000-0000-0000-0574-000000000301';
  r1 uuid := '00000000-0000-0000-0574-0000000004a1'; r2 uuid := '00000000-0000-0000-0574-0000000004a2'; o text; begin
  insert into public.reports (id, kind, target_id, reported_by, reason, updated_at) values
    (r1, 'site', s, d3, 'spam', '2026-01-01'),
    (r2, 'site', s, null, 'other', '2026-01-01');
  perform public.close_report(r1, 'acted');
  perform public.close_report(r2, 'dismissed');
  assert (select status = 'acted' and closed_at is not null and updated_at > '2026-01-01' from public.reports where id = r1),
    'the report was not closed as acted, stamped';
  assert (select status = 'dismissed' and closed_at is not null and updated_at > '2026-01-01' from public.reports where id = r2),
    'the report was not closed as dismissed, stamped';
  assert test.refuses(format('select public.close_report(%L, %L)', r1, 'dismissed'), '55000'), 'a closed report was closed again';
  assert test.refuses(format('select public.close_report(%L, %L)', r2, 'acted'), '55000'), 'a dismissed report was closed again';
  insert into public.reports (id, kind, target_id, reported_by, reason) values ('00000000-0000-0000-0574-0000000004a3', 'site', s, d3, 'spam');
  foreach o in array array['closed', 'open', 'Acted', ''] loop
    assert test.refuses(format('select public.close_report(%L, %L)', '00000000-0000-0000-0574-0000000004a3', o), '22023'),
      format('the outcome %L was taken', o);
  end loop;
  assert test.refuses(format('select public.close_report(%L, null)', '00000000-0000-0000-0574-0000000004a3'), '22023'), 'a null outcome was taken';
  assert test.refuses(format('select public.close_report(%L, %L)', '00000000-0000-0000-0574-0000000004ff', 'acted'), 'P0002'),
    'a report that is not there was closed';
  assert (select status from public.reports where id = '00000000-0000-0000-0574-0000000004a3') = 'open', 'a refused close changed the report';
  delete from public.reports where target_id = s;
end $$;

\echo case: suspend_diver rejects the places in review (Not added, no note), the open suggestions, and closes the open reports; public places stay
do $$ declare d2 uuid := '00000000-0000-0000-0000-0000000057d2';
  d4 uuid := test.diver('00000000-0000-0000-0574-0000000000d4'); d5 uuid := test.diver('00000000-0000-0000-0574-0000000000d5');
  waiting uuid := '00000000-0000-0000-0574-000000000501'; again uuid := '00000000-0000-0000-0574-000000000502';
  shown uuid := '00000000-0000-0000-0574-000000000503'; mine uuid := '00000000-0000-0000-0574-000000000504';
  withdrawn uuid := '00000000-0000-0000-0574-000000000505'; centre uuid := '00000000-0000-0000-0574-000000000506';
  theirs uuid := '00000000-0000-0000-0574-000000000507'; target uuid := '00000000-0000-0000-0574-000000000301';
  e1 uuid := '00000000-0000-0000-0574-0000000005e1'; e2 uuid := '00000000-0000-0000-0574-0000000005e2';
  e3 uuid := '00000000-0000-0000-0574-0000000005e3'; e4 uuid := '00000000-0000-0000-0574-0000000005e4';
  r1 uuid := '00000000-0000-0000-0574-0000000005a1'; r2 uuid := '00000000-0000-0000-0574-0000000005a2';
  r3 uuid := '00000000-0000-0000-0574-0000000005a3'; answer jsonb; v jsonb; begin
  -- d4's places: two in review (one rejected once and shared again), a public one, a private one,
  -- one withdrawn (deleted while it waited) and a centre in review; and another diver's in review.
  insert into public.dive_sites (id, name, location, status, created_by, approved_at, approved_via, rejected_at, deleted_at, updated_at) values
    (waiting, 'Their Waiting', test.spot(46.8, 15.8), 'pending', d4, null, null, null, null, '2026-01-01'),
    (again, 'Their Again', test.spot(46.8, 15.8), 'pending', d4, null, null, '2026-01-01', null, '2026-01-01'),
    (shown, 'Their Public', test.spot(46.8, 15.8), 'active', d4, now(), 'review', null, null, '2026-01-01'),
    (mine, 'Their Own', test.spot(46.8, 15.8), 'private', d4, null, null, null, null, '2026-01-01'),
    (withdrawn, 'Their Withdrawn', test.spot(46.8, 15.8), 'pending', d4, null, null, null, now(), '2026-01-01'),
    (theirs, 'Someone Else Waiting', test.spot(46.8, 15.8), 'pending', d2, null, null, null, null, '2026-01-01');
  insert into public.dive_centers (id, name, location, status, created_by, updated_at) values
    (centre, 'Their Diving', test.spot(46.8, 15.8), 'pending', d4, '2026-01-01');
  -- Their open suggestions (a version waiting on one), one applied before, and another diver's.
  insert into public.site_edits (id, site_id, suggested_by, fields, status) values
    (e1, target, d4, '{"name": "Their Name"}', 'open'),
    (e2, target, d4, '{"max_depth_m": 3}', 'applied'),
    (e4, target, d2, '{"name": "Other Name"}', 'open');
  insert into public.center_edits (id, center_id, suggested_by, fields, status) values
    (e3, '00000000-0000-0000-0574-000000000303', d4, '{"phone": "+385 5"}', 'open');
  insert into public.place_versions (id, user_id, kind, fields, waiting) values
    (target, d4, 'site', '{"name": "Their Name"}', jsonb_build_object('name', e1));
  -- Their open report, one dismissed before, and another diver's open one on the same place.
  insert into public.reports (id, kind, target_id, reported_by, reason, status, closed_at) values
    (r1, 'site', target, d4, 'spam', 'open', null),
    (r2, 'site', target, d4, 'spam', 'dismissed', '2026-01-02'),
    (r3, 'site', target, d2, 'spam', 'open', null);

  answer := public.suspend_diver(d4, '  Spam on every place  ');
  assert answer = '{"places": 3, "suggestions": 2, "reports": 1}', format('suspend_diver answered %s', answer);

  assert (select suspended_at is not null and note = 'Spam on every place' from public.contributors where user_id = d4),
    'the diver was not suspended with the note';
  assert (select count(*) from public.dive_sites
           where id in (waiting, again) and status = 'private' and rejected_at > '2026-01-01' and rejection_note is null
             and approved_at is null and updated_at > '2026-01-01') = 2,
    format('the places in review were not rejected with no note: %s',
           (select jsonb_agg(jsonb_build_object('name', name, 'status', status, 'rejected_at', rejected_at, 'note', rejection_note))
              from public.dive_sites where id in (waiting, again)));
  assert (select status = 'private' and rejected_at is not null and rejection_note is null from public.dive_centers where id = centre),
    'the centre in review was not rejected';
  assert (select status = 'active' and approved_at is not null and updated_at = '2026-01-01' from public.dive_sites where id = shown),
    'their public place was touched';
  assert (select status = 'private' and rejected_at is null and updated_at = '2026-01-01' from public.dive_sites where id = mine),
    'their private place was touched';
  assert (select status = 'pending' and rejected_at is null and updated_at = '2026-01-01' from public.dive_sites where id = withdrawn),
    'their withdrawn place was touched';
  assert (select status = 'pending' and rejected_at is null from public.dive_sites where id = theirs), 'another diver''s place was rejected';
  assert (select status from public.site_edits where id = e1) = 'rejected' and (select status from public.center_edits where id = e3) = 'rejected',
    'their open suggestions were not rejected';
  assert (select status from public.site_edits where id = e2) = 'applied', 'their applied suggestion was touched';
  assert (select status from public.site_edits where id = e4) = 'open', 'another diver''s suggestion was rejected';
  v := test.version(d4, target);
  assert v -> 'waiting' = '{}' and v -> 'fields' = '{"name": "Their Name"}', format('their version was left as %s', v);
  assert (select status = 'closed' and closed_at is not null from public.reports where id = r1), 'their open report was not closed';
  assert (select status = 'dismissed' and closed_at = '2026-01-02' from public.reports where id = r2), 'their dismissed report was touched';
  assert (select status from public.reports where id = r3) = 'open', 'another diver''s report was closed';

  perform test.as_user(d4);
  answer := public.my_standing();
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": false, "suspended": true}', format('the suspended diver is told %s', answer);

  -- A diver the admin had a word on keeps it: the trust and the note stay when none is given.
  insert into public.contributors (user_id, trust, note) values (d5, 'never', 'Asked about twice');
  answer := public.suspend_diver(d5);
  assert answer = '{"places": 0, "suggestions": 0, "reports": 0}', format('suspend_diver of a diver with nothing open answered %s', answer);
  assert (select trust = 'never' and note = 'Asked about twice' and suspended_at is not null from public.contributors where user_id = d5),
    'the admin''s earlier word on the diver was lost';

  assert test.refuses(format('select public.suspend_diver(%L)', d4), '55000'), 'a suspended diver was suspended again';
  assert test.refuses(format('select public.suspend_diver(%L)', '00000000-0000-0000-0574-0000000000ff'), 'P0002'), 'nobody was suspended';
  assert test.refuses('select public.suspend_diver(null)', 'P0002'), 'a null diver was suspended';
  delete from public.place_versions;
  delete from public.reports where target_id = target;
end $$;

\echo case: reinstate_diver lets the next share go to review, and brings nothing back
do $$ declare d4 uuid := '00000000-0000-0000-0574-0000000000d4'; d5 uuid := '00000000-0000-0000-0574-0000000000d5';
  waiting uuid := '00000000-0000-0000-0574-000000000501'; fresh uuid := '00000000-0000-0000-0574-000000000508';
  shared uuid := '00000000-0000-0000-0574-000000000509'; answer jsonb; seen jsonb; begin
  -- Still suspended: a new share stays theirs alone.
  perform test.as_user(d4);
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(test.place(shared, 'pending', 46.8, 15.8))));
  perform test.as_owner();
  assert (select status from public.dive_sites where id = shared) = 'private', 'a suspended diver''s share was not kept private';

  perform public.reinstate_diver(d4);
  assert (select suspended_at is null and note = 'Spam on every place' and updated_at is not null from public.contributors where user_id = d4),
    'the diver was not reinstated, or the note was lost';
  -- Nothing comes back: the Not-added place is still theirs alone, the suggestion still rejected.
  assert (select status = 'private' and rejected_at is not null from public.dive_sites where id = waiting), 'a rejected place came back';
  assert (select status from public.site_edits where id = '00000000-0000-0000-0574-0000000005e1') = 'rejected', 'a rejected suggestion came back';

  -- The phone has pulled the rejection, so its row carries the `rejected_at` it was told (file 4
  -- counts a share of a rejected place only from such a phone; review.sql's `test.seen`).
  seen := jsonb_build_object('rejected_at', (select to_jsonb(rejected_at) from public.dive_sites where id = waiting));
  perform test.as_user(d4);
  answer := public.my_standing();
  perform test.pushed(jsonb_build_object('dive_sites', jsonb_build_array(
    test.place(waiting, 'pending', 46.8, 15.8) || seen, test.place(fresh, 'pending', 46.8, 15.8), test.place(shared, 'pending', 46.8, 15.8))));
  perform test.as_owner();
  assert answer - array['username', 'name', 'share', 'shows_name', 'shows_dives'] = '{"trusted": false, "suspended": false}', format('the reinstated diver is told %s', answer);
  assert (select count(*) from public.dive_sites where id in (waiting, fresh, shared) and status = 'pending' and approved_at is null) = 3,
    format('the reinstated diver''s shares did not go to review: %s',
           (select jsonb_object_agg(name, status) from public.dive_sites where id in (waiting, fresh, shared)));
  assert (select rejected_at is not null from public.dive_sites where id = waiting), 'the place shared again lost its rejection';

  assert test.refuses(format('select public.reinstate_diver(%L)', d4), '55000'), 'a diver not suspended was reinstated';
  assert test.refuses(format('select public.reinstate_diver(%L)', '00000000-0000-0000-0000-0000000057d3'), '55000'),
    'a diver with no contributors row was reinstated';
  assert test.refuses(format('select public.reinstate_diver(%L)', '00000000-0000-0000-0574-0000000000ff'), 'P0002'), 'nobody was reinstated';
  perform public.reinstate_diver(d5);
end $$;

\echo case: merge_place closes the merged place's open reports as acted
do $$ declare d2 uuid := '00000000-0000-0000-0000-0000000057d2'; d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  dup uuid := '00000000-0000-0000-0574-000000000601'; survivor uuid := '00000000-0000-0000-0574-000000000602';
  cdup uuid := '00000000-0000-0000-0574-000000000603'; csurvivor uuid := '00000000-0000-0000-0574-000000000604';
  r1 uuid := '00000000-0000-0000-0574-0000000006a1'; r2 uuid := '00000000-0000-0000-0574-0000000006a2';
  r3 uuid := '00000000-0000-0000-0574-0000000006a3'; r4 uuid := '00000000-0000-0000-0574-0000000006a4'; begin
  insert into public.dive_sites (id, name, location, status, approved_at, approved_via) values
    (dup, 'Duplicate Reef', test.spot(46.9, 15.9), 'active', now(), 'review'),
    (survivor, 'Survivor Reef', test.spot(46.9, 15.9), 'active', now(), 'review');
  perform test.public_centre(cdup, 'Duplicate Diving');
  perform test.public_centre(csurvivor, 'Survivor Diving');
  insert into public.reports (id, kind, target_id, reported_by, reason, status, closed_at, updated_at) values
    (r1, 'site', dup, d3, 'spam', 'open', null, '2026-01-01'),
    (r2, 'site', dup, d2, 'spam', 'dismissed', '2026-01-02', '2026-01-02'),
    (r3, 'site', survivor, d3, 'offensive', 'open', null, '2026-01-01'),
    (r4, 'centre', cdup, d3, 'spam', 'open', null, '2026-01-01');
  perform public.merge_place('site', dup, survivor);
  perform public.merge_place('centre', cdup, csurvivor);
  assert (select status = 'acted' and closed_at is not null and updated_at > '2026-01-01' and target_id = dup from public.reports where id = r1),
    'the merged site''s open report was not closed as acted';
  assert (select status = 'acted' and closed_at is not null from public.reports where id = r4), 'the merged centre''s open report was not closed';
  assert (select status = 'dismissed' and closed_at = '2026-01-02' from public.reports where id = r2), 'a closed report was touched';
  assert (select status = 'open' and closed_at is null from public.reports where id = r3), 'the survivor''s report was closed';
  delete from public.reports where id in (r1, r2, r3, r4);
end $$;

\echo case: erase_place deletes the place's reports, whatever their status
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  gone uuid := '00000000-0000-0000-0574-000000000701'; cgone uuid := '00000000-0000-0000-0574-000000000702';
  kept uuid := '00000000-0000-0000-0574-0000000007a9'; begin
  insert into public.dive_sites (id, name, location, status, created_by, approved_at) values
    (gone, 'Nobody''s', test.spot(47.0, 16.0), 'hidden', null, null);
  insert into public.dive_centers (id, name, location, status, created_by, approved_at) values
    (cgone, 'Nobody''s Diving', test.spot(47.0, 16.0), 'pending', null, null);
  insert into public.reports (id, kind, target_id, reported_by, reason, status) values
    ('00000000-0000-0000-0574-0000000007a1', 'site', gone, d3, 'spam', 'open'),
    ('00000000-0000-0000-0574-0000000007a2', 'site', gone, null, 'other', 'dismissed'),
    ('00000000-0000-0000-0574-0000000007a3', 'centre', cgone, d3, 'spam', 'acted'),
    -- The same id under the other kind is another place's report: it stays.
    (kept, 'centre', gone, d3, 'spam', 'open');
  perform public.erase_place('site', gone);
  perform public.erase_place('centre', cgone);
  assert (select count(*) from public.reports where target_id in (gone, cgone) and id <> kept) = 0, 'an erased place''s report was left';
  assert exists (select 1 from public.reports where id = kept), 'a report of the other kind was deleted';
  delete from public.reports where id = kept;
end $$;

\echo case: neither client role runs any of the admin's new functions
do $$ declare f text; r text; refused int := 0; begin
  foreach f in array array['public.hide_place(text, uuid)', 'public.unhide_place(text, uuid)', 'public.edit_place(text, uuid, jsonb)',
                           'public.close_report(uuid, text)', 'public.suspend_diver(uuid, text)', 'public.reinstate_diver(uuid)'] loop
    foreach r in array array['anon', 'authenticated'] loop
      assert not has_function_privilege(r, f, 'execute'), format('%s may run %s', r, f);
    end loop;
  end loop;
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  if test.refuses($q$select public.hide_place('site', '00000000-0000-0000-0000-000000005771')$q$, '42501') then refused := refused + 1; end if;
  if test.refuses($q$select public.suspend_diver('00000000-0000-0000-0000-0000000057d2')$q$, '42501') then refused := refused + 1; end if;
  perform test.as_guest();
  if test.refuses($q$select public.edit_place('site', '00000000-0000-0000-0000-000000005771', '{}')$q$, '42501') then refused := refused + 1; end if;
  if test.refuses($q$select public.close_report('00000000-0000-0000-0000-000000005791', 'acted')$q$, '42501') then refused := refused + 1; end if;
  perform test.as_owner();
  assert refused = 4, format('%s of 4 client calls refused with 42501', refused);
  assert (select status from public.dive_sites where id = '00000000-0000-0000-0000-000000005771') = 'active', 'a client hid a place';
  assert (select suspended_at is null from public.contributors where user_id = '00000000-0000-0000-0000-0000000057d2'), 'a client suspended a diver';
end $$;

-- ─── Task 5: the daily summary ───────────────────────────────────────────────────────────
-- Run as the owner, as the schedule runs it. Every place, suggestion and report below carries an id
-- under `…-0575-…`. Each case first empties the queue: what earlier cases left waiting (and, in the
-- upgrade run, the seed's place in review and suggestion) is answered or withdrawn, so the case knows
-- exactly what waits.
create function test.empty_queue() returns void language sql as $$
  update public.reports set status = 'dismissed', closed_at = now(), updated_at = now() where status = 'open';
  update public.site_edits set status = 'rejected', updated_at = now() where status = 'open';
  update public.center_edits set status = 'rejected', updated_at = now() where status = 'open';
  update public.dive_sites set deleted_at = now(), updated_at = now()
   where status = 'pending' and approved_at is null and deleted_at is null;
  update public.dive_centers set deleted_at = now(), updated_at = now()
   where status = 'pending' and approved_at is null and deleted_at is null;
$$;

\echo case: the summary is null when nothing waits
do $$ declare d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0575-000000000101'; mine uuid := '00000000-0000-0000-0575-000000000102';
  gone uuid := '00000000-0000-0000-0575-000000000103'; c uuid := '00000000-0000-0000-0575-000000000104'; begin
  perform test.empty_queue();
  assert (select count(*) from public.review_queue) = 0, format('the queue still lists %s', (select jsonb_agg(to_jsonb(q)) from public.review_queue as q));
  assert public.admin_summary() is null, format('an empty queue is summed up as %s', public.admin_summary());
  -- What is answered or never waited does not count: a public place, a private one, one withdrawn from
  -- review, a public centre, closed reports and answered suggestions.
  perform test.public_site(s, 'Answered Reef');
  perform test.public_centre(c, 'Answered Diving');
  insert into public.dive_sites (id, name, location, status, created_by, deleted_at) values
    (mine, 'Only Mine', test.spot(47.1, 16.1), 'private', d3, null),
    (gone, 'Withdrawn', test.spot(47.1, 16.1), 'pending', d3, now());
  insert into public.reports (id, kind, target_id, reported_by, reason, status, closed_at) values
    ('00000000-0000-0000-0575-0000000001a1', 'site', s, d3, 'spam', 'dismissed', now()),
    ('00000000-0000-0000-0575-0000000001a2', 'site', s, d3, 'spam', 'acted', now()),
    ('00000000-0000-0000-0575-0000000001a3', 'centre', c, d3, 'spam', 'closed', now());
  insert into public.site_edits (id, site_id, suggested_by, fields, status) values
    ('00000000-0000-0000-0575-0000000001e1', s, d3, '{"max_depth_m": 30}', 'applied'),
    ('00000000-0000-0000-0575-0000000001e2', s, d3, '{"max_depth_m": 31}', 'rejected');
  insert into public.center_edits (id, center_id, suggested_by, fields, status) values
    ('00000000-0000-0000-0575-0000000001e3', c, d3, '{"phone": "+1"}', 'rejected');
  assert public.admin_summary() is null, format('nothing waiting is summed up as %s', public.admin_summary());
end $$;

\echo case: it counts reports, places in review, suggestions and flagged items, and names the oldest wait
do $$ declare d2 uuid := '00000000-0000-0000-0000-0000000057d2'; d3 uuid := '00000000-0000-0000-0000-0000000057d3';
  s uuid := '00000000-0000-0000-0575-000000000101'; c uuid := '00000000-0000-0000-0575-000000000104';
  p1 uuid := '00000000-0000-0000-0575-000000000201'; p2 uuid := '00000000-0000-0000-0575-000000000202';
  e3 uuid := '00000000-0000-0000-0575-0000000002e3'; v jsonb; begin
  perform test.empty_queue();
  insert into public.flagged_words (word, lang) values ('kurv', 'cs') on conflict do nothing;
  -- Two places in review: a clean site, the oldest of all, and a centre with a listed word.
  insert into public.dive_sites (id, name, location, status, created_by, created_at) values
    (p1, 'Quiet Cove', test.spot(47.2, 16.2), 'pending', d3, now() - interval '3 days 5 hours');
  insert into public.dive_centers (id, name, location, status, created_by, created_at) values
    (p2, 'Kurva Diving', test.spot(47.2, 16.2), 'pending', d3, now() - interval '1 day');
  -- Two open reports, one with a listed word in its note.
  insert into public.reports (id, kind, target_id, reported_by, reason, note, created_at) values
    ('00000000-0000-0000-0575-0000000002a1', 'site', s, d3, 'offensive', 'Kurvy na molu', now() - interval '2 days'),
    ('00000000-0000-0000-0575-0000000002a2', 'centre', c, d2, 'spam', null, now() - interval '5 hours');
  -- Three open suggestions, one with a listed word in its note.
  insert into public.site_edits (id, site_id, suggested_by, fields, note, status, created_at) values
    ('00000000-0000-0000-0575-0000000002e1', s, d3, '{"name": "Pier Reef"}', 'This is Kurva', 'open', now() - interval '1 hour'),
    ('00000000-0000-0000-0575-0000000002e2', s, d2, '{"max_depth_m": 30}', null, 'open', now() - interval '2 hours');
  insert into public.center_edits (id, center_id, suggested_by, fields, status, created_at) values
    (e3, c, d3, '{"phone": "+1 555"}', 'open', now() - interval '3 hours');

  v := public.admin_summary();
  assert v = jsonb_build_object(
    'subject', 'Ponor: 7 waiting for review, 3 flagged',
    'text', E'Waiting in Ponor''s review queue:\n\n'
            '- 2 open reports, 1 flagged\n'
            '- 2 places in review, 1 flagged\n'
            '- 3 open suggestions, 1 flagged\n\n'
            'The oldest, a place in review, has waited 3 days.\n'
            'Flagged: a word from the list is in its text.\n\n'
            'Yesterday 0 of 100 mails went out.\n\n'
            'Open them at https://ponor.app/app/admin'),
    format('the summary reads %s', v);

  -- One thing waiting, nothing flagged: the words are singular, the others say no, and the flagged
  -- line goes.
  perform test.empty_queue();
  update public.center_edits set status = 'open', created_at = now() - interval '2 hours 10 minutes' where id = e3;
  v := public.admin_summary();
  assert v = jsonb_build_object(
    'subject', 'Ponor: 1 waiting for review',
    'text', E'Waiting in Ponor''s review queue:\n\n'
            '- no open reports\n'
            '- no places in review\n'
            '- 1 open suggestion\n\n'
            'The oldest, a suggestion, has waited 2 hours.\n\n'
            'Yesterday 0 of 100 mails went out.\n\n'
            'Open them at https://ponor.app/app/admin'),
    format('one suggestion is summed up as %s', v);

  -- How long, in the words a morning mail needs.
  update public.center_edits set created_at = now() - interval '20 minutes' where id = e3;
  assert public.admin_summary() ->> 'text' like '%has waited less than an hour.%', format('20 minutes read %s', public.admin_summary());
  update public.center_edits set created_at = now() - interval '1 hour 5 minutes' where id = e3;
  assert public.admin_summary() ->> 'text' like '%has waited 1 hour.%', format('65 minutes read %s', public.admin_summary());
  update public.center_edits set created_at = now() - interval '1 day 23 hours' where id = e3;
  assert public.admin_summary() ->> 'text' like '%has waited 1 day.%', format('47 hours read %s', public.admin_summary());
  update public.center_edits set created_at = now() - interval '2 days' where id = e3;
  assert public.admin_summary() ->> 'text' like '%has waited 2 days.%', format('2 days read %s', public.admin_summary());
  -- A report, the oldest, is named as one.
  insert into public.reports (id, kind, target_id, reported_by, reason, created_at) values
    ('00000000-0000-0000-0575-0000000002a3', 'site', s, d3, 'spam', now() - interval '9 days');
  assert public.admin_summary() ->> 'text' like E'%- 1 open report\n%' and public.admin_summary() ->> 'text' like '%The oldest, a report, has waited 9 days.%',
    format('a report waiting 9 days reads %s', public.admin_summary());
  assert public.admin_summary() ->> 'subject' = 'Ponor: 2 waiting for review', format('two waiting are summed up as %s', public.admin_summary());
end $$;

\echo case: send_admin_summary without the extension or the secrets sends nothing and raises nothing
do $$ begin
  assert to_regclass('vault.decrypted_secrets') is null and to_regnamespace('net') is null, 'the harness has Vault or pg_net';
  -- Something waits (the case above left a suggestion and a report), so there is a summary to send.
  assert public.admin_summary() is not null, 'nothing waits';
  perform public.send_admin_summary();
  perform test.empty_queue();
  perform public.send_admin_summary();
end $$;

-- Stand-ins with the names the project's have: pg_net's `net.http_post`, its argument names and
-- defaults, recording each call instead of sending it, and then Vault's `vault.decrypted_secrets`,
-- the two columns the function reads. What the real ones do with the call is theirs; what is tested
-- is the call.
create schema net;
create table test.posts (n serial, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
                              headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
                              timeout_milliseconds integer default 5000)
  returns bigint language plpgsql as $$
declare v_n bigint;
begin
  insert into test.posts (url, body, params, headers, timeout_milliseconds)
    values (url, body, params, headers, timeout_milliseconds) returning test.posts.n into v_n;
  return v_n;
end $$;

\echo case: with pg_net but without Vault, nothing is sent and nothing raises
do $$ begin
  insert into public.site_edits (id, site_id, suggested_by, fields, status) values
    ('00000000-0000-0000-0575-0000000003e1', '00000000-0000-0000-0575-000000000101', '00000000-0000-0000-0000-0000000057d3',
     '{"max_depth_m": 33}', 'open');
  assert public.admin_summary() is not null, 'nothing waits';
  perform public.send_admin_summary();
  assert (select count(*) from test.posts) = 0, 'a summary was posted without Vault';
end $$;

create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);

\echo case: with Vault and pg_net, it posts the summary to Resend once, and only with all three secrets
do $$ declare v jsonb; got test.posts; begin
  v := public.admin_summary();
  assert v is not null, 'nothing waits';
  -- No secret, then two of the three, then the key blank: nothing is sent.
  perform public.send_admin_summary();
  insert into vault.decrypted_secrets values ('ponor_summary_to', 'admin@example.test'), ('ponor_summary_from', 'Ponor <summary@example.test>');
  perform public.send_admin_summary();
  insert into vault.decrypted_secrets values ('ponor_mail_api_key', '  ');
  perform public.send_admin_summary();
  assert (select count(*) from test.posts) = 0, format('a summary was posted without all three secrets: %s', (select jsonb_agg(to_jsonb(p)) from test.posts as p));
  -- All three, but pg_net gone: nothing raises.
  update vault.decrypted_secrets set decrypted_secret = 're_test_not_a_key' where name = 'ponor_mail_api_key';
  alter schema net rename to net_off;
  perform public.send_admin_summary();
  alter schema net_off rename to net;
  -- All three, and pg_net: one post, Resend's shape.
  perform public.send_admin_summary();
  assert (select count(*) from test.posts) = 1, format('%s posts, not one', (select count(*) from test.posts));
  select * into got from test.posts;
  assert got.url = 'https://api.resend.com/emails', format('posted to %s', got.url);
  assert got.body = jsonb_build_object('from', 'Ponor <summary@example.test>', 'to', 'admin@example.test',
                                       'subject', v ->> 'subject', 'text', v ->> 'text'),
    format('posted %s', got.body);
  assert got.headers = '{"Authorization": "Bearer re_test_not_a_key", "Content-Type": "application/json"}', format('posted the headers %s', got.headers);
  -- Nothing waiting: nothing more is sent.
  perform test.empty_queue();
  perform public.send_admin_summary();
  assert (select count(*) from test.posts) = 1, 'a summary of nothing was posted';
end $$;

\echo case: neither client role reads the summary or sends it
do $$ declare f text; r text; refused int := 0; begin
  foreach f in array array['public.admin_summary()', 'public.send_admin_summary()'] loop
    foreach r in array array['anon', 'authenticated'] loop
      assert not has_function_privilege(r, f, 'execute'), format('%s may run %s', r, f);
    end loop;
  end loop;
  perform test.as_user('00000000-0000-0000-0000-0000000057d3');
  if test.refuses('select public.admin_summary()', '42501') then refused := refused + 1; end if;
  if test.refuses('select public.send_admin_summary()', '42501') then refused := refused + 1; end if;
  perform test.as_guest();
  if test.refuses('select public.admin_summary()', '42501') then refused := refused + 1; end if;
  perform test.as_owner();
  assert refused = 3, format('%s of 3 client calls refused with 42501', refused);
end $$;

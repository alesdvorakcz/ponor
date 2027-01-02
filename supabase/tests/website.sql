-- Server-side tests for #181 (file 16): what the public website asks the server. One
-- `\echo case: <name>` line before each block. Every place here is made up.
-- Run: supabase/tests/run.sh fresh supabase/tests/website.sql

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

-- A place's whole id from the end of it, and a position.
create function test.id(p_end text) returns uuid language sql immutable as $$
  select ('18100000-0000-4000-8000-' || p_end)::uuid
$$;
create function test.at(p_latitude double precision, p_longitude double precision) returns extensions.geography language sql immutable as $$
  select extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography
$$;
-- The ends in a list of compact rows, or of near ones, in their order.
create function test.ends(p_rows jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(case when jsonb_typeof(r.value) = 'array' then r.value ->> 0 else r.value ->> 'end' end order by r.ordinality), '{}')
    from jsonb_array_elements(p_rows) with ordinality as r
$$;
-- What a function answers about an end, asked by a guest and by the diver who made most of these
-- places. The two must be one answer: a finished page is kept and shown to everybody.
create function test.site(p_end text) returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_site(p_end);
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_site(p_end);
  perform test.as_owner();
  assert guest is not distinct from diver, format('website_site(%s) answers a guest %s and its creator %s', p_end, guest, diver);
  return guest;
end $$;
create function test.centre(p_end text) returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_centre(p_end);
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_centre(p_end);
  perform test.as_owner();
  assert guest is not distinct from diver, format('website_centre(%s) answers a guest %s and its creator %s', p_end, guest, diver);
  return guest;
end $$;
create function test.places(p_region uuid default null, p_country text default null) returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_places(p_region, p_country);
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_places(p_region, p_country);
  perform test.as_owner();
  assert guest = diver, 'website_places answers a guest and a diver differently';
  return guest;
end $$;
create function test.search(p_text text) returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_search(p_text);
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_search(p_text);
  perform test.as_owner();
  assert guest = diver, format('website_search(%s) answers a guest and a diver differently', p_text);
  return guest;
end $$;
create function test.look(p_ends text[]) returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_look(p_ends);
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_look(p_ends);
  perform test.as_owner();
  assert guest is not distinct from diver, format('website_look(%s) answers a guest %s and a diver %s', p_ends, guest, diver);
  return guest;
end $$;
create function test.index() returns jsonb language plpgsql as $$
declare guest jsonb; diver jsonb; begin
  perform test.as_guest();
  guest := public.website_index();
  perform test.as_user('00000000-0000-0000-0000-000000018101');
  diver := public.website_index();
  perform test.as_owner();
  assert guest = diver, 'website_index answers a guest and a diver differently';
  return guest;
end $$;
grant execute on all functions in schema test to anon, authenticated;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000018101', 'diver@example.com') on conflict do nothing;

insert into public.dive_regions (id, name, countries, deleted_at) values
  (test.id('0000000000e1'), 'Long Bay', '["XA"]', null),
  (test.id('0000000000e2'), 'Empty Bay', '["XA"]', null),
  (test.id('0000000000e3'), 'Old Bay', '["XB"]', now());

-- The public sites. a1 has seven neighbours within 50 km (b1 to b7, nearest first); c1 has one at
-- 11 km (c2) and one at 51 km (c3).
insert into public.dive_sites
  (id, name, country, location, region_id, status, approved_at, approved_via, created_by, research, notice, site_types,
   min_depth_m, max_depth_m, alt_names, description, wreck_name, wreck_sunk_year, salinity, water_body, entry, altitude_m, suitable_for, source, created_at)
values
  (test.id('0000000000a1'), 'Kelpstone Reef', 'XA', test.at(10, 20), test.id('0000000000e1'), 'active', now(), 'import',
   '00000000-0000-0000-0000-000000018101', 'verified', 'sensitive', '["wreck", "reef"]', 17, 30, '["Stone Gate", "Brána"]',
   'A made-up reef.', 'Made Up', 1941, 'salt', 'sea', '["boat"]', 0, 'advanced', 'osm', '2026-01-01');
insert into public.dive_sites (id, name, country, location, region_id, status, approved_at, created_by, research, site_types, min_depth_m, max_depth_m, notice) values
  (test.id('0000000000b1'), 'Škola',        'XA', test.at(10.01, 20), test.id('0000000000e1'), 'active', now(), '00000000-0000-0000-0000-000000018101', 'verified', '["wall"]', 5, 18.5, null),
  (test.id('0000000000b2'), 'Bay two',      'XA', test.at(10.05, 20), test.id('0000000000e1'), 'active', now(), null, 'unclear', '[]', null, null, null),
  (test.id('0000000000b3'), '100% Cave',    'XA', test.at(10.10, 20), null,                    'active', now(), null, null, '[]', null, null, 'prohibited'),
  (test.id('0000000000b4'), 'Reef under_score', 'XA', test.at(10.20, 20), null,                'active', now(), null, null, '[]', null, null, null),
  (test.id('0000000000b5'), null,           'XA', test.at(10.30, 20), null,                    'active', now(), null, null, '[]', null, null, null),
  (test.id('0000000000b6'), 'Bay six',      'XB', test.at(10.35, 20), null,                    'active', now(), null, null, '[]', null, 40, null),
  (test.id('0000000000b7'), 'Bay seven',    'XB', test.at(10.40, 20), test.id('0000000000e3'), 'active', now(), null, null, '[]', null, null, null),
  (test.id('0000000000c1'), 'Lone Rock',    'XC', test.at(30, 40), null,                       'active', now(), null, 'verified', '[]', null, null, null),
  (test.id('0000000000c2'), 'Lone Rock two', 'XC', test.at(30.1, 40), null,                    'active', now(), null, null, '[]', null, null, null),
  (test.id('0000000000c3'), 'Lone Rock far', 'XC', test.at(30.46, 40), null,                   'active', now(), null, null, '[]', null, null, null),
  (test.id('0000000000d1'), 'Nowhere Known', null, null, null,                                 'active', now(), null, null, '[]', null, null, null);
-- What must be in no answer, each beside a1 so that only its state keeps it out; all the diver's own.
insert into public.dive_sites (id, name, country, location, region_id, status, approved_at, created_by, deleted_at, merged_into) values
  (test.id('0000000000f1'), 'Kelpstone hidden',  'XA', test.at(10.001, 20), test.id('0000000000e1'), 'hidden',  now(), '00000000-0000-0000-0000-000000018101', null, null),
  (test.id('0000000000f2'), 'Kelpstone deleted', 'XA', test.at(10.001, 20), test.id('0000000000e1'), 'active',  now(), '00000000-0000-0000-0000-000000018101', now(), null),
  (test.id('0000000000f3'), 'Kelpstone pending', 'XA', test.at(10.001, 20), test.id('0000000000e1'), 'pending', null,  '00000000-0000-0000-0000-000000018101', null, null),
  (test.id('0000000000f4'), 'Kelpstone private', 'XA', test.at(10.001, 20), test.id('0000000000e1'), 'private', null,  '00000000-0000-0000-0000-000000018101', null, null),
  (test.id('0000000000f5'), 'Kelpstone merged',  'XA', test.at(10.001, 20), test.id('0000000000e1'), 'merged',  now(), '00000000-0000-0000-0000-000000018101', null, test.id('0000000000a1')),
  (test.id('0000000000f6'), 'Kelpstone lost',    'XA', test.at(10.001, 20), test.id('0000000000e1'), 'merged',  now(), '00000000-0000-0000-0000-000000018101', null, test.id('0000000000f1')),
  (test.id('0000000000f7'), 'Kelpstone dropped', 'XA', test.at(10.001, 20), test.id('0000000000e1'), 'pending', null,  '00000000-0000-0000-0000-000000018101', now(), null),
  -- No path writes this one: active and never approved. File 3 shows it to its diver alone, so a page may not.
  (test.id('0000000000f8'), 'Kelpstone unapproved', 'XA', test.at(10.001, 20), test.id('0000000000e1'), 'active', null, '00000000-0000-0000-0000-000000018101', null, null);

insert into public.dive_site_details (site_id, history, sources, researched_at) values
  (test.id('0000000000a1'), '{"text": "Made up."}'::jsonb, '[{"n": 1, "title": "A made-up book"}]'::jsonb, '2026-12-01');

insert into public.dive_centers
  (id, name, country, location, status, approved_at, created_by, deleted_at, merged_into, website, address, phone, email, opening_hours, services, agencies, description, source)
values
  (test.id('0000000001a1'), 'Kelp Divers', 'XA', test.at(10.02, 20), 'active', now(), '00000000-0000-0000-0000-000000018101', null, null,
   'https://example.com', '1 Made Up Street', '+000', 'dive@example.com', 'Mo-Su 08:00-17:00', '["air"]', '["padi"]', 'A made-up centre.', 'osm'),
  (test.id('0000000001a2'), 'Škola Divers', 'XB', null,               'active', now(), null, null, null, null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f1'), 'Kelp hidden',  'XA', test.at(10.02, 20), 'hidden', now(), '00000000-0000-0000-0000-000000018101', null, null, null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f2'), 'Kelp deleted', 'XA', test.at(10.02, 20), 'active', now(), '00000000-0000-0000-0000-000000018101', now(), null, null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f3'), 'Kelp pending', 'XA', test.at(10.02, 20), 'pending', null, '00000000-0000-0000-0000-000000018101', null, null, null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f4'), 'Kelp private', 'XA', test.at(10.02, 20), 'private', null, '00000000-0000-0000-0000-000000018101', null, null, null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f5'), 'Kelp merged',  'XA', test.at(10.02, 20), 'merged', now(), '00000000-0000-0000-0000-000000018101', null, test.id('0000000001a1'), null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f6'), 'Kelp lost',    'XA', test.at(10.02, 20), 'merged', now(), '00000000-0000-0000-0000-000000018101', null, test.id('0000000001f2'), null, null, null, null, null, '[]', '[]', null, null),
  (test.id('0000000001f8'), 'Kelp unapproved', 'XA', test.at(10.02, 20), 'active', null, '00000000-0000-0000-0000-000000018101', null, null, null, null, null, null, null, '[]', '[]', null, null);

-- Where they go (#196). a1 goes to b1, to c1 far away, to d1 which has no position, to a1, to a hidden and
-- a deleted site, and to one nobody has. a2 has no position itself. A hidden and a pending centre go to a1 too.
update public.dive_centers set site_ids = jsonb_build_array(test.id('0000000000b1'), test.id('0000000000c1'), test.id('0000000000d1'), test.id('0000000000a1'),
  test.id('0000000000f1'), test.id('0000000000f2'), test.id('0000000009a9')) where id = test.id('0000000001a1');
update public.dive_centers set site_ids = jsonb_build_array(test.id('0000000000a1')) where id in (test.id('0000000001a2'), test.id('0000000001f1'), test.id('0000000001f3'));

\echo 'case: a public site answers with exactly its public columns, its region and its research'
do $$ declare a jsonb := test.site('0000000000a1'); begin
  assert a ->> 'state' = 'active', format('state is %s', a ->> 'state');
  assert (select array_agg(k order by k collate "C") from jsonb_object_keys(a) as k) = array['centres', 'details', 'near', 'region', 'site', 'state'], 'the answer''s keys';
  assert (select array_agg(k order by k collate "C") from jsonb_object_keys(a -> 'site') as k) = array[
    'alt_names', 'altitude_m', 'country', 'description', 'entry', 'id', 'latitude', 'longitude', 'max_depth_m', 'min_depth_m', 'name',
    'notice', 'pictures', 'research', 'salinity', 'site_types', 'source', 'suitable_for', 'updated_at', 'water_body', 'wreck_name', 'wreck_sunk_year'],
    format('the site''s keys are %s', (select array_agg(k order by k collate "C") from jsonb_object_keys(a -> 'site') as k));
  assert (a -> 'site') - 'updated_at' = jsonb_build_object(
    'id', '18100000-0000-4000-8000-0000000000a1', 'name', 'Kelpstone Reef', 'country', 'XA', 'latitude', 10, 'longitude', 20,
    'salinity', 'salt', 'water_body', 'sea', 'entry', '["boat"]'::jsonb, 'min_depth_m', 17, 'max_depth_m', 30, 'altitude_m', 0,
    'site_types', '["wreck", "reef"]'::jsonb, 'suitable_for', 'advanced', 'alt_names', '["Stone Gate", "Brána"]'::jsonb,
    'description', 'A made-up reef.', 'wreck_name', 'Made Up', 'wreck_sunk_year', 1941, 'research', 'verified', 'notice', 'sensitive', 'source', 'osm', 'pictures', '[]'::jsonb),
    format('the site is %s', a -> 'site');
  assert a -> 'site' ->> 'updated_at' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$', 'updated_at is not spelled as sync spells it';
  assert a -> 'region' = jsonb_build_object('id', '18100000-0000-4000-8000-0000000000e1', 'name', 'Long Bay'), format('the region is %s', a -> 'region');
  assert a -> 'details' = public.site_details(test.id('0000000000a1')), 'the research is not site_details'' document';
  assert a -> 'details' -> 'history' ->> 'text' = 'Made up.', 'the research says nothing';
end $$;

\echo 'case: near a site are its six nearest, in order, with what the list shows'
do $$ declare n jsonb := test.site('0000000000a1') -> 'near'; begin
  assert test.ends(n) = array['0000000000b1', '0000000000b2', '0000000000b3', '0000000000b4', '0000000000b5', '0000000000b6'], format('near is %s', test.ends(n));
  assert (n -> 0) - 'distance_km' = jsonb_build_object('end', '0000000000b1', 'name', 'Škola', 'site_types', '["wall"]'::jsonb, 'min_depth_m', 5,
    'max_depth_m', 18.5, 'research', 'verified', 'notice', null, 'latitude', 10.01, 'longitude', 20), format('the nearest is %s', n -> 0);
  assert (n -> 0 ->> 'distance_km')::numeric between 1.0 and 1.2, format('the nearest is %s km away', n -> 0 ->> 'distance_km');
  assert (n -> 5 ->> 'distance_km')::numeric between 38 and 39.5, format('the sixth is %s km away', n -> 5 ->> 'distance_km');
end $$;

\echo 'case: 50 km is the furthest a neighbour may be'
do $$ declare n jsonb := test.site('0000000000c1') -> 'near'; begin
  assert test.ends(n) = array['0000000000c2'], format('near is %s', test.ends(n));
  assert extensions.st_distance(test.at(30, 40), test.at(30.46, 40)) between 50000 and 52000, 'the far one is not just past 50 km';
end $$;

\echo 'case: a site without a position, a country or a region answers, with nothing near'
do $$ declare a jsonb := test.site('0000000000d1'); begin
  assert a ->> 'state' = 'active' and a -> 'near' = '[]', format('the answer is %s', a);
  assert a -> 'region' = 'null' and a -> 'details' = 'null', 'an empty region or research';
  assert a -> 'site' -> 'latitude' = 'null' and a -> 'site' -> 'longitude' = 'null', 'a position from nowhere';
end $$;

\echo 'case: a region that is gone is no region'
do $$ begin
  assert test.site('0000000000b7') -> 'region' = 'null', 'a deleted region is shown';
end $$;

\echo 'case: a hidden and a deleted site are gone, a merged one leads to its survivor'
do $$ begin
  assert test.site('0000000000f1') = '{"state": "gone"}', format('hidden: %s', test.site('0000000000f1'));
  assert test.site('0000000000f2') = '{"state": "gone"}', format('deleted: %s', test.site('0000000000f2'));
  assert test.site('0000000000f5') = '{"state": "merged", "end": "0000000000a1", "name": "Kelpstone Reef"}', format('merged: %s', test.site('0000000000f5'));
  assert test.site('0000000000f6') = '{"state": "gone"}', format('merged into a hidden one: %s', test.site('0000000000f6'));
end $$;

\echo 'case: a site that was never public is nobody''s, for the diver who made it too'
do $$ begin
  assert test.site('0000000000f3') is null, 'a pending site answers';
  assert test.site('0000000000f4') is null, 'a private site answers';
  assert test.site('0000000000f7') is null, 'a pending site its diver deleted answers';
  assert test.site('0000000000f8') is null, 'an unapproved site answers';
end $$;

\echo 'case: an end nobody has, or that is no end, is nobody''s'
do $$ declare e text; begin
  foreach e in array array['0000000009a9', '000000000a1', '0000000000A1', '%', '____________', '', '18100000-0000-4000-8000-0000000000a1'] loop
    assert test.site(e) is null, format('website_site(%s) answers', e);
    assert test.centre(e) is null, format('website_centre(%s) answers', e);
  end loop;
  assert test.site(null) is null and test.centre(null) is null, 'null has an answer';
end $$;

\echo 'case: of two sites with one end, the older answers'
do $$ begin
  insert into public.dive_sites (id, name, status, approved_at, created_at) values
    ('18100000-0000-4000-9000-0000000000a1', 'Kelpstone the younger', 'active', now(), '2026-06-01');
  assert test.site('0000000000a1') -> 'site' ->> 'name' = 'Kelpstone Reef', 'the younger of the two answers';
  delete from public.dive_sites where id = '18100000-0000-4000-9000-0000000000a1';
end $$;

\echo 'case: a public centre answers with exactly its public columns and the sites near it'
do $$ declare a jsonb := test.centre('0000000001a1'); begin
  assert (select array_agg(k order by k collate "C") from jsonb_object_keys(a) as k) = array['centre', 'goes', 'near', 'state'], 'the answer''s keys';
  assert (a -> 'centre') - 'updated_at' = jsonb_build_object(
    'id', '18100000-0000-4000-8000-0000000001a1', 'name', 'Kelp Divers', 'country', 'XA', 'latitude', 10.02, 'longitude', 20,
    'website', 'https://example.com', 'address', '1 Made Up Street', 'phone', '+000', 'email', 'dive@example.com',
    'opening_hours', 'Mo-Su 08:00-17:00', 'services', '["air"]'::jsonb, 'agencies', '["padi"]'::jsonb, 'description', 'A made-up centre.', 'source', 'osm'),
    format('the centre is %s', a -> 'centre');
  assert a -> 'centre' ? 'updated_at', 'no updated_at';
  assert test.ends(a -> 'near') = array['0000000000b1', '0000000000a1', '0000000000b2', '0000000000b3', '0000000000b4', '0000000000b5'], format('near is %s', test.ends(a -> 'near'));
  assert test.centre('0000000001a2') -> 'near' = '[]', 'a centre without a position has something near';
end $$;

\echo 'case: a centre goes to the public sites of its list, the nearest first, each as a near one is written'
do $$ declare a jsonb := test.centre('0000000001a1'); begin
  assert test.ends(a -> 'goes') = array['0000000000b1', '0000000000a1', '0000000000c1', '0000000000d1'], format('it goes to %s', test.ends(a -> 'goes'));
  assert a -> 'goes' -> 0 = a -> 'near' -> 0, format('the nearest is %s here and %s there', a -> 'goes' -> 0, a -> 'near' -> 0);
  assert a -> 'goes' -> 3 -> 'distance_km' = 'null', 'a site without a position has a distance';
  assert test.ends(test.centre('0000000001a2') -> 'goes') = array['0000000000a1'], 'a centre without a position goes nowhere';
end $$;

\echo 'case: a site has the public centres that go there, the ten nearest, and how many there are'
do $$ declare c jsonb := test.site('0000000000a1') -> 'centres'; begin
  assert c ->> 'total' = '2' and test.ends(c -> 'nearest') = array['0000000001a1', '0000000001a2'], format('the centres are %s', c);
  assert (c -> 'nearest' -> 0) - 'distance_km' = '{"end": "0000000001a1", "name": "Kelp Divers", "services": ["air"], "agencies": ["padi"]}'::jsonb, format('the first is %s', c -> 'nearest' -> 0);
  assert (c -> 'nearest' -> 0 ->> 'distance_km')::numeric between 2.1 and 2.3 and c -> 'nearest' -> 1 -> 'distance_km' = 'null', 'how far they are';
  assert test.site('0000000000b2') -> 'centres' = '{"total": 0, "nearest": []}', format('nobody goes to b2: %s', test.site('0000000000b2') -> 'centres');
  insert into public.dive_centers (id, name, location, status, approved_at, site_ids)
    select test.id('00000002' || lpad(to_hex(g), 4, '0')), 'Eleven ' || g, test.at(10.02 + g * 0.01, 20), 'active', now(), jsonb_build_array(test.id('0000000000a1')) from generate_series(1, 11) as g;
  c := test.site('0000000000a1') -> 'centres';
  assert c ->> 'total' = '13' and jsonb_array_length(c -> 'nearest') = 10 and c -> 'nearest' -> 9 ->> 'name' = 'Eleven 9', format('of eleven more: %s', c);
  delete from public.dive_centers where name like 'Eleven %';
end $$;

\echo 'case: a centre that is not public answers as a site does'
do $$ begin
  assert test.centre('0000000001f1') = '{"state": "gone"}' and test.centre('0000000001f2') = '{"state": "gone"}', 'hidden or deleted is not gone';
  assert test.centre('0000000001f3') is null and test.centre('0000000001f4') is null and test.centre('0000000001f8') is null, 'pending, private or unapproved answers';
  assert test.centre('0000000001f5') = '{"state": "merged", "end": "0000000001a1", "name": "Kelp Divers"}', format('merged: %s', test.centre('0000000001f5'));
  assert test.centre('0000000001f6') = '{"state": "gone"}', 'merged into a deleted one is not gone';
end $$;

\echo 'case: the list of everything holds every public place once, by name'
do $$ declare a jsonb := test.places(); begin
  assert (select array_agg(k order by k collate "C") from jsonb_object_keys(a) as k) = array['centres', 'sites'], 'the answer''s keys';
  -- By folded name, a place without one last: 100% Cave, Bay seven, six, two, Kelpstone, Lone Rock (three), Nowhere, Reef, Škola, none.
  assert test.ends(a -> 'sites') = array['0000000000b3', '0000000000b7', '0000000000b6', '0000000000b2', '0000000000a1', '0000000000c1',
    '0000000000c3', '0000000000c2', '0000000000d1', '0000000000b4', '0000000000b1', '0000000000b5'], format('the sites are %s', test.ends(a -> 'sites'));
  assert test.ends(a -> 'centres') = array['0000000001a1', '0000000001a2'], format('the centres are %s', test.ends(a -> 'centres'));
end $$;

\echo 'case: a place in the list is one short row'
do $$ declare a jsonb := test.places(); begin
  assert a -> 'sites' -> 4 = '["0000000000a1", "Kelpstone Reef", ["Stone Gate", "Brána"], 10, 20, "XA", "18100000-0000-4000-8000-0000000000e1", ["wreck", "reef"], 17, 30, "verified", "sensitive"]'::jsonb,
    format('the full site is %s', a -> 'sites' -> 4);
  assert a -> 'sites' -> 8 = '["0000000000d1", "Nowhere Known", 0, null, null, null, null, [], null, null, null, null]'::jsonb, format('the bare site is %s', a -> 'sites' -> 8);
  assert a -> 'centres' = '[["0000000001a1", "Kelp Divers", 10.02, 20, "XA", ["air"]], ["0000000001a2", "Škola Divers", null, null, "XB", []]]'::jsonb, format('the centres are %s', a -> 'centres');
end $$;

\echo 'case: a position in the list has five places at the most'
do $$ declare r jsonb; begin
  update public.dive_sites set location = test.at(30.1234567, 40.9876543) where id = test.id('0000000000c2');
  r := test.places(p_country => 'XC') -> 'sites' -> 2;
  assert r ->> 3 = '30.12346' and r ->> 4 = '40.98765', format('the position is %s, %s', r ->> 3, r ->> 4);
  update public.dive_sites set location = test.at(30.1, 40) where id = test.id('0000000000c2');
end $$;

\echo 'case: a region''s list, and a country''s'
do $$ declare a jsonb; begin
  a := test.places(p_region => test.id('0000000000e1'));
  assert test.ends(a -> 'sites') = array['0000000000b2', '0000000000a1', '0000000000b1'] and a -> 'centres' = '[]', format('the region is %s', a);
  a := test.places(p_country => 'XB');
  assert test.ends(a -> 'sites') = array['0000000000b7', '0000000000b6'] and test.ends(a -> 'centres') = array['0000000001a2'], format('the country is %s', a);
  assert test.places(p_country => 'XZ') = '{"sites": [], "centres": []}', 'a country nobody has';
  assert test.places(p_region => test.id('0000000000e9')) = '{"sites": [], "centres": []}', 'a region nobody has';
end $$;

\echo 'case: the index counts what the lists hold'
do $$ declare i jsonb := test.index(); c jsonb; r jsonb; begin
  assert (select array_agg(k order by k collate "C") from jsonb_object_keys(i) as k) = array['centres', 'confirmed', 'countries', 'regions', 'sites'], 'the answer''s keys';
  assert (i ->> 'sites')::int = 12 and (i ->> 'confirmed')::int = 3 and (i ->> 'centres')::int = 2, format('the totals are %s', i - 'countries' - 'regions');
  assert i -> 'countries' = '[{"country": "XA", "sites": 6, "confirmed": 2, "centres": 1}, {"country": "XB", "sites": 2, "confirmed": 0, "centres": 1}, {"country": "XC", "sites": 3, "confirmed": 1, "centres": 0}]'::jsonb,
    format('the countries are %s', i -> 'countries');
  assert i -> 'regions' = '[{"id": "18100000-0000-4000-8000-0000000000e1", "name": "Long Bay", "sites": 3}]'::jsonb, format('the regions are %s', i -> 'regions');
  assert (i ->> 'sites')::int = jsonb_array_length(test.places() -> 'sites') and (i ->> 'centres')::int = jsonb_array_length(test.places() -> 'centres'), 'the totals are not the whole list';
  for c in select value from jsonb_array_elements(i -> 'countries') loop
    assert (c ->> 'sites')::int = jsonb_array_length(test.places(p_country => c ->> 'country') -> 'sites')
       and (c ->> 'centres')::int = jsonb_array_length(test.places(p_country => c ->> 'country') -> 'centres'), format('%s is not its list', c);
  end loop;
  for r in select value from jsonb_array_elements(i -> 'regions') loop
    assert (r ->> 'sites')::int = jsonb_array_length(test.places(p_region => (r ->> 'id')::uuid) -> 'sites'), format('%s is not its list', r);
  end loop;
end $$;

\echo 'case: the search finds a text inside a name, in an other name, and whatever the accents'
do $$ declare a jsonb; begin
  a := test.search('elps');
  assert a ->> 'total' = '1' and test.ends(a -> 'sites') = array['0000000000a1'] and a -> 'centres' = '[]', format('elps: %s', a);
  assert a -> 'sites' -> 0 = test.places() -> 'sites' -> 4, 'a found site is not the list''s row';
  assert test.ends(test.search('stone gate') -> 'sites') = array['0000000000a1'], 'an other name';
  assert test.ends(test.search('BRANA') -> 'sites') = array['0000000000a1'], 'an other name, without its accent and in capitals';
  a := test.search('  skola ');
  assert a ->> 'total' = '2' and test.ends(a -> 'sites') = array['0000000000b1'] and test.ends(a -> 'centres') = array['0000000001a2'], format('skola: %s', a);
  assert test.ends(test.search('Škola') -> 'sites') = array['0000000000b1'], 'the name as it is written';
  a := test.search('kelp');
  assert a ->> 'total' = '2' and test.ends(a -> 'sites') = array['0000000000a1'] and test.ends(a -> 'centres') = array['0000000001a1'], format('kelp: %s', a);
  assert test.search('nothing like it') = '{"total": 0, "sites": [], "centres": []}', 'something for nothing';
end $$;

\echo 'case: a percent sign and an underscore are letters, and an empty text finds nothing'
do $$ begin
  assert test.ends(test.search('%') -> 'sites') = array['0000000000b3'], format('a percent sign finds %s', test.search('%'));
  assert test.ends(test.search('_') -> 'sites') = array['0000000000b4'], format('an underscore finds %s', test.search('_'));
  assert test.search('\') ->> 'total' = '0', 'a backslash finds something';
  assert test.search('') = '{"total": 0, "sites": [], "centres": []}' and test.search('   ') ->> 'total' = '0' and test.search(null) ->> 'total' = '0', 'an empty text finds something';
  assert test.search(repeat('x', 5000)) ->> 'total' = '0', 'a very long text';
end $$;

\echo 'case: names that begin with the text come first'
do $$ declare a jsonb := test.search('reef'); begin
  assert test.ends(a -> 'sites') = array['0000000000b4', '0000000000a1'], format('reef: %s', test.ends(a -> 'sites'));
end $$;

\echo 'case: the places the front page names, as they are now, with their pictures'
do $$ declare a jsonb; shown jsonb := '[{"file": "kelpstone-1a2b3c4d.webp", "licence": "CC0"}]'; begin
  update public.dive_sites set pictures = shown where id = test.id('0000000000a1');
  a := test.look(array['0000000000a1', '0000000000b1']);
  assert a = jsonb_build_object('0000000000a1', jsonb_build_array('0000000000a1', shown), '0000000000b1', '["0000000000b1", []]'::jsonb), format('the two are %s', a);
  -- A merged one is its survivor, under the end that was asked, and both may be asked at once.
  a := test.look(array['0000000000f5', '0000000000a1', '0000000000a1']);
  assert a = jsonb_build_object('0000000000f5', jsonb_build_array('0000000000a1', shown), '0000000000a1', jsonb_build_array('0000000000a1', shown)), format('merged: %s', a);
  update public.dive_sites set pictures = '[]' where id = test.id('0000000000a1');
end $$;

\echo 'case: of a place that is not public the front page hears nothing'
do $$ declare e record; begin
  for e in select right(s.id::text, 12) as an_end from public.dive_sites as s
            where (s.approved_at is null or s.status <> 'active' or s.deleted_at is not null) and s.id <> test.id('0000000000f5') loop
    assert test.look(array[e.an_end]) = '{}', format('%s says %s', e.an_end, test.look(array[e.an_end]));
  end loop;
  assert test.look(array['nonsense', '', null, '0000000000ff']) = '{}' and test.look('{}') = '{}' and test.look(null) = '{}', 'an end nobody has';
end $$;

\echo 'case: a hundred ends are answered, and no more'
do $$ begin
  assert test.look(array_fill('0000000000ff'::text, array[99]) || '0000000000a1'::text) <> '{}', 'the hundredth';
  assert test.look(array_fill('0000000000ff'::text, array[100]) || '0000000000a1'::text) = '{}', 'the one after';
  assert test.look(array[array_fill('0000000000ff'::text, array[100]) || '0000000000a1'::text]) = '{}', 'the one after, in a list inside a list';
end $$;

\echo 'case: of two places with one end the older one answers the front page'
do $$ begin
  insert into public.dive_sites (id, name, status, approved_at, created_at, pictures) values
    ('18100000-0000-4000-9000-0000000000a1', 'Younger', 'active', now(), now() + interval '1 day', '[{"file": "younger.webp"}]');
  assert test.look(array['0000000000a1']) = '{"0000000000a1": ["0000000000a1", []]}', format('the two answer %s', test.look(array['0000000000a1']));
  delete from public.dive_sites where id = '18100000-0000-4000-9000-0000000000a1';
end $$;

\echo 'case: no answer says who made a place, or how it was approved'
do $$ declare everything text; word text; begin
  everything := concat(test.index(), test.places(), test.search('e'), test.look(array['0000000000a1', '0000000000f5']), test.site('0000000000a1'), test.site('0000000000f1'), test.site('0000000000f5'), test.centre('0000000001a1'));
  foreach word in array array['created_by', '00000000-0000-0000-0000-000000018101', 'approved', 'rejected', 'rejection', 'deleted_at', 'merged_into'] loop
    assert position(word in everything) = 0, format('an answer holds %s', word);
  end loop;
  foreach word in array array['hidden', 'deleted', 'pending', 'private', 'merged', 'lost', 'dropped', 'unapproved'] loop
    assert position(word in concat(test.index(), test.places(), test.search('kelp'), test.site('0000000000a1') -> 'near', test.centre('0000000001a1') -> 'near', test.centre('0000000001a1') -> 'goes', test.site('0000000000a1') -> 'centres')) = 0, format('a list holds the %s place', word);
  end loop;
end $$;

\echo 'case: a hundred rows at the most, and how many there are in all'
do $$ declare a jsonb; begin
  insert into public.dive_sites (id, name, status, approved_at)
    select test.id('00000001' || lpad(to_hex(g), 4, '0')), 'Many ' || lpad(g::text, 3, '0'), 'active', now() from generate_series(1, 90) as g;
  insert into public.dive_centers (id, name, status, approved_at)
    select test.id('00000002' || lpad(to_hex(g), 4, '0')), 'Many ' || lpad(g::text, 3, '0'), 'active', now() from generate_series(1, 30) as g;
  a := test.search('many');
  assert a ->> 'total' = '120' and jsonb_array_length(a -> 'sites') = 90 and jsonb_array_length(a -> 'centres') = 10,
    format('%s in all, %s sites, %s centres', a ->> 'total', jsonb_array_length(a -> 'sites'), jsonb_array_length(a -> 'centres'));
  assert a -> 'centres' -> 9 ->> 1 = 'Many 010', format('the last centre is %s', a -> 'centres' -> 9 ->> 1);
end $$;

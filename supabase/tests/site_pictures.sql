-- Server-side tests for #267 (file 18): a dive site's own pictures. One `\echo case: <name>` line before
-- each block; run.sh prints it, so the last one above a failure names the case. Every place and picture
-- here is made up. Run: supabase/tests/run.sh fresh supabase/tests/site_pictures.sql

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

create function test.s(n integer) returns uuid language sql immutable as $$
  select ('26700000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
-- A site's list as the names of its files, in the order it is stored.
create function test.files(n integer) returns text[] language sql as $$
  select coalesce(array_agg(e.value ->> 'file' order by e.ordinality), '{}')
    from public.dive_sites as s, jsonb_array_elements(s.pictures) with ordinality as e
   where s.id = test.s(n)
$$;
create function test.stamp(n integer) returns timestamptz language sql as $$
  select s.updated_at from public.dive_sites as s where s.id = test.s(n)
$$;
create function test.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
-- Every case starts from the same places: sites 1–4 are public, with an old stamp and no picture.
create function test.start() returns void language plpgsql as $$
begin
  delete from public.site_pictures;
  insert into public.dive_sites (id, name, status, approved_at, approved_via, updated_at)
    select test.s(n), 'Site ' || n, 'active', now(), 'import', '2026-01-01' from generate_series(1, 4) as n
    on conflict (id) do update set status = 'active', merged_into = null, deleted_at = null, pictures = '[]', updated_at = '2026-01-01';
end $$;
create function test.picture(p_site integer, p_file text, p_position integer default 1, p_off boolean default false, p_origin text default 'import')
  returns void language sql as $$
  insert into public.site_pictures (site_id, file, origin, position, width, height, top, preview, year, author, licence, licence_url, source, removed_at)
    values (test.s(p_site), p_file, p_origin, p_position, 1320, 1152, 370, 'UklGRg==', 1911, 'A. Photographer', 'CC BY 4.0',
            'https://creativecommons.org/licenses/by/4.0/', 'https://example.com/' || p_file, case when p_off then now() end)
$$;
create function test.refreshed(p_sites integer[]) returns uuid[] language sql as $$
  select coalesce(array_agg(r order by r), '{}') from public.refresh_site_pictures((select array_agg(test.s(n)) from unnest(p_sites) as n)) as r
$$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000026701', 'diver@example.com') on conflict do nothing;

\echo case: a site starts with no pictures
do $$ begin
  perform test.start();
  assert (select pictures from public.dive_sites where id = test.s(1)) = '[]'::jsonb, 'a new site has a picture';
end $$;

\echo case: the list holds what a page draws, in the order given, and only a changed site is stamped
do $$ begin
  perform test.start();
  perform test.picture(1, 'second.webp', 2); perform test.picture(1, 'first.webp', 1); perform test.picture(1, 'taken-off.webp', 1, true); perform test.picture(2, 'other.webp');
  assert test.refreshed('{1,3}') = array[test.s(1)], 'the refresh names other sites than the one that changed';
  assert test.files(1) = '{first.webp,second.webp}', format('the list is %s', test.files(1));
  assert (select pictures -> 0 from public.dive_sites where id = test.s(1)) =
    '{"file": "first.webp", "width": 1320, "height": 1152, "top": 370, "preview": "UklGRg==", "kind": "photo", "year": 1911,
      "author": "A. Photographer", "licence": "CC BY 4.0", "licence_url": "https://creativecommons.org/licenses/by/4.0/",
      "source": "https://example.com/first.webp"}'::jsonb, format('an element is %s', (select pictures -> 0 from public.dive_sites where id = test.s(1)));
  assert test.stamp(1) = now(), 'a changed site was not stamped, so no phone would pull it';
  assert test.files(2) = '{}', 'a site nobody asked about was refreshed';
  assert test.stamp(3) = '2026-01-01', 'a site without pictures was stamped';
end $$;

\echo case: a refresh that changes nothing stamps nothing, and the last picture gone is a change
do $$ begin
  perform test.start();
  perform test.picture(1, 'a.webp');
  perform test.refreshed('{1}');
  update public.dive_sites set updated_at = '2026-01-02' where id = test.s(1);
  assert test.refreshed('{1}') = '{}' and test.stamp(1) = '2026-01-02', 'a second refresh stamped the site';
  delete from public.site_pictures;
  assert test.refreshed('{1}') = array[test.s(1)] and test.files(1) = '{}', 'the last picture gone left the list';
end $$;

\echo case: five at most, the first five, and the next refresh changes nothing
do $$ begin
  perform test.start();
  perform test.picture(1, 'p' || n || '.webp', n) from generate_series(1, 7) as n;
  perform test.refreshed('{1}');
  assert test.files(1) = '{p1.webp,p2.webp,p3.webp,p4.webp,p5.webp}', format('the list is %s', test.files(1));
  assert test.refreshed('{1}') = '{}', 'a list that was cut is stamped again on every refresh';
end $$;

\echo case: a picture without a licence is refused
do $$ begin
  perform test.start();
  assert test.refusal(format('insert into public.site_pictures (site_id, file, origin, width, height) values (%L, ''x.webp'', ''import'', 1, 1)', test.s(1))) = '23502', 'it was stored';
end $$;

\echo case: an admin takes a picture off, puts it back, and is told when there is none
do $$ begin
  perform test.start();
  perform test.picture(1, 'a.webp'); perform test.picture(1, 'b.webp', 2);
  perform test.refreshed('{1}');
  update public.dive_sites set updated_at = '2026-01-02' where id = test.s(1);
  perform public.set_site_picture(test.s(1), 'a.webp', false);
  assert test.files(1) = '{b.webp}', format('the list is %s', test.files(1));
  assert test.stamp(1) = now(), 'the site was not stamped, so the picture stays on the phones';
  assert (select origin = 'import' and removed_at is not null from public.site_pictures where file = 'a.webp'), 'the row does not remember that it was taken off';
  perform public.set_site_picture(test.s(1), 'a.webp', true);
  assert test.files(1) = '{a.webp,b.webp}', 'the picture put back is not in the list';
  assert test.refusal(format('select public.set_site_picture(%L, ''none.webp'', false)', test.s(1))) = 'P0002', 'an unknown picture was not refused';
  assert test.refusal(format('select public.set_site_picture(%L, ''a.webp'', null)', test.s(1))) = '22023', 'neither on nor off was not refused';
end $$;

\echo case: a merge gives the survivor the pictures, its own first
do $$ begin
  perform test.start();
  perform test.picture(1, 'gone-1.webp', 1); perform test.picture(1, 'gone-2.webp', 2); perform test.picture(2, 'stays.webp', 3); perform test.picture(3, 'else.webp');
  perform test.refreshed('{1,2,3}');
  update public.dive_sites set updated_at = '2026-01-02';
  perform public.merge_place('site', test.s(1), test.s(2));
  assert test.files(2) = '{stays.webp,gone-1.webp,gone-2.webp}', format('the survivor shows %s', test.files(2));
  assert test.files(1) = '{}' and not exists (select 1 from public.site_pictures where site_id = test.s(1)), 'the merged site keeps a picture';
  assert test.stamp(1) = now() and test.stamp(2) = now(), 'a site of the merge was not stamped';
  assert test.stamp(3) = '2026-01-02', 'a site the merge does not touch was stamped';
end $$;

\echo case: a picture both have stays once, and one an admin took off either of them stays off
do $$ begin
  perform test.start();
  perform test.picture(1, 'both.webp'); perform test.picture(2, 'both.webp');
  perform test.picture(1, 'off-there.webp', 2, true); perform test.picture(2, 'off-there.webp', 2);
  perform test.picture(1, 'off-here.webp', 3); perform test.picture(2, 'off-here.webp', 3, true);
  perform public.merge_place('site', test.s(1), test.s(2));
  assert test.files(2) = '{both.webp}', format('the survivor shows %s', test.files(2));
  assert (select count(*) from public.site_pictures) = 3, 'a picture is there twice or gone';
end $$;

\echo case: a merge without pictures, and one of two centres, change no site's list
do $$ begin
  perform test.start();
  perform test.picture(3, 'else.webp');
  perform test.refreshed('{3}');
  insert into public.dive_centers (id, name, status, approved_at) select test.s(n), 'Centre ' || n, 'active', now() from generate_series(70, 71) as n;
  update public.dive_sites set updated_at = '2026-01-02';
  perform public.merge_place('centre', test.s(70), test.s(71));
  assert test.stamp(3) = '2026-01-02' and test.stamp(1) = '2026-01-02', 'a site was stamped for nothing';
  perform public.merge_place('site', test.s(1), test.s(2));
  assert test.files(2) = '{}' and test.stamp(3) = '2026-01-02', 'the merge reached a site it does not touch';
end $$;

\echo case: no client role reaches the pictures or their functions
do $$ declare who text; q text; begin
  perform test.start();
  perform test.picture(1, 'a.webp');
  insert into public.dive_sites (id, name, status, created_by) values (test.s(49), 'Theirs', 'private', '00000000-0000-0000-0000-000000026701');
  foreach who in array array['guest', 'diver'] loop
    foreach q in array array[
      'select * from public.site_pictures',
      format('insert into public.site_pictures (site_id, file, origin, width, height, licence) values (%L, ''x.webp'', ''person'', 1, 1, ''CC0'')', test.s(1)),
      format('update public.dive_sites set pictures = ''[]'' where id = %L', test.s(49)),
      format('select public.refresh_site_pictures(array[%L]::uuid[])', test.s(1)),
      format('select public.set_site_picture(%L, ''a.webp'', false)', test.s(1)),
      format('select public.move_site_pictures(%L, %L)', test.s(1), test.s(2))
    ] loop
      if who = 'guest' then perform test.as_guest(); else perform test.as_user('00000000-0000-0000-0000-000000026701'); end if;
      assert test.refusal(q) = '42501', format('a %s may run: %s', who, q);
      perform test.as_owner();
    end loop;
  end loop;
end $$;

\echo case: both pulls and the website's page bring the list, and a push cannot change it
do $$ declare r jsonb; begin
  perform test.start();
  perform test.picture(1, 'a.webp');
  perform test.refreshed('{1}');
  perform test.as_guest();
  r := public.pull_catalogue(null);
  assert jsonb_path_query_first(r, '$.changes.dive_sites[*] ? (@.id == $id)', jsonb_build_object('id', test.s(1))) #>> '{pictures,0,file}' = 'a.webp', 'a guest''s download has no picture';
  r := public.website_site(right(test.s(1)::text, 12));
  perform test.as_owner();
  assert r #>> '{site,pictures,0,file}' = 'a.webp', format('the website''s page is told %s', r -> 'site');

  insert into public.dive_sites (id, name, status, created_by) values (test.s(50), 'Mine', 'private', '00000000-0000-0000-0000-000000026701');
  perform test.as_user('00000000-0000-0000-0000-000000026701');
  r := public.pull_changes(null);
  assert jsonb_path_query_first(r, '$.changes.dive_sites[*] ? (@.id == $id)', jsonb_build_object('id', test.s(1))) #>> '{pictures,0,file}' = 'a.webp', 'a diver''s pull has no picture';
  r := public.push_changes(jsonb_build_object('dive_sites', jsonb_build_array(jsonb_build_object(
         'id', test.s(50), 'name', 'Mine, renamed', 'status', 'private', 'pictures', '[{"file": "theirs.webp"}]'::jsonb))));
  perform test.as_owner();
  assert (select name from public.dive_sites where id = test.s(50)) = 'Mine, renamed', 'the push did not arrive';
  assert (select pictures from public.dive_sites where id = test.s(50)) = '[]'::jsonb, 'a phone wrote the list';
  assert r #> '{changes,dive_sites,0,pictures}' = '[]'::jsonb, format('the answer carries %s', r);
end $$;

\echo case: erasing a place that was never public takes its pictures
do $$ begin
  perform test.start();
  insert into public.dive_sites (id, name, status) values (test.s(60), 'Never public', 'pending');
  perform test.picture(60, 'a.webp', 1, false, 'person');
  perform test.refreshed('{60}');
  perform public.erase_place('site', test.s(60));
  assert not exists (select 1 from public.site_pictures) and test.files(60) = '{}', 'an erased site keeps a picture';
end $$;


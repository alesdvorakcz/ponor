-- Server-side tests for #196 (file 17): the sites a dive centre goes to. One `\echo case: <name>`
-- line before each block; run.sh prints it, so the last one above a failure names the case. Every
-- place here is made up. Run: supabase/tests/run.sh fresh supabase/tests/center_sites.sql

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

-- Ids that read as what they are: a site is `s` and a number, a centre `c` and a number.
create function test.s(n integer) returns uuid language sql immutable as $$
  select ('19600000-0000-4000-8000-5' || lpad(n::text, 11, '0'))::uuid
$$;
create function test.c(n integer) returns uuid language sql immutable as $$
  select ('19600000-0000-4000-8000-c' || lpad(n::text, 11, '0'))::uuid
$$;
-- A centre's list as the numbers of its sites, in the order it is stored.
create function test.list(p_center uuid) returns integer[] language sql as $$
  select coalesce(array_agg(right(e.value, 11)::integer order by e.ordinality), '{}')
    from public.dive_centers as c, jsonb_array_elements_text(c.site_ids) with ordinality as e
   where c.id = p_center
$$;
create function test.stamp(p_center uuid) returns timestamptz language sql as $$
  select c.updated_at from public.dive_centers as c where c.id = p_center
$$;
-- The SQLSTATE a statement is refused with, null when it is not.
create function test.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
-- Every case starts from the same places: sites 1–6 and centres 1–3 are public, with an old stamp.
create function test.start() returns void language plpgsql as $$
begin
  delete from public.center_site_links;
  insert into public.dive_sites (id, name, status, approved_at, approved_via, updated_at)
    select test.s(n), 'Site ' || n, 'active', now(), 'import', '2026-01-01' from generate_series(1, 6) as n
    on conflict (id) do update set status = 'active', merged_into = null, deleted_at = null, updated_at = '2026-01-01';
  insert into public.dive_centers (id, name, status, approved_at, approved_via, updated_at)
    select test.c(n), 'Centre ' || n, 'active', now(), 'import', '2026-01-01' from generate_series(1, 3) as n
    on conflict (id) do update set status = 'active', merged_into = null, deleted_at = null, site_ids = '[]', updated_at = '2026-01-01';
end $$;
create function test.link(p_center integer, p_site integer, p_origin text default 'research', p_off boolean default false)
  returns void language sql as $$
  insert into public.center_site_links (center_id, site_id, origin, removed_at, evidence)
    values (test.c(p_center), test.s(p_site), p_origin, case when p_off then now() end,
            case when p_origin = 'research' then jsonb_build_object('name', 'Site ' || p_site) else '{}'::jsonb end)
$$;
create function test.refreshed(p_centers uuid[]) returns uuid[] language sql as $$
  select coalesce(array_agg(r order by r), '{}') from public.refresh_center_sites(p_centers) as r
$$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000019601', 'diver@example.com') on conflict do nothing;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000019602', 'admin@example.com') on conflict do nothing;
insert into public.admins (user_id) values ('00000000-0000-0000-0000-000000019602') on conflict do nothing;

\echo case: a centre starts with no sites
do $$ begin
  perform test.start();
  assert (select site_ids from public.dive_centers where id = test.c(1)) = '[]'::jsonb, 'a new centre has a list';
end $$;

\echo case: the list is the ids of the live links, in id order
do $$ begin
  perform test.start();
  perform test.link(1, 3); perform test.link(1, 1); perform test.link(1, 2, 'person', true); perform test.link(2, 4);
  assert test.refreshed(array[test.c(1), test.c(3)]) = array[test.c(1)], 'the refresh names other centres than the one that changed';
  assert test.list(test.c(1)) = '{1,3}', format('the list is %s', test.list(test.c(1)));
  assert test.stamp(test.c(1)) = now(), 'a changed centre was not stamped, so no phone would pull it';
  assert test.list(test.c(2)) = '{}', 'a centre nobody asked about was refreshed';
  assert test.stamp(test.c(3)) = '2026-01-01', 'a centre without links was stamped';
end $$;

\echo case: a refresh that changes nothing stamps nothing
do $$ begin
  perform test.start();
  perform test.link(1, 1);
  perform test.refreshed(array[test.c(1)]);
  update public.dive_centers set updated_at = '2026-01-02' where id = test.c(1);
  assert test.refreshed(array[test.c(1)]) = '{}', 'a second refresh says it changed the centre';
  assert test.stamp(test.c(1)) = '2026-01-02', 'a second refresh stamped the centre';
  delete from public.center_site_links;
  assert test.refreshed(array[test.c(1)]) = array[test.c(1)], 'the last link gone is no change';
  assert test.list(test.c(1)) = '{}', 'the last link gone left the list';
end $$;

\echo case: more than 200 links make a list of 200, and the next refresh changes nothing
do $$ begin
  perform test.start();
  insert into public.dive_sites (id, name, status, approved_at) select test.s(n), 'Many ' || n, 'active', now() from generate_series(1001, 1201) as n;
  insert into public.center_site_links (center_id, site_id, origin) select test.c(1), test.s(n), 'research' from generate_series(1001, 1201) as n;
  perform test.refreshed(array[test.c(1)]);
  assert cardinality(test.list(test.c(1))) = 200, format('the list holds %s', cardinality(test.list(test.c(1))));
  assert (test.list(test.c(1)))[200] = 1200, 'the list is not the first 200 in id order';
  assert test.refreshed(array[test.c(1)]) = '{}', 'a list that was cut is stamped again on every refresh';
end $$;

\echo case: the cap holds whoever writes the column
do $$ begin
  perform test.start();
  update public.dive_centers set site_ids = (select jsonb_agg(test.s(n)) from generate_series(1, 250) as n) where id = test.c(1);
  assert (select jsonb_array_length(site_ids) from public.dive_centers where id = test.c(1)) = 200, 'the trigger cut nothing';
  update public.dive_centers set site_ids = '{"a": 1}' where id = test.c(1);
  assert (select site_ids from public.dive_centers where id = test.c(1)) = '[]'::jsonb, 'something that is no list was stored';
end $$;

\echo case: a person adds a link, takes it off and adds it again
do $$ begin
  perform test.start();
  perform public.set_center_site(test.c(1), test.s(2), true);
  assert test.list(test.c(1)) = '{2}', 'the added site is not in the list';
  assert test.stamp(test.c(1)) = now(), 'the centre was not stamped';
  assert (select origin = 'person' and removed_at is null and evidence = '{}'::jsonb from public.center_site_links), 'the row is not a person''s';
  perform public.set_center_site(test.c(1), test.s(2), false);
  assert test.list(test.c(1)) = '{}', 'the site taken off is still in the list';
  assert (select origin = 'person' and removed_at is not null from public.center_site_links), 'the row does not remember that it was taken off';
  perform public.set_center_site(test.c(1), test.s(2), true);
  assert test.list(test.c(1)) = '{2}', 'the site added again is not in the list';
end $$;

\echo case: a person's word goes over research's
do $$ begin
  perform test.start();
  perform test.link(1, 1); perform test.link(1, 2);
  perform test.refreshed(array[test.c(1)]);
  perform public.set_center_site(test.c(1), test.s(1), false);
  assert test.list(test.c(1)) = '{2}', 'research''s link is still in the list';
  assert (select origin = 'person' and removed_at is not null from public.center_site_links where site_id = test.s(1)), 'the row is still research''s';
  perform public.set_center_site(test.c(1), test.s(2), true);
  assert (select origin from public.center_site_links where site_id = test.s(2)) = 'person', 'a link a person confirmed is still research''s to take off';
end $$;

\echo case: only two public places can be linked
do $$ declare state text; begin
  perform test.start();
  assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(99), test.s(1))) = 'P0002', 'an unknown centre was not refused';
  assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(1), test.s(99))) = 'P0002', 'an unknown site was not refused';
  assert test.refusal(format('select public.set_center_site(%L, null, true)', test.c(1))) = 'P0002', 'no site was not refused';
  assert test.refusal(format('select public.set_center_site(%L, %L, null)', test.c(1), test.s(1))) = '22023', 'neither on nor off was not refused';
  foreach state in array array['hidden', 'merged', 'pending', 'private'] loop
    update public.dive_sites set status = state where id = test.s(1);
    assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(1), test.s(1))) = '55000', format('a %s site was not refused', state);
    update public.dive_centers set status = state where id = test.c(2);
    assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(2), test.s(2))) = '55000', format('a %s centre was not refused', state);
  end loop;
  update public.dive_sites set deleted_at = now() where id = test.s(3);
  assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(1), test.s(3))) = '55000', 'a deleted site was not refused';
  update public.dive_sites set approved_at = null where id = test.s(4);
  assert test.refusal(format('select public.set_center_site(%L, %L, true)', test.c(1), test.s(4))) = '55000', 'a site never public was not refused';
  update public.dive_sites set approved_at = now() where id = test.s(4);
  assert not exists (select 1 from public.center_site_links), 'a refused link was stored';
end $$;

\echo case: a merge of two sites moves the links to the survivor
do $$ begin
  perform test.start();
  -- Centre 1 goes to both, centre 2 to the merged one alone, centre 3 to neither.
  perform test.link(1, 1); perform test.link(1, 2); perform test.link(2, 1); perform test.link(3, 5);
  perform test.refreshed(array[test.c(1), test.c(2), test.c(3)]);
  update public.dive_centers set updated_at = '2026-01-02';
  perform public.merge_place('site', test.s(1), test.s(2));
  assert test.list(test.c(1)) = '{2}', format('the centre of both lists %s', test.list(test.c(1)));
  assert test.list(test.c(2)) = '{2}', format('the centre of the merged one lists %s', test.list(test.c(2)));
  assert test.stamp(test.c(2)) = now(), 'a centre whose list changed was not stamped';
  assert test.stamp(test.c(3)) = '2026-01-02', 'a centre the merge does not touch was stamped';
  assert not exists (select 1 from public.center_site_links where site_id = test.s(1)), 'a link still points at the merged site';
  assert (select evidence ->> 'name' from public.center_site_links where center_id = test.c(2)) = 'Site 1', 'the evidence did not move with the link';
end $$;

\echo case: in a merge a person's word beats research's, and the survivor's row stays between two persons'
do $$ begin
  perform test.start();
  -- Taken off by a person at the merged site, research's at the survivor.
  perform test.link(1, 1, 'person', true); perform test.link(1, 2);
  -- Research's at the merged site, taken off by a person at the survivor.
  perform test.link(2, 1); perform test.link(2, 2, 'person', true);
  -- Two persons': on at the merged one, off at the survivor.
  perform test.link(3, 1, 'person'); perform test.link(3, 2, 'person', true);
  perform public.merge_place('site', test.s(1), test.s(2));
  assert test.list(test.c(1)) = '{}' and (select origin = 'person' and removed_at is not null from public.center_site_links where center_id = test.c(1)),
    'research''s link outlived a person''s word';
  assert test.list(test.c(2)) = '{}' and (select origin = 'person' and removed_at is not null from public.center_site_links where center_id = test.c(2)),
    'the merged site''s link went over a person''s word';
  assert test.list(test.c(3)) = '{}', 'the merged site''s row went over the survivor''s';
  assert (select count(*) from public.center_site_links) = 3, 'a pair is there twice or gone';
end $$;

\echo case: a merge of two centres gives the survivor both lists
do $$ begin
  perform test.start();
  perform test.link(1, 1); perform test.link(1, 2); perform test.link(1, 3, 'person', true);
  perform test.link(2, 2); perform test.link(2, 3); perform test.link(2, 4);
  perform test.refreshed(array[test.c(1), test.c(2)]);
  update public.dive_centers set updated_at = '2026-01-02';
  perform public.merge_place('centre', test.c(1), test.c(2));
  assert test.list(test.c(2)) = '{1,2,4}', format('the survivor lists %s', test.list(test.c(2)));
  assert test.list(test.c(1)) = '{}', 'the merged centre keeps a list';
  assert test.stamp(test.c(2)) = now() and test.stamp(test.c(1)) = now(), 'a centre of the merge was not stamped';
  assert not exists (select 1 from public.center_site_links where center_id = test.c(1)), 'a link still belongs to the merged centre';
end $$;

\echo case: a merge without links changes no list
do $$ begin
  perform test.start();
  perform test.link(3, 5);
  perform test.refreshed(array[test.c(3)]);
  update public.dive_centers set updated_at = '2026-01-02';
  perform public.merge_place('site', test.s(1), test.s(2));
  assert (select count(*) from public.dive_centers where updated_at <> '2026-01-02') = 0, 'a centre was stamped for nothing';
end $$;

\echo case: hiding or deleting a site changes no centre
do $$ begin
  perform test.start();
  perform test.link(1, 1); perform test.link(1, 2);
  perform test.refreshed(array[test.c(1)]);
  update public.dive_sites set status = 'hidden' where id = test.s(1);
  update public.dive_sites set deleted_at = now() where id = test.s(2);
  assert test.refreshed(array[test.c(1)]) = '{}', 'a hidden or deleted site left the list';
  assert test.list(test.c(1)) = '{1,2}', 'the reader, not the list, skips such a site';
end $$;

\echo case: no client role reaches the links or their functions
do $$ declare who text; q text; begin
  perform test.start();
  perform test.link(1, 1);
  foreach who in array array['guest', 'diver'] loop
    foreach q in array array[
      'select * from public.center_site_links',
      format('insert into public.center_site_links (center_id, site_id, origin) values (%L, %L, ''person'')', test.c(1), test.s(2)),
      format('update public.dive_centers set site_ids = ''[]'' where id = %L', test.c(1)),
      format('select public.refresh_center_sites(array[%L]::uuid[])', test.c(1)),
      format('select public.set_center_site(%L, %L, true)', test.c(1), test.s(2)),
      format('select public.move_center_site_links(''site'', %L, %L)', test.s(1), test.s(2))
    ] loop
      if who = 'guest' then perform test.as_guest(); else perform test.as_user('00000000-0000-0000-0000-000000019601'); end if;
      assert test.refusal(q) = '42501', format('a %s may run: %s', who, q);
      perform test.as_owner();
    end loop;
  end loop;
end $$;

\echo case: both pulls bring the list, and a push cannot change it
do $$ declare r jsonb; begin
  perform test.start();
  perform test.link(1, 1); perform test.link(1, 3);
  perform test.refreshed(array[test.c(1)]);
  perform test.as_guest();
  r := public.pull_catalogue(null);
  perform test.as_owner();
  assert jsonb_path_query_first(r, '$.changes.dive_centers[*] ? (@.id == $id)', jsonb_build_object('id', test.c(1))) -> 'site_ids'
    = jsonb_build_array(test.s(1), test.s(3)), 'a guest''s download has no list';

  insert into public.dive_centers (id, name, status, created_by, site_ids)
    values (test.c(50), 'Mine', 'private', '00000000-0000-0000-0000-000000019601', '[]') on conflict do nothing;
  perform test.as_user('00000000-0000-0000-0000-000000019601');
  r := public.pull_changes(null);
  assert jsonb_path_query_first(r, '$.changes.dive_centers[*] ? (@.id == $id)', jsonb_build_object('id', test.c(1))) -> 'site_ids'
    = jsonb_build_array(test.s(1), test.s(3)), 'a diver''s pull has no list';
  r := public.push_changes(jsonb_build_object('dive_centers', jsonb_build_array(jsonb_build_object(
         'id', test.c(50), 'name', 'Mine, renamed', 'status', 'private', 'site_ids', jsonb_build_array(test.s(6))))));
  perform test.as_owner();
  assert (select name from public.dive_centers where id = test.c(50)) = 'Mine, renamed', 'the push did not arrive';
  assert (select site_ids from public.dive_centers where id = test.c(50)) = '[]'::jsonb, 'a phone wrote the list';
  assert r #> '{changes,dive_centers,0,site_ids}' = '[]'::jsonb, format('the answer carries %s', r);
end $$;

\echo case: erasing a place that was never public takes a link somebody made by hand
do $$ begin
  perform test.start();
  insert into public.dive_sites (id, name, status) values (test.s(60), 'Never public', 'pending');
  insert into public.dive_centers (id, name, status) values (test.c(60), 'Never public', 'pending');
  insert into public.center_site_links (center_id, site_id, origin) values (test.c(1), test.s(60), 'person'), (test.c(60), test.s(1), 'person');
  update public.dive_centers set site_ids = jsonb_build_array(test.s(1)) where id = test.c(60);
  perform public.erase_place('site', test.s(60));
  perform public.erase_place('centre', test.c(60));
  assert not exists (select 1 from public.center_site_links), 'a link of an erased place is still there';
  assert test.list(test.c(60)) = '{}', 'an erased centre keeps its list';
end $$;

\echo case: two merges in a row, and a merge through the admin area, leave one link to the last survivor
do $$ begin
  perform test.start();
  perform test.link(1, 1); perform test.link(1, 3); perform test.link(2, 2);
  perform public.merge_place('site', test.s(2), test.s(1));
  -- Site 2 is merged into 1, so the admin's door moves it on first (file 13).
  perform test.as_user('00000000-0000-0000-0000-000000019602');
  perform public.admin_merge_place('site', test.s(1), test.s(3));
  perform test.as_owner();
  assert test.list(test.c(1)) = '{3}' and test.list(test.c(2)) = '{3}', format('the lists are %s and %s', test.list(test.c(1)), test.list(test.c(2)));
  assert test.refreshed(array[test.c(1), test.c(2)]) = '{}', 'the merges left a list that a refresh changes';
end $$;

-- Two sessions at once, through dblink over the container's own socket. The first holds its transaction
-- open, the second waits for the centre's row; what it then writes must include what the first committed.
create extension if not exists dblink with schema test;
create function test.at_once(p_first text, p_second text) returns void language plpgsql as $$
declare tries integer := 0; begin
  perform test.dblink_connect('one', 'dbname=' || current_database() || ' user=postgres');
  perform test.dblink_connect('two', 'dbname=' || current_database() || ' user=postgres application_name=center_sites_two');
  perform test.dblink_exec('one', 'begin');
  perform * from test.dblink('one', p_first) as t(answer text);
  perform test.dblink_send_query('two', p_second);
  while not exists (select 1 from pg_stat_activity where application_name = 'center_sites_two' and wait_event_type = 'Lock') loop
    tries := tries + 1;
    assert tries < 200, 'the second session never waited for the first, so this case proves nothing';
    perform pg_sleep(0.02);
    perform pg_stat_clear_snapshot();
  end loop;
  perform test.dblink_exec('one', 'commit');
  perform * from test.dblink_get_result('two') as t(answer text);
  perform test.dblink_disconnect('one');
  perform test.dblink_disconnect('two');
end $$;

\echo case: two people add a site to one centre at the same time, and both are in the list
select test.start();
select test.at_once(format('select public.set_center_site(%L, %L, true)::text', test.c(1), test.s(1)),
                    format('select public.set_center_site(%L, %L, true)::text', test.c(1), test.s(2)));
do $$ begin
  assert test.list(test.c(1)) = '{1,2}', format('the list is %s', test.list(test.c(1)));
end $$;

\echo case: two merges at the same time leave no merged site in the list of a centre that goes to both
select test.start();
select test.link(1, 1), test.link(1, 3);
select test.refreshed(array[test.c(1)]);
select test.at_once(format('select public.merge_place(''site'', %L, %L)::text', test.s(1), test.s(2)),
                    format('select public.merge_place(''site'', %L, %L)::text', test.s(3), test.s(4)));
do $$ begin
  assert test.list(test.c(1)) = '{2,4}', format('the list is %s', test.list(test.c(1)));
end $$;

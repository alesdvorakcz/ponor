-- run.sh upgrade, after *Applying #54*: what became of each place seed_upgrade.sql wrote, and that the
-- upgraded project answers as a fresh one does for them. One `\echo case:` line per block, as in
-- review.sql. 105 and 205 are the two the run took off the list.

\echo case: every place that was public before #54 is public, approved as existing, and keeps its stamp
do $$ declare r record; begin
  for r in
    select 'site' as kind, id, status, approved_at, approved_via, created_at, updated_at from public.dive_sites
     where id in ('5e540000-0000-0000-0000-000000000101', '5e540000-0000-0000-0000-000000000102', '5e540000-0000-0000-0000-000000000103',
                  '5e540000-0000-0000-0000-000000000104', '5e540000-0000-0000-0000-000000000107', '5e540000-0000-0000-0000-000000000108')
    union all
    select 'centre', id, status, approved_at, approved_via, created_at, updated_at from public.dive_centers
     where id in ('5e540000-0000-0000-0000-000000000201', '5e540000-0000-0000-0000-000000000202', '5e540000-0000-0000-0000-000000000204')
  loop
    assert r.approved_at = r.created_at and r.approved_via = 'existing',
      format('%s %s (%s) reads approved_at %s, approved_via %s', r.kind, r.id, r.status, r.approved_at, r.approved_via);
    -- No phone holds approved_at or approved_via, and every phone could read the place already, so
    -- an approval is not stamped: a stamp would send the whole catalogue to every phone again.
    assert r.updated_at = '2026-11-01', format('%s %s was stamped %s by its approval', r.kind, r.id, r.updated_at);
  end loop;
  assert (select count(*) from public.dive_sites where id::text like '5e540000-%' and approved_at is not null) = 6, 'not six sites approved';
  assert (select count(*) from public.dive_centers where id::text like '5e540000-%' and approved_at is not null) = 3, 'not three centres approved';
  assert (select status from public.dive_sites where id = '5e540000-0000-0000-0000-000000000102') = 'merged'
     and (select status from public.dive_sites where id = '5e540000-0000-0000-0000-000000000103') = 'hidden'
     and (select status from public.dive_sites where id = '5e540000-0000-0000-0000-000000000107') = 'active'
     and (select status from public.dive_centers where id = '5e540000-0000-0000-0000-000000000204') = 'merged',
    'an approval changed a status';
end $$;

\echo case: a place taken off the list waits in review, and one without a position is its creator's
do $$ begin
  assert (select status = 'pending' and approved_at is null and approved_via is null and updated_at > '2026-12-01'
            from public.dive_sites where id = '5e540000-0000-0000-0000-000000000105'), 'the site taken off the list is not in review';
  assert (select status = 'pending' and approved_at is null and updated_at > '2026-12-01'
            from public.dive_centers where id = '5e540000-0000-0000-0000-000000000205'), 'the centre taken off the list is not in review';
  assert (select status = 'private' and approved_at is null and updated_at > '2026-12-01'
            from public.dive_sites where id = '5e540000-0000-0000-0000-000000000106'), 'the site without a position is not private';
  assert (select status = 'private' and approved_at is null and updated_at > '2026-12-01'
            from public.dive_centers where id = '5e540000-0000-0000-0000-000000000203'), 'the centre without a position is not private';
  assert (select count(*) from public.review_queue where item = 'place'
           and place_id in ('5e540000-0000-0000-0000-000000000105', '5e540000-0000-0000-0000-000000000205')) = 2,
    'the two places taken off the list are not in the queue';
  assert not exists (select 1 from public.dive_sites where status = 'active' and approved_at is null)
     and not exists (select 1 from public.dive_centers where status = 'active' and approved_at is null),
    'an active place is left without approved_at';
end $$;

\echo case: the suggestion from before #54 is still open, with no origin
do $$ begin
  assert (select status = 'open' and origin is null from public.site_edits where id = '5e540000-0000-0000-0000-000000000301'),
    'the old suggestion changed';
end $$;

\echo case: another diver and a guest see the public places, and not the two in review or the two private ones
select set_config('request.jwt.claim.sub', '5e540000-0000-0000-0000-0000000000d2', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.dive_sites where id::text like '5e540000-%') = 6, 'another diver does not see the six public sites alone';
  assert (select count(*) from public.dive_centers where id::text like '5e540000-%') = 3, 'another diver does not see the three public centres alone';
  assert public.site_details('5e540000-0000-0000-0000-000000000104') is not null, 'another diver cannot read the research of a public site';
  assert public.site_details('5e540000-0000-0000-0000-000000000105') is null, 'another diver reads the research of a site in review';
  assert (select count(*) from jsonb_array_elements(public.pull_changes() #> '{changes,dive_sites}') as e
           where e ->> 'id' like '5e540000-%') = 6, 'another diver''s pull does not bring the six public sites alone';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ begin
  assert (select count(*) from public.dive_sites where id::text like '5e540000-%') = 6, 'a guest does not see the six public sites alone';
  assert (select count(*) from jsonb_array_elements(public.pull_catalogue() #> '{changes,dive_centers}') as e
           where e ->> 'id' like '5e540000-%') = 3, 'a guest''s download does not bring the three public centres alone';
end $$;
reset role;

\echo case: the creator sees all of theirs, edits the one in review, and a push of a public one files a suggestion
select set_config('request.jwt.claim.sub', '5e540000-0000-0000-0000-0000000000d1', false);
set role authenticated;
do $$ declare answer jsonb; begin
  assert (select count(*) from public.dive_sites where created_by = auth.uid()) = 6, 'the creator does not see their six sites';
  assert public.site_details('5e540000-0000-0000-0000-000000000105') is not null, 'the creator cannot read the research of their site in review';
  answer := public.push_changes(jsonb_build_object('dive_sites', jsonb_build_array(
    jsonb_build_object('id', '5e540000-0000-0000-0000-000000000104', 'name', 'Upgrade Kept Site North', 'status', 'active'),
    jsonb_build_object('id', '5e540000-0000-0000-0000-000000000105', 'name', 'Upgrade Taken Off Site South', 'status', 'pending'))));
  assert jsonb_array_length(answer #> '{changes,dive_sites}') = 2, 'the push did not answer both sites';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert (select name = 'Upgrade Kept Site' and approved_via = 'existing' from public.dive_sites where id = '5e540000-0000-0000-0000-000000000104'),
    'a push changed a public place';
  assert (select fields = '{"name": "Upgrade Kept Site North"}'::jsonb from public.site_edits
           where site_id = '5e540000-0000-0000-0000-000000000104' and origin = 'late edit'), 'the edit of a public place was not filed as a late edit';
  assert (select name = 'Upgrade Taken Off Site South' and status = 'pending' from public.dive_sites where id = '5e540000-0000-0000-0000-000000000105'),
    'the creator''s edit of their place in review did not land';
end $$;

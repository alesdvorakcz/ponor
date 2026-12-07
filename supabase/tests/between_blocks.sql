-- run.sh upgrade, right after *Applying #54*'s block 3: file 10's trigger is in, the push is still
-- origin/main's. What an old build's push does in that window, rolled back so the paste goes on from
-- the seeded places: a live place never becomes public unapproved, so block 4's list cannot grow.
\echo case: between blocks 3 and 4, an old build's push makes no live place public
begin;
select set_config('request.jwt.claim.sub', '5e540000-0000-0000-0000-0000000000d1', false);
set role authenticated;
select public.push_changes(jsonb_build_object('dive_sites', jsonb_build_array(
  jsonb_build_object('id', '5e540000-0000-0000-0000-000000000104', 'name', 'Upgrade Kept Site, edited', 'status', 'active',
                     'latitude', 60.02, 'longitude', 25.0),
  jsonb_build_object('id', '5e540000-0000-0000-0000-000000000109', 'name', 'Upgrade New Site', 'status', 'active',
                     'latitude', 60.06, 'longitude', 25.0),
  jsonb_build_object('id', '5e540000-0000-0000-0000-000000000110', 'name', 'Upgrade New Unplaced Site', 'status', 'active'))));
select public.push_changes(jsonb_build_object('dive_sites', jsonb_build_array(
  jsonb_build_object('id', '5e540000-0000-0000-0000-000000000106', 'deleted_at', '2026-12-06T00:00:00Z'))));
reset role;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert (select status = 'pending' and approved_at is null from public.dive_sites where id = '5e540000-0000-0000-0000-000000000104'),
    'an old build''s edit of its own existing site did not send it to review';
  assert (select status = 'pending' and approved_at is null from public.dive_sites where id = '5e540000-0000-0000-0000-000000000109'),
    'an old build''s new site did not go to review';
  assert (select status = 'private' from public.dive_sites where id = '5e540000-0000-0000-0000-000000000110'),
    'an old build''s new site without a position is not its own';
  assert (select status = 'active' and approved_at is null and deleted_at is not null
            from public.dive_sites where id = '5e540000-0000-0000-0000-000000000106'),
    'an old build''s deletion of its own site did not keep the status for block 4 to approve';
  assert not exists (select 1 from public.dive_sites where status = 'active' and approved_at is null and deleted_at is null
                       and updated_at > '2026-12-01'),
    'a push made a live place active without approving it';
end $$;
rollback;

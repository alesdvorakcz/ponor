-- run.sh upgrade appends this to *Applying #54*'s block 5 with its guard taken out, before block 4,
-- inside one transaction it then rolls back: what the guard is there to prevent. The new policies
-- over places nobody has approved yet hide every one of them from everyone but its creator.
select set_config('request.jwt.claim.sub', '5e540000-0000-0000-0000-0000000000d2', false);
set role authenticated;
do $$ begin
  assert (select count(*) from public.dive_sites where id::text like '5e540000-%') = 0, 'another diver still reads a seeded site';
  assert public.site_details('5e540000-0000-0000-0000-000000000104') is null, 'another diver still reads research';
  assert jsonb_array_length(public.search_sites('Upgrade')) = 0, 'another diver''s search still finds a seeded site';
  assert (select count(*) from jsonb_array_elements(public.pull_changes() #> '{changes,dive_sites}') as e
           where e ->> 'id' like '5e540000-%') = 0, 'another diver''s first download still brings a seeded site';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ begin
  assert (select count(*) from jsonb_array_elements(public.pull_catalogue() #> '{changes,dive_sites}') as e
           where e ->> 'id' like '5e540000-%') = 0, 'a guest''s first download still brings a seeded site';
end $$;
reset role;

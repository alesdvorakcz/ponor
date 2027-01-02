-- Server-side tests for #60: who may call each function in `public`, with Supabase's default
-- privileges live (shim.sql grants both client roles EXECUTE on every new function there, as the
-- project does). One `\echo case: <name>` line before each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/function_grants.sql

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

-- What a guest may call (§5: #28's catalogue reads and their helpers, #91's site_details, #14's
-- question whether a mail can still go today, what the public website asks, #181, and the three reads of
-- reviews, #43), and what only a signed-in diver may. Every other function in `public` is no client's.
create function test.guest_calls() returns text[] language sql as $$
  select array['alt_name_similarity', 'alt_names_fold', 'best_alt_name', 'diver_reviews', 'folded_names', 'iso_z',
               'mail_limit_reached', 'name_fold', 'name_match_floor', 'place_reviews', 'pull_catalogue', 'review_list', 'search_centers', 'search_sites',
               'similar_sites', 'site_details', 'sync_row', 'sync_site',
               'website_centre', 'website_index', 'website_look', 'website_places', 'website_search', 'website_site']
$$;
create function test.diver_calls() returns text[] language sql as $$
  select array['block_diver', 'cap_text_set', 'caller_is_admin', 'caller_is_trusted', 'delete_account', 'delete_center_review',
               'delete_my_center_reviews', 'file_late_edit',
               'move_late_versions', 'my_blocks', 'my_reviews', 'my_standing', 'place_value_equal', 'pull_changes',
               'push_changes', 'report_place', 'save_center_review', 'save_review_update', 'set_name', 'set_sharing', 'set_username', 'start_over', 'suggest_center_edit', 'suggest_site_edit',
               'suggestible_fields', 'sync_hidden_place_ids', 'sync_json_array', 'sync_reject_unknown_keys', 'unblock_diver', 'username_fold',
               'version_home']
$$;

-- What only the admin may call (#56): each `admin_*` function, guarded by `require_admin` in its body.
-- Granted to `authenticated` like a diver's; later tasks append their names here.
create function test.admin_calls() returns text[] language sql as $$
  select array['admin_apply_place_edit', 'admin_approve_place', 'admin_close_report', 'admin_edit_place',
               'admin_hide_place', 'admin_merge_place', 'admin_reinstate_diver', 'admin_reject_place',
               'admin_reject_place_edit', 'admin_suspend_diver', 'admin_unhide_place',
               'admin_close_review_note', 'admin_set_trust', 'admin_set_diver_note', 'admin_set_trusted_after',
               'admin_mark_research', 'admin_unmark_research',
               'admin_queue', 'admin_research_notes', 'admin_place', 'admin_search_places', 'admin_divers', 'admin_diver',
               'admin_keep_name', 'admin_remove_name', 'admin_new_username',
               'admin_review', 'admin_hide_review', 'admin_show_review', 'admin_dismiss_review']
$$;

\echo case: the shim reproduces the leak: a revoke from public leaves anon EXECUTE
do $$ begin
  create function public.t_probe() returns int language sql as 'select 1';
  assert has_function_privilege('anon', 'public.t_probe()', 'execute'), 'anon has no default EXECUTE on a new function';
  revoke all on function public.t_probe() from public;
  assert has_function_privilege('anon', 'public.t_probe()', 'execute'), 'a revoke from public took anon''s EXECUTE: the shim is not Supabase';
  assert has_function_privilege('authenticated', 'public.t_probe()', 'execute'), 'a revoke from public took authenticated''s EXECUTE';
  drop function public.t_probe();
end $$;

\echo 'case: every function in public is a guest''s, a diver''s or no client''s, exactly as the files grant'
do $$ declare f record; begin
  for f in select p.oid, p.proname from pg_proc as p where p.pronamespace = 'public'::regnamespace loop
    assert has_function_privilege('anon', f.oid, 'execute') = (f.proname = any (test.guest_calls())),
      format('anon on %s', f.oid::regprocedure);
    assert has_function_privilege('authenticated', f.oid, 'execute') = (f.proname = any (test.guest_calls() || test.diver_calls() || test.admin_calls())),
      format('authenticated on %s', f.oid::regprocedure);
  end loop;
  assert (select count(*) from pg_proc as p where p.pronamespace = 'public'::regnamespace) = 143,
    format('%s functions in public, not the 143 the files create', (select count(*) from pg_proc as p where p.pronamespace = 'public'::regnamespace));
  assert (select count(*) from pg_proc as p where p.pronamespace = 'public'::regnamespace and p.proname = any (test.guest_calls() || test.diver_calls() || test.admin_calls())) = 85,
    'a name on the two lists is not a function in public';
end $$;

\echo 'case: a guest calling a diver''s function is refused by its privilege, before its body runs'
do $$ declare refused int := 0; begin
  perform test.as_guest();
  begin perform public.push_changes('{}'::jsonb); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.pull_changes(); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.sync_json_array('[]'::jsonb); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.suggestible_fields('site'); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.cap_text_set('[]'::jsonb, 1, 1); exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 5, format('%s of 5 refused with 42501', refused);
end $$;

\echo case: a signed-in diver is refused the trigger functions, which still cap what the diver pushes
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000060a1') on conflict do nothing;
do $$ declare refused int := 0; s uuid := '00000000-0000-0000-0000-0000000060c1'; c uuid := '00000000-0000-0000-0000-0000000060c2'; begin
  perform test.as_user('00000000-0000-0000-0000-0000000060a1');
  begin perform public.cap_site_text(); exception when insufficient_privilege then refused := refused + 1; end;
  begin perform public.cap_center_text(); exception when insufficient_privilege then refused := refused + 1; end;
  -- The triggers fire as this diver, who holds no EXECUTE on them: a site and a centre pushed with a
  -- name past its 255 characters are stored, cut to it.
  perform public.push_changes(jsonb_build_object(
    'dive_sites', jsonb_build_array(jsonb_build_object('id', s, 'name', repeat('s', 300), 'status', 'private',
                                                       'latitude', 45.1, 'longitude', 14.2)),
    'dive_centers', jsonb_build_array(jsonb_build_object('id', c, 'name', repeat('c', 300), 'status', 'private'))));
  perform test.as_owner();
  assert refused = 2, format('%s of 2 refused with 42501', refused);
  assert (select length(name) from public.dive_sites where id = s) = 255, 'the pushed site was not stored with its name cut to 255';
  assert (select length(name) from public.dive_centers where id = c) = 255, 'the pushed centre was not stored with its name cut to 255';
end $$;

\echo 'case: a guest still downloads, searches and reads a site''s detail'
do $$ declare answer jsonb; begin
  perform test.as_guest();
  answer := public.pull_catalogue();
  assert answer ? 'changes', 'pull_catalogue answered no changes';
  perform public.search_sites('reef', null, null, null, 5);
  perform public.search_centers('reef', null, null, null, 5);
  perform public.similar_sites('reef', '[]'::jsonb, 0, 0, 1000, null, 5);
  perform public.site_details('00000000-0000-0000-0000-0000000060b1');
  assert public.website_index() ? 'sites', 'website_index answered no figures';
  perform public.website_places();
  perform public.website_site('0000000060b1');
  perform public.website_centre('0000000060b1');
  perform public.website_search('reef');
  perform public.website_look(array['0000000060b1']);
  perform test.as_owner();
end $$;

\echo case: a signed-in diver still pulls and pushes
do $$ declare answer jsonb; begin
  perform test.as_user('00000000-0000-0000-0000-0000000060a1');
  answer := public.pull_changes();
  assert answer ? 'changes', 'pull_changes answered no changes';
  perform public.push_changes('{}'::jsonb);
  perform public.my_standing();
  perform test.as_owner();
end $$;

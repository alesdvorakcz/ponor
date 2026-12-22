-- Server-side tests for #147: a username every account has and a name a diver may give. File 15
-- makes the username up, `set_username` and `set_name` change them, `profiles_guard` keeps every
-- other path from doing so, and the admin's half reads and acts on them. One `\echo case: <name>`
-- line before each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/names.sql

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

-- The result of one call, as a word, so a table of cases reads as one.
create function test.result(answer jsonb) returns text language sql as $$ select answer ->> 'result' $$;
grant execute on function test.result(jsonb) to authenticated;

-- Jana and Petr are divers, Karel is suspended, Eva is the admin.
insert into auth.users (id, email) values
  ('14700000-0000-0000-0000-0000000000a1', 'jana@example.com'),
  ('14700000-0000-0000-0000-0000000000b2', 'petr@example.com'),
  ('14700000-0000-0000-0000-0000000000c3', 'karel@example.com'),
  ('14700000-0000-0000-0000-0000000000d4', 'eva@example.com');
insert into public.contributors (user_id, suspended_at) values ('14700000-0000-0000-0000-0000000000c3', now());
insert into public.admins (user_id) values ('14700000-0000-0000-0000-0000000000d4');
insert into public.flagged_words (word, lang) values ('hook', 'en');

\echo case: a new account has a made-up username and no name
do $$
declare v record;
begin
  select * into v from public.profiles where id = '14700000-0000-0000-0000-0000000000a1';
  assert found, 'no profile row for a new account';
  assert v.username ~ '^diver[0-9]{5}$', format('the made-up username is %s', v.username);
  assert v.display_name is null, 'a new account has a name';
  assert not exists (select 1 from public.name_flags as f where f.user_id = '14700000-0000-0000-0000-0000000000a1'
                      and (f.name_flagged_at is not null or f.username_flagged_at is not null)), 'a new account is stamped';
end $$;

\echo case: every account gets a profile once, and a second call changes nothing
do $$
declare before text; after text;
begin
  delete from public.profiles where id = '14700000-0000-0000-0000-0000000000b2';
  update public.profiles set username = null where id = '14700000-0000-0000-0000-0000000000a1';
  perform public.give_every_account_a_profile();
  assert (select count(*) from auth.users as u left join public.profiles as p on p.id = u.id
           where p.username is null) = 0, 'an account is left without a username';
  select string_agg(id::text || username, ',' order by id) into before from public.profiles;
  perform public.give_every_account_a_profile();
  select string_agg(id::text || username, ',' order by id) into after from public.profiles;
  assert before = after, 'a second call changed a username';
end $$;

\echo case: the made-up draw finds a free name when every five-figure one is taken
do $$
declare v text;
begin
  alter table auth.users disable trigger user;
  insert into auth.users (id) select ('14700000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid from generate_series(0, 99999) as n;
  insert into public.profiles (id, username)
    select ('14700000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid, 'diver' || lpad(n::text, 5, '0') from generate_series(0, 99999) as n
     where not exists (select 1 from public.profiles as p where p.username = 'diver' || lpad(n::text, 5, '0'));
  alter table auth.users enable trigger user;
  v := moderation.made_up_username();
  assert v ~ '^diver[0-9]{6,}$', format('the draw gave %s', v);
  assert not exists (select 1 from public.profiles where public.username_fold(username) = public.username_fold(v)), 'the draw gave a taken name';
  delete from auth.users where id::text like '14700000-0000-0000-0001-%';
end $$;

\echo case: set_username takes a good name and says what is wrong with a bad one
do $$
declare
  c record;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  assert test.result(public.set_username('jana_d')) = 'ok', 'Petr could not take jana_d';
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  for c in select * from (values
      ('jana.d', 'taken'), ('JanaD', 'taken'), ('ab', 'short'), ('jana d', 'invalid'), ('jana..d', 'dots'),
      ('.jana', 'dots'), ('jana_', 'dots'), ('jána', 'invalid'), ('p.o.n.o.r', 'taken'), ('Admin', 'taken'),
      ('support', 'taken'), ('abcdefghijklmnopqrstu', 'invalid'), ('jana.pod.vodou', 'ok'), ('jana.pod.vodou', 'ok'),
      ('Jana.Nova', 'ok')) as t(given, answer)
  loop
    assert test.result(public.set_username(c.given)) = c.answer, format('%s did not answer %s', c.given, c.answer);
  end loop;
  perform test.as_owner();
  assert (select username from public.profiles where id = '14700000-0000-0000-0000-0000000000a1') = 'jana.nova',
    'the username is not kept in small letters';
end $$;

\echo case: an answer of ok says the username
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  assert public.set_username('jana.pod.vodou') ->> 'username' = 'jana.pod.vodou', 'ok did not say the username';
  perform test.as_owner();
end $$;

\echo case: a push cannot write a username
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  perform public.push_changes(jsonb_build_object('profiles', jsonb_build_array(jsonb_build_object(
    'id', '14700000-0000-0000-0000-0000000000a1', 'username', 'hacked', 'display_name', 'Jana'))));
  perform test.as_owner();
  assert (select username from public.profiles where id = '14700000-0000-0000-0000-0000000000a1') = 'jana.pod.vodou', 'a push wrote the username';
end $$;

\echo case: a diver's own update cannot write a username
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  update public.profiles set username = 'admin2' where id = '14700000-0000-0000-0000-0000000000a1';
  perform test.as_owner();
  assert (select username from public.profiles where id = '14700000-0000-0000-0000-0000000000a1') = 'jana.pod.vodou', 'an update wrote the username';
end $$;

\echo case: no client reads or writes a stamp, and no answer a diver gets carries one
do $$
declare refused int := 0; answer jsonb;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  begin perform 1 from public.name_flags; exception when insufficient_privilege then refused := refused + 1; end;
  begin insert into public.name_flags (user_id) values ('14700000-0000-0000-0000-0000000000a1'); exception when insufficient_privilege then refused := refused + 1; end;
  answer := public.pull_changes();
  perform test.as_guest();
  begin perform 1 from public.name_flags; exception when insufficient_privilege then refused := refused + 1; end;
  perform test.as_owner();
  assert refused = 3, format('only %s of three reads and writes were refused', refused);
  assert answer::text not like '%flagged%', 'a pull carries a stamp';
  assert not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name like '%flagged%'),
    'a stamp is on profiles, which the diver reads';
end $$;

\echo case: set_name tidies, refuses an @ or a long name, and clears on an empty one
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  assert public.set_name(E'  Jana \n  Nováková ') ->> 'name' = 'Jana Nováková', 'the name is not tidied';
  assert test.result(public.set_name('jana@example.com')) = 'invalid', 'an @ was taken';
  assert test.result(public.set_name(repeat('a', 31))) = 'invalid', 'a 31-character name was taken';
  assert test.result(public.set_name(repeat('č', 30))) = 'ok', 'a 30-character name was refused';
  assert test.result(public.set_name('   ')) = 'ok', 'an empty name was refused';
  perform test.as_owner();
  assert (select display_name from public.profiles where id = '14700000-0000-0000-0000-0000000000a1') is null, 'an empty name did not clear';
end $$;

\echo case: a listed word is kept, and stamped until the name changes
do $$
declare v record;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  assert test.result(public.set_name('Captain Hook')) = 'ok', 'a listed name was refused';
  assert test.result(public.set_username('kapitan.hook')) = 'ok', 'a listed username was refused';
  perform test.as_owner();
  select * into v from public.profiles where id = '14700000-0000-0000-0000-0000000000b2';
  assert v.display_name = 'Captain Hook' and v.username = 'kapitan.hook', 'a listed word changed what was saved';
  select * into v from public.name_flags where user_id = '14700000-0000-0000-0000-0000000000b2';
  assert v.name_flagged_at is not null and v.username_flagged_at is not null, 'a listed word went unstamped';
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  perform public.set_name('Captain');
  perform test.as_owner();
  select * into v from public.name_flags where user_id = '14700000-0000-0000-0000-0000000000b2';
  assert v.name_flagged_at is null, 'a clean name kept the stamp';
  assert v.username_flagged_at is not null, 'a new name cleared the username''s stamp';
end $$;

\echo case: a suspended diver changes neither
do $$
declare v record;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000c3');
  assert test.result(public.set_name('Karel')) = 'suspended', 'a suspended diver set a name';
  assert test.result(public.set_username('karel')) = 'suspended', 'a suspended diver set a username';
  update public.profiles set display_name = 'Karel' where id = '14700000-0000-0000-0000-0000000000c3';
  perform test.as_owner();
  select * into v from public.profiles where id = '14700000-0000-0000-0000-0000000000c3';
  assert v.display_name is null and v.username ~ '^diver', 'a suspended diver changed a name';
end $$;

\echo case: my_standing says the username and the name
do $$
declare s jsonb;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  s := public.my_standing();
  perform test.as_owner();
  assert s ->> 'username' = 'kapitan.hook' and s ->> 'name' = 'Captain', format('my_standing said %s', s);
  assert s ? 'trusted' and s ? 'suspended', 'my_standing lost a key';
end $$;

\echo case: my_standing gives an account without a profile its username
do $$
declare s jsonb;
begin
  delete from public.profiles where id = '14700000-0000-0000-0000-0000000000c3';
  perform test.as_user('14700000-0000-0000-0000-0000000000c3');
  s := public.my_standing();
  perform test.as_owner();
  assert s ->> 'username' ~ '^diver[0-9]{5}$', format('my_standing said %s', s);
  assert s -> 'name' = 'null'::jsonb, 'an account without a name has one';
end $$;

\echo case: start over keeps both
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  perform public.start_over();
  perform test.as_owner();
  assert (select username = 'kapitan.hook' and display_name = 'Captain' from public.profiles
           where id = '14700000-0000-0000-0000-0000000000b2'), 'start over changed a name';
end $$;

\echo case: deleting an account frees its username at once
do $$ begin
  perform test.as_user('14700000-0000-0000-0000-0000000000b2');
  perform public.delete_account();
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  assert test.result(public.set_username('kapitan.hook')) = 'ok', 'a deleted account kept its username';
  perform test.as_owner();
end $$;

\echo case: a guest calls neither
do $$
declare refused boolean := false;
begin
  perform test.as_guest();
  begin perform public.set_name('x'); exception when insufficient_privilege then refused := true; end;
  assert refused, 'a guest called set_name';
  refused := false;
  begin perform public.set_username('xyz'); exception when insufficient_privilege then refused := true; end;
  assert refused, 'a guest called set_username';
  perform test.as_owner();
end $$;

-- The admin's half. Ota gives a listed name; Jana's username is a listed one since the case above.
insert into auth.users (id, email) values ('14700000-0000-0000-0000-0000000000e5', 'ota@example.com');

\echo case: a listed name and a listed username wait in the queue with the diver's username
do $$
declare q jsonb;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000e5');
  perform public.set_name('Hook Ota');
  perform test.as_owner();
  assert (select count(*) from public.review_queue where item = 'name' and kind = 'name'
           and edit_id = '14700000-0000-0000-0000-0000000000e5' and diver = edit_id and name = 'Hook Ota' and flagged) = 1,
    'the listed name is not in the queue';
  assert (select count(*) from public.review_queue where item = 'name' and kind = 'username'
           and edit_id = '14700000-0000-0000-0000-0000000000a1' and name = 'kapitan.hook') = 1,
    'the listed username is not in the queue';
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  q := public.admin_queue();
  perform test.as_owner();
  assert (select count(*) from jsonb_array_elements(q) as e(v)
           where e.v ->> 'item' = 'name' and e.v ->> 'diver_username' = (select username from public.profiles
                                                                          where id = '14700000-0000-0000-0000-0000000000e5')
             and e.v ->> 'diver_name' = 'Hook Ota' and e.v ->> 'diver_email' = 'ota@example.com') = 1,
    format('admin_queue does not name the diver: %s', q);
end $$;

\echo case: the morning summary counts the names
do $$
declare v jsonb;
begin
  v := public.admin_summary();
  assert v ->> 'subject' = 'Ponor: 2 waiting for review', format('the subject reads %s', v ->> 'subject');
  assert v ->> 'text' like E'%- 2 names with a word from your list\n%', format('the text reads %s', v ->> 'text');
  assert v ->> 'text' like '%The oldest, a name, has waited%', format('the oldest reads %s', v ->> 'text');
end $$;

\echo case: the admin finds a diver by name, by username or by address, and reads both
do $$
declare v jsonb;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  assert (public.admin_divers(p_query => 'hook ota') -> 'items' -> 0 ->> 'user_id') = '14700000-0000-0000-0000-0000000000e5', 'not found by name';
  assert (public.admin_divers(p_query => '@kapitan') -> 'items' -> 0 ->> 'user_id') = '14700000-0000-0000-0000-0000000000a1', 'not found by username';
  assert (public.admin_divers(p_query => 'ota@') -> 'items' -> 0 ->> 'user_id') = '14700000-0000-0000-0000-0000000000e5', 'not found by address';
  v := public.admin_diver('14700000-0000-0000-0000-0000000000e5');
  perform test.as_owner();
  assert v ->> 'name' = 'Hook Ota' and v ->> 'username' ~ '^diver' and v ->> 'name_flagged_at' is not null
         and v -> 'username_flagged_at' = 'null'::jsonb, format('admin_diver reads %s', v);
end $$;

\echo case: only the admin keeps, removes or replaces
do $$
declare state text;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000a1');
  begin perform public.admin_keep_name('14700000-0000-0000-0000-0000000000e5', 'name', 'Hook Ota');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '42501', format('a diver kept a name (%s)', state);
  state := null;
  begin perform public.admin_new_username('14700000-0000-0000-0000-0000000000e5', 'x');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '42501', format('a diver replaced a username (%s)', state);
  perform test.as_owner();
end $$;

\echo case: keeping a name takes it out of the queue and leaves the words
do $$
declare state text;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  begin perform public.admin_keep_name('14700000-0000-0000-0000-0000000000e5', 'name', 'Hook Ota the Second');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '55000', format('keeping words the admin did not see answered %s', state);
  state := null;
  perform public.admin_keep_name('14700000-0000-0000-0000-0000000000e5', 'name', 'Hook Ota');
  begin perform public.admin_keep_name('14700000-0000-0000-0000-0000000000e5', 'name', 'Hook Ota');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '55000', format('keeping twice answered %s', state);
  state := null;
  begin perform public.admin_keep_name('14700000-0000-0000-0000-0000000000e5', 'nick', 'Hook Ota');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '22023', format('a nick answered %s', state);
  state := null;
  begin perform public.admin_keep_name('14700000-0000-0000-0000-0000000000ff', 'name', 'Hook Ota');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = 'P0002', format('nobody answered %s', state);
  perform test.as_owner();
  assert (select p.display_name = 'Hook Ota' and f.name_flagged_at is null from public.profiles as p
           join public.name_flags as f on f.user_id = p.id where p.id = '14700000-0000-0000-0000-0000000000e5'),
    'keeping changed the name or kept the stamp';
  assert not exists (select 1 from public.review_queue where kind = 'name' and edit_id = '14700000-0000-0000-0000-0000000000e5'),
    'a kept name is still waiting';
end $$;

\echo case: removing a name empties it
do $$
declare state text;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  begin perform public.admin_remove_name('14700000-0000-0000-0000-0000000000e5', 'Captain Hook');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '55000', format('removing a name the admin did not see answered %s', state);
  state := null;
  perform public.admin_remove_name('14700000-0000-0000-0000-0000000000e5', 'Hook Ota');
  begin perform public.admin_remove_name('14700000-0000-0000-0000-0000000000e5', 'Hook Ota');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '55000', format('removing no name answered %s', state);
  perform test.as_owner();
  assert (select display_name is null from public.profiles where id = '14700000-0000-0000-0000-0000000000e5'), 'the name stayed';
end $$;

\echo case: a new username is made up and waits for nobody
do $$
declare v text; state text;
begin
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  begin perform public.admin_new_username('14700000-0000-0000-0000-0000000000a1', 'jana.pod.vodou');
  exception when others then get stacked diagnostics state = returned_sqlstate; end;
  assert state = '55000', format('replacing a username the admin did not see answered %s', state);
  v := public.admin_new_username('14700000-0000-0000-0000-0000000000a1', 'kapitan.hook');
  perform test.as_owner();
  assert v ~ '^diver[0-9]{5}$', format('the new username is %s', v);
  assert (select p.username = v and f.username_flagged_at is null from public.profiles as p
           join public.name_flags as f on f.user_id = p.id where p.id = '14700000-0000-0000-0000-0000000000a1'),
    'the username was not replaced, or kept its stamp';
  assert not exists (select 1 from public.review_queue where item = 'name'), 'something still waits';
  assert public.admin_summary() is null, 'the summary still has something';
end $$;

\echo 'case: a place''s page and the place search name its creator by username'
do $$
declare v jsonb; ota text := (select username from public.profiles where id = '14700000-0000-0000-0000-0000000000e5');
begin
  insert into public.dive_sites (id, name, location, status, created_by) values
    ('14700000-0000-0000-0000-000000000501', 'Names Test Site', extensions.st_setsrid(extensions.st_makepoint(140.5, -35.5), 4326)::extensions.geography,
     'pending', '14700000-0000-0000-0000-0000000000e5');
  perform test.as_user('14700000-0000-0000-0000-0000000000d4');
  v := public.admin_place('site', '14700000-0000-0000-0000-000000000501');
  assert v ->> 'creator_username' = ota,
    format('admin_place reads %s', v ->> 'creator_username');
  v := public.admin_search_places(p_query => 'Names Test Site');
  perform test.as_owner();
  assert v::text like '%"creator_username": "' || ota || '"%', format('admin_search_places reads %s', v);
  delete from public.dive_sites where id = '14700000-0000-0000-0000-000000000501';
end $$;

\echo PASS names.sql

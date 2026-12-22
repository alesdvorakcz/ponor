-- Ponor · #147 · 15 of 15 — who a diver is to others: a username and a name
--
-- Every account has a username, made up here when the account is made and changed by the diver; a
-- diver may also give a name. Both sit on `public.profiles` (file 2). This file holds what that takes:
--
--   username_fold(text)    what two usernames are compared by: small letters, no dots or underscores
--   username_problem(text) what is wrong with a username's shape, or null
--   moderation.made_up_username()
--                          `diver` and five figures nobody has (wider once those run out)
--   profiles_guard()       the trigger that keeps a username from a client's write
--   profiles_flag()        the trigger that writes `name_flags` from the word filter (file 12)
--   give_new_account_a_profile()
--                          the trigger on `auth.users` that gives a new account its row
--   give_every_account_a_profile()
--                          the same for every account that has none, called once at the end here
--   set_username(text)     the diver's one way to change a username (online: it answers `taken`)
--   set_name(text)         the diver's way to give, change or clear the name
--   admin_keep_name(uuid, text, text), admin_remove_name(uuid, text), admin_new_username(uuid, text)
--                          what the admin does with a listed word (#56's area)
--
-- Files 10, 12 and 13 read these: `my_standing` hands the two to the phone, the queue lists a listed
-- word in either, and the admin area names a diver by them.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- ONE WRITER FOR A USERNAME. A push (file 4) and a diver's own REST update both run as
-- `authenticated`, and `profiles_guard` puts the held username back on either; only `set_username`,
-- which runs as its owner, gets a new one past it. So the fold, the shape and the reserved words are
-- checked in one place, and a build that never heard of a username cannot write one. The name needs no
-- such door: any write may carry it, and the guard tidies it and keeps the old one for a suspended
-- diver. The checks in file 2 hold the shapes on every path.
--
-- A LISTED WORD REFUSES NOTHING (§5, the owner's call on #147). The name or username is kept and shown
-- as saved, and its stamp puts it in the admin's queue (file 12) until he keeps or replaces it. In v1
-- nobody but the admin reads either, so holding one back would protect nobody. **The stamps are in a
-- table of their own, `name_flags` (file 12), closed to every client** (found in the PR's review): on `profiles` a diver reads
-- their own row, through REST and in every push's and pull's answer, so a stamp there would tell them
-- which of the words they try is on the list — what file 12 keeps the filter off the API for. The
-- trigger that writes them runs as its owner.
--
-- THE SIGN-UP PATH. `give_new_account_a_profile` runs inside the auth server's transaction, so it may
-- not fail: two accounts made in the same moment can draw the same name, and a clash is drawn again;
-- anything else is caught and warned, and the account goes on. `my_standing` (file 10) makes the row of
-- an account that still has none, at its next sync.
--
-- WHY `moderation`. The guard runs as the pushing diver, so the helper it calls needs EXECUTE for
-- `authenticated`, and in `public` it would be on the API (file 12 says the same of the filter).
--
-- RE-RUNNING: `create or replace function`, two `drop function if exists` of signatures that are gone
-- after the first paste, `create unique index if not exists`, `create or replace
-- trigger`, the revokes and grants, and `give_every_account_a_profile()`, which touches only an account
-- without a username. Pasting this file twice changes nothing.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The fold, and the one-diver rule ────────────────────────────────────────────────────
--
-- `jana.d`, `jana_d` and `JanaD` are one username. `strict`, so the planner reads `username is not null`
-- off a comparison and the partial index serves it.
create or replace function public.username_fold(p_username text)
  returns text
  language sql
  immutable
  strict
  parallel safe
  security invoker
  set search_path = ''
as $$
  select replace(replace(lower(p_username), '.', ''), '_', '')
$$;

create unique index if not exists profiles_username_fold_key
  on public.profiles (public.username_fold(username)) where username is not null;

-- What is wrong with a username as given, in the words the phone shows (null: nothing). Its shape is
-- file 2's check; `ponor`, `admin` and `support` answer as taken, by their fold.
create or replace function public.username_problem(p_username text)
  returns text
  language sql
  immutable
  security invoker
  set search_path = ''
as $$
  select case
    when p_username is null or p_username !~ '^[a-z0-9._]*$' or char_length(p_username) > 20 then 'invalid'
    when char_length(p_username) < 3 then 'short'
    when p_username !~ '^[a-z0-9]+([._][a-z0-9]+)*$' then 'dots'
    when public.username_fold(p_username) in ('ponor', 'admin', 'support') then 'taken'
  end
$$;


-- ─── The two helpers the guard calls ─────────────────────────────────────────────────────

-- Fifty tries at `diver` and five figures, then figures enough that nobody has them: at most twelve,
-- so the name stays inside the twenty characters. A name drawn here can still clash with one drawn in
-- the same moment; the unique index catches that, and the caller draws again.
create or replace function moderation.made_up_username()
  returns text
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_name text;
begin
  for v_try in 1..50 loop
    v_name := 'diver' || lpad(floor(random() * 100000)::integer::text, 5, '0');
    if not exists (select 1 from public.profiles as p
                    where p.username is not null and public.username_fold(p.username) = v_name) then
      return v_name;
    end if;
  end loop;
  loop
    v_name := 'diver' || (100000 + floor(random() * 900000000000))::bigint::text;
    if not exists (select 1 from public.profiles as p
                    where p.username is not null and public.username_fold(p.username) = v_name) then
      return v_name;
    end if;
  end loop;
end;
$$;



-- ─── profiles_guard ──────────────────────────────────────────────────────────────────────
--
-- On every write to a profile. The name is tidied first (runs of white space to one space, trimmed,
-- empty to none). As `authenticated` — a push, a diver's own update, `set_name`, `my_standing`'s new row
-- — the username stays as held (a new row gets a made-up username), and a suspended diver's name stays
-- as held.
create or replace function public.profiles_guard()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $$
begin
  new.display_name := nullif(btrim(regexp_replace(new.display_name, '\s+', ' ', 'g')), '');

  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.username := moderation.made_up_username();
      if moderation.caller_suspended() then
        new.display_name := null;
      end if;
    else
      new.username := old.username;
      if moderation.caller_suspended() then
        new.display_name := old.display_name;
      end if;
    end if;
  end if;

  return new;
end;
$$;

create or replace trigger profiles_guard
  before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- After every write that changed a name or a username: its stamp in `name_flags` is set when the filter
-- finds a word from the list in the new words, cleared when it does not. Runs as its owner, so it reads
-- the list and writes a table no client may touch, whoever wrote the profile.
create or replace function public.profiles_flag()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_name_changed boolean := tg_op = 'INSERT' or new.display_name is distinct from old.display_name;
  v_username_changed boolean := tg_op = 'INSERT' or new.username is distinct from old.username;
  v_name_at timestamptz := case when new.display_name is not null and coalesce(moderation.text_flagged(new.display_name), false) then now() end;
  v_username_at timestamptz := case when new.username is not null and coalesce(moderation.text_flagged(new.username), false) then now() end;
begin
  if not v_name_changed and not v_username_changed then
    return null;
  end if;
  insert into public.name_flags as f (user_id, name_flagged_at, username_flagged_at)
    values (new.id, v_name_at, v_username_at)
    on conflict (user_id) do update set
      name_flagged_at = case when v_name_changed then excluded.name_flagged_at else f.name_flagged_at end,
      username_flagged_at = case when v_username_changed then excluded.username_flagged_at else f.username_flagged_at end,
      updated_at = now();
  return null;
end;
$$;

create or replace trigger profiles_flag
  after insert or update of display_name, username on public.profiles
  for each row execute function public.profiles_flag();


-- ─── A row for every account ─────────────────────────────────────────────────────────────

create or replace function public.give_new_account_a_profile()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  for v_try in 1..5 loop
    begin
      insert into public.profiles (id, username) values (new.id, moderation.made_up_username())
        on conflict (id) do nothing;
      return new;
    exception when unique_violation then
      null;
    end;
  end loop;
  return new;
exception when others then
  raise warning 'give_new_account_a_profile: %', sqlerrm;
  return new;
end;
$$;

create or replace trigger give_new_account_a_profile
  after insert on auth.users
  for each row execute function public.give_new_account_a_profile();

-- Every account without a username gets one; a row that exists keeps everything else. One account at a
-- time, so each draw sees the names drawn before it. Answers how many it gave.
create or replace function public.give_every_account_a_profile()
  returns integer
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_user uuid;
  v_given integer := 0;
begin
  for v_user in
    select u.id from auth.users as u left join public.profiles as p on p.id = u.id where p.username is null
  loop
    insert into public.profiles as t (id, username) values (v_user, moderation.made_up_username())
      on conflict (id) do update set username = excluded.username where t.username is null;
    v_given := v_given + 1;
  end loop;
  return v_given;
end;
$$;


-- ─── What a diver calls ──────────────────────────────────────────────────────────────────

-- `{result: 'ok', username}`, or `{result}` saying why not: `short`, `invalid`, `dots`, `taken` or
-- `suspended`. The phone sends small letters without accents; this lowers again and checks the rest.
-- The diver's own username in another form (`jana_d` for `jana.d`) is theirs to take.
create or replace function public.set_username(p_username text)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := lower(btrim(coalesce(p_username, '')));
  v_problem text;
begin
  if v_uid is null then
    raise exception 'set_username: no authenticated user' using errcode = '28000';
  end if;
  if moderation.caller_suspended() then
    return jsonb_build_object('result', 'suspended');
  end if;
  v_problem := public.username_problem(v_name);
  if v_problem is not null then
    return jsonb_build_object('result', v_problem);
  end if;
  if exists (select 1 from public.profiles as p
              where p.id <> v_uid and p.username is not null and public.username_fold(p.username) = public.username_fold(v_name)) then
    return jsonb_build_object('result', 'taken');
  end if;
  insert into public.profiles as t (id, username) values (v_uid, v_name)
    on conflict (id) do update set username = excluded.username, updated_at = now();
  return jsonb_build_object('result', 'ok', 'username', v_name);
exception when unique_violation then
  return jsonb_build_object('result', 'taken');
end;
$$;

-- `{result: 'ok', name}` (null once cleared), or `{result}`: `invalid` for more than thirty characters
-- or an @, `suspended`. Runs as the caller, so the guard tidies it as it does any write, and
-- `profiles_flag` stamps it.
create or replace function public.set_name(p_name text)
  returns jsonb
  language plpgsql
  volatile
  security invoker
  set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  v_saved text;
begin
  if v_uid is null then
    raise exception 'set_name: no authenticated user' using errcode = '28000';
  end if;
  if moderation.caller_suspended() then
    return jsonb_build_object('result', 'suspended');
  end if;
  if v_name is not null and (char_length(v_name) > 30 or strpos(v_name, '@') > 0) then
    return jsonb_build_object('result', 'invalid');
  end if;
  if not exists (select 1 from public.profiles as p where p.id = v_uid) then
    insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;
  end if;
  update public.profiles set display_name = v_name, updated_at = now() where id = v_uid
    returning display_name into v_saved;
  return jsonb_build_object('result', 'ok', 'name', v_saved);
end;
$$;


-- ─── What the admin does with a listed word ──────────────────────────────────────────────
--
-- Three, each asking `require_admin` first and granted to `authenticated` like file 13's: P0002 for an
-- account with no profile, 22023 for a `p_which` other than `name` or `username`, 55000 for a name or
-- username not in the state the act needs. None tells the diver: their phone reads the new words at its
-- next sync, as `my_standing` hands them over.

-- The words stay; the item leaves the queue. A later change comes back as a new item. `p_words` are the
-- words the admin looked at: words saved since are not his to keep unseen, and answer 55000 (found in the
-- PR's review).
create or replace function public.admin_keep_name(p_user uuid, p_which text, p_words text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  if p_which is null or p_which not in ('name', 'username') then
    raise exception 'admin_keep_name: % is name or username', p_which using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles as p where p.id = p_user) then
    raise exception 'admin_keep_name: no profile %', p_user using errcode = 'P0002';
  end if;
  if p_which = 'name' then
    update public.name_flags as f set name_flagged_at = null, updated_at = now()
     where f.user_id = p_user and f.name_flagged_at is not null
       and exists (select 1 from public.profiles as p where p.id = p_user and p.display_name = p_words);
  else
    update public.name_flags as f set username_flagged_at = null, updated_at = now()
     where f.user_id = p_user and f.username_flagged_at is not null
       and exists (select 1 from public.profiles as p where p.id = p_user and p.username = p_words);
  end if;
  if not found then
    raise exception 'admin_keep_name: the % of % is not the one that waits', p_which, p_user using errcode = '55000';
  end if;
end;
$$;

-- The account has no name then; the diver may give another. **`p_words` are the words the admin was asked
-- about**, here and below, as in `admin_keep_name`: a name the diver has saved since is not the one he
-- decided on, and answers 55000 (found in the PR's second review). The two signatures without them were on
-- the project for a day, so each is dropped first.
drop function if exists public.admin_remove_name(uuid);
create or replace function public.admin_remove_name(p_user uuid, p_words text)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform public.require_admin();
  if not exists (select 1 from public.profiles as p where p.id = p_user) then
    raise exception 'admin_remove_name: no profile %', p_user using errcode = 'P0002';
  end if;
  update public.profiles set display_name = null, updated_at = now() where id = p_user and display_name = p_words;
  if not found then
    raise exception 'admin_remove_name: that is not the name of %', p_user using errcode = '55000';
  end if;
end;
$$;

-- A made-up username in place of theirs, as a new account gets; answers it.
drop function if exists public.admin_new_username(uuid);
create or replace function public.admin_new_username(p_user uuid, p_words text)
  returns text
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_name text;
begin
  perform public.require_admin();
  if not exists (select 1 from public.profiles as p where p.id = p_user) then
    raise exception 'admin_new_username: no profile %', p_user using errcode = 'P0002';
  end if;
  for v_try in 1..5 loop
    begin
      update public.profiles set username = moderation.made_up_username(), updated_at = now()
       where id = p_user and username = p_words returning username into v_name;
      if not found then
        raise exception 'admin_new_username: that is not the username of %', p_user using errcode = '55000';
      end if;
      return v_name;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'admin_new_username: no free username drawn for %', p_user using errcode = '55000';
end;
$$;


-- ─── Who may call what ───────────────────────────────────────────────────────────────────
--
-- Every function is revoked from all three roles by name (#60); the diver's two and the admin's three
-- are granted back (the admin's ask `require_admin`), the
-- guard's helper, which lives outside the API, and the fold: a diver's write computes the index
-- over it, and Postgres asks EXECUTE of the writer (file 6 grants `name_fold` for the same reason).

revoke all on function public.username_fold(text) from public, anon, authenticated;
revoke all on function public.username_problem(text) from public, anon, authenticated;
revoke all on function moderation.made_up_username() from public, anon, authenticated;
revoke all on function public.profiles_guard() from public, anon, authenticated;
revoke all on function public.profiles_flag() from public, anon, authenticated;
revoke all on function public.give_new_account_a_profile() from public, anon, authenticated;
revoke all on function public.give_every_account_a_profile() from public, anon, authenticated;
revoke all on function public.set_username(text) from public, anon, authenticated;
revoke all on function public.set_name(text) from public, anon, authenticated;
revoke all on function public.admin_keep_name(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_remove_name(uuid, text) from public, anon, authenticated;
revoke all on function public.admin_new_username(uuid, text) from public, anon, authenticated;

grant execute on function public.username_fold(text) to authenticated;
grant execute on function moderation.made_up_username() to authenticated;
grant execute on function public.set_username(text) to authenticated;
grant execute on function public.set_name(text) to authenticated;
grant execute on function public.admin_keep_name(uuid, text, text) to authenticated;
grant execute on function public.admin_remove_name(uuid, text) to authenticated;
grant execute on function public.admin_new_username(uuid, text) to authenticated;


-- ─── Every account, once ─────────────────────────────────────────────────────────────────

select public.give_every_account_a_profile();

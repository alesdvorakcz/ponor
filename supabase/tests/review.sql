-- Server-side tests for #54 (review before public). One `\echo case: <name>` line before each
-- block; run.sh prints it, so the last one above a failure names the case. Run: supabase/tests/run.sh fresh supabase/tests/review.sql
-- Later tasks add their cases below the marker at the end.

create schema test;
grant usage on schema test to anon, authenticated;

-- Helpers are plain functions: `set role` inside a function persists for the session
-- (checked in the harness), so tests can write `select test.as_user('...')`.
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

\echo case: fresh install applies
do $$ begin
  assert to_regclass('public.dive_sites') is not null, 'public.dive_sites is missing';
  assert to_regprocedure('public.site_details(uuid)') is not null, 'public.site_details(uuid) is missing';
end $$;

\echo case: default privileges are live
do $$ begin
  create table public.t_probe (id int);
  assert has_table_privilege('anon', 'public.t_probe', 'select'), 'anon has no default select on a new table';
  drop table public.t_probe;
end $$;

\echo case: helpers switch role and identity
do $$ declare u uuid := '00000000-0000-0000-0000-0000000000a1'; begin
  perform test.as_user(u);
  assert current_user = 'authenticated', 'as_user did not set role';
  assert auth.uid() = u, 'as_user did not set auth.uid()';
  perform test.as_guest();
  assert current_user = 'anon' and auth.uid() is null, 'as_guest wrong';
  perform test.as_owner();
  assert current_user = 'postgres', 'as_owner did not reset role';
end $$;

-- (later tasks: cases below)

\echo case: the place tables have the review columns
do $$ declare t text; c text; begin
  foreach t in array array['dive_sites', 'dive_centers'] loop
    foreach c in array array['approved_at', 'approved_via', 'rejected_at', 'rejection_note'] loop
      assert exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = t and column_name = c
      ), format('%s has no column %s', t, c);
    end loop;
  end loop;
end $$;

\echo case: no client role may write the review columns
do $$ declare t text; c text; r text; begin
  foreach t in array array['dive_sites', 'dive_centers'] loop
    foreach c in array array['approved_at', 'approved_via', 'rejected_at', 'rejection_note'] loop
      foreach r in array array['anon', 'authenticated'] loop
        assert not has_column_privilege(r, format('public.%s', t), c, 'insert'), format('%s may insert %s.%s', r, t, c);
        assert not has_column_privilege(r, format('public.%s', t), c, 'update'), format('%s may update %s.%s', r, t, c);
      end loop;
    end loop;
  end loop;
end $$;

\echo case: the caps cut approved_via and rejection_note
do $$ declare s uuid; begin
  insert into public.dive_sites (name, approved_via, rejection_note)
    values ('cap probe', repeat('v', 60), repeat('n', 600)) returning id into s;
  assert (select length(approved_via) from public.dive_sites where id = s) = 40, 'approved_via was not cut to 40';
  assert (select length(rejection_note) from public.dive_sites where id = s) = 500, 'rejection_note was not cut to 500';
  insert into public.dive_centers (name, approved_via, rejection_note)
    values ('cap probe', repeat('v', 60), repeat('n', 600)) returning id into s;
  assert (select length(approved_via) from public.dive_centers where id = s) = 40, 'centre approved_via was not cut to 40';
  assert (select length(rejection_note) from public.dive_centers where id = s) = 500, 'centre rejection_note was not cut to 500';
end $$;

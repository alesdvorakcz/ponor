-- Minimal Supabase shim for a plain postgis/postgis image.
-- Fakes ONLY what the migration files reference (grep: auth.uid(), auth.users, roles
-- anon + authenticated), plus the two grants Supabase itself ships that a security-invoker
-- function body needs to reach those objects at all, and `auth.users.email` and `created_at` (the admin area's reads show both), which the list
-- query of supabase/README.md's *Applying #54* shows the owner (run.sh upgrade runs it), the two
-- stamps the auth server writes on a mail it has sent, which file 14's trigger counts (#14), and an
-- empty `cron.job`, which *Applying #57*'s and *#14*'s checks of the schedule read.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
end $$;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated;            -- Supabase grants this

create table if not exists auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz not null default now(),
  confirmation_sent_at timestamptz,
  recovery_sent_at timestamptz
);

create or replace function auth.uid() returns uuid
  language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
-- (execute on auth.uid() stays with PUBLIC, as on Supabase)

-- File 1 does `create schema if not exists extensions`; Supabase pre-creates it and grants
-- usage to the API roles. Without this grant every security-invoker call to
-- extensions.similarity / st_* / unaccent would raise "permission denied for schema extensions".
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated;      -- Supabase grants this

-- Supabase's default privileges on the public schema: every new table and function is
-- open to the API roles until a migration revokes it, so revokes are tested for real.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
grant usage on schema public to anon, authenticated;

-- pg_cron's job table, empty, with the columns *Applying #57*'s check reads. The image has no
-- pg_cron, pg_net or Vault, so file 12 schedules nothing here (its guard asks pg_extension, which
-- this does not touch), and the check answers no row, after a whole paste and a partial one alike.
create schema if not exists cron;
create table if not exists cron.job (
  jobid bigint generated always as identity primary key,
  schedule text not null,
  command text not null,
  jobname text,
  active boolean not null default true
);

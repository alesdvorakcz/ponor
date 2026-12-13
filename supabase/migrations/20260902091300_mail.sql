-- Ponor · #14 · 14 of 14 — how many mails a day has left
--
-- The auth server sends two mails to divers, *confirm your email* and *choose a new password*,
-- through a provider (Resend) that sends a hundred a day for nothing and refuses the rest. A refused
-- confirmation means no account, so the app has to know before anybody fills a form in. This file
-- holds what that takes:
--
--   mail_settings          how many mails the provider sends in a day (no row: 100; null: no limit)
--   mail_days              one row per day: how many auth mails went out, and whether the admin was
--                          warned. No address and no account
--   mail_day_limit()       the setting, with its default
--   count_auth_mail()      the trigger on `auth.users` that adds one per mail
--   mail_limit_reached(text)
--                          the one question a guest asks: can this mail still go today, yes or no
--   send_mail_warning()    one mail to the admin when sixty of the hundred are gone; scheduled every
--                          quarter of an hour where `pg_cron` and `pg_net` are on
--
-- File 12's morning summary reads `mail_days` too, for yesterday's line.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY A TRIGGER, AND NOT A SUM OVER THE ACCOUNTS. The auth server stamps `confirmation_sent_at` and
-- `recovery_sent_at` when a mail has gone, but it keeps only the last stamp of each: somebody who asks
-- twice would count once, and on a busy day the sum would stay under the limit while the provider
-- already refuses. The trigger sees every stamp as it is written. A refused mail writes none, so it is
-- not counted, and a sign-up that is rolled back takes its count with it.
--
-- THE SIGN-UP PATH. The trigger runs inside the auth server's own transaction, so nothing in it may
-- fail or wait: the whole body is caught, and `lock_timeout` cuts a wait on the day's row short before
-- the statement's own timeout would, which no handler could catch. It names neither Vault nor the
-- network. That is why the warning is a job of its own and not a line in the trigger.
--
-- TEN AND THREE. New account closes at `limit - 10` and *Forgot password?* at `limit - 3`. Without the
-- difference, the day's last new accounts would lock every diver who already has one out of a reset.
-- The last three are for what is not counted here: the admin's own two mails, and tests by hand.
--
-- DAYS ARE UTC, because the provider counts in UTC. `day` is text (`YYYY-MM-DD`), as every calendar
-- date in this schema is.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements, `create or replace
-- function`, `create or replace trigger` (never a `drop trigger`, which only the owner of
-- `auth.users` may do, and the SQL editor's role is not it), and the schedule, which `cron.schedule`
-- updates in place. Pasting this file twice changes nothing.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── The two tables ──────────────────────────────────────────────────────────────────────
--
-- Closed to every client role, as file 10's `review_settings` is: RLS on, no policy, no privilege.

-- At most one row, the owner's, written in Studio when the plan at the provider changes. This file
-- writes none, so a second paste never puts a changed limit back.
create table if not exists public.mail_settings (
  id integer primary key default 1,
  day_limit integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mail_settings enable row level security;
revoke all on table public.mail_settings from anon, authenticated;

create table if not exists public.mail_days (
  day text primary key,
  sent integer not null default 0,
  warned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mail_days enable row level security;
revoke all on table public.mail_days from anon, authenticated;


-- ─── The limit ───────────────────────────────────────────────────────────────────────────

-- 100 with no row; otherwise the row's value, and a null there is *no daily limit*, the paid plan.
create or replace function public.mail_day_limit()
  returns integer
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_limit integer;
begin
  select m.day_limit into v_limit from public.mail_settings as m order by m.id limit 1;
  if not found then
    return 100;
  end if;
  return v_limit;
end;
$$;

revoke all on function public.mail_day_limit() from public, anon, authenticated;


-- ─── The count ───────────────────────────────────────────────────────────────────────────

create or replace function public.count_auth_mail()
  returns trigger
  language plpgsql
  volatile
  security definer
  set search_path = ''
  set lock_timeout = '1s'
as $$
begin
  begin
    insert into public.mail_days as d (day, sent)
      values (to_char(now() at time zone 'utc', 'YYYY-MM-DD'), 1)
      on conflict (day) do update set sent = d.sent + 1, updated_at = now();
  exception when others then
    raise warning 'public.count_auth_mail: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function public.count_auth_mail() from public, anon, authenticated;

create or replace trigger count_auth_mail
  after update of confirmation_sent_at, recovery_sent_at on auth.users
  for each row when (
    (new.confirmation_sent_at is not null and new.confirmation_sent_at is distinct from old.confirmation_sent_at)
    or (new.recovery_sent_at is not null and new.recovery_sent_at is distinct from old.recovery_sent_at))
  execute function public.count_auth_mail();


-- ─── The question ────────────────────────────────────────────────────────────────────────

-- Asked by a phone with no account, so it answers a guest, and it says yes or no: no count, no limit
-- and no day. `p_mail` is which mail: `confirm`, a new account's, or `reset`, a new password's.
create or replace function public.mail_limit_reached(p_mail text)
  returns boolean
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_kept integer := case p_mail when 'confirm' then 10 when 'reset' then 3 end;
  v_limit integer := public.mail_day_limit();
begin
  if v_kept is null then
    raise exception 'no such mail' using errcode = '22023';
  end if;
  if v_limit is null then
    return false;
  end if;
  return coalesce((select d.sent from public.mail_days as d
                    where d.day = to_char(now() at time zone 'utc', 'YYYY-MM-DD')), 0) >= v_limit - v_kept;
end;
$$;

revoke all on function public.mail_limit_reached(text) from public, anon, authenticated;
grant execute on function public.mail_limit_reached(text) to anon, authenticated;


-- ─── The warning ─────────────────────────────────────────────────────────────────────────

-- The same day, once, when sixty of the hundred are gone: in time to move to the paid plan before
-- anybody is turned away. Marked only when the mail was handed over, so a project whose key is not
-- there yet, or is, an hour later, still hears.
create or replace function public.send_mail_warning()
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_day text := to_char(now() at time zone 'utc', 'YYYY-MM-DD');
  v_limit integer := public.mail_day_limit();
  v_sent integer;
begin
  if v_limit is null then
    return;
  end if;
  select d.sent into v_sent from public.mail_days as d where d.day = v_day and d.warned_at is null;
  if v_sent is null or v_sent < ceil(v_limit * 0.6) then
    return;
  end if;

  if public.send_admin_mail(
    format('Ponor: %s of today''s %s mails sent', v_sent, v_limit),
    concat_ws(chr(10),
      format('%s of today''s %s mails have gone out: confirmations and new passwords.', v_sent, v_limit),
      '',
      format('At %s Ponor stops offering new accounts until midnight UTC and tells divers to try tomorrow, '
             'because the provider refuses everything over %s.', v_limit - 10, v_limit),
      '',
      'To lift it today, move to the paid plan at Resend, then lift the limit in Ponor: supabase/README.md, "Applying #14".'))
  then
    update public.mail_days set warned_at = now(), updated_at = now() where day = v_day;
  end if;
end;
$$;

revoke all on function public.send_mail_warning() from public, anon, authenticated;

-- Every quarter of an hour, only where `pg_cron` and `pg_net` are both on, as file 12 schedules the
-- summary and for its reasons.
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_catalog.pg_extension where extname = 'pg_net') then
    perform cron.schedule('ponor-mail-warning', '*/15 * * * *', 'select public.send_mail_warning()');
  end if;
end $$;

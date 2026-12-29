-- Server-side tests for #14 (file 14, and file 12's `send_admin_mail`): the count of auth mails, the
-- one question a guest asks about it, and the admin's warning. One `\echo case: <name>` line before
-- each block.
-- Run: supabase/tests/run.sh fresh supabase/tests/mail.sql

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
-- True when the statement is refused with that SQLSTATE; any other error, and success, is false.
create function test.refuses(stmt text, code text) returns boolean language plpgsql as $$
begin
  execute stmt;
  return false;
exception when others then
  return sqlstate = code;
end $$;
grant execute on all functions in schema test to anon, authenticated;

-- Days as file 14 writes them: UTC, as Resend counts.
create function test.day(ago integer) returns text language sql as $$
  select to_char((now() at time zone 'utc')::date - ago, 'YYYY-MM-DD')
$$;
create function test.sent() returns integer language sql as $$
  select coalesce((select d.sent from public.mail_days as d where d.day = test.day(0)), 0)
$$;
-- Puts the day `ago` days back to a number of mails, or to no row at all (null).
create function test.put(ago integer, n integer) returns void language plpgsql as $$
begin
  delete from public.mail_days where day = test.day(ago);
  if n is not null then insert into public.mail_days (day, sent) values (test.day(ago), n); end if;
end $$;
-- What the two forms are told: `t,f` is New account closed and a reset still open.
create function test.closed() returns text language sql as $$
  select concat(public.mail_limit_reached('confirm')::text, ',', public.mail_limit_reached('reset')::text)
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000001401', 'first@example.test'),
  ('00000000-0000-0000-0000-000000001402', 'second@example.test');

\echo case: a first mail, a second mail to the same address and a reset count one each
do $$ declare u uuid := '00000000-0000-0000-0000-000000001401'; begin
  assert test.sent() = 0, format('%s before any mail', test.sent());
  update auth.users set confirmation_sent_at = now() where id = u;
  assert test.sent() = 1, format('%s after the first mail', test.sent());
  update auth.users set confirmation_sent_at = now() + interval '1 minute' where id = u;
  assert test.sent() = 2, format('%s after a second mail to the same address', test.sent());
  update auth.users set recovery_sent_at = now() where id = u;
  assert test.sent() = 3, format('%s after a reset', test.sent());
  update auth.users set confirmation_sent_at = now() + interval '2 minutes', recovery_sent_at = now() + interval '2 minutes' where id = u;
  assert test.sent() = 4, format('%s after one update of both stamps', test.sent());
  assert (select count(*) from public.mail_days) = 1, 'more than one row for one day';
end $$;

\echo case: an unrelated update counts nothing
do $$ declare u uuid := '00000000-0000-0000-0000-000000001401'; before integer := test.sent(); begin
  update auth.users set email = 'moved@example.test' where id = u;
  update auth.users set confirmation_sent_at = confirmation_sent_at, recovery_sent_at = recovery_sent_at where id = u;
  update auth.users set confirmation_sent_at = null where id = u;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000001403', 'third@example.test');
  delete from auth.users where id = '00000000-0000-0000-0000-000000001403';
  assert test.sent() = before, format('%s, not %s', test.sent(), before);
end $$;

\echo case: a mail whose transaction is rolled back is not counted
do $$ declare before integer := test.sent(); begin
  begin
    update auth.users set recovery_sent_at = now() + interval '1 hour' where id = '00000000-0000-0000-0000-000000001402';
    raise exception 'the provider refused the mail';
  exception when raise_exception then null; end;
  assert test.sent() = before, format('%s, not %s', test.sent(), before);
end $$;

\echo case: a count that fails leaves the mail standing
do $$ declare u uuid := '00000000-0000-0000-0000-000000001402'; before integer := test.sent(); begin
  alter table public.mail_days rename to mail_days_off;
  update auth.users set confirmation_sent_at = now() where id = u;
  alter table public.mail_days_off rename to mail_days;
  assert (select confirmation_sent_at from auth.users where id = u) is not null, 'the stamp was lost with the count';
  assert test.sent() = before, format('%s, not %s', test.sent(), before);
end $$;

-- A second session, through `dblink`, holds the count locked while a mail is stamped in this one: the
-- trigger gives up after its second, the mail stands, and only its count is lost. `statement_timeout`
-- is what a wait without an end would meet; on the project it would fail the sign-up itself. Each step
-- is a transaction of its own, because a read of the count in the one that asks for the lock would keep
-- the other session from ever getting it.
create extension dblink;
create table test.locked as select test.sent() as sent,
  (select u.confirmation_sent_at from auth.users as u where u.id = '00000000-0000-0000-0000-000000001402') as was;
select dblink_connect('other', 'dbname=' || current_database()) \g /dev/null
select dblink_exec('other', 'begin') \g /dev/null
select dblink_exec('other', 'lock table public.mail_days in access exclusive mode') \g /dev/null
set statement_timeout = '5s';
\echo case: a locked count leaves the mail standing, after a second at most
do $$ declare began timestamptz := clock_timestamp(); begin
  update auth.users set confirmation_sent_at = now() + interval '3 hours' where id = '00000000-0000-0000-0000-000000001402';
  assert clock_timestamp() - began between interval '0.9 seconds' and interval '3 seconds', format('it took %s', clock_timestamp() - began);
end $$;
reset statement_timeout;
select dblink_exec('other', 'rollback') \g /dev/null
select dblink_disconnect('other') \g /dev/null
do $$ begin
  assert (select u.confirmation_sent_at from auth.users as u where u.id = '00000000-0000-0000-0000-000000001402')
    is distinct from (select l.was from test.locked as l), 'the stamp was lost with the count';
  assert test.sent() = (select l.sent from test.locked as l), format('%s, not %s', test.sent(), (select l.sent from test.locked as l));
end $$;
drop extension dblink;

\echo case: New account closes ten before the limit and a reset three before it
do $$ begin
  delete from public.mail_days;
  assert (select count(*) from public.mail_settings) = 0, 'file 14 writes a setting';
  assert public.mail_day_limit() = 100, format('no row means %s', public.mail_day_limit());
  assert test.closed() = 'false,false', format('no mail today: %s', test.closed());
  perform test.put(0, 89); assert test.closed() = 'false,false', format('89: %s', test.closed());
  perform test.put(0, 90); assert test.closed() = 'true,false', format('90: %s', test.closed());
  perform test.put(0, 96); assert test.closed() = 'true,false', format('96: %s', test.closed());
  perform test.put(0, 97); assert test.closed() = 'true,true', format('97: %s', test.closed());
  perform test.put(0, 140); assert test.closed() = 'true,true', format('140: %s', test.closed());
end $$;

\echo case: another limit moves both, and no limit closes nothing
do $$ begin
  insert into public.mail_settings (day_limit) values (50);
  perform test.put(0, 39); assert test.closed() = 'false,false', format('39 of 50: %s', test.closed());
  perform test.put(0, 40); assert test.closed() = 'true,false', format('40 of 50: %s', test.closed());
  perform test.put(0, 47); assert test.closed() = 'true,true', format('47 of 50: %s', test.closed());
  -- As *Applying #14* gives the paid plan's line: the row may be there or not.
  insert into public.mail_settings (id, day_limit) values (1, null) on conflict (id) do update set day_limit = excluded.day_limit, updated_at = now();
  assert public.mail_day_limit() is null, format('a null limit reads %s', public.mail_day_limit());
  perform test.put(0, 5000); assert test.closed() = 'false,false', format('5000 with no limit: %s', test.closed());
  delete from public.mail_settings;
end $$;

\echo 'case: yesterday''s count closes nothing today'
do $$ begin
  delete from public.mail_days;
  perform test.put(1, 100);
  assert test.closed() = 'false,false', test.closed();
end $$;

\echo case: any other question is refused
do $$ begin
  assert test.refuses('select public.mail_limit_reached(''x'')', '22023'), 'x was answered';
  assert test.refuses('select public.mail_limit_reached(null)', '22023'), 'null was answered';
end $$;

\echo case: a guest and a diver ask the one question, and reach nothing else
do $$ declare refused int := 0; s text; begin
  perform test.as_guest();
  assert public.mail_limit_reached('confirm') is not null, 'a guest gets no answer';
  perform test.as_owner();
  perform test.as_user('00000000-0000-0000-0000-000000001401');
  assert public.mail_limit_reached('reset') is not null, 'a diver gets no answer';
  perform test.as_owner();
  foreach s in array array['select public.mail_day_limit()', 'select public.send_mail_warning()',
                           'select public.send_admin_mail(''a'', ''b'')', 'select * from public.mail_days',
                           'select * from public.mail_settings', 'insert into public.mail_settings (day_limit) values (null)'] loop
    perform test.as_guest();
    if test.refuses(s, '42501') then refused := refused + 1; end if;
    perform test.as_owner();
    perform test.as_user('00000000-0000-0000-0000-000000001401');
    if test.refuses(s, '42501') then refused := refused + 1; end if;
    perform test.as_owner();
  end loop;
  assert refused = 12, format('%s of 12 refused with 42501', refused);
end $$;

-- Stand-ins with the names the project's have, as in moderation.sql: pg_net's `net.http_post`,
-- recording each call instead of sending it, and Vault's `vault.decrypted_secrets`.
\echo case: send_admin_mail says whether it handed the mail over
do $$ begin
  assert to_regclass('vault.decrypted_secrets') is null and to_regnamespace('net') is null, 'the harness has Vault or pg_net';
  assert public.send_admin_mail('A subject', 'A text') is false, 'handed over without Vault and pg_net';
end $$;
create schema net;
create table test.posts (n serial, url text, body jsonb, params jsonb, headers jsonb, timeout_milliseconds integer);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
                              headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
                              timeout_milliseconds integer default 5000)
  returns bigint language plpgsql as $$
declare v_n bigint;
begin
  insert into test.posts (url, body, params, headers, timeout_milliseconds)
    values (url, body, params, headers, timeout_milliseconds) returning test.posts.n into v_n;
  return v_n;
end $$;
do $$ begin
  assert public.send_admin_mail('A subject', 'A text') is false, 'handed over without Vault';
end $$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values
  ('ponor_summary_to', 'admin@example.test'), ('ponor_summary_from', 'Ponor <support@example.test>'), ('ponor_mail_api_key', '  ');
do $$ declare got test.posts; begin
  assert public.send_admin_mail('A subject', 'A text') is false, 'handed over with a blank key';
  assert (select count(*) from test.posts) = 0, 'something was posted';
  update vault.decrypted_secrets set decrypted_secret = 're_test_not_a_key' where name = 'ponor_mail_api_key';
  assert public.send_admin_mail('A subject', 'A text') is true, 'not handed over with all three secrets';
  select * into strict got from test.posts;
  assert got.url = 'https://api.resend.com/emails', format('posted to %s', got.url);
  assert got.body = '{"from": "Ponor <support@example.test>", "to": "admin@example.test", "subject": "A subject", "text": "A text"}', format('posted %s', got.body);
  assert got.headers = '{"Authorization": "Bearer re_test_not_a_key", "Content-Type": "application/json"}', format('posted the headers %s', got.headers);
  delete from test.posts;
end $$;

\echo case: the warning goes once, at sixty of a hundred
do $$ declare got test.posts; begin
  delete from public.mail_days;
  perform public.send_mail_warning();
  perform test.put(0, 59);
  perform public.send_mail_warning();
  assert (select count(*) from test.posts) = 0, 'a warning before sixty';
  perform test.put(0, 60);
  perform public.send_mail_warning();
  select * into strict got from test.posts;
  assert got.body ->> 'subject' = 'Ponor: 60 of today''s 100 mails sent', got.body ->> 'subject';
  assert got.body ->> 'text' = concat_ws(chr(10),
    '60 of today''s 100 mails have gone out: confirmations and new passwords.',
    '',
    'At 90 Ponor stops offering new accounts until midnight UTC and tells divers to try tomorrow, because the provider refuses everything over 100.',
    '',
    'To lift it today, move to the paid plan at Resend, then lift the limit in Ponor: supabase/README.md, "Applying #14".'),
    got.body ->> 'text';
  assert (select warned_at from public.mail_days where day = test.day(0)) is not null, 'not marked as warned';
  update public.mail_days set sent = 88 where day = test.day(0);
  perform public.send_mail_warning();
  assert (select count(*) from test.posts) = 1, 'a second warning the same day';
  delete from test.posts;
end $$;

\echo case: with no daily limit there is no warning
do $$ begin
  insert into public.mail_settings (day_limit) values (null);
  perform test.put(0, 5000);
  perform public.send_mail_warning();
  assert (select count(*) from test.posts) = 0, 'a warning with no limit';
  delete from public.mail_settings;
end $$;

\echo case: a warning that could not be handed over is tried again
do $$ begin
  perform test.put(0, 71);
  update vault.decrypted_secrets set decrypted_secret = '' where name = 'ponor_mail_api_key';
  perform public.send_mail_warning();
  assert (select warned_at from public.mail_days where day = test.day(0)) is null, 'marked as warned with nothing sent';
  update vault.decrypted_secrets set decrypted_secret = 're_test_not_a_key' where name = 'ponor_mail_api_key';
  perform public.send_mail_warning();
  assert (select body ->> 'subject' from test.posts) = 'Ponor: 71 of today''s 100 mails sent', 'the second try sent no warning';
  delete from test.posts;
end $$;

-- File 12's morning summary, and yesterday's count in it. One open report is what waits.
create function test.waits(something boolean) returns void language plpgsql as $$
begin
  delete from public.reports;
  if something then
    insert into public.reports (id, kind, target_id, reported_by, reason, created_at) values
      ('00000000-0000-0000-0014-0000000000a1', 'site', '00000000-0000-0000-0014-0000000000b1',
       '00000000-0000-0000-0000-000000001402', 'spam', now() - interval '3 hours 5 minutes');
  end if;
end $$;

\echo 'case: while something waits, the summary says yesterday''s mails'
do $$ declare v jsonb; begin
  delete from public.mail_days;
  perform test.waits(true);
  perform test.put(0, 80);  -- today's, which is not yesterday's
  perform test.put(1, 63);
  v := public.admin_summary();
  assert v = jsonb_build_object(
    'subject', 'Ponor: 1 waiting for review',
    'text', E'Waiting in Ponor''s review queue:\n\n'
            '- 1 open report\n'
            '- no places in review\n'
            '- no open suggestions\n\n'
            'The oldest, a report, has waited 3 hours.\n\n'
            'Yesterday 63 of 100 mails went out.\n\n'
            'Open them at https://ponor.app/app/admin'), format('the summary reads %s', v);
  perform test.put(1, null);
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 0 of 100 mails went out.\n\n%', public.admin_summary() ->> 'text';
end $$;

\echo case: a day that closed New account is said so, from ninety on
do $$ begin
  perform test.put(1, 89);
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 89 of 100 mails went out.\n\n%', public.admin_summary() ->> 'text';
  perform test.put(1, 93);
  assert public.admin_summary() ->> 'text' like
    E'%\n\nYesterday 93 of 100 mails went out, so New account was closed for the rest of the day. The app told divers to try today.\n\n%',
    public.admin_summary() ->> 'text';
end $$;

\echo case: when nothing waits, a mail goes only after a day that reached sixty
do $$ begin
  perform test.waits(false);
  perform test.put(1, null);
  assert public.admin_summary() is null, 'a summary of nothing';
  perform test.put(1, 59);
  assert public.admin_summary() is null, 'a summary of fifty-nine';
  perform test.put(1, 60);
  assert public.admin_summary() = jsonb_build_object(
    'subject', 'Ponor: 60 of 100 mails sent yesterday',
    'text', E'Nothing waits in Ponor''s review queue.\n\nYesterday 60 of 100 mails went out.'), public.admin_summary()::text;
  perform test.put(1, 93);
  assert public.admin_summary() = jsonb_build_object(
    'subject', 'Ponor: 93 of 100 mails sent yesterday',
    'text', E'Nothing waits in Ponor''s review queue.\n\nYesterday 93 of 100 mails went out, so New account was closed for the rest of the day. The app told divers to try today.'),
    public.admin_summary()::text;
  perform public.send_admin_summary();
  assert (select body ->> 'subject' from test.posts) = 'Ponor: 93 of 100 mails sent yesterday', 'the quiet day''s mail was not sent';
  delete from test.posts;
end $$;

\echo case: with no daily limit the summary says nothing about mails
do $$ begin
  insert into public.mail_settings (day_limit) values (null);
  perform test.put(1, 5000);
  assert public.admin_summary() is null, 'a summary of a day without a limit';
  perform test.waits(true);
  assert public.admin_summary() ->> 'text' not like '%mails%', public.admin_summary() ->> 'text';
  assert public.admin_summary() ->> 'text' like E'%has waited 3 hours.\n\nOpen them at https://ponor.app/app/admin', public.admin_summary() ->> 'text';
  delete from public.mail_settings;
  perform test.waits(false);
end $$;

-- The paid plan around the release, and back: yesterday's count is measured against the limit it was
-- sent under, and the row says only when today's began (the review of PR #171).
\echo case: when the limit has changed since yesterday began, the count is given without it
do $$ declare yesterday timestamptz := ((now() at time zone 'utc')::date - 1)::timestamp at time zone 'utc'; begin
  insert into public.mail_settings (day_limit) values (100);  -- back on the free plan this morning
  perform test.put(1, 400);
  perform test.waits(false);
  assert public.admin_summary() is null, public.admin_summary()::text;
  perform test.waits(true);
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 400 mails went out.\n\nOpen them at%', public.admin_summary() ->> 'text';
  -- Changed in the middle of yesterday: New account was open for part of it.
  update public.mail_settings set updated_at = yesterday + interval '12 hours';
  perform test.put(1, 95);
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 95 mails went out.\n\n%', public.admin_summary() ->> 'text';
  update public.mail_settings set updated_at = yesterday;
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 95 mails went out.\n\n%', public.admin_summary() ->> 'text';
  -- In place before yesterday began: it held all day, and so does what it says.
  update public.mail_settings set updated_at = yesterday - interval '1 second';
  assert public.admin_summary() ->> 'text' like E'%\n\nYesterday 95 of 100 mails went out, so New account was closed for the rest of the day.%', public.admin_summary() ->> 'text';
  perform test.waits(false);
  assert public.admin_summary() ->> 'subject' = 'Ponor: 95 of 100 mails sent yesterday', public.admin_summary()::text;
  delete from public.mail_settings;
end $$;

-- run.sh upgrade (SECTION=57): what the project holds before #57, written onto `origin/main`'s files
-- 1-11 (no `reports`, no `flagged_words`, no `contributors.suspended_at` yet): a diver the admin
-- trusts, with a word of his on them; another diver's site in review; and the trusted diver's open
-- suggestion on a public site. So the paste's `alter table` meets a `contributors` row, and the
-- queue it rebuilds lists a place and a suggestion. Far from every place moderation.sql makes, and
-- its ids (`5e570000-…`) and stamps (2026-11-…) are its own, so a stamp the paste writes would show.
insert into auth.users (id, email) values
  ('5e570000-0000-0000-0000-0000000000d1', 'trusted@example.test'),
  ('5e570000-0000-0000-0000-0000000000d2', 'newcomer@example.test');

insert into public.contributors (user_id, trust, note, created_at, updated_at) values
  ('5e570000-0000-0000-0000-0000000000d1', 'always', 'Knows the coast', '2026-11-02', '2026-11-02');

create function pg_temp.spot(lat double precision, lon double precision) returns extensions.geography
  language sql immutable as $$ select extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography $$;

insert into public.dive_sites (id, name, location, status, approved_at, approved_via, created_by, created_at, updated_at) values
  ('5e570000-0000-0000-0000-000000000101', 'Upgrade Public Site', pg_temp.spot(-35.00, 140.00), 'active',
   '2026-11-01', 'import', null, '2026-11-01', '2026-11-01'),
  ('5e570000-0000-0000-0000-000000000102', 'Upgrade Site In Review', pg_temp.spot(-35.00, 140.10), 'pending',
   null, null, '5e570000-0000-0000-0000-0000000000d2', '2026-11-03', '2026-11-03');

insert into public.site_edits (id, site_id, suggested_by, fields, note, created_at, updated_at) values
  ('5e570000-0000-0000-0000-000000000301', '5e570000-0000-0000-0000-000000000101', '5e570000-0000-0000-0000-0000000000d1',
   '{"max_depth_m": 26}', 'From before #57', '2026-11-04', '2026-11-04');

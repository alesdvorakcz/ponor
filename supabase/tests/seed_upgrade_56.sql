-- run.sh upgrade (SECTION=56): what the project holds before #56, written onto `origin/main`'s files
-- 1-12: a public site and one open suggestion on it, so the daily summary has something to say and
-- *Applying #56*'s last check shows the line the paste changes. Ids (`5e560000-…`) and stamps
-- (2026-11-…) are its own.
insert into auth.users (id, email) values
  ('5e560000-0000-0000-0000-0000000000d1', 'suggester@example.test');

create function pg_temp.spot(lat double precision, lon double precision) returns extensions.geography
  language sql immutable as $$ select extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography $$;

insert into public.dive_sites (id, name, location, status, approved_at, approved_via, created_by, created_at, updated_at) values
  ('5e560000-0000-0000-0000-000000000101', 'Upgrade Public Site', pg_temp.spot(-35.00, 140.00), 'active',
   '2026-11-01', 'import', null, '2026-11-01', '2026-11-01');

insert into public.site_edits (id, site_id, suggested_by, fields, note, created_at, updated_at) values
  ('5e560000-0000-0000-0000-000000000301', '5e560000-0000-0000-0000-000000000101', '5e560000-0000-0000-0000-0000000000d1',
   '{"max_depth_m": 26}', 'From before #56', '2026-11-04', '2026-11-04');

-- run.sh upgrade (SECTION=55): what the project holds before #55, written onto `origin/main`'s files
-- 1-10 (no place_versions yet): a public site and a public centre, each with an open suggestion from a
-- diver, so the paste meets real rows. Far from every place own_versions.sql makes, and its ids and
-- stamps (2026-11-01) are its own, so a stamp the paste writes would show.
insert into auth.users (id, email) values
  ('5e550000-0000-0000-0000-0000000000d1', 'suggester@example.test'),
  ('5e550000-0000-0000-0000-0000000000d2', 'bystander@example.test');

create function pg_temp.spot(lat double precision, lon double precision) returns extensions.geography
  language sql immutable as $$ select extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography $$;

insert into public.dive_sites (id, name, location, status, approved_at, approved_via, max_depth_m, created_at, updated_at) values
  ('5e550000-0000-0000-0000-000000000101', 'Upgrade Public Site', pg_temp.spot(-30.00, 150.00), 'active',
   '2026-10-01', 'import', 20, '2026-10-01', '2026-11-01');
insert into public.dive_centers (id, name, location, status, approved_at, approved_via, created_at, updated_at) values
  ('5e550000-0000-0000-0000-000000000201', 'Upgrade Public Centre', pg_temp.spot(-30.00, 150.10), 'active',
   '2026-10-01', 'import', '2026-10-01', '2026-11-01');

-- Open suggestions from a diver, one for each place.
insert into public.site_edits (id, site_id, suggested_by, fields, note, created_at, updated_at) values
  ('5e550000-0000-0000-0000-000000000301', '5e550000-0000-0000-0000-000000000101', '5e550000-0000-0000-0000-0000000000d1',
   '{"max_depth_m": 24}', 'From before #55', '2026-10-11', '2026-11-01');
insert into public.center_edits (id, center_id, suggested_by, fields, note, created_at, updated_at) values
  ('5e550000-0000-0000-0000-000000000401', '5e550000-0000-0000-0000-000000000201', '5e550000-0000-0000-0000-0000000000d1',
   '{"phone": "+61 2 5550 0100"}', 'From before #55', '2026-10-12', '2026-11-01');

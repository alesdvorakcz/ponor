-- run.sh upgrade: the places a project holds before #54, one of each kind *Applying #54*'s
-- existing-places block sorts, written onto `origin/main`'s files 1–9 (no review columns yet).
-- Far from every place review.sql makes (60° N, 25° E), so its 2 km neighbourhoods stay its own.
-- Stamped 2026-11-01, so a stamp the paste writes shows. Two of them, 105 and 205, are the ones
-- the owner "takes off the list"; run.sh puts their ids into the block, as he would.
insert into auth.users (id, email) values
  ('5e540000-0000-0000-0000-0000000000d1', 'creator@example.test'),
  ('5e540000-0000-0000-0000-0000000000d2', 'other@example.test');

create function pg_temp.spot(lat double precision, lon double precision) returns extensions.geography
  language sql immutable as $$ select extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography $$;

insert into public.dive_sites (id, name, location, source, status, merged_into, created_by, created_at, updated_at, deleted_at) values
  ('5e540000-0000-0000-0000-000000000101', 'Upgrade OSM Site',       pg_temp.spot(60.00, 25.00), 'osm', 'active', null, null, '2026-10-01', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000102', 'Upgrade Merged Site',    pg_temp.spot(60.01, 25.00), null, 'merged', '5e540000-0000-0000-0000-000000000101',
                                                                     '5e540000-0000-0000-0000-0000000000d1', '2026-10-02', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000103', 'Upgrade Hidden Site',    null,                       null, 'hidden', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-03', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000104', 'Upgrade Kept Site',      pg_temp.spot(60.02, 25.00), null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-04', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000105', 'Upgrade Taken Off Site', pg_temp.spot(60.03, 25.00), null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-05', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000106', 'Upgrade Unplaced Site',  null,                       null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-06', '2026-11-01', null),
  ('5e540000-0000-0000-0000-000000000107', 'Upgrade Deleted Site',   pg_temp.spot(60.04, 25.00), null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-07', '2026-11-01', '2026-10-20'),
  ('5e540000-0000-0000-0000-000000000108', 'Upgrade Admin Site',     pg_temp.spot(60.05, 25.00), null, 'active', null, null, '2026-10-08', '2026-11-01', null);

insert into public.dive_centers (id, name, location, source, status, merged_into, created_by, created_at, updated_at) values
  ('5e540000-0000-0000-0000-000000000201', 'Upgrade OSM Centre',       pg_temp.spot(60.00, 25.10), 'osm', 'active', null, null, '2026-10-01', '2026-11-01'),
  ('5e540000-0000-0000-0000-000000000202', 'Upgrade Kept Centre',      pg_temp.spot(60.01, 25.10), null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-02', '2026-11-01'),
  ('5e540000-0000-0000-0000-000000000203', 'Upgrade Unplaced Centre',  null,                       null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-03', '2026-11-01'),
  ('5e540000-0000-0000-0000-000000000204', 'Upgrade Merged Centre',    pg_temp.spot(60.02, 25.10), null, 'merged', '5e540000-0000-0000-0000-000000000201',
                                                                       '5e540000-0000-0000-0000-0000000000d1', '2026-10-04', '2026-11-01'),
  ('5e540000-0000-0000-0000-000000000205', 'Upgrade Taken Off Centre', pg_temp.spot(60.03, 25.10), null, 'active', null, '5e540000-0000-0000-0000-0000000000d1', '2026-10-05', '2026-11-01');

-- Research on two of the diver's sites, and a suggestion filed before #54 (no `origin` yet).
insert into public.dive_site_details (site_id, current, created_at, updated_at) values
  ('5e540000-0000-0000-0000-000000000104', 'mild', '2026-10-10', '2026-11-01'),
  ('5e540000-0000-0000-0000-000000000105', 'strong', '2026-10-10', '2026-11-01');
insert into public.site_edits (id, site_id, suggested_by, fields, note, created_at, updated_at) values
  ('5e540000-0000-0000-0000-000000000301', '5e540000-0000-0000-0000-000000000104', '5e540000-0000-0000-0000-0000000000d2',
   '{"name": "Upgrade Kept Bay"}', 'From before #54', '2026-10-11', '2026-11-01');

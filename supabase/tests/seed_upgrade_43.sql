-- What the project holds before #43 is pasted: two divers, one with a name, a public site, and dives that
-- say nothing of sharing, since no build could. *Applying #43* must leave every one of them as it is, and
-- make no review of any.
insert into auth.users (id, email) values
  ('43000000-0000-0000-0000-0000000009a1', 'before-a@example.com'),
  ('43000000-0000-0000-0000-0000000009b2', 'before-b@example.com');
update public.profiles set display_name = 'Before A', dives_before = 12 where id = '43000000-0000-0000-0000-0000000009a1';
insert into public.dive_sites (id, name, location, status, approved_at) values
  ('43000000-0000-0000-0000-0000000009c1', 'Before', extensions.st_setsrid(extensions.st_makepoint(14.1, 45.0), 4326), 'active', now());
insert into public.dives (id, user_id, date, site_id, rating, visibility_m, notes, import_source) values
  ('43000000-0000-0000-0000-0000000009d1', '43000000-0000-0000-0000-0000000009a1', '2025-06-01', '43000000-0000-0000-0000-0000000009c1', 5, 20, 'before', null),
  ('43000000-0000-0000-0000-0000000009d2', '43000000-0000-0000-0000-0000000009b2', '2025-06-02', '43000000-0000-0000-0000-0000000009c1', 4, 15, null, 'suunto');

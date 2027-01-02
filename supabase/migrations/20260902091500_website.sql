-- Ponor · #181 · 16 of 16 — what the public website asks: the catalogue, one question per page
--
-- The website (`website/`) is written on a server for people with no account and for search engines. It
-- keeps no copy of the catalogue, so each of its pages asks one of these and gets everything it shows:
--
--   website_index()                how many sites, confirmed sites and centres, in all and per country,
--                                  and how many sites per region
--   website_places(region, country)
--                                  the short list of sites and centres: of a region, of a country, or whole
--   website_site(end)              one site, its region, its research, the six nearest, and the dive
--                                  centres that go there
--   website_centre(end)            one dive centre, the sites it goes to and the six nearest to it
--   website_search(text)           the places whose name holds the text
--   website_look(ends)             what the front page needs of the places it names itself
--
-- An `end` is the last twelve characters of a place's id, which is how a page's address names it.
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHAT IS PUBLIC IS SAID HERE, NOT LEFT TO RLS. A guest may read hidden and merged rows (file 3), because
-- a phone has to be told about them; a page for everybody may not show them. So every read of a place
-- below asks the same three things: approved, `status = 'active'`, not deleted.
--
-- ONE ANSWER FOR EVERYBODY. A finished page is kept and shown to whoever comes next, so an answer may
-- not depend on who asked. `approved_at is not null` is what file 3 already asks for a guest; said here
-- it holds for a signed-in caller too, whose own places in review would otherwise be in it.
--
-- EVERY KEY IS WRITTEN OUT, never `to_jsonb(row)`: who made a place and how it was approved stay on the
-- server, and a column added later stays there too until somebody adds it on purpose.
--
-- THE SHORT ROW IS AN ARRAY, since the whole list is what the website's map and suggestions download;
-- names of keys would be most of it. It is written the same in `website_places` and `website_search`,
-- and `near` the same in `website_site` and `website_centre`, as `goes` is (src/db/websiteRpcParity.test.ts).
--
-- RE-RUNNING: `create or replace function`, the revokes and the grants. Pasting this file twice changes
-- nothing. It adds functions and touches nothing that exists.
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── website_index — the figures ─────────────────────────────────────────────────────────
--
-- A place without a country counts in the totals alone, and a region without a public site is left out.
create or replace function public.website_index()
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  with sites as (
    select s.country, s.region_id, s.research is not distinct from 'verified' as confirmed
      from public.dive_sites as s
     where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
  ), centres as (
    select c.country
      from public.dive_centers as c
     where c.approved_at is not null and c.status = 'active' and c.deleted_at is null
  ), countries as (
    select p.country, count(*) filter (where p.is_site) as sites, count(*) filter (where p.confirmed) as confirmed,
           count(*) filter (where not p.is_site) as centres
      from (select sites.country, true as is_site, sites.confirmed from sites
            union all
            select centres.country, false, false from centres) as p
     where p.country is not null
     group by p.country
  ), regions as (
    select r.id, r.name, count(*) as sites
      from public.dive_regions as r
      join sites on sites.region_id = r.id
     where r.deleted_at is null
     group by r.id, r.name
  )
  select jsonb_build_object(
    'sites', (select count(*) from sites),
    'confirmed', (select count(*) from sites where sites.confirmed),
    'centres', (select count(*) from centres),
    'countries', (select coalesce(jsonb_agg(jsonb_build_object(
                           'country', n.country, 'sites', n.sites, 'confirmed', n.confirmed, 'centres', n.centres)
                           order by n.country collate "C"), '[]'::jsonb)
                    from countries as n),
    'regions', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'sites', g.sites)
                         order by public.name_fold(g.name) collate "C", g.id), '[]'::jsonb)
                  from regions as g)
  );
$$;


-- ─── website_places — the short list ─────────────────────────────────────────────────────
--
-- A site: end, name, other names (0 for none), latitude, longitude, country, region, kinds, the least and
-- the greatest depth, research, notice. A centre: end, name, latitude, longitude, country, services. A position has
-- five places, which is a metre. A centre has no region, so a region's list has none.
create or replace function public.website_places(p_region uuid default null, p_country text default null)
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select jsonb_build_object(
    'sites', (
      select coalesce(jsonb_agg(jsonb_build_array(
               right(s.id::text, 12), s.name, case when s.alt_names = '[]'::jsonb then '0'::jsonb else s.alt_names end,
               round(extensions.st_y(s.location::extensions.geometry)::numeric, 5)::double precision,
               round(extensions.st_x(s.location::extensions.geometry)::numeric, 5)::double precision,
               s.country, s.region_id, s.site_types, s.min_depth_m, s.max_depth_m, s.research, s.notice)
               order by public.name_fold(s.name) collate "C", s.id), '[]'::jsonb)
        from public.dive_sites as s
       where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
         and (p_region is null or s.region_id = p_region)
         and (p_country is null or s.country = p_country)
    ),
    'centres', (
      select coalesce(jsonb_agg(jsonb_build_array(
               right(c.id::text, 12), c.name,
               round(extensions.st_y(c.location::extensions.geometry)::numeric, 5)::double precision,
               round(extensions.st_x(c.location::extensions.geometry)::numeric, 5)::double precision,
               c.country, c.services)
               order by public.name_fold(c.name) collate "C", c.id), '[]'::jsonb)
        from public.dive_centers as c
       where c.approved_at is not null and c.status = 'active' and c.deleted_at is null
         and p_region is null
         and (p_country is null or c.country = p_country)
    )
  );
$$;


-- ─── website_site — one site's page ──────────────────────────────────────────────────────
--
-- Null when nobody has the end, or when the place was never public. `gone` when it was and no longer is.
-- `merged` with the survivor's end and name; one step, since `merge_place` (file 10) allows no chains, and
-- a survivor that is not public is `gone`. Should two rows share an end, the older one answers. `centres`
-- are the dive centres that go there, the ten nearest and how many there are.
create or replace function public.website_site(p_end text)
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  with found as (
    select s.*
      from public.dive_sites as s
     where p_end ~ '^[0-9a-f]{12}$' and right(s.id::text, 12) = p_end and s.approved_at is not null
     order by s.created_at, s.id
     limit 1
  )
  select case
    when f.status = 'active' and f.deleted_at is null then jsonb_build_object(
      'state', 'active',
      'site', jsonb_build_object(
        'id', f.id,
        'name', f.name,
        'country', f.country,
        'latitude', extensions.st_y(f.location::extensions.geometry),
        'longitude', extensions.st_x(f.location::extensions.geometry),
        'salinity', f.salinity,
        'water_body', f.water_body,
        'entry', f.entry,
        'min_depth_m', f.min_depth_m,
        'max_depth_m', f.max_depth_m,
        'altitude_m', f.altitude_m,
        'site_types', f.site_types,
        'suitable_for', f.suitable_for,
        'alt_names', f.alt_names,
        'description', f.description,
        'wreck_name', f.wreck_name,
        'wreck_sunk_year', f.wreck_sunk_year,
        'research', f.research,
        'notice', f.notice,
        'source', f.source,
        'pictures', f.pictures,
        'updated_at', public.iso_z(f.updated_at)
      ),
      'region', (select jsonb_build_object('id', r.id, 'name', r.name)
                   from public.dive_regions as r
                  where r.id = f.region_id and r.deleted_at is null),
      'details', public.site_details(f.id),
      'near', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'end', right(n.id::text, 12), 'name', n.name, 'site_types', n.site_types, 'min_depth_m', n.min_depth_m,
                 'max_depth_m', n.max_depth_m, 'research', n.research, 'notice', n.notice,
                 'latitude', round(extensions.st_y(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'longitude', round(extensions.st_x(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'distance_km', round((n.distance_m / 1000)::numeric, 2)::double precision)
                 order by n.distance_m, n.id), '[]'::jsonb)
          from (select s.*, extensions.st_distance(s.location, f.location) as distance_m
                  from public.dive_sites as s
                 where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
                   and s.id <> f.id
                   and extensions.st_dwithin(s.location, f.location, 50000)
                 order by distance_m, s.id
                 limit 6) as n
      ),
      'centres', (
        select jsonb_build_object('total', count(*), 'nearest', coalesce(jsonb_agg(jsonb_build_object(
                 'end', right(n.id::text, 12), 'name', n.name, 'services', n.services, 'agencies', n.agencies,
                 'distance_km', round((n.distance_m / 1000)::numeric, 2)::double precision)
                 order by n.place) filter (where n.place <= 10), '[]'::jsonb))
          from (select c.*, extensions.st_distance(c.location, f.location) as distance_m,
                       row_number() over (order by extensions.st_distance(c.location, f.location), c.id) as place
                  from public.dive_centers as c
                 where c.approved_at is not null and c.status = 'active' and c.deleted_at is null
                   and c.site_ids ? f.id::text) as n
      )
    )
    else coalesce(
      (select jsonb_build_object('state', 'merged', 'end', right(k.id::text, 12), 'name', k.name)
         from public.dive_sites as k
        where f.status = 'merged' and f.deleted_at is null and k.id = f.merged_into
          and k.approved_at is not null and k.status = 'active' and k.deleted_at is null),
      jsonb_build_object('state', 'gone'))
    end
    from found as f;
$$;


-- ─── website_centre — one dive centre's page ─────────────────────────────────────────────
--
-- The same states as a site's. `goes` are the sites it goes to, by its own website (`site_ids`, #196), and
-- `near` the ones nearest to it, for a centre nobody has read that of. A site that is not public is passed
-- over, as every reader of `site_ids` does.
create or replace function public.website_centre(p_end text)
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  with found as (
    select c.*
      from public.dive_centers as c
     where p_end ~ '^[0-9a-f]{12}$' and right(c.id::text, 12) = p_end and c.approved_at is not null
     order by c.created_at, c.id
     limit 1
  )
  select case
    when f.status = 'active' and f.deleted_at is null then jsonb_build_object(
      'state', 'active',
      'centre', jsonb_build_object(
        'id', f.id,
        'name', f.name,
        'country', f.country,
        'latitude', extensions.st_y(f.location::extensions.geometry),
        'longitude', extensions.st_x(f.location::extensions.geometry),
        'website', f.website,
        'address', f.address,
        'phone', f.phone,
        'email', f.email,
        'opening_hours', f.opening_hours,
        'services', f.services,
        'agencies', f.agencies,
        'description', f.description,
        'source', f.source,
        'updated_at', public.iso_z(f.updated_at)
      ),
      'near', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'end', right(n.id::text, 12), 'name', n.name, 'site_types', n.site_types, 'min_depth_m', n.min_depth_m,
                 'max_depth_m', n.max_depth_m, 'research', n.research, 'notice', n.notice,
                 'latitude', round(extensions.st_y(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'longitude', round(extensions.st_x(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'distance_km', round((n.distance_m / 1000)::numeric, 2)::double precision)
                 order by n.distance_m, n.id), '[]'::jsonb)
          from (select s.*, extensions.st_distance(s.location, f.location) as distance_m
                  from public.dive_sites as s
                 where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
                   and s.id <> f.id
                   and extensions.st_dwithin(s.location, f.location, 50000)
                 order by distance_m, s.id
                 limit 6) as n
      ),
      'goes', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'end', right(n.id::text, 12), 'name', n.name, 'site_types', n.site_types, 'min_depth_m', n.min_depth_m,
                 'max_depth_m', n.max_depth_m, 'research', n.research, 'notice', n.notice,
                 'latitude', round(extensions.st_y(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'longitude', round(extensions.st_x(n.location::extensions.geometry)::numeric, 5)::double precision,
                 'distance_km', round((n.distance_m / 1000)::numeric, 2)::double precision)
                 order by n.distance_m, n.id), '[]'::jsonb)
          from (select s.*, extensions.st_distance(s.location, f.location) as distance_m
                  from public.dive_sites as s
                 where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
                   and f.site_ids ? s.id::text) as n
      )
    )
    else coalesce(
      (select jsonb_build_object('state', 'merged', 'end', right(k.id::text, 12), 'name', k.name)
         from public.dive_centers as k
        where f.status = 'merged' and f.deleted_at is null and k.id = f.merged_into
          and k.approved_at is not null and k.status = 'active' and k.deleted_at is null),
      jsonb_build_object('state', 'gone'))
    end
    from found as f;
$$;


-- ─── website_search — the results page ───────────────────────────────────────────────────
--
-- The text anywhere in a name, or in one of a site's other names, both folded (`name_fold`, file 6), as the
-- app's own lists match; `search_sites` compares whole names and finds no *elph* in *Elphinstone Reef*.
-- `position`, not `like`: a percent sign or an underscore is a letter here. Names that begin with the text
-- come first, then sites before centres, then by name; a hundred rows in all, and `total` counts them all.
create or replace function public.website_search(p_text text)
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  with wanted as (
    select w.folded from (select public.name_fold(left(p_text, 100)) as folded) as w where w.folded <> ''
  ), found as (
    select s.id, true as is_site, public.name_fold(s.name) as folded, w.folded as text
      from wanted as w
      join public.dive_sites as s
        on position(w.folded in public.name_fold(s.name)) > 0
           or exists (select 1 from unnest(public.folded_names(s.alt_names)) as o (folded) where position(w.folded in o.folded) > 0)
     where s.approved_at is not null and s.status = 'active' and s.deleted_at is null
    union all
    select c.id, false, public.name_fold(c.name), w.folded
      from wanted as w
      join public.dive_centers as c on position(w.folded in public.name_fold(c.name)) > 0
     where c.approved_at is not null and c.status = 'active' and c.deleted_at is null
  ), placed as (
    select f.id, f.is_site,
           row_number() over (order by coalesce(starts_with(f.folded, f.text), false) desc, f.is_site desc, f.folded collate "C", f.id) as place
      from found as f
  )
  select jsonb_build_object(
    'total', (select count(*) from found),
    'sites', (
      select coalesce(jsonb_agg(jsonb_build_array(
               right(s.id::text, 12), s.name, case when s.alt_names = '[]'::jsonb then '0'::jsonb else s.alt_names end,
               round(extensions.st_y(s.location::extensions.geometry)::numeric, 5)::double precision,
               round(extensions.st_x(s.location::extensions.geometry)::numeric, 5)::double precision,
               s.country, s.region_id, s.site_types, s.min_depth_m, s.max_depth_m, s.research, s.notice)
               order by p.place), '[]'::jsonb)
        from placed as p
        join public.dive_sites as s on s.id = p.id
       where p.is_site and p.place <= 100
         and s.approved_at is not null and s.status = 'active' and s.deleted_at is null
    ),
    'centres', (
      select coalesce(jsonb_agg(jsonb_build_array(
               right(c.id::text, 12), c.name,
               round(extensions.st_y(c.location::extensions.geometry)::numeric, 5)::double precision,
               round(extensions.st_x(c.location::extensions.geometry)::numeric, 5)::double precision,
               c.country, c.services)
               order by p.place), '[]'::jsonb)
        from placed as p
        join public.dive_centers as c on c.id = p.id
       where not p.is_site and p.place <= 100
         and c.approved_at is not null and c.status = 'active' and c.deleted_at is null
    )
  );
$$;


-- ─── website_look — the places the front page names ─────────────────────────────────────
--
-- The places worth a look are a list in the website's own code (#181), and `website_places` has what they are
-- called. This says the rest (#274), for each of the first hundred ends asked: `[end, pictures]` under it. The end
-- is the place's own, or its survivor's when it was merged, so the list outlives a merge. An end nobody has, or
-- whose place is not public, is not in the answer. Should two rows share an end, the older one answers.
create or replace function public.website_look(p_ends text[])
  returns jsonb
  language sql
  stable
  security invoker
  set search_path = ''
as $$
  select coalesce(jsonb_object_agg(a.an_end, jsonb_build_array(right(s.id::text, 12), s.pictures) order by f.created_at desc, f.id desc), '{}'::jsonb)
    from (select distinct u.an_end from unnest(p_ends) with ordinality as u (an_end, nth) where u.nth <= 100) as a
    join public.dive_sites as f on right(f.id::text, 12) = a.an_end and f.approved_at is not null and f.deleted_at is null
    join public.dive_sites as s on s.id = case when f.status = 'merged' then f.merged_into else f.id end
   where s.approved_at is not null and s.status = 'active' and s.deleted_at is null;
$$;


-- ─── Who may ask ─────────────────────────────────────────────────────────────────────────
--
-- Everybody: the website asks with the publishable key and no session. Revoked from all three by name
-- first (#60).

revoke all on function public.website_index() from public, anon, authenticated;
revoke all on function public.website_places(uuid, text) from public, anon, authenticated;
revoke all on function public.website_site(text) from public, anon, authenticated;
revoke all on function public.website_centre(text) from public, anon, authenticated;
revoke all on function public.website_search(text) from public, anon, authenticated;
revoke all on function public.website_look(text[]) from public, anon, authenticated;

grant execute on function public.website_index() to anon, authenticated;
grant execute on function public.website_places(uuid, text) to anon, authenticated;
grant execute on function public.website_site(text) to anon, authenticated;
grant execute on function public.website_centre(text) to anon, authenticated;
grant execute on function public.website_search(text) to anon, authenticated;
grant execute on function public.website_look(text[]) to anon, authenticated;

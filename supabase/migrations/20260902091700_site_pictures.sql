-- Ponor · #267 · 18 of 18 — a dive site's own pictures
--
-- A site's page shows a picture of the place, where a free one exists, with its credit under it. What the
-- page draws is on the site, `dive_sites.pictures` (file 2): a short list every phone pulls with the place.
-- This file holds what the list is made from, which stays on the server, and the one function that writes it.
--
--   site_pictures           one row per site and picture: whose it is, under which licence, and who says so
--   refresh_site_pictures   renders the list of the sites it is given from their rows
--   set_site_picture        takes one picture off a place, or puts it back, in Studio
--   move_site_pictures      a merge takes the pictures to the survivor — for file 10
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- THE FILES ARE NOT HERE. `file` is a name, and the picture stands at ponor.app/photos/<file>
-- (DESIGN.md §4). `width` and `height` are the file's own pixels, and `top` is how many of the height are
-- the picture's blurred continuation under the page's bar. `preview` is the whole file 24 pixels wide, as
-- base64, which a page draws before the picture is there.
--
-- WHOSE IT IS. `kind` is what the picture shows (`photo`, `model`, `area` …), `year` when it was made and only
-- if that is known, `author` null for an unknown one, `licence` the word `public_domain` or the licence's own
-- name, `licence_url` its text and `source` the page the picture was taken from. Words, never checked (§10).
-- CC BY and CC BY-SA ask for all of it beside the picture, so a row without a licence is refused.
--
-- WHO SAYS SO. `origin` is `import` or `person`. The loader (scripts/pictures/) adds, renews and deletes the
-- import's rows and never touches a person's. `removed_at` takes a picture off whoever put it there, and the
-- loader leaves it: what an admin took off stays off, whatever a later run brings.
--
-- ONE FUNCTION MAKES THE LIST. Whatever changes a row ends with `refresh_site_pictures`: the loader, a merge,
-- the admin. It writes a site only where the list differs, with a new `updated_at`, so every phone pulls a
-- changed site and nobody pulls one that says the same. At most five, in `position`'s order; the pages show
-- the first.
--
-- RE-RUNNING: `create table if not exists`, the idempotent RLS statements and `create or replace function`,
-- so pasting this file twice changes nothing. A project that has file 2 already needs its `pictures` first
-- (supabase/README.md, *Applying #267*).
-- ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.site_pictures (
  site_id uuid not null references public.dive_sites (id),
  file text not null,
  origin text not null,
  position integer not null default 1,
  width integer not null,
  height integer not null,
  top integer not null default 0,
  preview text,
  kind text not null default 'photo',
  year integer,
  author text,
  licence text not null,
  licence_url text,
  source text,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (site_id, file)
);

alter table public.site_pictures enable row level security;
revoke all on table public.site_pictures from anon, authenticated;

-- Writes the list of each of `p_sites` from its rows, and returns the ones it changed: the loader stamps
-- those once more at the end of its run. THE SITES ARE LOCKED FIRST, in a statement of its own and in the
-- order of their ids, for the reasons file 17 gives at `refresh_center_sites`.
create or replace function public.refresh_site_pictures(p_sites uuid[])
  returns setof uuid
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform 1 from public.dive_sites as s where s.id = any (p_sites) order by s.id for no key update;

  return query
    update public.dive_sites as s
       set pictures = lists.pictures, updated_at = now()
      from (select asked.id,
                   (select coalesce(jsonb_agg(jsonb_build_object(
                             'file', shown.file, 'width', shown.width, 'height', shown.height, 'top', shown.top,
                             'preview', shown.preview, 'kind', shown.kind, 'year', shown.year, 'author', shown.author,
                             'licence', shown.licence, 'licence_url', shown.licence_url, 'source', shown.source)
                             order by shown.position, shown.file), '[]'::jsonb)
                      from (select p.*
                              from public.site_pictures as p
                             where p.site_id = asked.id and p.removed_at is null
                             order by p.position, p.file
                             limit 5) as shown) as pictures
              from (select distinct unnest(p_sites) as id) as asked) as lists
     where s.id = lists.id and s.pictures is distinct from lists.pictures
    returning s.id;
end;
$$;

-- The admin's word on one picture of one place: off it, or back on it. What takes a picture down at its
-- author's request, asked for each place that has it. A picture the place does not have is P0002.
create or replace function public.set_site_picture(p_site uuid, p_file text, p_on boolean)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  if p_on is null then
    raise exception 'set_site_picture: say true or false' using errcode = '22023';
  end if;
  update public.site_pictures as p
     set removed_at = case when p_on then null else coalesce(p.removed_at, now()) end, updated_at = now()
   where p.site_id = p_site and p.file = p_file;
  if not found then
    raise exception 'set_site_picture: % has no picture %', p_site, p_file using errcode = 'P0002';
  end if;
  perform public.refresh_site_pictures(array[p_site]);
end;
$$;

-- `merge_place` moved the site `p_id` into `p_into`: its pictures go along, after the survivor's own, so the
-- page that stays keeps the picture it had. One both have stays the survivor's, and if an admin took it off
-- either of them it stays off. The merged site is left with an empty list.
create or replace function public.move_site_pictures(p_id uuid, p_into uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_after integer := (select coalesce(max(p.position), 0) from public.site_pictures as p where p.site_id = p_into);
begin
  with gone as (
    delete from public.site_pictures as p where p.site_id = p_id returning p.*
  )
  insert into public.site_pictures as p (site_id, file, origin, position, width, height, top, preview, kind, year, author,
                                         licence, licence_url, source, removed_at, created_at, updated_at)
    select p_into, g.file, g.origin, v_after + g.position, g.width, g.height, g.top, g.preview, g.kind, g.year, g.author,
           g.licence, g.licence_url, g.source, g.removed_at, g.created_at, now()
      from gone as g
  on conflict (site_id, file) do update
     set removed_at = excluded.removed_at, updated_at = now()
   where p.removed_at is null and excluded.removed_at is not null;

  perform public.refresh_site_pictures(array[p_id, p_into]);
end;
$$;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Nobody but the owner: Studio, the loader, and `merge_place`, which runs as its owner. Revoked from both
-- client roles by name as well as from PUBLIC (#60).
revoke all on function public.refresh_site_pictures(uuid[]) from public, anon, authenticated;
revoke all on function public.set_site_picture(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.move_site_pictures(uuid, uuid) from public, anon, authenticated;

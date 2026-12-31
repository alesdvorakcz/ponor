-- Ponor · #196 · 17 of 17 — the sites a dive centre goes to
--
-- A centre's page is to say where the centre takes divers. The list itself is on the centre,
-- `dive_centers.site_ids` (file 2): a set of site ids every phone pulls with the centre, as a dive
-- carries the ids of its gear. This file holds what the list is made from, which stays on the server,
-- and the one function that writes it.
--
--   center_site_links        one row per centre and site: who says so, and with what evidence
--   refresh_center_sites     renders the list of the centres it is given from their rows
--   set_center_site          the owner's word on one link, in Studio
--   move_center_site_links   a merge takes the links to the survivor — for file 10
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHO SAYS SO. `origin` is `research` or `person`. The research import (scripts/catalogue/) adds, renews
-- and deletes research's rows as research changes its mind, and never touches a person's. So a person's
-- *it does not go there* has to be a row too: `removed_at` keeps it, and the site stays out of the list
-- whatever research says later. A word, never checked (§10).
--
-- `evidence` is research's: { name, quote, url, read_at, place }, what the centre calls the site, the
-- words and the page that say so, when it was read, and the research repository's own id of the place.
-- Quotes from other people's pages are evidence and never content, so no client role can read this table
-- (as `dive_site_facts`, file 9). A person's row has `{}`.
--
-- ONE FUNCTION MAKES THE LIST. Whatever changes a link ends with `refresh_center_sites`: the import, a
-- merge, the owner. It writes a centre only where the list differs, with a new `updated_at`, so every
-- phone pulls a changed centre and nobody pulls one that says the same. The ids stand in their own order,
-- so the list never changes for no reason; whoever shows it sorts it.
--
-- A SITE THAT IS HIDDEN OR DELETED STAYS IN THE LIST, and so does one this phone does not hold: the reader
-- skips it. Hiding a site is then one row's change, not every centre's that goes there.
--
-- AT MOST 200, as file 8 holds the column to. `refresh_center_sites` cuts the list the same way before it
-- compares, or a centre with more would look changed on every run and go to every phone again.
--
-- `erase_place` (file 10) deletes the links of the place it erases, and empties an erased centre's list with
-- its other facts. None should exist, since it erases only places that were never public and
-- `set_center_site` refuses those, but a row made by hand would hold on to them. It renders no other list:
-- a centre that named the erased site by such a row keeps its id until its next refresh, and readers skip it.
--
-- RE-RUNNING: `create table if not exists`, `create index if not exists`, the idempotent RLS statements
-- and `create or replace function`, so pasting this file twice changes nothing. A project that has file 2
-- already needs its `site_ids` first (supabase/README.md, *Applying #196*).
-- ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.center_site_links (
  center_id uuid not null references public.dive_centers (id),
  site_id uuid not null references public.dive_sites (id),
  origin text not null,
  removed_at timestamptz,
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (center_id, site_id)
);

-- The key answers for a centre; a merge asks for a site.
create index if not exists center_site_links_site_id_idx on public.center_site_links (site_id);

alter table public.center_site_links enable row level security;
revoke all on table public.center_site_links from anon, authenticated;

-- Writes the list of each of `p_centers` from its live rows, and returns the ones it changed: the
-- import stamps those once more at the end of its run (scripts/catalogue/db.mjs). A centre whose list
-- is right already is neither written nor returned.
--
-- THE CENTRES ARE LOCKED FIRST, in a statement of its own. An update that waits for a row another
-- transaction holds writes, once let in, the list it read before it waited, so two changes to one centre
-- at once (the owner while an import runs, two merges) would leave the second one's list without the
-- first one's links, and nothing would ever put it right. A statement begun after the wait reads what
-- the other one committed. In the order of the ids, so that two refreshes of many centres wait for each
-- other and do not deadlock.
create or replace function public.refresh_center_sites(p_centers uuid[])
  returns setof uuid
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  perform 1 from public.dive_centers as c where c.id = any (p_centers) order by c.id for no key update;

  return query
    update public.dive_centers as c
       set site_ids = lists.site_ids, updated_at = now()
      from (select asked.id,
                   (select coalesce(jsonb_agg(live.site_id order by live.site_id), '[]'::jsonb)
                      from (select l.site_id
                              from public.center_site_links as l
                             where l.center_id = asked.id and l.removed_at is null
                             order by l.site_id
                             limit 200) as live) as site_ids
              from (select distinct unnest(p_centers) as id) as asked) as lists
     where c.id = lists.id and c.site_ids is distinct from lists.site_ids
    returning c.id;
end;
$$;

-- The owner's word: this centre goes to this site, or it does not. The row is a person's from then on,
-- also where it was research's, and no import changes it. Both places must be public (55000), as for a
-- merge's survivor; an id nobody has is P0002.
create or replace function public.set_center_site(p_center uuid, p_site uuid, p_on boolean)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
begin
  if p_on is null then
    raise exception 'set_center_site: say true or false' using errcode = '22023';
  end if;
  if not exists (select 1 from public.dive_centers as c where c.id = p_center) then
    raise exception 'set_center_site: no centre %', p_center using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.dive_sites as s where s.id = p_site) then
    raise exception 'set_center_site: no site %', p_site using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.dive_centers as c
                  where c.id = p_center and c.approved_at is not null and c.status = 'active' and c.deleted_at is null) then
    raise exception 'set_center_site: % is not a public centre', p_center using errcode = '55000';
  end if;
  if not exists (select 1 from public.dive_sites as s
                  where s.id = p_site and s.approved_at is not null and s.status = 'active' and s.deleted_at is null) then
    raise exception 'set_center_site: % is not a public site', p_site using errcode = '55000';
  end if;

  insert into public.center_site_links as l (center_id, site_id, origin, removed_at)
    values (p_center, p_site, 'person', case when p_on then null else now() end)
  on conflict (center_id, site_id) do update
     set origin = excluded.origin, removed_at = excluded.removed_at, evidence = excluded.evidence, updated_at = now();
  perform public.refresh_center_sites(array[p_center]);
end;
$$;

-- `merge_place` moved `p_id` into `p_into`: the survivor takes the merged place's links. Where it has
-- the pair already its own row stays, unless a person said the other one and only research said this:
-- a person's word outlives a merge as it outlives an import. A merged centre is left with an empty list.
create or replace function public.move_center_site_links(p_kind text, p_id uuid, p_into uuid)
  returns void
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  v_centers uuid[];
begin
  if coalesce(p_kind, '') not in ('site', 'centre') then
    raise exception 'move_center_site_links: unknown kind %', p_kind using errcode = '22023';
  end if;

  with gone as (
    delete from public.center_site_links as l
     where case when p_kind = 'site' then l.site_id = p_id else l.center_id = p_id end
    returning l.*
  ), moved as (
    insert into public.center_site_links as l (center_id, site_id, origin, removed_at, evidence, created_at, updated_at)
      select case when p_kind = 'site' then g.center_id else p_into end,
             case when p_kind = 'site' then p_into else g.site_id end,
             g.origin, g.removed_at, g.evidence, g.created_at, now()
        from gone as g
    on conflict (center_id, site_id) do update
       set origin = excluded.origin, removed_at = excluded.removed_at, evidence = excluded.evidence, updated_at = now()
     where excluded.origin = 'person' and l.origin <> 'person'
  )
  select array_agg(g.center_id) into v_centers from gone as g;

  perform public.refresh_center_sites(case when p_kind = 'site' then v_centers else array[p_id, p_into] end);
end;
$$;


-- ─── Who may run them ────────────────────────────────────────────────────────────────────
--
-- Nobody but the owner: Studio, the import, and `merge_place`, which runs as its owner. Revoked from both
-- client roles by name as well as from PUBLIC (#60).
revoke all on function public.refresh_center_sites(uuid[]) from public, anon, authenticated;
revoke all on function public.set_center_site(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.move_center_site_links(text, uuid, uuid) from public, anon, authenticated;

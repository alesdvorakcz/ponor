-- Ponor · #91 · 9 of 9 — a site's researched detail, and what research keeps on the server
--
-- Each dive site is researched on the web, one by one, every fact with its source (#92), and the
-- site page shows what was found (#93). DESIGN.md §6 gives that data three layers by who reads it:
--
--   compact   on every phone, synced     dive_sites.region_id · min_depth_m · research · notice,
--                                         the description, and dive_regions — files 2, 3 and 4
--   rich      one site at a time, cached dive_site_details, read through site_details — this file
--   server    never sent to a phone       catalogue_provenance · dive_site_facts ·
--                                         dive_site_review_notes — this file
--
-- ─────────────────────────────────────────────────────────────────────────────────────────
-- WHY THE RICH ROW IS NOT SYNCED, AND WHY A PHONE READS IT THROUGH A FUNCTION
--
-- 1. IT GROWS AFTER RELEASE. Species near a site (#45), more conditions: every column on a synced
--    table is one an old build in the store would blank or refuse. This row is written only by the
--    research import and the admin — never pushed — and a phone keeps the document `site_details`
--    returns as JSON (src/db/schema.ts, `site_details_cache`), so a field added here reaches a build
--    that does not know it yet and waits there for one that does.
--
-- 2. GUESTS READ IT (#28), AND NOBODY DOWNLOADS ALL OF IT. A SELECT policy for `anon` would let
--    anyone holding the publishable key, which ships inside the app, read the whole table through
--    PostgREST in one request. The compact catalogue is open to `anon` since #28 (file 3) because
--    every phone, a guest's included, downloads it whole anyway; this layer is the opposite — the
--    rich detail is fetched one site at a time, on demand — so it stays closed to every client role,
--    and `site_details` is the one door: one site per call, by id.
--    It runs as its owner, which makes it the second `security definer` function in this schema
--    after `delete_account` (file 6), and it is written to be safe as one:
--      · it takes ONE argument, the site, and reads that site's row of ONE table by it alone;
--      · RLS does not narrow it, so it asks file 3's question itself (#54), of the same site's row
--        in `dive_sites`: nothing for a site that has never been public unless the caller created it;
--      · it names every key it returns rather than `to_jsonb(row)`, so a column added here later
--        stays on the server until somebody adds it to the document on purpose;
--      · an empty search_path, every name qualified.
--    `anon` gets EXECUTE by name below, after a revoke from every client role by name (#60): a
--    guest's grant is a decision written here, never the project's default privileges.
--
-- 3. NO PHONE WRITES IT, SO NO TRIGGER CUTS IT. #59's caps exist because one client could make every
--    phone download megabytes. Here the writer is #92's import, whose schema holds every text to its
--    limit (history ≤ 600, at most 6 highlights and 6 hazards), and the admin.
--
-- `sources` is a numbered list — { n, kind, url, title, publisher, read_at } — and every text is
-- { text, sources: [n, …] } naming the entries it rests on. A source may be `kind: 'diver'`: an
-- accepted suggestion (#93 on #54's queue), with no URL. `variants` holds every figure found for a
-- disputed field — [{ field, values: [{ value, sources }] }] — so the page can say *max depth 30 m;
-- sources give 20–35 m*. `field_sources` (#93) is { field: [n, …] }: for each researched field that
-- is not a text of its own (`visibility_min_m`, `current`, `suitable_for` …), the numbers of the
-- sources behind it, which a figure on the page cannot carry itself. Vocabulary words are stored, never checked (§10).
--
-- `updated_at` is stamped by whoever writes the row — the import, or the admin in Studio — as on
-- every table no push writes (file 2's comment on `dive_regions`).
--
-- A project that has this file from before #93 gets `field_sources` by `alter table … add column if
-- not exists` (supabase/README.md, *Applying #93*), since `create table if not exists` skips a table
-- that exists.
--
-- RE-RUNNING: `create table if not exists`, `create index if not exists`, the idempotent RLS
-- statements and `create or replace function`, so pasting this file twice changes nothing. It needs
-- `dive_sites` and `region_id` (file 2, or *Applying #91*'s `alter table`) and `iso_z` (file 4).
-- ─────────────────────────────────────────────────────────────────────────────────────────


-- ─── dive_site_details — the rich row, one per researched site ───────────────────────────
create table if not exists public.dive_site_details (
  site_id uuid primary key references public.dive_sites (id),
  history jsonb,
  highlights jsonb not null default '[]'::jsonb,
  hazards jsonb not null default '[]'::jsonb,
  visibility_min_m double precision,
  visibility_max_m double precision,
  current text,
  best_months jsonb not null default '[]'::jsonb,
  water_temp_min_c double precision,
  water_temp_max_c double precision,
  variants jsonb not null default '[]'::jsonb,
  source_level jsonb,
  notice_text jsonb,
  sources jsonb not null default '[]'::jsonb,
  field_sources jsonb not null default '{}'::jsonb,
  researched_at timestamptz,
  research_version integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);


-- ─── The server-only tables — the import's and the admin's, never a phone's ──────────────
--
-- Being server-only, all three can change after release without touching a phone.

-- Where each imported place came from (DESIGN.md §5, #76): the source (`osm`, `research`), its id
-- there (`node/…`, or our own site id for a place research found without one), our place, and the
-- values that source gave at the last import. #76 step 3's per-field rule reads them — ours
-- unchanged → take the source's new value; ours changed → keep ours; both → a suggestion — which is
-- also what keeps a research rerun from overwriting an accepted correction. On the server and not
-- on the place row because `pull_changes` sends whole rows.
create table if not exists public.catalogue_provenance (
  source text not null,
  source_id text not null,
  place_table text not null,
  place_id uuid not null,
  last_values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (source, source_id)
);

create index if not exists catalogue_provenance_place_id_idx on public.catalogue_provenance (place_id);

-- Every fact a research pass recorded, for the admin (#56): the field, the value, its source page,
-- a short evidence quote, and whether #92's check found the quote on the page (found · not_found ·
-- unchecked). Quotes from other people's pages are evidence, never content — which is why no
-- client role can read this table at all.
--
-- #76's import writes a result's facts as they are (scripts/catalogue/): `fact_key` is the result's
-- own id for the fact (`f14`), which the texts' `suitable_for_basis` names; `scope` says whether it is
-- about the site or its wider area; `published` and `unpublished_because` are #92's check's verdict on
-- it (a fact resting on one directory alone is kept here and shown nowhere). `published` is `jsonb`
-- holding `true` or `false` rather than `boolean`, because no column in this schema is of a type that
-- can refuse a value (schemaParity.test.ts, §10). A research rerun replaces a site's facts whole, so
-- none of them is ever edited in place.
create table if not exists public.dive_site_facts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.dive_sites (id),
  field text not null,
  value jsonb,
  source jsonb not null default '{}'::jsonb,
  evidence text,
  evidence_check text not null default 'unchecked',
  research_version integer,
  researched_at timestamptz,
  fact_key text,
  scope text,
  published jsonb,
  unpublished_because text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dive_site_facts_site_id_idx on public.dive_site_facts (site_id);

-- Research's doubts about a place, for the admin's queue: whether the sources describe this place
-- (`identity`), where they disagree (`conflict`), a pin or a name that looks wrong. Research never
-- moves a pin or renames a place itself (DESIGN.md §5); it writes a note here and the admin decides.
--
-- `research_version` and `researched_at` say which research pass wrote a note (#76's import); a note
-- the admin writes has neither. A rerun replaces research's notes that are still `open`, and leaves
-- the admin's own notes and every note the admin has closed.
create table if not exists public.dive_site_review_notes (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.dive_sites (id),
  kind text not null,
  note text not null,
  status text not null default 'open',
  research_version integer,
  researched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dive_site_review_notes_site_id_idx on public.dive_site_review_notes (site_id);

-- The region filter reads places by region (#91); file 2 cannot hold this index, because on the
-- owner's project the column arrives by *Applying #91*'s `alter table`, after file 2 has run.
create index if not exists dive_sites_region_id_idx on public.dive_sites (region_id);


-- ─── Closed to every client role ─────────────────────────────────────────────────────────
--
-- Row-level security on and no policy: a client role that somehow held a privilege would still
-- see no row. And no privilege either. The owner's role (Studio, the import) bypasses both.

alter table public.dive_site_details enable row level security;
revoke all on table public.dive_site_details from anon, authenticated;

alter table public.catalogue_provenance enable row level security;
revoke all on table public.catalogue_provenance from anon, authenticated;

alter table public.dive_site_facts enable row level security;
revoke all on table public.dive_site_facts from anon, authenticated;

alter table public.dive_site_review_notes enable row level security;
revoke all on table public.dive_site_review_notes from anon, authenticated;


-- ─── site_details — one site's researched detail, or null ────────────────────────────────
--
-- The document the phone caches and #93's page reads. The six conditions travel as one object, as
-- the page shows them; timestamps go out through `iso_z`, the spelling every sync RPC uses. A site
-- with no row answers null, and the phone then forgets what it had cached for it.
--
-- Research can reach a place while it is in review (#92), and until it is public the place is its
-- creator's alone (#54), its research included. This function runs as its owner, past RLS, so the
-- `exists` below is `dive_sites_select_signed_in`'s test on the one site asked for; for a guest
-- `auth.uid()` is null and it is `dive_sites_select_guest`'s. Someone else's site answers null, as a
-- site with no research does, so the answer does not say whether the site exists.
create or replace function public.site_details(p_site_id uuid)
  returns jsonb
  language sql
  volatile
  security definer
  set search_path = ''
as $$
  select jsonb_build_object(
    'site_id', d.site_id,
    'history', d.history,
    'highlights', d.highlights,
    'hazards', d.hazards,
    'conditions', jsonb_build_object(
      'visibility_min_m', d.visibility_min_m,
      'visibility_max_m', d.visibility_max_m,
      'current', d.current,
      'best_months', d.best_months,
      'water_temp_min_c', d.water_temp_min_c,
      'water_temp_max_c', d.water_temp_max_c
    ),
    'variants', d.variants,
    'source_level', d.source_level,
    'notice_text', d.notice_text,
    'sources', d.sources,
    'field_sources', d.field_sources,
    'researched_at', public.iso_z(d.researched_at),
    'research_version', d.research_version,
    'updated_at', public.iso_z(d.updated_at)
  )
    from public.dive_site_details as d
   where d.site_id = p_site_id
     and exists (select 1 from public.dive_sites as s
                  where s.id = p_site_id
                    and (s.approved_at is not null or s.created_by = (select auth.uid())));
$$;

revoke all on function public.site_details(uuid) from public, anon, authenticated;
grant execute on function public.site_details(uuid) to anon, authenticated;
